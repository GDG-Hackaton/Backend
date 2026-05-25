import { successResponse, errorResponse } from '../../utils/helpers.js';
import * as authService from './auth.service.js';
import {
  loginSchema,
  registerSchema,
  googleLoginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from './auth.schema.js';
import { WantedProfile } from '../wanted/models/WantedProfile.js';
import User from './auth.model.js';
import logger from '../../utils/logger.js';

export const register = async (req, res) => {
  try {
    const payload = registerSchema.parse(req.body);
    const { user, token, refreshToken } = await authService.register(payload);

    return successResponse(
      res,
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
        },
        token,
        refreshToken,
      },
      'User registered successfully',
      201,
    );
  } catch (error) {
    logger.warn('Registration failed', { error: error.message });
    return errorResponse(
      res,
      error.message || 'Registration failed',
      error.statusCode || 400,
      error.errors || null,
    );
  }
};

export const login = async (req, res) => {
  try {
    const payload = loginSchema.parse(req.body);
    const { user, token, refreshToken } = await authService.login(payload);

    return successResponse(
      res,
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
        },
        token,
        refreshToken,
      },
      'Login successful',
    );
  } catch (error) {
    logger.warn('Login failed', { error: error.message });
    return errorResponse(
      res,
      error.message || 'Login failed',
      error.statusCode || 401,
      error.errors || null,
    );
  }
};

export const googleLogin = async (req, res) => {
  try {
    const payload = googleLoginSchema.parse(req.body);
    const { user, token, refreshToken, isNewUser } =
      await authService.loginWithGoogle(payload);

    return successResponse(
      res,
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
        },
        token,
        refreshToken,
        isNewUser,
      },
      isNewUser ? 'Google account registered successfully' : 'Google login successful',
    );
  } catch (error) {
    logger.warn('Google login failed', { error: error.message });
    return errorResponse(
      res,
      error.message || 'Google login failed',
      error.statusCode || 401,
      error.errors || null,
    );
  }
};

export const logout = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    await authService.logout(req.user.id, refreshToken);
    return successResponse(res, null, 'Logged out successfully');
  } catch (error) {
    logger.error('Logout failed', { error: error.message, stack: error.stack });
    return errorResponse(res, error.message || 'Logout failed', error.statusCode || 500);
  }
};

export const refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;
    const tokens = await authService.refreshToken(refreshToken);
    return successResponse(res, tokens, 'Token refreshed');
  } catch (error) {
    return errorResponse(res, error.message || 'Invalid refresh token', error.statusCode || 401);
  }
};

export const forgotPassword = async (req, res) => {
  try {
    const payload = forgotPasswordSchema.parse(req.body);
    await authService.sendResetLink(payload.email);
    return successResponse(res, null, 'Password reset link sent');
  } catch (error) {
    logger.warn('Forgot password request failed', { error: error.message });
    return errorResponse(res, error.message || 'Password reset failed', error.statusCode || 400);
  }
};

export const resetPassword = async (req, res) => {
  try {
    const payload = resetPasswordSchema.parse(req.body);
    await authService.resetPassword(payload);
    return successResponse(res, null, 'Password reset successful');
  } catch (error) {
    logger.warn('Password reset failed', { error: error.message });
    return errorResponse(res, error.message || 'Password reset failed', error.statusCode || 400);
  }
};

export const getAuthStatus = async (req, res) => {
  try {
    if (!req.user?.id) {
      return successResponse(res, { authenticated: false }, 'Auth status loaded');
    }

    const [user, wantedProfile] = await Promise.all([
      User.findById(req.user.id).select('name email phone role status'),
      WantedProfile.findOne({ userId: req.user.id }).select('realName trustScore'),
    ]);

    if (!user || user.status !== 'active') {
      return successResponse(res, { authenticated: false }, 'Auth status loaded');
    }

    return successResponse(
      res,
      {
        authenticated: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
        },
        profile: wantedProfile
          ? {
              id: wantedProfile._id,
              realName: wantedProfile.realName,
              trustScore: wantedProfile.trustScore,
              hasProfile: true,
            }
          : {
              hasProfile: false,
            },
      },
      'Auth status loaded',
    );
  } catch (error) {
    logger.error('Failed to load auth status', { error: error.message, stack: error.stack });
    return errorResponse(res, 'Failed to load auth status', 500);
  }
};
