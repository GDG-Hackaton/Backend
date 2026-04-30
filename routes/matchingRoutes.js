import { Router } from "express";
import mongoose from "mongoose";
import { authenticate } from "../middleware/auth.middleware.js";
import Case from "../modules/cases/Case.js";
import { requireAdmin, requireCoordinator } from "../middleware/rbacMiddleware.js";

const router = Router();

async function loadMatchingEngine() {
  const module = await import("../modules/matching/matchingEngine.js");
  return module.default;
}

router.post("/find", authenticate, requireAdmin, async (req, res) => {
  try {
    const { caseId } = req.body;
    if (!caseId) {
      return res
        .status(400)
        .json({ success: false, error: "caseId is required" });
    }

    //const caseData = await Case.findOne({ $or: [{ caseId }, { _id: caseId }] });
    //+++
    const query = mongoose.Types.ObjectId.isValid(caseId)
  ? { $or: [{ caseId }, { _id: caseId }] }
  : { caseId };

const caseData = await Case.findOne(query);
    if (!caseData) {
      return res.status(404).json({ success: false, error: "Case not found" });
    }

    const matchingEngine = await loadMatchingEngine();
    const matches = await matchingEngine.findMatches(caseData);
    res.json({ success: true, data: matches });
  } catch (error) {
    console.error("Matching find route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/merge", authenticate, requireCoordinator, async (req, res) => {
  try {
    const { primaryCaseId, duplicateCaseId } = req.body;
    const adminUserId = req.user?._id;

    if (!primaryCaseId || !duplicateCaseId) {
      return res.status(400).json({
        success: false,
        error: "primaryCaseId and duplicateCaseId are required",
      });
    }

    const matchingEngine = await loadMatchingEngine();
    const result = await matchingEngine.mergeCases(
      primaryCaseId,
      duplicateCaseId,
      adminUserId,
    );
    res.json({ success: true, data: result });
  } catch (error) {
    console.error("Case merge error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
