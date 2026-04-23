import { Router } from "express";
// Add this to your imports
import { intelligentExtraction } from "./extractionLogic.js";
import { generateCaseSummary } from "./geminiHandler.js";
import { openRouter } from "./openRouterFallback.js";

const router = Router();
// Updated AI endpoint
router.post("/extract", async (req, res) => {
  try {
    const { text, imageBase64, voiceText } = req.body;

    // Use voice text if provided
    const contentToProcess = voiceText || text;

    if (!contentToProcess && !imageBase64) {
      return res.status(400).json({
        error: "Please provide text, voice, or image input",
      });
    }

    console.log("Starting AI extraction pipeline...");
    const extractedData = await intelligentExtraction(
      contentToProcess,
      imageBase64,
    );

    // Calculate priority score based on extraction
    const priorityScore = calculatePriorityScore(extractedData);
    extractedData.priorityScore = priorityScore;
    extractedData.priorityLevel = getPriorityLevel(priorityScore);

    res.json(extractedData);
  } catch (error) {
    console.error("AI extraction failed:", error);
    res.status(500).json({
      error: "AI processing failed",
      message: error.message,
      fallback: true,
    });
  }
});

router.post("/summarize", async (req, res) => {
  try {
    const { caseData } = req.body;
    const summary = await generateCaseSummary(caseData);
    res.json({ success: true, summary });
  } catch (error) {
    res.status(500).json({
      error: "Summary generation failed",
      message: error.message,
    });
  }
});

// Helper functions
function calculatePriorityScore(data) {
  let score = 50; // Base score

  // Age factors
  if (data.age) {
    if (data.age < 12) score += 30;
    else if (data.age > 65) score += 25;
  }

  // Urgency indicators
  if (data.urgencyIndicators?.includes("medical")) score += 40;
  if (data.urgencyIndicators?.includes("child")) score += 30;

  // Time sensitivity
  if (data.lastSeenTime) {
    const hoursMissing =
      (Date.now() - new Date(data.lastSeenTime)) / (1000 * 60 * 60);
    if (hoursMissing < 1) score += 20;
    else if (hoursMissing > 24) score += 10;
  }

  return Math.min(score, 100);
}

function getPriorityLevel(score) {
  if (score >= 80) return "HIGH";
  if (score >= 50) return "MEDIUM";
  return "LOW";
}

router.get("/stats", (req, res) => {
  res.json({
    success: true,
    data: {
      openrouter: OpenRouterService.getStats(),
    },
  });
});
