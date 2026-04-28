import { Router } from "express";
import multer from "multer";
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

// CRUD operations
router.post("/", createCase);
router.post("/report", upload.any(), createCase);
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
router.post("/:id/sightings", authenticate, addSighting);
router.post("/:caseId/sms", sendSMSUpdate);
router.post("/quick", authenticate, quickSight);

export default router;
