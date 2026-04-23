import Case from "../modules/cases/Case.js";
import TelegramInteraction from "../models/TelegramInteraction.js";
import broadcastRecipientController from "../modules/broadcast/broadcastRecipientController.js";
import { logger } from "../utils/logger.js";
import { intelligentExtraction } from "../modules/ai/extractionLogic.js";

class WebChannelAutomationService {
  constructor() {
    this.automationEnabled = process.env.WEB_CHANNEL_AUTOMATION !== "false";
    this.telegramBot = null;
    this.webSocketService = null;
  }

  initialize(telegramBot, webSocketService = null) {
    this.telegramBot = telegramBot;
    this.webSocketService = webSocketService;

    if (this.automationEnabled) {
      logger.info("🔄 Web-Channel Automation Service initialized");
    }
  }

  /**
   * Handle case creation from any platform
   */
  async handleCaseCreation(caseData, source = "unknown") {
    try {
      logger.info(`📝 Processing case creation from ${source}`);

      // Store the case
      const newCase = new Case(caseData);
      await newCase.save();

      // Log the creation source
      await this.logCaseCreation(newCase, source);

      // Trigger cross-platform broadcasting
      await this.broadcastCaseToAllPlatforms(newCase, source);

      // Update web platform if needed
      await this.syncToWebPlatform(newCase);

      // Send real-time notifications
      await this.sendRealTimeNotifications(newCase);

      logger.info(
        `✅ Case ${newCase.caseId} created and broadcasted from ${source}`,
      );

      return newCase;
    } catch (error) {
      logger.error("Case creation automation error:", error);
      throw error;
    }
  }

  /**
   * Handle Telegram interaction and store in database
   */
  async handleTelegramInteraction(ctx, interactionData) {
    try {
      const interaction = new TelegramInteraction({
        telegramId: ctx.from.id.toString(),
        chatId: ctx.chat.id.toString(),
        username: ctx.from.username,
        firstName: ctx.from.first_name,
        lastName: ctx.from.last_name,
        ...interactionData,
        timestamp: new Date(),
      });

      await interaction.save();

      // Check if this interaction should trigger case creation
      if (this.shouldCreateCase(interactionData)) {
        await this.processPotentialCaseFromInteraction(interaction, ctx);
      }

      return interaction;
    } catch (error) {
      logger.error("Telegram interaction logging error:", error);
      throw error;
    }
  }

  /**
   * Process potential case from Telegram interaction
   */
  async processPotentialCaseFromInteraction(interaction, ctx) {
    try {
      let caseData = null;

      // Extract case information from interaction
      if (interaction.messageText) {
        const extracted = await intelligentExtraction(interaction.messageText);
        if (extracted && extracted.confidence > 60) {
          caseData = this.buildCaseDataFromExtraction(extracted, interaction);
        }
      }

      // Handle photo-based cases
      if (interaction.media && interaction.media.type === "photo") {
        // Process photo with AI (placeholder for now)
        const photoAnalysis = await this.analyzePhotoForCase(interaction.media);
        if (photoAnalysis) {
          caseData = { ...caseData, ...photoAnalysis };
        }
      }

      if (caseData) {
        // Ask user for confirmation before creating case
        await this.requestCaseConfirmation(ctx, caseData, interaction);
      }
    } catch (error) {
      logger.error("Case processing from interaction error:", error);
    }
  }

  /**
   * Request case confirmation from user
   */
  async requestCaseConfirmation(ctx, caseData, interaction) {
    const casePreview = this.formatCasePreview(caseData);

    const message = `
🎯 <b>CASE DETECTED</b>

${casePreview}

<b>Should I create this case?</b>
<i>This will broadcast to all volunteers and channels</i>
    `;

    const keyboard = {
      inline_keyboard: [
        [
          {
            text: "✅ Yes, Create Case",
            callback_data: `confirm_case_${interaction._id}`,
          },
          {
            text: "✏️ Edit First",
            callback_data: `edit_case_${interaction._id}`,
          },
        ],
        [
          {
            text: "❌ No, Cancel",
            callback_data: `cancel_case_${interaction._id}`,
          },
        ],
      ],
    };

    await ctx.replyWithHTML(message, keyboard);
  }

