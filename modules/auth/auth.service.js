import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import emailService from '../../services/emailService.js';
import User from './auth.model.js';
import { env } from '../../config/env.js';
import logger from '../../utils/logger.js';

const issueTokensForUser = async (user, device = 'web') => {
  const token = jwt.sign(
    { id: user._id, email: user.email, role: user.role },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN || '15m' }
  );

  const refreshToken = jwt.sign(
    { id: user._id },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRE || '7d' }
  );

  user.refreshTokens = user.refreshTokens || [];
  user.refreshTokens.push({ token: refreshToken, device });
  user.lastLogin = new Date();
  await user.save();

  return { token, refreshToken };
};

const verifyGoogleCredential = async (credential) => {
  if (!env.GOOGLE_AUTH_ENABLED) {
    throw new Error('Google sign-in is not configured');
  }

  if (!credential || typeof credential !== 'string') {
    throw new Error('Invalid Google credential format');
  }

  try {
    // Method 1: Try the tokeninfo endpoint (works without additional packages)
    const tokenInfoUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
    
    logger.info('Verifying Google credential via tokeninfo');
    
    const response = await fetch(tokenInfoUrl, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Tokeninfo verification failed', { 
        status: response.status, 
        error: errorText 
      });
      
      // If tokeninfo fails, try the userinfo approach
      throw new Error('Tokeninfo validation failed');
    }

    const payload = await response.json();

    // Log for debugging (remove in production)
    if (!env.isProduction) {
      logger.info('Google payload received', {
        email: payload.email,
        aud: payload.aud,
        email_verified: payload.email_verified,
        iss: payload.iss,
      });
    }

    // Verify audience (client ID)
    // Support multiple client IDs (comma-separated)
    const validClientIds = env.GOOGLE_CLIENT_ID
      ? env.GOOGLE_CLIENT_ID.split(',').map(id => id.trim()).filter(Boolean)
      : [];

    if (validClientIds.length === 0) {
      throw new Error('Google client ID not configured');
    }

    if (!validClientIds.includes(payload.aud)) {
      logger.error('Audience mismatch', {
        expected: validClientIds,
        received: payload.aud,
      });
      throw new Error('Google credential audience mismatch. Expected: ' + validClientIds.join(' or ') + ', Got: ' + payload.aud);
    }

    // Verify email
    const emailVerified =
      payload.email_verified === true || 
      payload.email_verified === 'true' ||
      String(payload.email_verified).toLowerCase() === 'true';

    if (!payload.email) {
      throw new Error('Google account has no email address');
    }

    if (!emailVerified) {
      throw new Error('Google account email is not verified');
    }

    // Verify issuer
    const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
    if (payload.iss && !validIssuers.includes(payload.iss)) {
      logger.warn('Unexpected issuer', { issuer: payload.iss });
      // Don't throw, some valid tokens might have different issuer formats
    }

    return payload;

  } catch (error) {
    // If the error is already one of our custom errors, re-throw it
    if (error.message.includes('Google') || error.message.includes('credential')) {
      throw error;
    }
    
    logger.error('Google credential verification error', { 
      error: error.message,
      stack: error.stack 
    });
    
    throw new Error('Failed to verify Google credential: ' + error.message);
  }
};

export const register = async (payload) => {
  const { name, email, phone, password } = payload;

  const checkConditions = [{ email: email.toLowerCase() }];
  
  if (phone && phone.trim() !== "") {
    checkConditions.push({ phone: phone.trim() });
  }

  const existingUser = await User.findOne({ $or: checkConditions });

  if (existingUser) {
    const field = existingUser.email === email.toLowerCase() ? 'email' : 'phone';
    throw new Error(`${field} already registered`);
  }

  const hashedPassword = await bcrypt.hash(password, env.BCRYPT_ROUNDS || 10);

  const user = await User.create({
    name,
    email: email.toLowerCase(),
    phone: (phone && phone.trim() !== "") ? phone.trim() : undefined,
    password: hashedPassword,
    authProvider: 'email',
  });

  const { token, refreshToken } = await issueTokensForUser(user, 'web');
  return {
    user: { id: user._id, name: user.name, email: user.email, phone: user.phone, role: user.role },
    token,
    refreshToken,
  };
};

