import crypto from "crypto";
import { logger } from "../utils/logger.js";
import "dotenv/config";
class SecurityService {
  constructor() {
    this.encryptionKey =
      process.env.ENCRYPTION_KEY || "default-key-change-in-production";
    this.algorithm = "aes-256-gcm";
    this.auditLog = [];
    this.isInitialized = false;
  }

  /**
   * Initialize the security service
   */
  async initialize() {
    if (this.isInitialized) return;

    try {
      // Validate encryption key
      if (this.encryptionKey === "default-key-change-in-production") {
        logger.warn("Using default encryption key - change in production!");
      }

      this.isInitialized = true;
      logger.info("Security service initialized");
    } catch (error) {
      logger.error("Failed to initialize security service:", error);
      throw error;
    }
  }

  /**
   * Encrypt sensitive data
   */
  encrypt(text) {
    try {
      const iv = crypto.randomBytes(12);
      const key = crypto
        .createHash("sha256")
        .update(this.encryptionKey)
        .digest();
      const cipher = crypto.createCipheriv(this.algorithm, key, iv);

      let encrypted = cipher.update(text, "utf8", "hex");
      encrypted += cipher.final("hex");

      const authTag = cipher.getAuthTag();

      return {
        encrypted,
        iv: iv.toString("hex"),
        authTag: authTag.toString("hex"),
      };
    } catch (error) {
      logger.error("Encryption failed:", error);
      throw new Error("Encryption failed");
    }
  }

  /**
   * Decrypt sensitive data
   */
  decrypt(encryptedData) {
    try {
      const { encrypted, iv, authTag } = encryptedData;
      const key = crypto
        .createHash("sha256")
        .update(this.encryptionKey)
        .digest();
      const decipher = crypto.createDecipheriv(
        this.algorithm,
        key,
        Buffer.from(iv, "hex"),
      );

      decipher.setAuthTag(Buffer.from(authTag, "hex"));

      let decrypted = decipher.update(encrypted, "hex", "utf8");
      decrypted += decipher.final("utf8");

      return decrypted;
    } catch (error) {
      logger.error("Decryption failed:", error);
      throw new Error("Decryption failed");
    }
  }

  /**
   * Hash sensitive data (one-way)
   */
  hash(text) {
    try {
      return crypto.createHash("sha256").update(text).digest("hex");
    } catch (error) {
      logger.error("Hashing failed:", error);
      throw new Error("Hashing failed");
    }
  }

  /**
   * Generate secure token
   */
  generateToken(length = 32) {
    return crypto.randomBytes(length).toString("hex");
  }

  /**
   * Validate token format
   */
  validateToken(token) {
    // Basic validation - should be hex string of expected length
    return /^[a-f0-9]{64}$/.test(token); // 32 bytes = 64 hex chars
  }

  /**
   * Log security event for audit
   */
  logAuditEvent(event) {
    const auditEntry = {
      timestamp: new Date(),
      event: event.type,
      user: event.user || "system",
      action: event.action,
      resource: event.resource,
      ip: event.ip,
      userAgent: event.userAgent,
      details: event.details || {},
      severity: event.severity || "info",
    };

    this.auditLog.push(auditEntry);

    // Keep only last 1000 entries in memory
    if (this.auditLog.length > 1000) {
      this.auditLog = this.auditLog.slice(-1000);
    }

    // Log to file
    logger.info("Security audit event", auditEntry);

    return auditEntry;
  }

  /**
   * Get audit logs
   */
  getAuditLogs(options = {}) {
    let logs = [...this.auditLog];

    // Filter by time range
    if (options.since) {
      const since = new Date(options.since);
      logs = logs.filter((entry) => entry.timestamp >= since);
    }

    // Filter by user
    if (options.user) {
      logs = logs.filter((entry) => entry.user === options.user);
    }

    // Filter by event type
    if (options.event) {
      logs = logs.filter((entry) => entry.event === options.event);
    }

    // Filter by severity
    if (options.severity) {
      logs = logs.filter((entry) => entry.severity === options.severity);
    }

    // Sort by timestamp (newest first)
    logs.sort((a, b) => b.timestamp - a.timestamp);

    // Limit results
    const limit = options.limit || 100;
    logs = logs.slice(0, limit);

    return logs;
  }

  /**
   * Sanitize input data
   */
  sanitizeInput(input) {
    if (typeof input !== "string") return input;

    // Remove potentially dangerous characters
    return input
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
      .replace(/<[^>]*>/g, "")
      .replace(/javascript:/gi, "")
      .replace(/on\w+\s*=/gi, "")
      .trim();
  }

