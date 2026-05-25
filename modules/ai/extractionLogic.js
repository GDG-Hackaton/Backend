import { extractWithGemini, generateCaseSummary } from "./geminiHandler.js";
import {
  extractWithOpenRouter,
  extractWithOpenAICompatible,
} from "./openRouterFallback.js";

export async function intelligentExtraction(
  text,
  imageBase64 = null,
  language = "auto",
) {
  let extractedData = null;
  let usedService = null;
  const errors = [];

  // Edge case: No input
  if (!text && !imageBase64) {
    throw new Error("No input provided for extraction");
  }

  // If image provided but no text, do OCR first (bounded to avoid overload)
  if (imageBase64 && !text) {
    try {
      // Avoid very large OCR runs during spikes
      if (typeof imageBase64 === "string" && imageBase64.length > 7_000_000) {
        throw new Error("Image too large for OCR");
      }
      const { extractTextFromImage } = await import("./ocrService.js");
      const ocrResult = await extractTextFromImage(imageBase64, language);
      text = ocrResult.text;

      if (ocrResult.confidence < 50) {
        console.warn("Low OCR confidence, will rely more on visual AI");
      }
    } catch (error) {
      console.warn("OCR failed, using image-only AI analysis:", error.message);
      errors.push({ service: "ocr", error: error.message });
    }
  }

  const withTimeout = (promise, ms, label) =>
    Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms),
      ),
    ]);

  // Try Gemini first (primary)
  try {
    console.log("Attempting extraction with Gemini 3 Flash...");
    extractedData = await withTimeout(extractWithGemini(text, imageBase64, {
      language,
      mode: "json",
    }), 12000, "Gemini extraction");
    usedService = "gemini-3-flash-preview";
  } catch (geminiError) {
    console.warn("Gemini extraction failed:", geminiError.message);
    errors.push({ service: "gemini", error: geminiError.message });

    // Check if it's a quota/rate limit error - skip other API calls
    if (
      geminiError.status === 429 ||
      geminiError.message?.includes("quota") ||
      geminiError.message?.includes("rate limit")
    ) {
      console.log("API quota exceeded, using basic extraction");
      extractedData = basicExtraction(text);
      usedService = "basic-parser-quota";
    } else {
      // Fallback 1: OpenRouter with Claude/GPT
      try {
        console.log("Falling back to OpenRouter...");
        extractedData = await withTimeout(extractWithOpenRouter(text, imageBase64, {
          language,
          mode: "json",
        }), 12000, "OpenRouter extraction");
        usedService = "openrouter-claude";
      } catch (openRouterError) {
        console.warn("OpenRouter fallback failed:", openRouterError.message);
        errors.push({ service: "openrouter", error: openRouterError.message });

        // Check if it's a credit/payment error
        if (
          openRouterError.message?.includes("credits") ||
          openRouterError.message?.includes("402")
        ) {
          console.log("OpenRouter credits exhausted, using basic extraction");
          extractedData = basicExtraction(text);
          usedService = "basic-parser-credits";
        } else {
          // Fallback 2: OpenAI compatible endpoint
          try {
            console.log("Trying OpenAI compatible fallback...");
            extractedData = await extractWithOpenAICompatible(text);
            usedService = "openrouter-mistral";
          } catch (mistralError) {
            console.warn("Mistral fallback failed:", mistralError.message);
            errors.push({ service: "mistral", error: mistralError.message });

            // Fallback 3: Basic extraction
            console.log("All AI services failed, using basic extraction");
            extractedData = basicExtraction(text);
            usedService = "basic-parser";
          }
        }
      }
    }
  }

  // Ensure we have valid data structure
  extractedData = validateAndNormalize(extractedData, text);
  const quality = evaluateExtractionQuality(extractedData, {
    sourceText: text,
    language,
  });

  // Calculate priority
  const priorityScore = calculatePriority(extractedData);
  const confidenceScore = calculateConfidence(extractedData, {
    sourceText: text,
    hadImage: !!imageBase64,
    hadErrors: errors.length > 0,
    service: usedService,
  });

  // Add metadata
  extractedData.extractionMetadata = {
    service: usedService,
    timestamp: new Date().toISOString(),
    confidenceScore,
    confidenceLevel:
      confidenceScore >= 80 ? "HIGH" : confidenceScore >= 55 ? "MEDIUM" : "LOW",
    priorityScore,
    priorityLevel:
      priorityScore >= 80 ? "HIGH" : priorityScore >= 50 ? "MEDIUM" : "LOW",
    hasImage: !!imageBase64,
    textLength: text?.length || 0,
    languageHints: quality.languageHints,
    qualityScore: quality.score,
    qualityIssues: quality.issues,
    errors: errors.length > 0 ? errors : undefined,
  };

  return extractedData;
}

