import crypto from "crypto";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { requestLogger, logger, securityLogger } from "../utils/logger.js";
import { securityService } from "../services/securityService.js";
import { metricsService } from "../services/metricsService.js";
import { monitoringService } from "../services/monitoringService.js";
import "dotenv/config";
function sanitizeValue(value) {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item));
  }

  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [
        key,
        sanitizeValue(nestedValue),
      ]),
    );
  }

  if (typeof value === "string") {
    return securityService.sanitizeInput(value);
  }

  return value;
}

export function attachRequestContext(req, res, next) {
  req.context = {
    requestId: crypto.randomUUID(),
    startedAt: Date.now(),
    ip: req.ip,
  };

  res.setHeader("X-Request-Id", req.context.requestId);
  next();
}

export function sanitizeRequest(req, res, next) {
  req.body = sanitizeValue(req.body);
  req.query = sanitizeValue(req.query);
  req.params = sanitizeValue(req.params);
  next();
}

export function publicRateLimit(req, res, next) {
  const rate = securityService.checkRateLimit(req.ip, 100, 60 * 1000);

  res.setHeader("X-RateLimit-Remaining", String(rate.remaining));
  res.setHeader("X-RateLimit-Reset", String(rate.resetTime));

  if (!rate.allowed) {
    securityLogger("rate_limit_exceeded", {
      ip: req.ip,
      url: req.originalUrl,
      method: req.method,
    });

    return res.status(429).json({
      success: false,
      error: "Too many requests. Please try again later.",
      requestId: req.context?.requestId,
    });
  }

  next();
}

export function securityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "geolocation=(self), microphone=(self)");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  next();
}

export function observabilityMiddleware(req, res, next) {
  metricsService.recordAPICall();
  const start = Date.now();

  res.on("finish", () => {
    const duration = Date.now() - start;
    monitoringService.recordResponseTime(
      req.route?.path || req.originalUrl,
      req.method,
      duration,
      res.statusCode,
    );
  });

  next();
}

function verifySignedToken(token) {
  if (!token) return null;

  const parts = token.split(".");

  if (parts.length === 3) {
    const jwtSecret =
      process.env.JWT_SECRET ||
      process.env.AUTH_TOKEN_SECRET ||
      process.env.ENCRYPTION_KEY;
    if (!jwtSecret) return null;

    try {
      return jwt.verify(token, jwtSecret);
    } catch (error) {
      return null;
    }
  }

  const secret = process.env.AUTH_TOKEN_SECRET || process.env.ENCRYPTION_KEY;
  if (!secret) return null;

  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) return null;

  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

  if (signature !== expectedSignature) {
    return null;
  }

  const payload = JSON.parse(
    Buffer.from(encodedPayload, "base64url").toString("utf8"),
  );

  if (payload.exp && Date.now() > payload.exp) {
    return null;
  }

  return payload;
}

export async function authenticateRequest(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;

  const payload = verifySignedToken(bearerToken);
  if (!payload) {
    req.auth = null;
    return next();
  }

  let user = null;
  if (payload.deviceId) {
    const User = mongoose.models.User;
    user = User ? await User.findOne({ deviceId: payload.deviceId }) : null;
  }

  req.auth = {
    ...payload,
    user,
  };
  next();
}

export function requireAdminAccess(req, res, next) {
  const adminToken = req.headers["x-admin-token"];
  const expectedAdminToken = process.env.ADMIN_API_TOKEN;
  const hasSignedRole =
    req.auth?.role === "ADMIN" || req.auth?.role === "COORDINATOR";

  if (
    (expectedAdminToken && adminToken === expectedAdminToken) ||
    hasSignedRole
  ) {
    return next();
  }

  securityLogger("admin_access_denied", {
    ip: req.ip,
    url: req.originalUrl,
    method: req.method,
  });

  return res.status(403).json({
    success: false,
    error: "Admin access required",
    requestId: req.context?.requestId,
  });
}

export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: "Endpoint not found",
    requestId: req.context?.requestId,
  });
}

export function errorHandler(error, req, res, next) {
  const statusCode = error.statusCode || 500;
  metricsService.recordError();
  monitoringService.recordError(
    req.route?.path || req.originalUrl,
    req.method,
    error,
    statusCode,
  );

  logger.error("Unhandled API error", {
    requestId: req.context?.requestId,
    method: req.method,
    url: req.originalUrl,
    statusCode,
    message: error.message,
    stack: error.stack,
  });

  res.status(statusCode).json({
    success: false,
    error: statusCode >= 500 ? "Internal server error" : error.message,
    requestId: req.context?.requestId,
  });
}

export { requestLogger };
