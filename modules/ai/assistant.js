import { extractWithGemini } from "./geminiHandler.js";
import { extractWithOpenRouter } from "./openRouterFallback.js";
import TelegramIntegration from "../integrations/telegramBot.js";
import SMSGatewayService from "../../services/smsGateway.js";

export const supportedLanguages = ["en", "am", "orm"];

function validateCaseFields(message, existingData = {}) {
  const requiredFields = [
    "name",
    "age",
    "clothing",
    "lastSeenLocation",
    "lastSeenTime",
    "description",
  ];
  const missingFields = [];

  // Check message content for field mentions
  const messageLower = message.toLowerCase();

  if (
    !existingData.name &&
    !messageLower.includes("name") &&
    !messageLower.match(/\b(name|named|called)\s+\w+/)
  ) {
    missingFields.push("name");
  }

  if (
    !existingData.age &&
    !messageLower.includes("age") &&
    !messageLower.includes("year") &&
    !messageLower.match(/\b\d+\s*(year|old)/)
  ) {
    missingFields.push("age");
  }

  if (
    !existingData.clothing &&
    !messageLower.includes("cloth") &&
    !messageLower.includes("wear") &&
    !messageLower.includes("shirt") &&
    !messageLower.includes("pants")
  ) {
    missingFields.push("clothing");
  }

  if (
    !existingData.lastSeenLocation &&
    !messageLower.includes("location") &&
    !messageLower.includes("place") &&
    !messageLower.includes("area") &&
    !messageLower.includes("street")
  ) {
    missingFields.push("lastSeenLocation");
  }

  if (
    !existingData.lastSeenTime &&
    !messageLower.includes("time") &&
    !messageLower.includes("when") &&
    !messageLower.includes("yesterday") &&
    !messageLower.includes("today")
  ) {
    missingFields.push("lastSeenTime");
  }

  if (!existingData.description && message.length < 20) {
    missingFields.push("description");
  }

  return {
    isComplete: missingFields.length === 0,
    missingFields,
    providedFields: requiredFields.filter((f) => !missingFields.includes(f)),
  };
}

function generateFollowUpQuestion(missingFields, language) {
  const questions = {
    en: {
      name: "What's the person's name?",
      age: "How old is the person?",
      clothing: "What was the person wearing?",
      lastSeenLocation: "Where was the person last seen?",
      lastSeenTime: "When was the person last seen?",
      description: "Can you provide more details about the person?",
    },
    am: {
      name: "ስሙ ማን ነበር?",
      age: "ዕድሜ ስንት ነበር?",
      clothing: "ምን ለብሰዋል?",
      lastSeenLocation: "ቦታ የተያዘበት የት ነበር?",
      lastSeenTime: "መቼ ነበር የተያዘበት?",
      description: "ስለ ሰው ተጨማሪ መረጃ ለመስጠት ይችላሉ?",
    },
    orm: {
      name: "Maqaan namicha eenyu?",
      age: "Umriin namicha meeqatu?",
      clothing: "Namichi maal uffate?",
      lastSeenLocation: "Iddoo namichi xumurame eessatti?",
      lastSeenTime: "Yeroo namichi xumurame yeroo eenyu?",
      description: "Waa'ee namicha odeeffannoo dabalataa kennuu dandeessa?",
    },
  };

  const langQuestions = questions[language] || questions.en;
  const firstMissing = missingFields[0];

  if (missingFields.length === 1) {
    return langQuestions[firstMissing];
  } else {
    const fieldNames = missingFields.map((f) => langQuestions[f]).join(", ");
    return language === "am"
      ? `እባክዎ እነዚህን መረጃዎች ያስተካክሉ: ${fieldNames}`
      : language === "orm"
        ? `Mee odeeffannoo kana guutaa: ${fieldNames}`
        : `Please provide these details: ${fieldNames}`;
  }
}

