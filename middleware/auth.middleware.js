import jwt from "jsonwebtoken";
import { JWT_SECRET } from "../config/env.js";
import { errorResponse } from "../utils/helpers.js";

export const authenticate = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return errorResponse(res, "Missing authentication token", 401);
  }

  const token = authHeader.split(" ")[1];

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    return next();
  } catch (error) {
    return errorResponse(res, "Invalid or expired token", 401, error.message);
  }
};

export const requireRole = (requiredRole) => (req, res, next) => {
  if (!req.user || req.user.role !== requiredRole) {
    return errorResponse(res, "Forbidden", 403);
  }
  return next();
};