function detectLanguageHints(text = "") {
  const sample = String(text || "");
  const hints = [];
  if (/[\u1200-\u137F]/u.test(sample)) hints.push("amharic-script");
  if (/\b(maqaa|umrii|bakka|dhiira|dubartii|daaima)\b/iu.test(sample)) {
    hints.push("oromo-latin");
  }
  if (/[a-z]{3,}/i.test(sample)) hints.push("latin-script");
  return hints;
}

function evaluateExtractionQuality(data, context = {}) {
  let score = 0;
  const issues = [];
  if (data.name) score += 25;
  else issues.push("missing_name");
  if (data.lastSeenLocation) score += 25;
  else issues.push("missing_location");
  if (typeof data.age === "number") score += 15;
  if (data.description && data.description.length > 40) score += 15;
  else issues.push("short_description");
  if (Array.isArray(data.clothing) && data.clothing.length > 0) score += 10;
  if (Array.isArray(data.urgencyIndicators) && data.urgencyIndicators.length > 0) {
    score += 10;
  }
  const languageHints = detectLanguageHints(context.sourceText || "");
  if (languageHints.length === 0) issues.push("unknown_language_pattern");
  return { score: Math.min(score, 100), issues, languageHints };
}

function basicExtraction(text) {
  if (!text) {
    return {
      name: null,
      age: null,
      gender: "unknown",
      clothing: [],
      lastSeenLocation: null,
      description: "",
      urgencyIndicators: [],
    };
  }

  const data = {
    name: extractName(text),
    age: extractAge(text),
    gender: extractGender(text),
    clothing: extractClothing(text),
    lastSeenLocation: extractLocation(text),
    description: text.substring(0, 500),
    distinguishingFeatures: [],
    urgencyIndicators: extractUrgency(text),
  };

  return data;
}

function includesAny(text, keywords = []) {
  return keywords.some((keyword) => text.includes(keyword));
}

function validateAndNormalize(data, originalText) {
  // Ensure all expected fields exist
  const normalized = {
    name: data.name || null,
    age: typeof data.age === "number" ? data.age : null,
    gender: ["male", "female"].includes(data.gender) ? data.gender : "unknown",
    clothing: Array.isArray(data.clothing) ? data.clothing : [],
    lastSeenLocation: data.lastSeenLocation || null,
    lastSeenTime: data.lastSeenTime || null,
    description: data.description || originalText?.substring(0, 500) || "",
    distinguishingFeatures: Array.isArray(data.distinguishingFeatures)
      ? data.distinguishingFeatures
      : [],
    urgencyIndicators: Array.isArray(data.urgencyIndicators)
      ? data.urgencyIndicators
      : [],
    possibleDestinations: Array.isArray(data.possibleDestinations)
      ? data.possibleDestinations
      : [],
  };

  return normalized;
}

function extractName(text) {
  const namePatterns = [
    /name(?: is|:)?\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/i,
    /called\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/i,
    /([A-Z][a-z]+)\s+(?:is|was)\s+missing/i,
    /(?:ስሙ|ስም)\s*[:፡]?\s*([\p{L}]+(?:\s+[\p{L}]+){0,3})/u,
    /(?:maqaan|maqaa)\s*[:\-]?\s*([\p{L}]+(?:\s+[\p{L}]+){0,3})/iu,
  ];

  for (const pattern of namePatterns) {
    const match = text.match(pattern);
    if (match) return match[1];
  }

  return null;
}

function extractAge(text) {
  const agePatterns = [
    /(\d+)[\s-]*(?:year|yr|years)(?:\s*old)?/i,
    /age(?:d)?\s*(\d+)/i,
    /(\d+)[\s-]*y(?:ea)?r/i,
    /(\d+)\s*ዓመት/u,
    /umrii?\s*(\d+)/iu,
  ];

  for (const pattern of agePatterns) {
    const match = text.match(pattern);
    if (match) {
      const age = parseInt(match[1]);
      if (age > 0 && age < 120) return age;
    }
  }

  return null;
}

function extractGender(text) {
  const lower = text.toLowerCase();

  if (/\b(?:boy|male|man|son|brother)\b/.test(lower)) return "male";
  if (/\b(?:girl|female|woman|daughter|sister)\b/.test(lower)) return "female";
  if (includesAny(lower, ["ወንድ", "ወንድ ልጅ", "obboleessa", "dhiira"])) return "male";
  if (includesAny(lower, ["ሴት", "ሴት ልጅ", "obboleettii", "dubartii"])) return "female";

  return "unknown";
}

