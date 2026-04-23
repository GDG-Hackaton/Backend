import { Router } from "express";
import WhatsAppService from "../services/whatsappService.js";
import Case from "../modules/cases/Case.js";
import { intelligentExtraction } from "../modules/ai/extractionLogic.js";
import TelegramIntegration from "../modules/integrations/telegramBot.js";
import WeatherRiskService from "../services/weatherRisk.js";
import { extractTextFromImage } from "../modules/ai/ocrService.js";
import { photoPrivacyService } from "../services/photoPrivacyService.js";

const router = Router();

// Webhook verification (GET)
router.get("/webhook", (req, res) => {
  const {
    "hub.mode": mode,
    "hub.verify_token": token,
    "hub.challenge": challenge,
  } = req.query;

  const response = WhatsAppService.verifyWebhook(mode, token, challenge);

  if (response) {
    res.status(200).send(response);
  } else {
    res.sendStatus(403);
  }
});

// Webhook for incoming messages (POST)
router.post("/webhook", async (req, res) => {
  try {
    const { body } = req;

    // Always return 200 OK to acknowledge receipt
    res.sendStatus(200);

    // Process each entry
    if (body.entry) {
      for (const entry of body.entry) {
        const message = await WhatsAppService.processWebhook(entry);

        if (message) {
          await handleIncomingMessage(message);
        }
      }
    }
  } catch (error) {
    console.error("WhatsApp webhook error:", error);
    // Still return 200 to prevent Meta from retrying
    res.sendStatus(200);
  }
});

// Handle incoming messages
async function handleIncomingMessage(message) {
  const { from, text, location, image, command } = message;

  // Mark as read
  if (message.id) {
    await WhatsAppService.markAsRead(message.id);
  }

  // Handle location sharing
  if (location) {
    await handleLocationShare(from, location);
    return;
  }

  // Handle image sharing (potential missing person photo)
  if (image) {
    await handleImageShare(from, image);
    return;
  }

  // Handle text commands
  if (text) {
    if (command) {
      await WhatsAppService.handleCommand(from, command, {
        location: message.location,
      });
    } else {
      // Check if this looks like a missing person report
      const reportKeywords = [
        "missing",
        "lost",
        "disappeared",
        "help find",
        "ጠፍቷል",
        "አጣሁ",
      ];
      const isReport = reportKeywords.some((kw) =>
        text.toLowerCase().includes(kw),
      );

      if (isReport && text.length > 50) {
        await handleReportMessage(from, text);
      } else {
        await WhatsAppService.sendTextMessage(
          from,
          "I can help you report a missing person or find cases near you.\n\n" +
            "Type *HELP* to see available commands.",
        );
      }
    }
  }
}

// Handle location share
async function handleLocationShare(from, location) {
  try {
    // Find nearby cases
    const nearbyCases = await Case.find({
      status: "active",
      "lastSeen.location": {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [location.lng, location.lat],
          },
          $maxDistance: 10000, // 10km
        },
      },
    }).limit(5);

    await WhatsAppService.sendNearbyCasesSummary(from, nearbyCases);
  } catch (error) {
    console.error("Location handler error:", error);
    await WhatsAppService.sendTextMessage(
      from,
      "Unable to find nearby cases. Please try again.",
    );
  }
}

// Handle image share
async function handleImageShare(from, image) {
  try {
    const imageBuffer = await WhatsAppService.downloadMedia(image.id);
    const base64Image = `data:${image.mimeType || "image/jpeg"};base64,${imageBuffer.toString("base64")}`;
    const privacyResult = await photoPrivacyService.containsFaces(imageBuffer);
    const ocrResult = await extractTextFromImage(base64Image, "auto");

    await WhatsAppService.sendTextMessage(
      from,
      "📸 *Photo processed successfully*\n\n" +
        `OCR confidence: ${Math.round(ocrResult.confidence || 0)}%\n` +
        `Faces detected: ${privacyResult.faceCount || 0}\n\n` +
        "Now send the missing-person description to combine image + text into a case report.",
    );
  } catch (error) {
    await WhatsAppService.sendTextMessage(
      from,
      "📸 We received your photo but could not process it automatically. Please send the description as text.",
    );
  }
}

// Handle report message
async function handleReportMessage(from, text) {
  try {
    await WhatsAppService.sendTextMessage(
      from,
      "🤖 *Analyzing your report with AI...*",
    );

    // Run AI extraction
    const extracted = await intelligentExtraction(text);

    // Calculate weather risk
    let weatherRisk = null;
    if (extracted.lastSeenLocation) {
      weatherRisk = await WeatherRiskService.assessRisk(9.032, 38.7469);
    }

    // Create case
    const caseData = {
      person: {
        name: extracted.name || "Unknown",
        age: extracted.age,
        gender: extracted.gender || "unknown",
        clothing: extracted.clothing || [],
        description: extracted.description || text,
      },
      lastSeen: {
        location: {
          type: "Point",
          coordinates: [38.7469, 9.032],
          address: extracted.lastSeenLocation || "Unknown",
        },
        timestamp: new Date(),
      },
      source: {
        type: "whatsapp",
        from: from,
      },
      aiData: {
        summary: extracted.description,
        confidenceScore: extracted.extractionMetadata?.confidenceScore || 70,
        extractionService: extracted.extractionMetadata?.service,
      },
      priority: {
        level: extracted.extractionMetadata?.priorityLevel || "MEDIUM",
        score: extracted.extractionMetadata?.priorityScore || 50,
      },
      weatherRisk,
    };

    const newCase = await Case.create(caseData);

    // Send confirmation
    await WhatsAppService.sendCaseConfirmation(from, newCase);

    // Broadcast to Telegram
    await TelegramIntegration.broadcastCase(newCase);
  } catch (error) {
    console.error("Report handler error:", error);
    await WhatsAppService.sendTextMessage(
      from,
      "❌ Unable to process your report. Please try again or visit our website.",
    );
  }
}

// Send case alert to WhatsApp number
router.post("/send-alert", async (req, res) => {
  try {
    const { phone, caseId } = req.body;

    const caseData = await Case.findOne({ caseId });
    if (!caseData) {
      return res.status(404).json({ success: false, error: "Case not found" });
    }

    const result = await WhatsAppService.sendCaseAlert(phone, caseData);

    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
