import { Router } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { authenticate, optionalWantedAuth } from "../../middleware/auth.middleware.js";
import { requireAdmin } from "../../middleware/rbacMiddleware.js";
import {
  createCase,
  getAllCases,
  getCaseById,
  updateCase,
  addSighting,
  resolveCase,
  getNearbyCases,
  getHighPriorityCases,
  searchCases,
  getCaseStats,
  getPlatformImpactStats,
  exportCase,
  sendSMSUpdate,
  quickSight,
  getPendingVerificationCases,
  reviewPendingCase,
  updateCaseNotifications,
  verifyCaseResolution,
} from "./caseController.js";

const router = Router();
const upload = multer({ storage: multer.memoryStorage() });
const reportLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});
const sightingLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
});

// CRUD operations
router.post("/", reportLimiter, authenticate, createCase);
router.post("/report", reportLimiter, authenticate, upload.any(), createCase);
router.get("/", optionalWantedAuth, getAllCases);
router.get("/stats", optionalWantedAuth, getCaseStats);
router.get("/impact-stats", optionalWantedAuth, getPlatformImpactStats);
router.get("/search", optionalWantedAuth, searchCases);
router.get("/nearby", optionalWantedAuth, getNearbyCases);
router.get("/high-priority", optionalWantedAuth, getHighPriorityCases);
router.get(
  "/pending-verification",
  authenticate,
  requireAdmin,
  getPendingVerificationCases,
);
router.get("/:id/export", authenticate, exportCase);
router.get("/:id", optionalWantedAuth, getCaseById);
router.put("/:id", authenticate, requireAdmin, updateCase);
router.patch("/:id/resolve", authenticate, requireAdmin, resolveCase);
router.patch("/:id/verify-resolution", authenticate, verifyCaseResolution);
router.patch("/:id/review", authenticate, requireAdmin, reviewPendingCase);
router.patch("/:id/notifications", authenticate, updateCaseNotifications);

// Sightings
router.post("/:id/sightings", sightingLimiter, authenticate, addSighting);
router.post("/:caseId/sms", authenticate, sendSMSUpdate);
router.post("/quick", sightingLimiter, authenticate, quickSight);

export default router;
