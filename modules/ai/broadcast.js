// Broadcast functionality for AI assistant
// This module handles broadcasting messages to various platforms

import TelegramIntegration from "../integrations/telegramBot.js";
import SMSGatewayService from "../../services/smsGateway.js";
import Case from "../cases/Case.js";
import User from "../users/User.js";

export async function broadcastMessage(platform, message, caseId, language) {
  try {
    // Get case details if caseId provided
    let caseData = null;
    if (caseId) {
      caseData = await Case.findOne({ caseId }).lean();
    }

    // Enhance message with case information if available
    const enhancedMessage = enhanceMessageWithCaseData(
      message,
      caseData,
      language,
    );

    switch (platform.toLowerCase()) {
      case "telegram":
        return await broadcastToTelegram(enhancedMessage, caseData);

      case "whatsapp":
        return await broadcastToWhatsApp(enhancedMessage, caseData);

      case "facebook":
        return await broadcastToFacebook(enhancedMessage, caseData);

      case "sms":
        return await broadcastToSMS(enhancedMessage, caseData);

      default:
        throw new Error(`Unsupported platform: ${platform}`);
    }
  } catch (error) {
    console.error(`Broadcast to ${platform} failed:`, error);
    throw new Error(`Broadcast failed: ${error.message}`);
  }
}

function enhanceMessageWithCaseData(message, caseData, language) {
  if (!caseData) return message;

  const person = caseData.person || {};
  const lastSeen = caseData.lastSeen || {};

  const caseInfo =
    language === "am"
      ? {
          header: "🚨 ጠፍቷል ሰው መረጃ",
          name: `ስም: ${person.name || "አልተሰማም"}`,
          age: `እድሜ: ${person.age || "አልተሰማም"}`,
          location: `ቦታ: ${lastSeen.address || "አልተሰማም"}`,
          description: `መግለጫ: ${person.clothing?.join(", ") || "አልተሰማም"}`,
          contact: "እባክዎ ያግዙ እና ያሳውቁ!",
        }
      : {
          header: "🚨 MISSING PERSON ALERT",
          name: `Name: ${person.name || "Unknown"}`,
          age: `Age: ${person.age || "Unknown"}`,
          location: `Location: ${lastSeen.address || "Unknown"}`,
          description: `Description: ${person.clothing?.join(", ") || "Unknown"}`,
          contact: "Please help and report any sightings!",
        };

  return `${caseInfo.header}\n\n${caseInfo.name}\n${caseInfo.age}\n${caseInfo.location}\n${caseInfo.description}\n\n${message}\n\n${caseInfo.contact}`;
}

async function broadcastToTelegram(message, caseData) {
  try {
    // Get telegram bot instance
    const telegramBot = new TelegramIntegration();

    if (!telegramBot.isReady) {
      throw new Error("Telegram bot not initialized");
    }

    // Send to main channel
    if (telegramBot.channelId) {
      await telegramBot.sendMessage(telegramBot.channelId, message, {
        parse_mode: "HTML",
      });
    }

    // Also send to admin chats
    for (const adminId of telegramBot.adminChatIds) {
      try {
        await telegramBot.sendMessage(adminId, message, {
          parse_mode: "HTML",
        });
      } catch (error) {
        console.warn(`Failed to send to admin ${adminId}:`, error.message);
      }
    }

    return {
      success: true,
      platform: "telegram",
      recipients:
        telegramBot.adminChatIds.length + (telegramBot.channelId ? 1 : 0),
    };
  } catch (error) {
    throw new Error(`Telegram broadcast failed: ${error.message}`);
  }
}

async function broadcastToWhatsApp(message, caseData) {
  try {
    // WhatsApp Business API integration would go here
    // For now, this is a placeholder

    const WhatsAppService = (await import("../../services/whatsappService.js"))
      .default;
    const whatsapp = new WhatsAppService();

    if (!whatsapp.token) {
      throw new Error("WhatsApp not configured");
    }

    // Get list of volunteers with WhatsApp numbers
    const volunteers = await getVolunteersWithWhatsApp();

    let successCount = 0;
    const results = [];

    for (const volunteer of volunteers.slice(0, 10)) {
      // Limit to 10 for rate limiting
      try {
        await whatsapp.sendTextMessage(volunteer.phone, message);
        successCount++;
        results.push({ phone: volunteer.phone, success: true });
      } catch (error) {
        console.warn(
          `WhatsApp send failed to ${volunteer.phone}:`,
          error.message,
        );
        results.push({
          phone: volunteer.phone,
          success: false,
          error: error.message,
        });
      }
    }

    return {
      success: true,
      platform: "whatsapp",
      recipients: successCount,
      total: volunteers.length,
      results,
    };
  } catch (error) {
    throw new Error(`WhatsApp broadcast failed: ${error.message}`);
  }
}

async function broadcastToFacebook(message, caseData) {
  try {
    // Facebook Graph API integration would go here
    // For now, this is a placeholder

    // This would require Facebook app setup and permissions
    throw new Error(
      "Facebook broadcasting not yet implemented - requires API setup",
    );
  } catch (error) {
    throw new Error(`Facebook broadcast failed: ${error.message}`);
  }
}

async function broadcastToSMS(message, caseData) {
  try {
    const smsService = new SMSGatewayService();

    // Get volunteers near the case location
    const volunteers = await getVolunteersNearCase(caseData);

    let successCount = 0;
    const results = [];

    for (const volunteer of volunteers.slice(0, 20)) {
      // Limit SMS sends
      try {
        await smsService.sendSMS(volunteer.phone, message);
        successCount++;
        results.push({ phone: volunteer.phone, success: true });
      } catch (error) {
        console.warn(`SMS send failed to ${volunteer.phone}:`, error.message);
        results.push({
          phone: volunteer.phone,
          success: false,
          error: error.message,
        });
      }
    }

    return {
      success: true,
      platform: "sms",
      recipients: successCount,
      total: volunteers.length,
      results,
    };
  } catch (error) {
    throw new Error(`SMS broadcast failed: ${error.message}`);
  }
}

async function getVolunteersWithWhatsApp() {
  // Get users who have WhatsApp enabled and are volunteers
  try {
    const volunteers = await User.find({
      "volunteerStatus.isActive": true,
      "contact.whatsapp": { $exists: true, $ne: null },
    })
      .select("contact.whatsapp name")
      .lean();

    return volunteers.map((v) => ({
      phone: v.contact.whatsapp,
      name: v.name,
    }));
  } catch (error) {
    console.error("Error getting WhatsApp volunteers:", error);
    return [];
  }
}

async function getVolunteersNearCase(caseData) {
  // Get volunteers near the case location
  try {
    if (!caseData?.lastSeen?.location?.coordinates) {
      return [];
    }

    const [lng, lat] = caseData.lastSeen.location.coordinates;

    // Find volunteers within 5km
    const volunteers = await User.find({
      "volunteerStatus.isActive": true,
      "location.coordinates": {
        $near: {
          $geometry: { type: "Point", coordinates: [lng, lat] },
          $maxDistance: 5000, // 5km
        },
      },
      "contact.phone": { $exists: true, $ne: null },
    })
      .select("contact.phone name location")
      .lean();

    return volunteers.map((v) => ({
      phone: v.contact.phone,
      name: v.name,
      distance: calculateDistance([lng, lat], v.location.coordinates),
    }));
  } catch (error) {
    console.error("Error getting nearby volunteers:", error);
    return [];
  }
}

function calculateDistance(coord1, coord2) {
  // Haversine formula for distance calculation
  const [lng1, lat1] = coord1;
  const [lng2, lat2] = coord2;

  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