export const login = async (payload) => {
  const { email, password } = payload;

  const user = await User.findOne({
    $or: [
      { email: email.toLowerCase() },
      { phone: email }
    ]
  }).select('+password');

  if (!user) {
    throw new Error('Invalid credentials');
  }

  const isValid = await bcrypt.compare(password, user.password);
  if (!isValid) {
    throw new Error('Invalid credentials');
  }

  if (user.status !== 'active') {
    throw new Error('Account is not active');
  }

  const { token, refreshToken } = await issueTokensForUser(user, 'web');

  return {
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    },
    token,
    refreshToken,
  };
};

export const loginWithGoogle = async (payload) => {
  logger.info('Processing Google login');
  
  const googleData = await verifyGoogleCredential(payload.credential);
  const email = googleData.email.toLowerCase();

  let user = await User.findOne({ email });
  let isNewUser = false;

  if (!user) {
    logger.info('Creating new user from Google sign-in', { email });
    
    user = await User.create({
      name: googleData.name || googleData.given_name || email.split('@')[0],
      email,
      authProvider: 'google',
      isVerified: true,
      status: 'active',
    });
    isNewUser = true;
  } else {
    logger.info('Existing user found for Google sign-in', { email });
    
    if (user.status !== 'active') {
      throw new Error('Account is not active');
    }

    // Update user info if missing
    if (!user.name && (googleData.name || googleData.given_name)) {
      user.name = googleData.name || googleData.given_name;
    }
    if (!user.authProvider) {
      user.authProvider = 'google';
    }
    user.isVerified = true;
    await user.save();
  }

  const { token, refreshToken } = await issueTokensForUser(user, 'google');

  return {
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    },
    token,
    refreshToken,
    isNewUser,
  };
};

export const logout = async (userId, refreshToken) => {
  await User.findByIdAndUpdate(userId, {
    $pull: { refreshTokens: { token: refreshToken } }
  });
};

export const refreshToken = async (token) => {
  try {
    const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET);
    const user = await User.findById(decoded.id);

    if (!user) {
      throw new Error('User not found');
    }

    const newToken = jwt.sign(
      { id: user._id, email: user.email, role: user.role },
      env.JWT_SECRET,
      { expiresIn: env.JWT_EXPIRES_IN || '15m' }
    );

    return { token: newToken };
  } catch (error) {
    throw new Error('Invalid refresh token');
  }
};

export const sendResetLink = async (email) => {
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    return;
  }

  const resetToken = crypto.randomBytes(32).toString('hex');
  user.resetPasswordToken = resetToken;
  user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000);
  await user.save();

  const resetUrl = `${env.FRONTEND_URL}/auth/reset-password?token=${encodeURIComponent(resetToken)}`;
  const emailResult = await emailService.sendEmail({
    to: user.email,
    subject: 'Reset your password',
    template: 'password-reset',
    data: {
      name: user.name || user.email,
      resetUrl,
      expiresIn: '1 hour',
    },
  });

  if (!emailResult?.success) {
    const error = new Error(emailResult?.error || 'Failed to send password reset email');
    error.statusCode = 503;
    throw error;
  }
};

export const resetPassword = async (payload) => {
  const { token, password, newPassword } = payload;
  const nextPassword = password || newPassword;

  const user = await User.findOne({
    resetPasswordToken: token,
    resetPasswordExpires: { $gt: new Date() },
  });

  if (!user) {
    throw new Error('Invalid or expired token');
  }

  user.password = await bcrypt.hash(nextPassword, env.BCRYPT_ROUNDS || 10);
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();
};
