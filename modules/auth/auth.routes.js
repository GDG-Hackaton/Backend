import express from 'express';
import rateLimit from 'express-rate-limit';
import * as authController from './auth.controller.js';
import { authenticate, optionalWantedAuth } from '../../middleware/auth.middleware.js';

const router = express.Router();

const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication requests. Please try again later.',
  },
});

router.post('/register', authRateLimiter, authController.register);
router.post('/login', authRateLimiter, authController.login);
router.post('/google', authRateLimiter, authController.googleLogin);
router.post('/refresh-token', authRateLimiter, authController.refreshToken);
router.post(
  ['/forgot-password', '/forgotPassword', '/forgot', '/password/forgot'],
  authRateLimiter,
  authController.forgotPassword,
);
router.post(
  ['/reset-password', '/resetPassword', '/password/reset'],
  authRateLimiter,
  authController.resetPassword,
);

router.post('/logout', authenticate, authController.logout);
router.get('/status', optionalWantedAuth, authController.getAuthStatus);

export default router;