  /**
   * Validate input data
   */
  validateInput(input, rules) {
    const errors = [];

    if (rules.required && (!input || input.toString().trim() === "")) {
      errors.push("Field is required");
    }

    if (rules.minLength && input && input.length < rules.minLength) {
      errors.push(`Minimum length is ${rules.minLength}`);
    }

    if (rules.maxLength && input && input.length > rules.maxLength) {
      errors.push(`Maximum length is ${rules.maxLength}`);
    }

    if (rules.pattern && input && !rules.pattern.test(input)) {
      errors.push("Invalid format");
    }

    if (rules.email && input) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(input)) {
        errors.push("Invalid email format");
      }
    }

    if (rules.phone && input) {
      const phoneRegex = /^\+?[\d\s\-\(\)]+$/;
      if (!phoneRegex.test(input)) {
        errors.push("Invalid phone format");
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }

  /**
   * Rate limiting check (basic implementation)
   */
  checkRateLimit(identifier, maxRequests = 100, windowMs = 15 * 60 * 1000) {
    // This is a basic in-memory implementation
    // In production, use Redis or similar
    const now = Date.now();
    const windowStart = now - windowMs;

    // Initialize if not exists
    if (!this.rateLimitStore) {
      this.rateLimitStore = new Map();
    }

    if (!this.rateLimitStore.has(identifier)) {
      this.rateLimitStore.set(identifier, []);
    }

    const requests = this.rateLimitStore.get(identifier);

    // Remove old requests outside the window
    const validRequests = requests.filter((time) => time > windowStart);

    if (validRequests.length >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        resetTime: validRequests[0] + windowMs,
      };
    }

    // Add current request
    validRequests.push(now);
    this.rateLimitStore.set(identifier, validRequests);

    return {
      allowed: true,
      remaining: maxRequests - validRequests.length,
      resetTime: now + windowMs,
    };
  }

  /**
   * Generate security report
   */
  generateSecurityReport() {
    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const recentLogs = this.auditLog.filter(
      (entry) => entry.timestamp >= last24h,
    );

    const report = {
      generatedAt: now,
      period: "last 24 hours",
      summary: {
        totalEvents: recentLogs.length,
        criticalEvents: recentLogs.filter((e) => e.severity === "critical")
          .length,
        warningEvents: recentLogs.filter((e) => e.severity === "warning")
          .length,
        failedLogins: recentLogs.filter((e) => e.event === "login_failed")
          .length,
        suspiciousActivities: recentLogs.filter(
          (e) => e.event === "suspicious_activity",
        ).length,
      },
      topUsers: this.getTopUsers(recentLogs),
      topEvents: this.getTopEvents(recentLogs),
      recommendations: this.generateRecommendations(recentLogs),
    };

    return report;
  }

  /**
   * Get top users by activity
   */
  getTopUsers(logs) {
    const userCounts = {};
    logs.forEach((entry) => {
      userCounts[entry.user] = (userCounts[entry.user] || 0) + 1;
    });

    return Object.entries(userCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([user, count]) => ({ user, count }));
  }

  /**
   * Get top events by frequency
   */
  getTopEvents(logs) {
    const eventCounts = {};
    logs.forEach((entry) => {
      eventCounts[entry.event] = (eventCounts[entry.event] || 0) + 1;
    });

    return Object.entries(eventCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([event, count]) => ({ event, count }));
  }

  /**
   * Generate security recommendations
   */
  generateRecommendations(logs) {
    const recommendations = [];

    const failedLogins = logs.filter((e) => e.event === "login_failed").length;
    if (failedLogins > 10) {
      recommendations.push(
        "High number of failed login attempts - consider implementing stronger authentication",
      );
    }

    const suspiciousActivities = logs.filter(
      (e) => e.event === "suspicious_activity",
    ).length;
    if (suspiciousActivities > 5) {
      recommendations.push(
        "Multiple suspicious activities detected - review access controls",
      );
    }

    const uniqueUsers = new Set(logs.map((e) => e.user)).size;
    if (uniqueUsers < logs.length * 0.1) {
      recommendations.push(
        "Low user diversity in activities - monitor for potential account compromise",
      );
    }

    return recommendations;
  }

  /**
   * Get security service stats
   */
  getStats() {
    return {
      initialized: this.isInitialized,
      auditLogEntries: this.auditLog.length,
      encryptionAlgorithm: this.algorithm,
      rateLimitStoreSize: this.rateLimitStore ? this.rateLimitStore.size : 0,
      lastSecurityReport: new Date(),
    };
  }
}

// Export singleton instance
export const securityService = new SecurityService();
