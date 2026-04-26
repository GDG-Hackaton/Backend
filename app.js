import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import path from "path";
import { existsSync } from "fs";
import { fileURLToPath } from "url";
import { createServer } from "http";
import { Server } from "socket.io";
import mongoose from "mongoose";
import { env } from "./config/env.js";
import { connectDB, disconnectDB } from "./config/db.js";
import { connectRedis, disconnectRedis, redis } from "./config/redis.js";
import authRoutes from "./modules/auth/auth.routes.js";
import { wantedRoutes, chatService } from "./modules/wanted/index.js";
import emailService from "./services/emailService.js";
import logger from "./utils/logger.js";
import channelService from "./services/telegramChannelService.js";
import caseRoutes from "./modules/cases/caseRoutes.js";
import userRoutes from "./modules/users/userRoutes.js";
import broadcastRoutes from "./modules/broadcast/broadcastRoutes.js";
import SocketHandler from "./modules/realtime/socketHandler.js";
import { AlertSystem } from "./modules/realtime/alertSystem.js";
import MatchingEngine from "./modules/matching/matchingEngine.js";
import SearchStrategyEngine from "./modules/search/searchStrategy.js";
import CoverageMapGenerator from "./modules/search/coverageMap.js";
import ZoneAssignmentEngine from "./modules/search/zoneAssignment.js";
import OSMRoutingService from "./modules/integrations/osmRouting.js";
import scraperRoutes from "./routes/scrapperRoutes.js";
import searchRoute from "./routes/searchStrategyRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import generalRoutes from "./routes/generalRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import matchingRoutes from "./routes/matchingRoutes.js";
import predictionsRoutes from "./routes/predictionsRoutes.js";
import volunteersRoutes from "./routes/volunteersRoutes.js";
import {
  attachRequestContext,
  authenticateRequest,
  errorHandler,
  notFoundHandler,
  observabilityMiddleware,
  publicRateLimit,
  requestLogger,
  sanitizeRequest,
  securityHeaders,
} from "./middleware/apiMiddleware.js";
import { broadcastService } from "./services/broadcastService.js";
import { metricsService } from "./services/metricsService.js";
import { securityService } from "./services/securityService.js";
import { monitoringService } from "./services/monitoringService.js";
import SocialScraperService from "./services/socialScraper.js";
import DataRetentionService from "./services/dataRetentionService.js";
import telegramBot from "./modules/integrations/telegramBot.js";
import "./modules/cases/Case.js";
import "./modules/users/User.js";
import "./models/TelegramInteraction.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class Application {
  constructor() {
    this.app = express();
    this.server = createServer(this.app);
    this.io = new Server(this.server, {
      cors: {
        origin: env.isProduction ? env.CLIENT_URLS : true,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        credentials: true,
      },
    });
    this.isReady = false;
    this.isStopping = false;
    this.cronTasks = [];
    this.socketHandler = null;
    this.alertSystem = null;
  }

  async initialize() {
    if (this.isReady) return;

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

      await connectRedis();
      logger.info("Redis connected");
    } catch (error) {
      logger.error("Database connection failed", { error: error.message });
      throw error;
    }
  }

  setupMiddleware() {
    const allowedOrigins = Array.isArray(env.CLIENT_URLS) ? env.CLIENT_URLS : [];

    this.app.set("trust proxy", 1);

    this.app.use(
      helmet({
        contentSecurityPolicy: {
          directives: {
            defaultSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com", "https://fonts.googleapis.com"],
            scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
            imgSrc: ["'self'", "data:", "https:", "blob:"],
            connectSrc: ["'self'", "ws:", "wss:"],
          },
        },
        crossOriginEmbedderPolicy: false,
        crossOriginResourcePolicy: { policy: "cross-origin" },
      }),
    );

    this.app.use(
      cors({
        origin: env.isProduction
          ? (origin, callback) => {
              if (!origin) return callback(null, true);
              if (allowedOrigins.includes(origin)) return callback(null, true);
              callback(new Error("CORS origin not allowed"));
            }
          : true,
        credentials: true,
        methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "Accept-Language"],
      }),
    );

    this.app.use(compression());
    this.app.use(express.json({ limit: "10mb" }));
    this.app.use(express.urlencoded({ extended: true, limit: "10mb" }));
    this.app.use(cookieParser(env.COOKIE_SECRET));
    this.app.use(attachRequestContext);
    this.app.use(securityHeaders);
    this.app.use(requestLogger);
    this.app.use(observabilityMiddleware);
    this.app.use(publicRateLimit);
    this.app.use(sanitizeRequest);
    this.app.use(authenticateRequest);

    this.app.use((req, res, next) => {
      req.preferredLanguage =
        req.preferredLanguage ||
        req.headers["accept-language"]?.split(",")[0]?.split("-")[0] ||
        "en";
      next();
    });

    this.app.use(
      morgan(env.isProduction ? "combined" : "dev", {
        stream: { write: (message) => logger.info(message.trim()) },
      }),
    );

    this.app.get("/health", (req, res) => {
      const mongoHealthy = mongoose.connection.readyState === 1;
      const redisHealthy = redis?.status === "ready";
      const statusCode = mongoHealthy && redisHealthy ? 200 : 503;

      res.status(statusCode).json({
        status: statusCode === 200 ? "healthy" : "degraded",
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        environment: env.NODE_ENV,
        ready: this.isReady,
        services: {
          mongodb: mongoHealthy ? "connected" : "disconnected",
          redis: redisHealthy ? "connected" : "disconnected",
        },
      });
    });
  }

  setupRoutes() {
    this.app.use("/api/auth", authRoutes);
    this.app.use("/api/wanted", wantedRoutes);
    this.app.use("/api/cases", caseRoutes);
    this.app.use("/api/users", userRoutes);
    this.app.use("/api/volunteers", volunteersRoutes);
    this.app.use("/api/search-strategy", searchRoute);
    this.app.use("/api/dashboard", dashboardRoutes);
    this.app.use("/api/ai", aiRoutes);
    this.app.use("/api/matching", matchingRoutes);
    this.app.use("/api/predictions", predictionsRoutes);
    this.app.use("/api/broadcast", broadcastRoutes);
    this.app.use("/api", scraperRoutes);
    this.app.use("/api", generalRoutes);

    this.app.use("/api", (req, res) => {
      res.status(404).json({
        success: false,
        message: "API endpoint not found",
      });
    });
  }

  setupStaticFiles() {
    // Resolve uploads path
    const uploadsPath = path.resolve(env.UPLOAD_PATH || path.join(__dirname, "..", "uploads"));

    logger.info("Setting up static files", { uploadsPath });

    // Serve uploaded files
    this.app.use(
      "/uploads",
      express.static(uploadsPath, {
        maxAge: "30d",
        setHeaders: (res, filePath) => {
          res.set("Access-Control-Allow-Origin", "*");
          res.set("Cross-Origin-Resource-Policy", "cross-origin");
          const ext = path.extname(filePath).toLowerCase();
          if ([".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext)) {
            res.set("Cache-Control", "public, max-age=31536000, immutable");
          }
        },
      }),
    );

    // Production: Serve client build
    if (env.isProduction) {
      const clientDistPath = path.join(__dirname, "../client/dist");

      if (existsSync(clientDistPath)) {
        this.app.use(express.static(clientDistPath, { maxAge: "7d" }));

        this.app.get("*", (req, res) => {
          if (
            req.path.startsWith("/api/") ||
            req.path.startsWith("/uploads/")
          ) {
            return res.status(404).json({ success: false, message: "Not found" });
          }
          return res.sendFile(path.join(clientDistPath, "index.html"));
        });
      } else {
        logger.warn("Client dist folder not found, skipping SPA fallback");
      }
    }
  }

  setupErrorHandling() {
    this.app.use(notFoundHandler);
    this.app.use(errorHandler);
  }

  async initializeServices() {
    this.initializeRealtime();

    try {
      await emailService.initialize();
      await securityService.initialize();
      await metricsService.initialize();
      await monitoringService.initialize();
      await broadcastService.initialize();

      try {
        const { default: webChannelAutomation } = await import(
          "./services/webChannelAutomation.js"
        );
        webChannelAutomation.initialize(telegramBot, this.socketHandler);
      } catch (error) {
        logger.warn("Web channel automation initialization skipped", {
          error: error.message,
        });
      }

      SocialScraperService.startScheduler();
      DataRetentionService.startScheduler();

      if (env.isProduction) {
        const cron = await import("node-cron");
        const task = cron.default.schedule("0 9 * * *", async () => {
          logger.info("Posting daily summary to telegram channel");
          await channelService.postDailySummary();
        });
        this.cronTasks.push(task);
      }
    } catch (error) {
      logger.error("Service initialization failed", { error: error.message });
      throw error;
    }
  }

  initializeRealtime() {
    if (this.socketHandler && this.alertSystem) {
      return;
    }

    this.socketHandler = new SocketHandler(this.io);
    this.alertSystem = new AlertSystem(this.io);

    global.socketHandler = this.socketHandler;
    global.alertSystem = this.alertSystem;
    global.matchingEngine = MatchingEngine;
    global.searchStrategy = SearchStrategyEngine;
    global.routingService = OSMRoutingService;
    global.coverageMap = CoverageMapGenerator;
    global.zoneAssignment = ZoneAssignmentEngine;

    monitoringService.recordActiveConnections(0);
    this.io.on("connection", (socket) => {
      monitoringService.recordActiveConnections(this.io.engine.clientsCount);
      socket.on("disconnect", () => {
        monitoringService.recordActiveConnections(this.io.engine.clientsCount);
      });
    });

    chatService.initializeSocket(this.io);
  }

  async start() {
    if (!this.isReady) {
      await this.initialize();
    }

    return new Promise((resolve, reject) => {
      this.server.once("error", (err) => {
        logger.error("Server failed to start", err);
        reject(err);
      });

      this.server.listen(env.PORT, () => {
        logger.info("Reunite server running", {
          port: env.PORT,
          environment: env.NODE_ENV,
        });
        resolve(this.server);
      });
    });
  }

  async stop() {
    if (this.isStopping) return;

    this.isStopping = true;
    logger.info("Shutting down gracefully");

    for (const task of this.cronTasks) {
      task?.stop?.();
    }

    await new Promise((resolve, reject) => {
      if (!this.server.listening) return resolve();
      this.server.close((error) => (error ? reject(error) : resolve()));
    });

    await Promise.allSettled([disconnectDB(), disconnectRedis()]);

    this.alertSystem?.stop?.();
    monitoringService.stopMonitoring?.();

    this.isReady = false;
    this.isStopping = false;
    logger.info("Shutdown complete");
  }
}

const app = new Application();
export { app };
export default app;
