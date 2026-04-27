import Tesseract from "tesseract.js";
import sharp from "sharp";
import { imageProcessingService } from "../../services/imageProcessingService.js";
import { logger } from "../../utils/logger.js";

/**
 * Extract text from image using Tesseract OCR
 */
export async function extractTextFromImage(imageBase64, language = "auto") {
  try {
    // Remove data URL prefix
    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
    const inputBuffer = Buffer.from(base64Data, "base64");
    const { buffer } = await imageProcessingService.preprocessForOCR(inputBuffer);
    const tessLanguage = getTesseractLanguage(language);

    const { data } = await Tesseract.recognize(buffer, tessLanguage, {
      logger: () => undefined,
    });

    logger.info("OCR extraction complete", {
      language: tessLanguage,
      confidence: data.confidence,
      textLength: data.text?.length || 0,
    });

    return {
      text: data.text,
      confidence: data.confidence,
      words: data.words,
      language: tessLanguage,
    };
  } catch (error) {
    logger.error("OCR extraction error", { message: error.message });
    throw new Error(`OCR failed: ${error.message}`);
  }
}

function getTesseractLanguage(language) {
  const mapping = {
    auto: "eng+amh+orm+tir+som",
    eng: "eng",
    amh: "amh",
    tir: "tir",
    orm: "orm",
    som: "som",
  };

  return mapping[language] || mapping.auto;
}

/**
 * Extract structured information from image using OCR + AI
 */
export async function extractFromScreenshot(imageBase64) {
  try {
    // First, extract raw text with OCR
    const ocrResult = await extractTextFromImage(imageBase64);

    // If OCR confidence is low, return basic info
    if (ocrResult.confidence < 60) {
      return {
        extractedText: ocrResult.text,
        confidence: ocrResult.confidence,
        warning: "Low OCR confidence. Please verify extracted information.",
      };
    }

    return {
      extractedText: ocrResult.text,
      confidence: ocrResult.confidence,
      wordCount: ocrResult.words.length,
    };
  } catch (error) {
    console.error("Screenshot extraction error:", error);
    throw error;
  }
}