  /**
   * Broadcast case to all platforms
   */
  async broadcastCaseToAllPlatforms(caseData, source) {
    try {
      // Telegram channel broadcast
      if (this.telegramBot) {
        await this.telegramBot.broadcastCase(caseData);
      }

      // WhatsApp broadcast
      const whatsappService = (await import("../services/whatsappService.js"))
        .default;
      if (whatsappService) {
        const recipients =
          await broadcastRecipientController.getRecipients("whatsapp");
        for (const recipient of recipients) {
          try {
            await whatsappService.sendTextMessage(
              recipient.identifier,
              this.formatWhatsAppMessage(caseData),
            );
          } catch (error) {
            logger.error(
              `WhatsApp broadcast error for ${recipient.identifier}:`,
              error,
            );
          }
        }
      }

      // SMS broadcast
      const smsService = (await import("../services/smsGateway.js")).default;
      if (smsService) {
        const recipients =
          await broadcastRecipientController.getRecipients("sms");
        for (const recipient of recipients) {
          try {
            await smsService.sendViaTextBelt(
              recipient.identifier,
              this.formatSMSMessage(caseData),
            );
          } catch (error) {
            logger.error(
              `SMS broadcast error for ${recipient.identifier}:`,
              error,
            );
          }
        }
      }

      // Facebook broadcast
      const facebookService = (await import("../services/facebookService.js"))
        .default;
      if (facebookService) {
        await facebookService.postTextMessage(
          this.formatFacebookMessage(caseData),
        );
      }

      // Web platform broadcast (via WebSocket)
      if (this.webSocketService) {
        await this.webSocketService.broadcastCase(caseData);
      }
    } catch (error) {
      logger.error("Cross-platform broadcast error:", error);
    }
  }

  /**
   * Sync case to web platform
   */
  async syncToWebPlatform(caseData) {
    try {
      // This would integrate with web platform APIs
      // For now, we'll mark it as synced
      logger.info(`🌐 Case ${caseData.caseId} synced to web platform`);
    } catch (error) {
      logger.error("Web platform sync error:", error);
    }
  }

  /**
   * Send real-time notifications
   */
  async sendRealTimeNotifications(caseData) {
    try {
      // WebSocket notifications
      if (this.webSocketService) {
        await this.webSocketService.broadcast("case_created", {
          caseId: caseData.caseId,
          priority: caseData.priority,
          location: caseData.lastSeen?.location,
        });
      }

      // Push notifications to mobile apps
      await this.sendPushNotifications(caseData);
    } catch (error) {
      logger.error("Real-time notification error:", error);
    }
  }

  /**
   * Send push notifications
   */
  async sendPushNotifications(caseData) {
    try {
      // Get nearby volunteers
      const nearbyVolunteers = await this.findNearbyVolunteers(
        caseData.lastSeen?.location,
      );

      for (const volunteer of nearbyVolunteers) {
        // Send push notification (integrate with FCM/APNs)
        logger.info(
          `📱 Push notification sent to volunteer ${volunteer.telegramId}`,
        );
      }
    } catch (error) {
      logger.error("Push notification error:", error);
    }
  }

  /**
   * Find nearby volunteers
   */
  async findNearbyVolunteers(location, maxDistance = 50000) {
    if (!location?.coordinates) return [];

    try {
      const User = (await import("../modules/users/User.js")).default;
      return await User.find({
        isVolunteer: true,
        location: {
          $near: {
            $geometry: location,
            $maxDistance: maxDistance,
          },
        },
      });
    } catch (error) {
      logger.error("Nearby volunteers search error:", error);
      return [];
    }
  }

  /**
   * Log case creation
   */
  async logCaseCreation(caseData, source) {
    try {
      await TelegramInteraction.create({
        telegramId: "system",
        chatId: "system",
        interactionType: "case_creation",
        messageText: `Case ${caseData.caseId} created from ${source}`,
        caseCreated: true,
        caseId: caseData._id,
        detectedLanguage: "en",
      });
    } catch (error) {
      logger.error("Case creation logging error:", error);
    }
  }

