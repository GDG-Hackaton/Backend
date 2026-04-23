import { logger } from "../utils/logger.js";
import broadcastRecipientController from "../modules/broadcast/broadcastRecipientController.js";

/**
 * Broadcast service for sending messages across multiple platforms
 */
class BroadcastService {
  constructor() {
    this.platforms = {
      telegram: null,
      whatsapp: null,
      sms: null,
      facebook: null,
    };
  }

  /**
   * Initialize platform integrations
   */
  async initialize() {
    try {
      // Import platform services dynamically
      const telegramModule =
        await import("../modules/integrations/telegramBot.js");
      const whatsappModule = await import("../services/whatsappService.js");
      const smsModule = await import("../services/smsGateway.js");
      const facebookModule = await import("../services/facebookService.js");

      this.platforms.telegram = telegramModule.default;
      this.platforms.whatsapp = whatsappModule.default;
      this.platforms.sms = smsModule.default;
      this.platforms.facebook = facebookModule.default;

      // Initialize recipients from environment variables (fallback)
      await broadcastRecipientController.initializeFromEnv();

      logger.info("Broadcast service initialized");
    } catch (error) {
      logger.error("Failed to initialize broadcast service:", error);
    }
  }

  /**
   * Broadcast message to specified platform
   */
  async broadcastMessage(
    platform,
    message,
    caseId,
    language = "en",
    tags = [],
  ) {
    try {
      const results = [];

      // Determine target platforms
      const targetPlatforms =
        platform === "all" ? Object.keys(this.platforms) : [platform];

      for (const targetPlatform of targetPlatforms) {
        if (!this.platforms[targetPlatform]) {
          logger.warn(`Platform ${targetPlatform} not available`);
          continue;
        }

        try {
          // Get recipients for this platform
          const recipients =
            tags.length > 0
              ? await broadcastRecipientController.getRecipientsByTags(
                  tags,
                  targetPlatform,
                )
              : await broadcastRecipientController.getRecipients(
                  targetPlatform,
                );

          if (recipients.length === 0) {
            logger.warn(
              `No recipients configured for platform ${targetPlatform}`,
            );
            results.push({
              platform: targetPlatform,
              success: false,
              error: "No recipients configured",
            });
            continue;
          }

          const platformResults = await this.sendToPlatformRecipients(
            targetPlatform,
            recipients,
            message,
            caseId,
            language,
          );

          results.push({
            platform: targetPlatform,
            success: platformResults.some((r) => r.success),
            results: platformResults,
          });
        } catch (error) {
          logger.error(`Failed to broadcast to ${targetPlatform}:`, error);
          results.push({
            platform: targetPlatform,
            success: false,
            error: error.message,
          });
        }
      }

      return {
        totalPlatforms: targetPlatforms.length,
        successful: results.filter((r) => r.success).length,
        results,
      };
    } catch (error) {
      logger.error("Broadcast failed:", error);
      throw error;
    }
  }

  /**
   * Send message to specific platform recipients
   */
  async sendToPlatformRecipients(
    platform,
    recipients,
    message,
    caseId,
    language,
  ) {
    const service = this.platforms[platform];
    const results = [];

    for (const recipient of recipients) {
      try {
        const result = await this.sendToRecipient(
          platform,
          service,
          recipient,
          message,
          caseId,
          language,
        );
        results.push({
          recipient: recipient.identifier,
          success: result.success,
          result,
        });

        // Update last used timestamp
        if (result.success) {
          await broadcastRecipientController.updateRecipient(recipient._id, {
            lastUsed: new Date(),
          });
        }
      } catch (error) {
        logger.error(
          `Failed to send to ${platform} recipient ${recipient.identifier}:`,
          error,
        );
        results.push({
          recipient: recipient.identifier,
          success: false,
          error: error.message,
        });
      }
    }

    return results;
  }

  /**
   * Send message to specific recipient
   */
  async sendToRecipient(
    platform,
    service,
    recipient,
    message,
    caseId,
    language,
  ) {
    switch (platform) {
      case "telegram":
        return await service.sendMessage(recipient.identifier, message);

      case "whatsapp":
        return await service.sendTextMessage(recipient.identifier, message);

      case "sms":
        return await service.sendViaTextBelt(recipient.identifier, message);

      case "facebook":
        // Facebook posts to pages, not individual recipients
        // The recipient.identifier would be the page ID
        return await service.postTextMessage(message);

      default:
        throw new Error(`Unsupported platform: ${platform}`);
    }
  }

  /**
   * Get broadcast statistics
   */
  getStats() {
    return {
      platforms: Object.keys(this.platforms).filter(
        (p) => this.platforms[p] !== null,
      ),
      telegramConnected: !!this.platforms.telegram,
      whatsappConnected: !!this.platforms.whatsapp,
      smsConnected: !!this.platforms.sms,
      facebookConnected: !!this.platforms.facebook,
    };
  }
}

// Export singleton instance
export const broadcastService = new BroadcastService();
