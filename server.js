import express from "express";
import "dotenv/config";
import { createServer } from "http";
import { Server } from "socket.io";
import cors from "cors";
import mongoose from "mongoose";
import connectDB from "./config/db.js";
import caseRoutes from "./modules/cases/caseRoutes.js";
import userRoutes from "./modules/users/userRoutes.js";
import SocketHandler from "./modules/realtime/socketHandler.js";
import { AlertSystem } from "./modules/realtime/alertSystem.js";
import TelegramIntegration from "./modules/integrations/telegramBot.js";
import MatchingEngine from "./modules/matching/matchingEngine.js";
import DuplicateDetector from "./modules/matching/duplicateDetection.js";
import ConfidenceScorer from "./modules/matching/confidenceScoring.js";
import SearchStrategyEngine from "./modules/search/searchStrategy.js";
import CoverageMapGenerator from "./modules/search/coverageMap.js";
import ZoneAssignmentEngine from "./modules/search/zoneAssignment.js";
import OSMRoutingService from "./modules/integrations/osmRouting.js";
import SocialScraperService from "./services/socialScraper.js";
import DataRetentionService from "./services/dataRetentionService.js";
import { broadcastService } from "./services/broadcastService.js";
import { photoPrivacyService } from "./services/photoPrivacyService.js";
import { metricsService } from "./services/metricsService.js";
import { securityService } from "./services/securityService.js";
import { monitoringService } from "./services/monitoringService.js";
import { emailService } from "./services/emailService.js";
import scraperRoutes from "./routes/scrapperRoutes.js";
import searchRoute from "./routes/searchStrategyRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import generalRoutes from "./routes/generalRoutes.js";
import whatsappRoutes from "./routes/whatsappRoutes.js";
import broadcastRoutes from "./modules/broadcast/broadcastRoutes.js";
import aiRoutes from "./routes/aiRoutes.js";
import matchingRoutes from "./routes/matchingRoutes.js";
import predictionsRoutes from "./routes/predictionsRoutes.js";
import volunteersRoutes from "./routes/volunteersRoutes.js";
import "./modules/cases/Case.js";
import "./modules/users/User.js";
import "./models/TelegramInteraction.js";
import telegramBot from "./modules/integrations/telegramBot.js";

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

function validateEnvironment() {
  const required = [
    "MONGODB_URI",
    "JWT_SECRET",
    "GEMINI_API_KEY",
    "OPENROUTER_API_KEY",
  ];

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    console.error(
      "❌ Missing required environment variables:",
      missing.join(", "),
    );
    console.error("Please set these in your .env file");
    process.exit(1);
  }

  const recommended = [
    "TWILIO_ACCOUNT_SID",
    "TWILIO_AUTH_TOKEN",
    "TWILIO_PHONE_NUMBER",
    "SMSETHIOPIA_API_KEY",
  ];

  const missingRecommended = recommended.filter((key) => !process.env[key]);
  if (missingRecommended.length > 0) {
    console.warn(
      "⚠️  Missing recommended environment variables:",
      missingRecommended.join(", "),
    );
    console.warn("Some features may not work without these");
  }
}

console.log("PORT:", process.env.PORT);

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:5173",
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  },
});

try {
  await connectDB();
} catch (error) {
  console.warn(
    "⚠️ Database connection failed, continuing without database:",
    error.message,
  );
}

const socketHandler = new SocketHandler(io);
const alertSystem = new AlertSystem(io);
const matchingEngine = MatchingEngine;
const duplicateDetector = DuplicateDetector;
const confidenceScorer = ConfidenceScorer;
const searchStrategy = SearchStrategyEngine;
const coverageMap = CoverageMapGenerator;
const zoneAssignment = ZoneAssignmentEngine;
const routingService = OSMRoutingService;

global.socketHandler = socketHandler;
global.matchingEngine = matchingEngine;
global.searchStrategy = searchStrategy;
global.routingService = routingService;

global.alertSystem = alertSystem;

global.coverageMap = coverageMap;

global.zoneAssignment = zoneAssignment;

// Middleware
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(attachRequestContext);
app.use(securityHeaders);
app.use(requestLogger);
app.use(observabilityMiddleware);
app.use(publicRateLimit);
app.use(sanitizeRequest);
app.use(authenticateRequest);

// Health check for frontend
app.get("/health", (req, res) => {
  res.json({
    success: true,
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

// Routes
app.use("/api/cases", caseRoutes);
app.use("/api/users", userRoutes);
app.use("/api/volunteers", volunteersRoutes);
app.use("/api", scraperRoutes);
app.use("/api/search-strategy", searchRoute);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/matching", matchingRoutes);
app.use("/api/predictions", predictionsRoutes);
app.use("/api", generalRoutes);
app.use("/api/whatsapp", whatsappRoutes);
app.use("/api/broadcast", broadcastRoutes);
app.use("/webhook", whatsappRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

// Validate environment before starting
validateEnvironment();

httpServer.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log("⏳ Loading face recognition models from local folder...");
  console.log(
    `   - Socket Handler: ${socketHandler.getConnectedCount()} connections`,
  );

  broadcastService.initialize();

  photoPrivacyService.getStats();

  metricsService.initialize();

  securityService.initialize();

  monitoringService.initialize();

  emailService.initialize();

  import("./services/webChannelAutomation.js")
    .then((WebChannelAutomation) => {
      WebChannelAutomation.default.initialize(telegramBot, socketHandler);
    })
    .catch((error) => {
      console.error(
        "Failed to initialize Web Channel Automation Service:",
        error,
      );
    });

  SocialScraperService.startScheduler();
  DataRetentionService.startScheduler();
});
