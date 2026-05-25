import express from "express";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createServer } from "http";
import mongoose from "mongoose";
import { env } from "./config/env.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { connectRedis, disconnectRedis, redis } from "./config/redis.js";
import authRoutes from "./modules/auth/auth.routes.js";
import userRoutes from "./modules/users/userRoutes.js";
import { wantedRoutes, chatService } from "./modules/wanted/index.js";
import caseRoutes from "./modules/cases/caseRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import matchingRoutes from "./routes/matchingRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import scraperRoutes from "./routes/scrapperRoutes.js";
import fundingRoutes from "./routes/fundingRoutes.js";
import generalRoutes from "./routes/generalRoutes.js";
import predictionsRoutes from "./routes/predictionsRoutes.js";
import searchStrategyRoutes from "./routes/searchStrategyRoutes.js";
import broadcastRoutes from "./modules/broadcast/broadcastRoutes.js";
import volunteersRoutes from "./routes/volunteersRoutes.js";
import { cleanupOldUploads } from "./modules/wanted/middleware/upload.js";
import emailService from "./services/emailService.js";
import logger from "./utils/logger.js";
import channelService from "./services/telegramChannelService.js";
import socialScraperService from "./services/socialScraper.js";
import { broadcastService } from "./services/broadcastService.js";
import { monitoringService } from "./services/monitoringService.js";
import { metricsService } from "./services/metricsService.js";
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class Application {
  constructor() {
    this.app = express();
    this.server = createServer(this.app);
    this.isReady = false;
    this.isStopping = false;
    this.cronTasks = [];
  }

  async initialize() {
    if (this.isReady) {
      return;
    }

    logger.info("Initializing Reunite server");

    await this.connectDatabases();
    this.setupMiddleware();
    this.setupRoutes();
    this.setupStaticFiles();
    this.setupErrorHandling();
    await this.initializeServices();

    this.isReady = true;
    logger.info("Server initialization complete");
  }

  async connectDatabases() {
    try {
      await connectDB();
      logger.info("MongoDB connected");
    } catch (error) {
      logger.error("MongoDB connection failed", {
        error: error.message,
        stack: error.stack,
      });
      if (env.isProduction) {
        throw error;
      }
      logger.warn("Continuing startup in degraded mode (MongoDB unavailable)");
    }

    try {
      await connectRedis();
      logger.info("Redis connected");
    } catch (error) {
      logger.error("Redis connection failed", {
        error: error.message,
        stack: error.stack,
      });
      if (env.isProduction) {
        throw error;
      }
      logger.warn("Continuing startup in degraded mode (Redis unavailable)");
    }
  }

  setupMiddleware() {
    // Basic security headers
    this.app.use((req, res, next) => {
      // Prevent clickjacking
      res.setHeader("X-Frame-Options", "SAMEORIGIN");

      // Basic XSS protection
      res.setHeader("X-XSS-Protection", "1; mode=block");

      // Prevent MIME type sniffing
      res.setHeader("X-Content-Type-Options", "nosniff");

      // Referrer policy
      res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

      next();
    });

    // COOP/COEP headers to allow Google OAuth popups
    this.app.use((req, res, next) => {
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
      res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
      next();
    });

    // CORS Configuration
    const productionOrigins = [
      "https://reunite-together.vercel.app",
      "https://reunite-together-5fe5chjif-lelisa21s-projects.vercel.app",
      "https://reunite-api-v1.onrender.com",
    ];

    const developmentOrigins = [
      "http://localhost:5173",
      "http://localhost:3000",
      "http://127.0.0.1:5173",
      "http://127.0.0.1:3000",
    ];

    // Get origins from environment
    const envOrigins = env.CLIENT_URLS
      ? Array.isArray(env.CLIENT_URLS)
        ? env.CLIENT_URLS
        : env.CLIENT_URLS.split(",")
            .map((url) => url.trim())
            .filter(Boolean)
      : [];

    // Combine all origins
    const allowedOrigins = [
      ...envOrigins,
      ...(env.isProduction ? productionOrigins : developmentOrigins),
    ];

    // Remove duplicates
    const uniqueOrigins = [...new Set(allowedOrigins)];

    // Always allow all vercel.app subdomains in production
    if (env.isProduction) {
      uniqueOrigins.push(/^https:\/\/.*\.vercel\.app$/);
    }

    logger.info("CORS Configuration:", {
      environment: env.NODE_ENV,
      origins: uniqueOrigins.filter((o) => typeof o === "string"),
      hasRegexPatterns: uniqueOrigins.some((o) => o instanceof RegExp),
    });

    this.app.use(
      cors({
        origin: (origin, callback) => {
          // Allow requests with no origin (mobile apps, curl, Postman, server-to-server)
          if (!origin) {
            callback(null, true);
            return;
          }

          // Check if origin is allowed
          const isAllowed = uniqueOrigins.some((allowed) => {
            // String comparison
            if (typeof allowed === "string") {
              if (allowed === "*") return true;
              if (allowed.includes("*")) {
                // Convert wildcard pattern to regex
                const regexPattern = allowed
                  .replace(/\./g, "\\.")
                  .replace(/\*/g, "[^.]+");
                const regex = new RegExp(`^${regexPattern}$`);
                return regex.test(origin);
              }
              return allowed === origin;
            }
            // Regex pattern (for Vercel preview URLs)
            if (allowed instanceof RegExp) {
              return allowed.test(origin);
            }
            return false;
          });

          if (isAllowed) {
            callback(null, true);
          } else {
            logger.warn("CORS blocked origin:", {
              origin,
              env: env.NODE_ENV,
              allowedCount: uniqueOrigins.length,
            });
            callback(new Error("CORS origin not allowed"));
          }
        },
        credentials: true,
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        allowedHeaders: [
          "Content-Type",
          "Authorization",
          "Accept-Language",
          "x-device-id",
          "X-Requested-With",
          "X-Request-ID",
        ],
        exposedHeaders: ["Content-Range", "X-Content-Range", "X-Request-ID"],
        maxAge: 86400, // 24 hours
      }),
    );

    // Handle preflight requests
    this.app.options("*", cors());

    this.app.use(compression());
    this.app.use(express.json({ limit: "10mb" }));
    this.app.use(express.urlencoded({ extended: true, limit: "10mb" }));
    this.app.use(cookieParser(env.COOKIE_SECRET));

    // Language preference middleware
    this.app.use((req, res, next) => {
      req.preferredLanguage =
        req.preferredLanguage ||
        req.headers["accept-language"]?.split(",")[0]?.split("-")[0] ||
        "en";
      next();
    });

    // Request ID middleware
    this.app.use((req, res, next) => {
      req.requestId =
        req.headers["x-request-id"] ||
        `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      res.setHeader("X-Request-ID", req.requestId);
      next();
    });

    // Lightweight production observability (response time + error rate)
    this.app.use((req, res, next) => {
      const start = Date.now();
      res.on("finish", () => {
        const duration = Date.now() - start;
        // API call counters (system-wide metrics)
        metricsService.recordAPICall();
        if (res.statusCode >= 500) {
          metricsService.recordError();
          monitoringService.recordError(
            req.route?.path || req.originalUrl,
            req.method,
            new Error(`HTTP_${res.statusCode}`),
            res.statusCode,
          );
        }
        monitoringService.recordResponseTime(
          req.route?.path || req.originalUrl,
          req.method,
          duration,
          res.statusCode,
        );
      });
      next();
    });

    // Request logging
    this.app.use(
      morgan(env.isProduction ? "combined" : "dev", {
        stream: {
          write: (message) => logger.info(message.trim()),
        },
      }),
    );

    // Health check endpoint
    this.app.get("/health", (req, res) => {
      const mongoHealthy = mongoose.connection.readyState === 1;
      const redisHealthy = redis?.status === "ready";
      const statusCode = mongoHealthy && redisHealthy ? 200 : 503;
      const secrets = {
        JWT_SECRET: env.JWT_SECRET ? "✅ Set" : "❌ Missing",
        JWT_REFRESH_SECRET: env.JWT_REFRESH_SECRET ? "✅ Set" : "❌ Missing",
        COOKIE_SECRET: env.COOKIE_SECRET ? "✅ Set" : "❌ Missing",
        SMTP: env.SMTP_USER ? "✅ Configured" : "⚠️ Not configured",
        TELEGRAM: env.TELEGRAM_BOT_TOKEN
          ? "✅ Configured"
          : "⚠️ Not configured",
        GOOGLE_AUTH: env.GOOGLE_CLIENT_ID
          ? "✅ Configured"
          : "⚠️ Not configured",
      };
      res.status(statusCode).json({
        status: statusCode === 200 ? "healthy" : "degraded",
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: env.NODE_ENV,
        configuration: secrets,
        ready: this.isReady,
        services: {
          mongodb: mongoHealthy ? "connected" : "disconnected",
          redis: redisHealthy ? "connected" : "disconnected",
        },
      });
    });
  }

  setupRoutes() {
    this.app.use("/api/cases", caseRoutes);
    this.app.use("/api/ai", aiRoutes);
    this.app.use("/api/predictions", predictionsRoutes);
    this.app.use("/api/matching", matchingRoutes);
    this.app.use("/api/dashboard", dashboardRoutes);
    this.app.use("/api/scrape", scraperRoutes);
    this.app.use("/api/funding", fundingRoutes);
    this.app.use("/api/search-strategy", searchStrategyRoutes);
    this.app.use("/api/broadcast", broadcastRoutes);
    this.app.use("/api", generalRoutes);
    this.app.use("/api/wanted", wantedRoutes);
    this.app.use("/api/volunteers", volunteersRoutes);
    this.app.use("/api/users", userRoutes);
    this.app.use("/api/auth", authRoutes);
    this.app.use("/api/*", (req, res) => {
      res.status(404).json({
        success: false,
        message: "API endpoint not found",
      });
    });
  }

  setupStaticFiles() {
    this.app.use(
      "/uploads",
      express.static(path.join(__dirname, "../uploads"), {
        maxAge: "30d",
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith(".webp") ||
            filePath.endsWith(".jpg") ||
            filePath.endsWith(".png")
          ) {
            res.set("Cache-Control", "public, max-age=31536000, immutable");
          }
        },
      }),
    );

    if (env.isProduction) {
      const candidateClientPaths = [
        path.join(__dirname, "../client/dist"),
        path.join(__dirname, "../client/dev-dist"),
        path.join(__dirname, "../../client/dist"),
        path.join(process.cwd(), "client/dist"),
      ];
      const clientDistPath =
        candidateClientPaths.find((candidatePath) =>
          fs.existsSync(path.join(candidatePath, "index.html")),
        ) || candidateClientPaths[0];

      this.app.use(
        express.static(clientDistPath, {
          maxAge: "7d",
        }),
      );

      this.app.get("*", (req, res) => {
        if (req.path.startsWith("/api/") || req.path.startsWith("/uploads/")) {
          return res.status(404).send("Not found");
        }

        return res.sendFile(path.join(clientDistPath, "index.html"));
      });
    }
  }

  setupErrorHandling() {
    // 404 handler
    this.app.use((req, res) => {
      res.status(404).json({
        success: false,
        message: "Resource not found",
      });
    });

    // Global error handler
    this.app.use((err, req, res, next) => {
      logger.error("Unhandled request error", {
        error: err.message,
        stack: err.stack,
        path: req.originalUrl,
        method: req.method,
        requestId: req.requestId,
      });

      // Best-effort operational metrics
      try {
        monitoringService.recordError(
          req.route?.path || req.originalUrl,
          req.method,
          err,
          err.status || err.statusCode || 500,
        );
        metricsService.recordError();
      } catch {
        // never block error responses
      }

      if (err.name === "ValidationError") {
        return res.status(400).json({
          success: false,
          message: "Validation error",
          errors: Object.values(err.errors).map((entry) => ({
            field: entry.path,
            message: entry.message,
          })),
        });
      }

      if (err.code === 11000) {
        return res.status(409).json({
          success: false,
          message: "Duplicate entry",
          field: err.keyPattern ? Object.keys(err.keyPattern)[0] : undefined,
        });
      }

      if (err.name === "JsonWebTokenError") {
        return res.status(401).json({
          success: false,
          message: "Invalid token",
        });
      }

      if (err.name === "TokenExpiredError") {
        return res.status(401).json({
          success: false,
          message: "Token expired",
        });
      }

      const statusCode = err.status || err.statusCode || 500;
      return res.status(statusCode).json({
        success: false,
        message: env.isProduction ? "Internal server error" : err.message,
        ...(env.isProduction ? {} : { stack: err.stack }),
      });
    });
  }

  async initializeServices() {
    try {
      await Promise.allSettled([
        monitoringService.initialize(),
        metricsService.initialize(),
      ]);
      chatService.initializeSocket(this.server);
      if (typeof emailService.initialize === "function") {
        await emailService.initialize();
      }
      await broadcastService.initialize();

      // Track active connections + db connectivity periodically (best-effort)
      const connectionsInterval = setInterval(() => {
        this.server.getConnections?.((err, count) => {
          if (!err && typeof count === "number") {
            monitoringService.recordActiveConnections(count);
          }
        });

        const connectedDbs = Array.isArray(mongoose.connections)
          ? mongoose.connections.filter((conn) => conn.readyState === 1).length
          : 0;
        monitoringService.recordDatabaseConnections(connectedDbs);
      }, 30000);
      this.cronTasks.push({ stop: () => clearInterval(connectionsInterval) });

      if (env.SCRAPER_ENABLED) {
        const scraperTask = socialScraperService.startScheduler({
          runOnStartup: env.SCRAPER_RUN_ON_STARTUP,
        });
        if (scraperTask) {
          this.cronTasks.push(scraperTask);
        }
      } else {
        logger.info("Social scraper disabled");
      }
      if (env.isProduction) {
        const cronTask = (await import("node-cron")).default.schedule(
          "0 9 * * *",
          async () => {
            logger.info("Posting daily summary to telegram channel");
            await channelService.postDailySummary();
          },
        );
        this.cronTasks.push(cronTask);
      }
    } catch (error) {
      logger.error("Service initialization failed", {
        error: error.message,
        stack: error.stack,
      });
      throw error;
    }
  }

  async start() {
    if (!this.isReady) {
      await this.initialize();
    }

    logger.info("Attempting to start listener...");
    return new Promise((resolve, reject) => {
      this.server.once("error", (err) => {
        logger.error("Server failed to start", err);
        reject(err);
      });
      this.server.listen(env.PORT, () => {
        this.server.removeListener("error", reject);
        logger.info("Reunite server running", {
          port: env.PORT,
          environment: env.NODE_ENV,
          clientUrls: env.CLIENT_URLS,
        });
        resolve(this.server);
      });
    });
  }

  async stop() {
    if (this.isStopping) {
      return;
    }

    this.isStopping = true;
    logger.info("Shutting down gracefully");

    for (const task of this.cronTasks) {
      task?.stop?.();
    }

    if (socialScraperService.initialRunTimeout) {
      clearTimeout(socialScraperService.initialRunTimeout);
      socialScraperService.initialRunTimeout = null;
    }

    await new Promise((resolve, reject) => {
      if (!this.server.listening) {
        resolve();
        return;
      }

      this.server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    await Promise.allSettled([disconnectDB(), disconnectRedis()]);

    this.isReady = false;
    this.isStopping = false;
    logger.info("Shutdown complete");
  }
}

const app = new Application();
export { app };
export default app;
