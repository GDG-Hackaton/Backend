import { GoogleGenAI } from "@google/genai";
import { logger } from "../../utils/logger.js";

const apiKey = process.env.GEMINI_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

const TRANSCRIPTION_PROMPT = `Transcribe this voice message faithfully.

Rules:
- Return only JSON.
- Preserve names, places, dates, phone numbers, and urgency words carefully.
- Detect whether the speaker is using English or Amharic.
- If the audio is unclear, still return the best partial transcript and mark low confidence.

JSON schema:
{
  "transcript": "string",
  "language": "en or am or unknown",
  "confidence": number,
  "summary": "short summary"
}`;

const parseTranscriptionResponse = (text) => {
  let cleaned = String(text || "").trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) {
    cleaned = fenced[1];
  }

  const objectMatch = cleaned.match(/\{[\s\S]*\}/);
  if (objectMatch) {
    cleaned = objectMatch[0];
  }

  try {
    const parsed = JSON.parse(cleaned);
    return {
      transcript: parsed.transcript || "",
      language: parsed.language || "unknown",
      confidence:
        typeof parsed.confidence === "number" ? parsed.confidence : 0.5,
      summary: parsed.summary || "",
    };
  } catch (error) {
    return {
      transcript: String(text || "").trim(),
      language: "unknown",
      confidence: 0.3,
      summary: "",
    };
  }
};

export async function transcribeAudioBuffer(
  buffer,
  mimeType = "audio/ogg",
  languageHint = "auto",
) {
  if (!ai) {
    throw new Error("Gemini API key is not configured");
  }

  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("Audio buffer is empty");
  }

  const contents = [
    {
      text: `${TRANSCRIPTION_PROMPT}\nLanguage hint: ${languageHint}.`,
    },
    {
      inlineData: {
        mimeType,
        data: buffer.toString("base64"),
      },
    },
  ];

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents,
    config: {
      temperature: 0.1,
      maxOutputTokens: 1024,
      responseMimeType: "application/json",
    },
  });

  const parsed = parseTranscriptionResponse(response.text);
  logger.info("Audio transcribed", {
    mimeType,
    transcriptLength: parsed.transcript.length,
    language: parsed.language,
    confidence: parsed.confidence,
  });

  return parsed;
}

export async function transcribeAudioUrl(
  url,
  mimeType = "audio/ogg",
  languageHint = "auto",
) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to download audio: ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  return transcribeAudioBuffer(Buffer.from(arrayBuffer), mimeType, languageHint);
}
