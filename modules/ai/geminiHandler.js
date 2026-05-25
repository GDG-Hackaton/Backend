import { GoogleGenAI } from "@google/genai";
import "dotenv/config";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const buildExtractionPrompt = (language = "auto") => `You are an AI assistant specialized in extracting missing person information from text and images.

IMPORTANT LANGUAGE RULES:
- The input language is: ${language}.
- Do NOT translate user-provided content.
- Keep place names, personal names, and the "description" field in the SAME language/script as the input whenever possible.
- If the input is Amharic (am), the "description" MUST be in Amharic (not English).

Extract the following information from the input. Return ONLY a valid JSON object with this exact structure:
{
  "name": "extracted name or null",
  "age": number or null,
  "gender": "male" or "female" or "unknown",
  "clothing": ["item1", "item2"],
  "lastSeenLocation": "location string or null",
  "lastSeenTime": "ISO timestamp or null",
  "description": "brief description",
  "distinguishingFeatures": ["feature1", "feature2"],
  "urgencyIndicators": ["child", "elderly", "medical", "urgent"]
}

IMPORTANT: Return ONLY the JSON object, no markdown, no explanations.`;

export async function extractWithGemini(
  text,
  imageBase64 = null,
  options = {},
) {
  try {
    console.log("📤 Sending to Gemini:", {
      textLength: text?.length,
      hasImage: !!imageBase64,
      language: options.language,
      mode: options.mode,
    });

    const systemPrompt =
      options.systemPrompt || buildExtractionPrompt(options.language || "auto");

    let contents;

    if (imageBase64) {
      const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, "");
      contents = [
        {
          text:
            systemPrompt +
            "\n\nAnalyze this text and image together:\n" +
            (text || "Analyze image only."),
        },
        { inlineData: { mimeType: "image/jpeg", data: base64Data } },
      ];
    } else {
      contents =
        systemPrompt + "\n\nText to analyze:\n" + (text || "No text provided.");
    }

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: contents,
      config: {
        temperature: options.temperature || 0.1,
        topP: 0.95,
        maxOutputTokens: options.maxTokens || 1024,
        responseMimeType:
          options.mode === "json" ? "application/json" : "text/plain",
      },
    });

    const responseText = response.text;
    console.log("📥 Gemini raw response:", responseText.substring(0, 500));

    if (options.mode === "text") {
      return responseText;
    } else {
      // Default to json mode
      const parsed = parseAIResponse(responseText);
      console.log("✅ Parsed extraction:", parsed);
      return parsed;
    }
  } catch (error) {
    console.error("Gemini extraction error:", error);
    throw new Error(`Gemini API failed: ${error.message}`);
  }
}

function parseAIResponse(text) {
  try {
    // Clean the response
    let cleaned = text.trim();

    // Remove markdown code blocks if present
    const jsonMatch = cleaned.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
    if (jsonMatch) {
      cleaned = jsonMatch[1];
    } else {
      // Try to find JSON object directly
      const objectMatch = cleaned.match(/\{[\s\S]*\}/);
      if (objectMatch) {
        cleaned = objectMatch[0];
      }
    }

    console.log("🔧 Cleaned JSON string:", cleaned.substring(0, 300));

    const parsed = JSON.parse(cleaned);

    // Validate and provide defaults
    return {
      name: parsed.name || null,
      age: typeof parsed.age === "number" ? parsed.age : null,
      gender: ["male", "female"].includes(parsed.gender)
        ? parsed.gender
        : "unknown",
      clothing: Array.isArray(parsed.clothing) ? parsed.clothing : [],
      lastSeenLocation: parsed.lastSeenLocation || null,
      lastSeenTime: parsed.lastSeenTime || null,
      description: parsed.description || text?.substring(0, 500) || "",
      distinguishingFeatures: Array.isArray(parsed.distinguishingFeatures)
        ? parsed.distinguishingFeatures
        : [],
      urgencyIndicators: Array.isArray(parsed.urgencyIndicators)
        ? parsed.urgencyIndicators
        : [],
      possibleDestinations: Array.isArray(parsed.possibleDestinations)
        ? parsed.possibleDestinations
        : [],
    };
  } catch (error) {
    console.error("❌ Failed to parse AI response:", error);
    console.error("Raw text that failed parsing:", text);

    // Return default structure with whatever we can extract
    return {
      name: null,
      age: null,
      gender: "unknown",
      clothing: [],
      lastSeenLocation: null,
      lastSeenTime: null,
      description: text?.substring(0, 500) || "",
      distinguishingFeatures: [],
      urgencyIndicators: [],
      possibleDestinations: [],
    };
  }
}

export async function generateCaseSummary(caseData) {
  try {
    const prompt = `Create a 2-sentence summary for search volunteers:
    
Case Details:
- Name: ${caseData.person?.name || "Unknown"}
- Age: ${caseData.person?.age || "Unknown"}
- Last seen: ${caseData.lastSeen?.address || "Unknown location"}
- Clothing: ${caseData.person?.clothing?.join(", ") || "Unknown"}

Make it clear and actionable.`;
    const model = ai.getGenerativeModel({ model: "gemini-1.5-flash" });
    const result = await model.generateContent(prompt);
    const response = await result.response;

    return response.text().trim();
  } catch (error) {
    console.error("Summary generation error:", error);
    return `${caseData.person?.name || "Person"} missing near ${caseData.lastSeen?.address || "unknown area"}.`;
  }
}
