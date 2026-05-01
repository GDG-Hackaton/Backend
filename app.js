import express from "express";
import cors from "cors";
import helmet from "helmet";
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
import generalRoutes from "./routes/generalRoutes.js";
import predictionsRoutes from "./routes/predictionsRoutes.js";
import broadcastRoutes from "./modules/broadcast/broadcastRoutes.js";
import volunteersRoutes from "./routes/volunteersRoutes.js";
import { cleanupOldUploads } from "./modules/wanted/middleware/upload.js";
import emailService from "./services/emailService.js";
import logger from "./utils/logger.js";
import channelService from "./services/telegramChannelService.js";
import socialScraperService from "./services/socialScraper.js";
import { broadcastService } from "./services/broadcastService.js";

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
    const allowedOrigins = Array.isArray(env.CLIENT_URLS) ? env.CLIENT_URLS : [];
    this.app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: [
              "'self'",
              "'unsafe-inline'",
              "https://fonts.googleapis.com",
            ],
            fontSrc: [
              "'self'",
              "https://fonts.gstatic.com",
              "https://fonts.googleapis.com",
            ],
            scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
            imgSrc: ["'self'", "data:", "https:", "blob:"],
          },
        },
        // Google Identity Services uses postMessage/popup flows.
        // strict same-origin COOP can block those cross-origin window messages.
        crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
        crossOriginEmbedderPolicy: false,
        crossOriginResourcePolicy: { policy: "cross-origin" },
      }),
    );

    this.app.use(
      cors({
        origin: (origin, callback) => {
          if (!origin) {
            callback(null, true);
            return;
          }
          if (allowedOrigins.includes(origin)) {
            callback(null, true);
            return;
          }
          callback(new Error("CORS origin not allowed"));
        },
        credentials: true,
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "Accept-Language", "x-device-id"],
      }),
    );

    this.app.use(compression());
    this.app.use(express.json({ limit: "10mb" }));
    this.app.use(express.urlencoded({ extended: true, limit: "10mb" }));
    this.app.use(cookieParser(env.COOKIE_SECRET));

    this.app.use((req, res, next) => {
      req.preferredLanguage =
        req.preferredLanguage ||
        req.headers["accept-language"]?.split(",")[0]?.split("-")[0] ||
        "en";
      next();
    });

    this.app.use(
      morgan(env.isProduction ? "combined" : "dev", {
        stream: {
          write: (message) => logger.info(message.trim()),
        },
      }),
    );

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
    this.app.use((req, res) => {
      res.status(404).json({
        success: false,
        message: "Resource not found",
      });
    });

    this.app.use((err, req, res, next) => {
      logger.error("Unhandled request error", {
        error: err.message,
        stack: err.stack,
        path: req.originalUrl,
        method: req.method,
      });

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
      chatService.initializeSocket(this.server);
      await emailService.initialize();
      await broadcastService.initialize();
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
        const cronTask = (await import("node-cron")).default.schedule("0 9 * * *", async () => {
          logger.info("Posting daily summary to telegram channel");
          await channelService.postDailySummary();
        });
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

    await Promise.allSettled([
      disconnectDB(),
      disconnectRedis(),
    ]);

    this.isReady = false;
    this.isStopping = false;
    logger.info("Shutdown complete");
  }
}

const app = new Application();
export { app };
export default app;
