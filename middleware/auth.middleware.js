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

const normalizeRole = (role) => String(role || '').trim().toUpperCase();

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
  const allowedRoles = Array.isArray(requiredRole)
    ? requiredRole.map(normalizeRole)
    : [normalizeRole(requiredRole)];

  if (!req.user || !allowedRoles.includes(normalizeRole(req.user.role))) {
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