export async function processAssistantMessage(message, language, context) {
  try {
    const effectiveLanguage = supportedLanguages.includes(language)
      ? language
      : "en";

    // Check if this is case creation context
    const isCaseCreation =
      context?.mode === "case_creation" ||
      message.toLowerCase().includes("missing") ||
      message.toLowerCase().includes("lost") ||
      message.toLowerCase().includes("report");

    if (isCaseCreation) {
      // Validate required fields for case creation
      const validation = validateCaseFields(message, context?.caseData || {});

      if (!validation.isComplete) {
        // Ask for missing fields
        const followUpMessage = generateFollowUpQuestion(
          validation.missingFields,
          effectiveLanguage,
        );
        return {
          text: followUpMessage,
          language: effectiveLanguage,
          actions: [],
          validation: validation,
        };
      }
    }

    // Prepare context for AI
    const systemPrompt = createSystemPrompt(effectiveLanguage, context);

    // Use Gemini for assistant responses
    const aiResponse = await extractWithGemini(
      message,
      context.imageBase64 || null,
      {
        systemPrompt,
        temperature: 0.7,
        maxTokens: 4000,
        mode: "text",
      },
    );

    // Parse the AI response to extract structured data
    const parsedResponse = parseAssistantResponse(
      aiResponse,
      effectiveLanguage,
      context,
    );

    return {
      text: parsedResponse.text,
      language: effectiveLanguage,
      actions: parsedResponse.actions || [],
    };
  } catch (error) {
    console.error("Assistant processing error:", error);

    const fallbackText = {
      en: "An unexpected error occurred. Please try again.",
      am: "ያልተለመደ ችግር ተለመደ። እባክዎ እንደገና ይሞክሩ።",
      orm: "Dogoggora hin eegamne uumame. Mee irra deebi'ee yaali.",
    };

    return {
      text: fallbackText[language] || fallbackText.en,
      language: language,
      actions: [],
    };
  }
}

function createSystemPrompt(language, context) {
  const supportedText = {
    en: "Respond in English.",
    am: "Respond in Amharic (አማርኛ).",
    orm: "Respond in Oromo.",
  };

  const basePrompt = `You are an AI assistant for a missing persons coordination system in Ethiopia.

Your capabilities:
- Help coordinate search efforts
- Provide case updates and information
- Assist with volunteer coordination
- Generate reports and summaries
- Broadcast information to social media platforms (Telegram, WhatsApp, Facebook, SMS)
- Support English, Amharic and Afan Oromo

Current context:
${context?.caseData ? `- Active case: ${context.caseData.person?.name || "Unknown person"}` : "- No active case"}
${context?.userLocation ? `- User location: ${context.userLocation.latitude}, ${context.userLocation.longitude}` : ""}

When responding:
- Be helpful, professional, and compassionate
- Offer specific actions the user can take
- Suggest broadcasting options when appropriate
- Keep responses concise but informative
- If the user asks about broadcasting, provide action buttons for different platforms

If the user wants to broadcast information, suggest appropriate platforms and provide action buttons in your response.
${supportedText[language] || supportedText.en}`;

  return basePrompt;
}

function parseAssistantResponse(aiResponse, language, context) {
  // Extract text content
  const text =
    typeof aiResponse === "string" ? aiResponse : JSON.stringify(aiResponse);
  let actions = [];

  const broadcastKeywords = {
    en: ["broadcast", "share", "post", "send to", "notify"],
    am: ["ያውጡ", "ያካፍሉ", "ያስተላልፉ", "ያሳውቁ"],
    orm: ["Gabaasaa", "Ergaa", "Yaadachiisaa", "dabarsaa", "qoodaa"],
  };

  const keywords = broadcastKeywords[language] || broadcastKeywords.en;
  const safeText = typeof text === "string" ? text : JSON.stringify(text || "");

  const hasBroadcastIntent = keywords.some((keyword) =>
    safeText.toLowerCase().includes(keyword.toLowerCase()),
  );

  if (hasBroadcastIntent) {
    actions = [
      {
        platform: "telegram",
        label: getBroadcastLabel("telegram", language),
        message: generateBroadcastMessage(context, language),
      },
      {
        platform: "whatsapp",
        label: getBroadcastLabel("whatsapp", language),
        message: generateBroadcastMessage(context, language),
      },
      {
        platform: "facebook",
        label: getBroadcastLabel("facebook", language),
        message: generateBroadcastMessage(context, language),
      },
      {
        platform: "sms",
        label: getBroadcastLabel("sms", language),
        message: generateBroadcastMessage(context, language),
      },
    ];
  }

  return { text, actions };
}

