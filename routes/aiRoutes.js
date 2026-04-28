import { Router } from "express";
import rateLimit from "express-rate-limit";
import { aiService } from "../services/aiService.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { requireAdmin } from "../middleware/rbacMiddleware.js";
import { intelligentExtraction } from "../modules/ai/extractionLogic.js";
import { generateCaseSummary } from "../modules/ai/geminiHandler.js";
import { processAssistantMessage } from "../modules/ai/assistant.js";
import { transcribeAudioBuffer } from "../modules/ai/transcription.service.js";
import Case from "../modules/cases/Case.js";

const router = Router();
const aiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

function normalizeGender(gender) {
  if (!gender) return "unknown";
  const lower = String(gender).toLowerCase();
  if (lower.startsWith("m") || lower === "man" || lower === "male")
    return "male";
  if (lower.startsWith("w") || lower === "woman" || lower === "female")
    return "female";
  return "unknown";
}

function safeEmbeddingResult(result) {
  if (!result) return null;
  if (Array.isArray(result.embedding)) return result.embedding;
  if (result.data && Array.isArray(result.data.embedding))
    return result.data.embedding;
  return null;
}

function cosineSimilarity(a = [], b = []) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }

  if (magA === 0 || magB === 0) return 0;
  return dot / Math.sqrt(magA * magB);
}

async function searchCasesByEmbedding(
  embedding,
  topK = 5,
  excludeCaseId = null,
) {
  if (!Array.isArray(embedding) || embedding.length === 0) {
    throw new Error("Embedding must be a non-empty array");
  }

  const pipeline = [
    {
      $search: {
        index: process.env.MONGODB_VECTOR_INDEX || "caseEmbeddings",
        knnBeta: {
          vector: embedding,
          path: "person.embedding",
          k: topK + 1,
        },
      },
    },
    {
      $project: {
        caseId: 1,
        person: 1,
        status: 1,
        priority: 1,
        lastSeen: 1,
        score: { $meta: "searchScore" },
      },
    },
  ];

  if (excludeCaseId) {
    pipeline.push({ $match: { caseId: { $ne: excludeCaseId } } });
  }

  pipeline.push({ $limit: topK });

  try {
    const results = await Case.aggregate(pipeline);
    if (results && results.length) {
      return results.map((item) => ({
        ...item,
        similarityScore: item.score,
      }));
    }
  } catch (error) {
    console.warn(
      "Vector search failed or index not configured, falling back to brute force",
      error.message,
    );
  }

  const candidates = await Case.find({
    "person.embedding.0": { $exists: true },
    ...(excludeCaseId ? { caseId: { $ne: excludeCaseId } } : {}),
  }).lean();

  const scored = candidates
    .map((doc) => ({
      ...doc,
      similarityScore: cosineSimilarity(embedding, doc.person.embedding),
    }))
    .sort((a, b) => b.similarityScore - a.similarityScore)
    .slice(0, topK);

  return scored;
}

router.get("/health", (req, res) => {
  res.json({
    success: true,
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

router.get("/languages", (req, res) => {
  res.json({
    success: true,
    data: {
      supported: [
        { code: "en", name: "English", nativeName: "English" },
        { code: "am", name: "Amharic", nativeName: "አማርኛ" },
        { code: "om", name: "Oromo", nativeName: "Afaan Oromoo" },
      ],
      default: "en",
    },
  });
});

router.post("/assistant", aiRateLimiter, async (req, res) => {
  try {
    const { message, language = "en", context = {}, imageData } = req.body;
    const result = await processAssistantMessage(message, language, {
      ...context,
      imageBase64: imageData,
    });
    res.json({ success: true, data: result });
  } catch (error) {
    console.error("AI assistant route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/extract", aiRateLimiter, async (req, res) => {
  try {
    const { text, imageData, language = "auto" } = req.body;
    const data = await intelligentExtraction(text, imageData, language);
    res.json({ success: true, data });
  } catch (error) {
    console.error("AI extract route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/transcribe", aiRateLimiter, async (req, res) => {
  try {
    const { audioData, mimeType = "audio/ogg", language = "auto" } = req.body;
    if (!audioData) {
      return res
        .status(400)
        .json({ success: false, error: "audioData is required" });
    }

    const base64Data = String(audioData).replace(/^data:audio\/[^;]+;base64,/, "");
    const result = await transcribeAudioBuffer(
      Buffer.from(base64Data, "base64"),
      mimeType,
      language,
    );
    res.json({ success: true, data: result });
  } catch (error) {
    console.error("AI transcribe route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/summarize", aiRateLimiter, async (req, res) => {
  try {
    const { caseData } = req.body;
    if (!caseData) {
      return res
        .status(400)
        .json({ success: false, error: "caseData is required" });
    }
    const summary = await generateCaseSummary(caseData);
    res.json({ success: true, data: summary });
  } catch (error) {
    console.error("AI summarize route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/analyze", async (req, res) => {
  try {
    const { imageUrl, imageData } = req.body;
    const result = await aiService.analyzeFace({
      imageUrl,
      imageDataBase64: imageData,
    });
    res.json({ success: true, data: result });
  } catch (error) {
    console.error("AI analyze route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/verify", authenticate, requireAdmin, async (req, res) => {
  try {
    const { imageUrl1, imageUrl2, imageData1, imageData2 } = req.body;
    const result = await aiService.verifyFaces(
      { imageUrl: imageUrl1, imageDataBase64: imageData1 },
      { imageUrl: imageUrl2, imageDataBase64: imageData2 },
    );
    res.json({ success: true, data: result });
  } catch (error) {
    console.error("AI verify route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/embed", async (req, res) => {
  try {
    const { imageUrl, imageData } = req.body;
    const result = await aiService.getEmbedding({
      imageUrl,
      imageDataBase64: imageData,
    });
    res.json({ success: true, data: result });
  } catch (error) {
    console.error("AI embed route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

router.post("/search", async (req, res) => {
  try {
    const { caseId, imageUrl, imageData, topK = 5 } = req.body;
    let embedding;
    let sourceCaseId = caseId || null;

    if (caseId) {
      const caseData = await Case.findOne({
        $or: [{ caseId }, { _id: caseId }],
      }).lean();
      if (!caseData || !Array.isArray(caseData.person?.embedding)) {
        return res
          .status(404)
          .json({ success: false, error: "Case embedding not found" });
      }
      embedding = caseData.person.embedding;
    } else {
      const result = await aiService.getEmbedding({
        imageUrl,
        imageDataBase64: imageData,
      });
      embedding = safeEmbeddingResult(result);
      if (!embedding) {
        return res
          .status(500)
          .json({ success: false, error: "Embedding extraction failed" });
      }
    }

    const matches = await searchCasesByEmbedding(
      embedding,
      Number(topK),
      sourceCaseId,
    );
    res.json({ success: true, data: matches });
  } catch (error) {
    console.error("AI search route error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
