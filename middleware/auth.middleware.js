import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { errorResponse } from '../utils/helpers.js';
import logger from '../utils/logger.js';

const getBearerToken = (req) => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }

  return authHeader.split(' ')[1];
};

export const authenticate = (req, res, next) => {
  const token = getBearerToken(req);

  if (!token) {
    return errorResponse(res, 'Missing authentication token', 401);
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET);
    req.user = payload;
    return next();
  } catch (error) {
    return errorResponse(res, 'Invalid or expired token', 401, error.message);
  }
};

export const requireRole = (requiredRole) => (req, res, next) => {
  if (!req.user || req.user.role !== requiredRole) {
    return errorResponse(res, 'Forbidden', 403);
  }

  return next();
};

export const optionalWantedAuth = (req, res, next) => {
  const token = getBearerToken(req);

  if (!token) {
    next();
    return;
  }

  try {
    req.user = jwt.verify(token, env.JWT_SECRET);
  } catch (error) {
    logger.warn('Optional auth token rejected', { error: error.message });
  }

  next();
};