function generateBroadcastMessage(context, language) {
  if (!context?.caseData) {
    return language === "am"
      ? "አዲስ መረጃ አለ። እባክዎ ያንብቡ።"
      : "New information available. Please check.";
  }

  const caseData = context.caseData;
  const person = caseData.person || {};

  if (language === "am") {
    return `ጠፍቷል ሰው: ${person.name || "ስም አልተሰማም"}
እድሜ: ${person.age || "አልተሰማም"}
ቦታ: ${caseData.lastSeen?.address || "አልተሰማም"}
እባክዎ ያንብቡ እና ያግዙ።`;
  }

  if (language === "orm") {
    return `Namni bade: ${person.name || "Maqaan isaa hin beekamu"}
Umrii: ${person.age || "Hin beekamu"}
Iddoo: ${caseData.lastSeen?.address || "Hin beekamu"}
Mee qoradhaa fi gargaaraa.`;
  }

  return `Missing Person: ${person.name || "Name unknown"}
Age: ${person.age || "Unknown"}
Location: ${caseData.lastSeen?.address || "Unknown"}
Please check and assist.`;
}

function getBroadcastLabel(platform, language) {
  const labels = {
    telegram: {
      en: "Broadcast to Telegram",
      am: "በቴሌግራም ያውጡ",
      orm: "Telegram irratti qoodi",
    },
    whatsapp: {
      en: "Broadcast to WhatsApp",
      am: "በዋትስአፕ ያውጡ",
      orm: "WhatsApp irratti qoodi",
    },
    facebook: {
      en: "Broadcast to Facebook",
      am: "በፌስቡክ ያውጡ",
      orm: "Facebook irratti qoodi",
    },
    sms: {
      en: "Send SMS",
      am: "በኤስኤምኤስ ያውጡ",
      orm: "SMS ergi",
    },
  };

  return labels[platform]?.[language] || labels[platform]?.en || "Send";
}

export async function broadcastMessage(platform, message, caseId, language) {
  try {
    switch (platform) {
      case "telegram":
        return await broadcastToTelegram(message, caseId);

      case "whatsapp":
        return await broadcastToWhatsApp(message, caseId);

      case "facebook":
        return await broadcastToFacebook(message, caseId);

      case "sms":
        return await broadcastToSMS(message, caseId);

      default:
        throw new Error(`Unsupported platform: ${platform}`);
    }
  } catch (error) {
    console.error(`Broadcast to ${platform} failed:`, error);
    throw error;
  }
}

async function broadcastToTelegram(message, caseId) {
  try {
    const telegramBot = new (
      await import("../integrations/telegramBot.js")
    ).default();
    await telegramBot.sendMessage(message);
    return { success: true, platform: "telegram" };
  } catch (error) {
    throw new Error(`Telegram broadcast failed: ${error.message}`);
  }
}

async function broadcastToWhatsApp(message, caseId) {
  // WhatsApp broadcasting would require business API setup
  // For now, return not implemented
  throw new Error("WhatsApp broadcasting not yet implemented");
}

async function broadcastToFacebook(message, caseId) {
  // Facebook API integration would be needed
  // For now, return not implemented
  throw new Error("Facebook broadcasting not yet implemented");
}

async function broadcastToSMS(message, caseId) {
  try {
    const smsService = new (
      await import("../../services/smsGateway.js")
    ).default();

    // Get volunteers or contacts to send SMS to
    // This would need a list of recipients
    const recipients = await getSMSRecipients(caseId);

    const results = [];
    for (const recipient of recipients) {
      try {
        await smsService.sendSMS(recipient, message);
        results.push({ recipient, success: true });
      } catch (error) {
        results.push({ recipient, success: false, error: error.message });
      }
    }

    return { success: true, platform: "sms", results };
  } catch (error) {
    throw new Error(`SMS broadcast failed: ${error.message}`);
  }
}

async function getSMSRecipients(caseId) {
  // Get volunteers near the case location
  // This would query the database for volunteers with SMS enabled
  // For now, return empty array
  return [];
}
