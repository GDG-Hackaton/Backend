import axios from "axios";
import "dotenv/config";
class OpenRouterService {
  constructor() {
    this.apiKey = process.env.OPENROUTER_API_KEY;
    this.baseURL = "https://openrouter.ai/api/v1";
    this.appName = process.env.OPENROUTER_APP_NAME || "ReuniteAI";
    this.siteUrl = process.env.OPENROUTER_SITE_URL || "http://localhost:5173";

    // Free models (no cost, unlimited for reasonable use)
    this.freeModels = [
      "google/gemini-2.5-flash-exp:free",
      "deepseek/deepseek-r1:free",
      "meta-llama/llama-4-maverick:free",
      "mistralai/mistral-small-3.1-24b:free",
      "qwen/qwen2.5-72b-instruct:free",
      "cohere/command-r:free",
    ];

    this.currentModelIndex = 0;
    this.modelStats = new Map();

    console.log(`✅ OpenRouter ready (${this.freeModels.length} free models)`);
  }

  /**
   * Generate completion with automatic model fallback
   */
  async generateContent(prompt, options = {}) {
    const {
      systemPrompt = "You are an AI assistant specialized in extracting missing person information. Return ONLY valid JSON.",
      temperature = 0.1,
      maxTokens = 1024,
      responseFormat = "json",
    } = options;

    // Try each model until one works
    for (let i = 0; i < this.freeModels.length; i++) {
      const model = this.freeModels[i];

      try {
        console.log(`  🤖 Trying ${model}...`);

        const startTime = Date.now();

        const response = await axios.post(
          `${this.baseURL}/chat/completions`,
          {
            model: model,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: prompt },
            ],
            temperature: temperature,
            max_tokens: maxTokens,
            response_format:
              responseFormat === "json" ? { type: "json_object" } : undefined,
          },
          {
            headers: {
              Authorization: `Bearer ${this.apiKey}`,
              "HTTP-Referer": this.siteUrl,
              "X-Title": this.appName,
              "Content-Type": "application/json",
            },
            timeout: 30000,
          },
        );

        const duration = Date.now() - startTime;

        // Track stats
        this.recordSuccess(model, duration);

        console.log(`  ✅ ${model} succeeded in ${duration}ms`);

        return {
          success: true,
          model: model,
          content: response.data.choices[0].message.content,
          usage: response.data.usage,
          duration: duration,
        };
      } catch (error) {
        const errorMsg = error.response?.data?.error?.message || error.message;
        console.warn(`  ⚠️ ${model} failed:`, errorMsg);
        this.recordFailure(model, errorMsg);

        // Rate limit hit - wait before trying next
        if (error.response?.status === 429) {
          await this.sleep(2000);
        }

        // Continue to next model
        continue;
      }
    }

    // All models failed
    throw new Error(`All ${this.freeModels.length} free models failed`);
  }

  /**
   * Extract missing person information using OpenRouter
   */
  async extractMissingPersonInfo(text, imageBase64 = null) {
    const extractionPrompt = `Extract missing person information from the following text. Return ONLY valid JSON with this exact structure:
{
  "name": "string or null",
  "age": number or null,
  "gender": "male/female/unknown",
  "clothing": ["item1", "item2"],
  "lastSeenLocation": "string or null",
  "lastSeenTime": "ISO string or null",
  "description": "string",
  "distinguishingFeatures": ["feature1"],
  "urgencyIndicators": ["child", "elderly", "medical", "urgent"]
}

Text to analyze: ${text}

${imageBase64 ? "Note: An image was provided. Describe any visible clothing or features." : ""}`;

    const systemPrompt = `You are an AI assistant specialized in extracting structured information from missing person reports. Always return valid JSON. If information is not present, use null for strings/numbers and empty arrays for lists.`;

    const result = await this.generateContent(extractionPrompt, {
      systemPrompt,
      temperature: 0.1,
      maxTokens: 1024,
      responseFormat: "json",
    });

    try {
      const parsed = JSON.parse(result.content);

      return {
        ...parsed,
        extractionMetadata: {
          service: "openrouter",
          model: result.model,
          confidence: this.calculateConfidence(parsed),
          duration: result.duration,
        },
      };
    } catch (error) {
      console.error("Failed to parse OpenRouter response:", error);
      return this.getFallbackExtraction(text);
    }
  }

  /**
   * Generate case summary
   */
  async generateSummary(caseData) {
    const prompt = `Create a 2-sentence summary for search volunteers about this missing person case:
        Name: ${caseData.person?.name || "Unknown"}
        Age: ${caseData.person?.age || "Unknown"}
        Last seen: ${caseData.lastSeen?.address || "Unknown location"}
        Clothing: ${caseData.person?.clothing?.join(", ") || "Unknown"}
        Time missing: ${this.calculateTimeMissing(caseData.lastSeen?.timestamp)}

        Make it clear and actionable.`;

    const result = await this.generateContent(prompt, {
      systemPrompt:
        "You are a helpful assistant creating concise summaries for emergency search volunteers.",
      temperature: 0.3,
      maxTokens: 200,
      responseFormat: "text",
    });

    return result.content.trim();
  }

  /**
   * Calculate confidence based on data completeness
   */
  calculateConfidence(data) {
    let score = 50;

    if (data.name) score += 15;
    if (data.age) score += 10;
    if (data.gender !== "unknown") score += 5;
    if (data.clothing?.length > 0) score += 15;
    if (data.lastSeenLocation) score += 20;
    if (data.description?.length > 20) score += 10;

    return Math.min(score, 100);
  }

  /**
   * Fallback extraction when all else fails
   */
  getFallbackExtraction(text) {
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
      extractionMetadata: {
        service: "fallback",
        model: "basic-parser",
        confidence: 30,
      },
    };
  }

  calculateTimeMissing(timestamp) {
    if (!timestamp) return "Unknown";
    const hours =
      (Date.now() - new Date(timestamp).getTime()) / (1000 * 60 * 60);
    return hours < 24
      ? `${Math.round(hours)} hours`
      : `${Math.round(hours / 24)} days`;
  }

  recordSuccess(model, duration) {
    const stats = this.modelStats.get(model) || {
      success: 0,
      failure: 0,
      totalTime: 0,
    };
    stats.success++;
    stats.totalTime += duration;
    this.modelStats.set(model, stats);
  }

  recordFailure(model, error) {
    const stats = this.modelStats.get(model) || {
      success: 0,
      failure: 0,
      totalTime: 0,
    };
    stats.failure++;
    stats.lastError = error;
    this.modelStats.set(model, stats);
  }

  getStats() {
    const stats = {};
    for (const [model, data] of this.modelStats) {
      stats[model] = {
        ...data,
        avgTime:
          data.success > 0 ? Math.round(data.totalTime / data.success) : 0,
        successRate:
          data.success + data.failure > 0
            ? Math.round((data.success / (data.success + data.failure)) * 100)
            : 0,
      };
    }
    return stats;
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export default new OpenRouterService();