function extractClothing(text) {
  const clothing = [];
  const clothingKeywords = [
    "shirt",
    "pants",
    "dress",
    "jacket",
    "hoodie",
    "sweater",
    "jeans",
    "skirt",
    "shoes",
    "hat",
    "cap",
    "scarf",
    "shirtii",
    "surree",
    "ሸሚዝ",
    "ሱሪ",
    "ጃኬት",
    "ቀሚስ",
    "ጫማ",
  ];

  const lower = text.toLowerCase();

  for (const item of clothingKeywords) {
    const regex = new RegExp(
      `(?:wearing|in|with)\\s+(?:a|an|the)?\\s*([^,.]+?\\s+${item})`,
      "i",
    );
    const match = lower.match(regex);
    if (match) {
      clothing.push(match[1].trim());
    }
  }

  return clothing;
}

function extractLocation(text) {
  const locationPatterns = [
    /(?:last seen|seen|found)\s+(?:at|near|in|by)\s+([^,.]+)/i,
    /location(?:\s*:|\s+is)?\s+([^,.]+)/i,
    /(?:at|near|in)\s+([^,.]+(?:street|road|ave|avenue|market|church|school|station))/i,
    /(?:መጨረሻ የታየው|የታየው|በመጨረሻ የታየው)\s*(?:በ|አቅራቢያ)?\s*([^,.፣]+)/u,
    /(?:bakka|iddoo)\s*(?:itti)?\s*(?:argame|dhumaa)?\s*[:\-]?\s*([^,.]+)/iu,
  ];

  for (const pattern of locationPatterns) {
    const match = text.match(pattern);
    if (match) return match[1].trim();
  }

  return null;
}

function extractUrgency(text) {
  const indicators = [];
  const lower = text.toLowerCase();

  const urgencyKeywords = {
    child: "child",
    children: "child",
    kid: "child",
    elderly: "elderly",
    old: "elderly",
    medical: "medical",
    sick: "medical",
    illness: "medical",
    medication: "medical",
    urgent: "urgent",
    emergency: "urgent",
    critical: "urgent",
    ህፃን: "child",
    ልጅ: "child",
    አረጋዊ: "elderly",
    ድንገተኛ: "urgent",
    ታሟል: "medical",
    daaima: "child",
    maanguddoo: "elderly",
    dhibee: "medical",
    ariifachiisaa: "urgent",
  };

  for (const [keyword, category] of Object.entries(urgencyKeywords)) {
    if (lower.includes(keyword) && !indicators.includes(category)) {
      indicators.push(category);
    }
  }

  return indicators;
}

function calculatePriority(data) {
  let score = 50;

  // Age factors
  if (data.age) {
    if (data.age < 12) score += 30;
    else if (data.age > 65) score += 25;
    else if (data.age < 18) score += 15;
  }

  // Urgency indicators
  if (data.urgencyIndicators?.includes("medical")) score += 40;
  if (data.urgencyIndicators?.includes("child")) score += 30;
  if (data.urgencyIndicators?.includes("elderly")) score += 25;
  if (data.urgencyIndicators?.includes("urgent")) score += 20;

  // Time sensitivity (if timestamp available)
  if (data.lastSeenTime) {
    try {
      const hoursMissing =
        (Date.now() - new Date(data.lastSeenTime)) / (1000 * 60 * 60);
      if (hoursMissing < 1) score += 20;
      else if (hoursMissing < 3) score += 15;
      else if (hoursMissing > 24) score += 10;
    } catch (e) {
      // Invalid date, ignore
    }
  }

  return Math.min(score, 100);
}

function calculateConfidence(data, context = {}) {
  let score = 35;

  if (data.name) score += 15;
  if (typeof data.age === "number") score += 10;
  if (data.gender && data.gender !== "unknown") score += 5;
  if (data.lastSeenLocation) score += 15;
  if (data.lastSeenTime) score += 5;
  if (data.clothing?.length) score += 8;
  if (data.distinguishingFeatures?.length) score += 5;
  if (data.urgencyIndicators?.length) score += 5;
  if (context.hadImage) score += 5;

  if ((context.sourceText || "").length > 120) score += 5;
  if (context.hadErrors) score -= 12;
  if (context.service === "basic-parser") score -= 10;

  return Math.max(5, Math.min(98, score));
}

export { generateCaseSummary };