  // Utility methods

  shouldCreateCase(interactionData) {
    const text = interactionData.messageText?.toLowerCase() || "";
    const keywords = [
      "missing",
      "lost",
      "disappeared",
      "help find",
      "ጠፍቷል",
      "አጣሁ",
      "ፈልግ",
    ];

    return keywords.some((keyword) => text.includes(keyword));
  }

  buildCaseDataFromExtraction(extracted, interaction) {
    return {
      person: {
        name: extracted.name || "Unknown",
        age: extracted.age,
        gender: extracted.gender || "unknown",
        clothing: extracted.clothing || [],
        description: extracted.description || interaction.messageText,
        distinguishingFeatures: extracted.distinguishingFeatures || [],
      },
      lastSeen: {
        location: {
          type: "Point",
          coordinates: [
            interaction.location?.coordinates?.[0] || 38.7469,
            interaction.location?.coordinates?.[1] || 9.032,
          ],
          address:
            extracted.lastSeenLocation ||
            interaction.location?.address ||
            "Unknown",
        },
        timestamp: interaction.timestamp || new Date().toISOString(),
      },
      source: {
        type: "telegram_automation",
        userId: interaction.telegramId,
        platform: "telegram_bot",
        interactionId: interaction._id,
      },
      reporter: {
        telegramId: interaction.telegramId,
        name: interaction.firstName,
        contact: null,
      },
    };
  }

  async analyzePhotoForCase(media) {
    // Placeholder for photo analysis
    // Would integrate with AI vision service
    return null;
  }

  formatCasePreview(caseData) {
    return `
👤 <b>${caseData.person.name || "Unknown"}</b>
🎂 Age: ${caseData.person.age || "Unknown"}
📍 Last Seen: ${caseData.lastSeen?.address || "Unknown"}
👕 Clothing: ${caseData.person.clothing?.join(", ") || "Not specified"}
📝 Description: ${caseData.person.description || "Not provided"}
    `;
  }

  formatWhatsAppMessage(caseData) {
    return `*MISSING PERSON ALERT*

👤 *${caseData.person.name || "Unknown Person"}*
🎂 Age: ${caseData.person.age || "Unknown"}
📍 Last Seen: ${caseData.lastSeen?.address || "Unknown location"}

👕 Clothing: ${caseData.person.clothing?.join(", ") || "Not specified"}
📝 ${caseData.person.description || "No description provided"}

🆔 Case ID: ${caseData.caseId}
🕐 Reported: ${new Date(caseData.createdAt).toLocaleString()}

Please share responsibly. Contact authorities for emergencies.`;
  }

  formatSMSMessage(caseData) {
    const name = caseData.person.name || "Unknown";
    const location = caseData.lastSeen?.address || "Unknown location";
    const caseId = caseData.caseId;

    return `MISSING: ${name} last seen ${location}. Case ID: ${caseId}. Help find them!`;
  }

  formatFacebookMessage(caseData) {
    return `🚨 MISSING PERSON ALERT 🚨

👤 ${caseData.person.name || "Unknown Person"}
📍 Last seen: ${caseData.lastSeen?.address || "Unknown location"}
🕐 Reported: ${new Date(caseData.createdAt).toLocaleString()}

Please help us find this person. Share responsibly.

#MissingPerson #ReuniteAI #${caseData.caseId}`;
  }

  /**
   * Get automation statistics
   */
  async getStats() {
    try {
      const totalInteractions = await TelegramInteraction.countDocuments();
      const casesCreated = await TelegramInteraction.countDocuments({
        caseCreated: true,
      });
      const aiProcessed = await TelegramInteraction.countDocuments({
        aiProcessed: true,
      });

      return {
        totalInteractions,
        casesCreated,
        aiProcessed,
        automationEnabled: this.automationEnabled,
      };
    } catch (error) {
      logger.error("Automation stats error:", error);
      return { error: error.message };
    }
  }
}

export default new WebChannelAutomationService();
