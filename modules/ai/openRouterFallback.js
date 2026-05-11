import { OpenRouter } from "@openrouter/sdk";
import "dotenv/config";
const openRouter = new OpenRouter({
  apiKey: process.env.OPENROUTER_API_KEY,
  defaultHeaders: {
    "HTTP-Referer": process.env.APP_URL || "http://localhost:5173",
    "X-OpenRouter-Title": "Reunite AI - Missing Person Search",
  },
});

// Fallback models in order of preference
const FALLBACK_MODELS = [
  "mistralai/mistral-small-3.1-24b",
  "google/gemma-4-31b-it:free",
  "meta-llama/llama-3.3-70b-instruct:free",
  "qwen/qwen3-coder:free",
];

/**
 * Extract with OpenRouter (fallback when Gemini fails)
 */
export async function extractWithOpenRouter(
  text,
  imageBase64 = null,
  options = {},
) {
  let lastError = null;

  for (const model of FALLBACK_MODELS) {
    try {
      console.log(`Trying OpenRouter model: ${model}`);

      const messages = [
        {
          role: "system",
          content:
            options.mode === "text"
              ? "You are a helpful AI assistant. Respond naturally in plain text."
              : "You are an AI assistant specialized in extracting structured information from missing person reports. Always return valid JSON. Do not translate user-provided content.",
        },
        {
          role: "user",
          content: buildExtractionPrompt(text, imageBase64, options.mode, options.language),
        },
      ];

      const requestConfig = {
        model: model,
        messages: messages,
        temperature: 0.1,
      };

      if (options.mode === "json") {
        requestConfig.response_format = { type: "json_object" };
      }

      const completion = await openRouter.chat.send(requestConfig);

      const content = completion.choices[0].message.content;

      if (options.mode === "text") {
        return content;
      } else {
        return parseOpenRouterResponse(content);
      }
    } catch (error) {
      console.warn(`OpenRouter model ${model} failed:`, error.message);
      lastError = error;
      continue; // Try next model
    }
  }

  throw new Error(
    `All OpenRouter models failed. Last error: ${lastError?.message}`,
  );
}

/**
 * Alternative: Use OpenRouter with OpenAI-compatible endpoint
 */
export async function extractWithOpenAICompatible(text) {
  try {
    const response = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          "HTTP-Referer": process.env.APP_URL || "http://localhost:5173",
          "X-OpenRouter-Title": "Reunite AI",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "mistralai/mistral-small-3.1-24b",
          messages: [
            {
              role: "system",
              content: "Extract missing person information as JSON.",
            },
            {
              role: "user",
              content: buildExtractionPrompt(text),
            },
          ],
          temperature: 0.1,
          response_format: { type: "json_object" },
        }),
      },
    );

    const data = await response.json();
    return parseOpenRouterResponse(data.choices[0].message.content);
  } catch (error) {
    console.error("OpenRouter OpenAI-compatible endpoint failed:", error);
    throw error;
  }
}

function buildLanguageRule(language = "auto") {
  const lang = String(language || "auto").toLowerCase();
  if (lang === "am" || lang.startsWith("am")) {
    return "The input is Amharic. Do NOT translate. Keep description and place names in Amharic.";
  }
  if (lang === "om" || lang.startsWith("om")) {
    return "The input is Oromo. Do NOT translate. Keep description and place names in Oromo.";
  }
  return "Do NOT translate user-provided content. Keep description and place names in the original language whenever possible.";
}

function buildExtractionPrompt(text, imageBase64 = null, mode = "json", language = "auto") {
  if (mode === "text") {
    return `Please respond naturally to this message: ${text || "No message provided"}`;
  }

  const prompt = `Extract missing person information from this report. Return ONLY valid JSON.

LANGUAGE RULE: ${buildLanguageRule(language)}

{
  "name": "string or null",
  "age": number or null,
  "gender": "male/female/unknown",
  "clothing": ["item1", "item2"],
  "lastSeenLocation": "string or null",
  "lastSeenTime": "ISO string or null",
  "description": "string",
  "distinguishingFeatures": ["feature1"],
  "possibleDestinations": ["place1"],
  "urgencyIndicators": ["child", "elderly", "medical"]
}

Report text: ${text || "No text provided"}`;

  if (imageBase64) {
    return (
      prompt +
      "\n\nNote: An image was also provided but text extraction only is being used for fallback."
    );
  }

  return prompt;
}

function parseOpenRouterResponse(content) {
  try {
    return JSON.parse(content);
  } catch (error) {
    console.error("Failed to parse OpenRouter response:", content);
    return {
      name: null,
      age: null,
      gender: "unknown",
      clothing: [],
      lastSeenLocation: null,
      lastSeenTime: null,
      description: content.substring(0, 500),
      distinguishingFeatures: [],
      possibleDestinations: [],
      urgencyIndicators: [],
    };
  }
}
