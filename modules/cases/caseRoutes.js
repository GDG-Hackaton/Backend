import { Router } from "express";
import multer from "multer";
import rateLimit from "express-rate-limit";
import { authenticate } from "../../middleware/auth.middleware.js";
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
  sendSMSUpdate,
  quickSight,
  getPendingVerificationCases,
  reviewPendingCase,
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
router.post("/", reportLimiter, createCase);
router.post("/report", reportLimiter, upload.any(), createCase);
router.get("/", getAllCases);
router.get("/stats", getCaseStats);
router.get("/search", searchCases);
router.get("/nearby", getNearbyCases);
router.get("/high-priority", getHighPriorityCases);
router.get(
  "/pending-verification",
  authenticate,
  requireAdmin,
  getPendingVerificationCases,
);
router.get("/:id", getCaseById);
router.put("/:id", authenticate, requireAdmin, updateCase);
router.patch("/:id/resolve", authenticate, requireAdmin, resolveCase);
router.patch("/:id/review", authenticate, requireAdmin, reviewPendingCase);

// Sightings
router.post("/:id/sightings", sightingLimiter, authenticate, addSighting);
router.post("/:caseId/sms", sendSMSUpdate);
router.post("/quick", sightingLimiter, authenticate, quickSight);

export default router;
