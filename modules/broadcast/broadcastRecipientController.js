import BroadcastRecipient from "./BroadcastRecipient.js";
import "dotenv/config";
class BroadcastRecipientController {
  /**
   * Get all recipients for a platform
   */
  async getRecipients(platform = null, activeOnly = true) {
    const query = {};
    if (platform) query.platform = platform;
    if (activeOnly) query.isActive = true;

    return await BroadcastRecipient.find(query).sort({
      priority: -1,
      createdAt: -1,
    });
  }

  /**
   * Add a new recipient
   */
  async addRecipient(platform, identifier, options = {}) {
    const recipient = new BroadcastRecipient({
      platform,
      identifier,
      name: options.name || "",
      priority: options.priority || "MEDIUM",
      language: options.language || "en",
      tags: options.tags || [],
    });

    return await recipient.save();
  }

  /**
   * Update recipient
   */
  async updateRecipient(id, updates) {
    updates.updatedAt = new Date();
    return await BroadcastRecipient.findByIdAndUpdate(id, updates, {
      new: true,
    });
  }

  /**
   * Remove recipient
   */
  async removeRecipient(id) {
    return await BroadcastRecipient.findByIdAndDelete(id);
  }

  /**
   * Get recipients by tags
   */
  async getRecipientsByTags(tags, platform = null) {
    const query = {
      tags: { $in: tags },
      isActive: true,
    };
    if (platform) query.platform = platform;

    return await BroadcastRecipient.find(query).sort({ priority: -1 });
  }

  /**
   * Bulk add recipients from environment variables (fallback)
   */
  async initializeFromEnv() {
    const envMappings = {
      telegram: process.env.TELEGRAM_BROADCAST_CHAT_IDS,
      whatsapp: process.env.WHATSAPP_BROADCAST_NUMBERS,
      sms: process.env.SMS_BROADCAST_NUMBERS,
      facebook: process.env.FACEBOOK_BROADCAST_PAGES,
    };

    for (const [platform, envValue] of Object.entries(envMappings)) {
      if (!envValue) continue;

      const identifiers = envValue
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean);

      for (const identifier of identifiers) {
        // Check if already exists
        const existing = await BroadcastRecipient.findOne({
          platform,
          identifier,
        });

        if (!existing) {
          await this.addRecipient(platform, identifier, {
            name: `${platform} recipient`,
          });
          console.log(`Added ${platform} recipient: ${identifier}`);
        }
      }
    }
  }

  /**
   * Get broadcast statistics
   */
  async getStats() {
    const stats = await BroadcastRecipient.aggregate([
      {
        $match: { isActive: true },
      },
      {
        $group: {
          _id: "$platform",
          count: { $sum: 1 },
          priorities: {
            $push: "$priority",
          },
        },
      },
    ]);

    const result = {};
    stats.forEach((stat) => {
      result[stat._id] = {
        count: stat.count,
        priorities: stat.priorities,
      };
    });

    return result;
  }
}

export default new BroadcastRecipientController();
