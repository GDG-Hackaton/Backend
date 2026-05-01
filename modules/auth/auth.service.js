import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import emailService from '../../services/emailService.js';
import User from './auth.model.js';
import { env } from '../../config/env.js';

const issueTokensForUser = async (user, device = 'web') => {
  const token = jwt.sign(
    { id: user._id, email: user.email, role: user.role },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN }
  );

  const refreshToken = jwt.sign(
    { id: user._id },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRE || '7d' }
  );

  user.refreshTokens.push({ token: refreshToken, device });
  user.lastLogin = new Date();
  await user.save();

  return { token, refreshToken };
};

const verifyGoogleCredential = async (credential) => {
  if (!env.GOOGLE_AUTH_ENABLED) {
    throw new Error('Google sign-in is not configured');
  }

  const response = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
  );

  if (!response.ok) {
    throw new Error('Invalid Google credential');
  }

  const payload = await response.json();
  if (payload.aud !== env.GOOGLE_CLIENT_ID) {
    throw new Error('Google credential audience mismatch');
  }

  const emailVerified =
    payload.email_verified === true || String(payload.email_verified).toLowerCase() === 'true';
  if (!payload.email || !emailVerified) {
    throw new Error('Google account email is not verified');
  }

  return payload;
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

  // Find user
  const user = await User.findOne({
    $or: [
      { email: email.toLowerCase() },
      { phone: email } // Allow login with phone
    ]
  }).select('+password');

  if (!user) {
    throw new Error('Invalid credentials');
  }

  // Check password
  const isValid = await bcrypt.compare(password, user.password);
  if (!isValid) {
    throw new Error('Invalid credentials');
  }

  // Check account status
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
  const googleData = await verifyGoogleCredential(payload.credential);
  const email = googleData.email.toLowerCase();

  let user = await User.findOne({ email });
  let isNewUser = false;

  if (!user) {
    user = await User.create({
      name: googleData.name || googleData.given_name || email.split('@')[0],
      email,
      authProvider: 'google',
      isVerified: true,
      status: 'active',
    });
    isNewUser = true;
  } else {
    if (user.status !== 'active') {
      throw new Error('Account is not active');
    }

    if (!user.name) {
      user.name = googleData.name || googleData.given_name || email.split('@')[0];
    }
    if (!user.authProvider) {
      user.authProvider = 'google';
    }
    user.isVerified = true;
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
      { expiresIn: env.JWT_EXPIRES_IN }
    );

    return { token: newToken };
  } catch (error) {
    throw new Error('Invalid refresh token');
  }
};

export const sendResetLink = async (email) => {
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    // Don't reveal if user exists
    return;
  }

  const resetToken = crypto.randomBytes(32).toString('hex');
  user.resetPasswordToken = resetToken;
  user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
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
