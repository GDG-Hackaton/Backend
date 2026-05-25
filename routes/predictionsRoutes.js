import { Router } from "express";
import { predictionService } from "../services/predictionService.js";

const router = Router();

router.post("/case-outcome", async (req, res) => {
  try {
    const { caseData } = req.body;
    if (!caseData) {
      return res
        .status(400)
        .json({ success: false, error: "caseData is required" });
    }

    const prediction = predictionService.predictCaseOutcome(caseData);
    res.json({ success: true, data: prediction });
  } catch (error) {
    console.error("Prediction route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
