import mongoose from "mongoose";

const telegramInteractionSchema = new mongoose.Schema(
  {
    // User identification
    telegramId: {
      type: String,
      required: true,
      index: true,
    },
    chatId: {
      type: String,
      required: true,
      index: true,
    },
    username: String,
    firstName: String,
    lastName: String,

    // Interaction details
    interactionType: {
      type: String,
      enum: [
        "command",
        "callback",
        "text",
        "photo",
        "document",
        "location",
        "voice",
        "case_creation",
      ],
      required: true,
    },
    command: String,
    callbackData: String,
    messageText: String,

    // Media handling
    media: {
      type: {
        type: String,
        enum: ["photo", "document", "voice"],
      },
      fileId: String,
      fileUrl: String,
      mimeType: String,
      fileSize: Number,
      caption: String,
    },

    // Location data
    location: {
      type: {
        type: String,
        default: "Point",
      },
      coordinates: [Number], // [longitude, latitude]
      address: String,
    },

    // AI processing
    aiProcessed: {
      type: Boolean,
      default: false,
    },
    aiResponse: String,
    aiConfidence: Number,

    // Case creation
    caseCreated: {
      type: Boolean,
      default: false,
    },
    caseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Case",
    },
    cancelled: {
      type: Boolean,
      default: false,
    },
    caseCreationStatus: {
      type: String,
      enum: ["not_attempted", "pending_confirmation", "created", "failed", "cancelled"],
      default: "not_attempted",
    },
    failureReason: String,

    // Language detection
    detectedLanguage: {
      type: String,
      enum: ["en", "am", "om"],
      default: "en",
    },
    userLanguage: {
      type: String,
      enum: ["en", "am", "om"],
      default: "en",
    },

    // Sentiment and urgency analysis
    sentiment: {
      type: String,
      enum: ["positive", "negative", "neutral"],
      default: "neutral",
    },
    urgencyLevel: {
      type: String,
      enum: ["low", "medium", "high", "critical"],
      default: "medium",
    },
    tags: [String],

    // Session tracking
    sessionId: String,
    conversationId: String,

    // Response tracking
    botResponse: String,
    responseSent: {
      type: Boolean,
      default: false,
    },
    responseError: String,

    // Metadata
    userAgent: String,
    ipAddress: String,
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },

    // Privacy and consent
    consentGiven: {
      type: Boolean,
      default: false,
    },
    dataRetention: {
      type: Date,
      default: () => new Date(Date.now() + 2 * 365 * 24 * 60 * 60 * 1000), // 2 years
    },

    // Web integration
    webSynced: {
      type: Boolean,
      default: false,
    },
    webUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  },
);

// Indexes for performance
telegramInteractionSchema.index({ telegramId: 1, timestamp: -1 });
telegramInteractionSchema.index({ chatId: 1, timestamp: -1 });
telegramInteractionSchema.index({ interactionType: 1, timestamp: -1 });
telegramInteractionSchema.index({ caseCreated: 1, timestamp: -1 });
telegramInteractionSchema.index({ detectedLanguage: 1 });
telegramInteractionSchema.index({ location: "2dsphere" });

// Pre-save middleware for data processing
telegramInteractionSchema.pre("save", async function () {
  try {
    if (this.messageText && !this.detectedLanguage) {
      const { default: localizationService } = await import(
        "../utils/localization.js"
      );
      this.detectedLanguage = localizationService.detectLanguage(
        this.messageText,
      );
    }

    if (!this.userLanguage) {
      this.userLanguage = this.detectedLanguage || "en";
    }
  } catch (error) {
    console.error("Telegram interaction pre-save error:", error);
    throw error;
  }
});

// Static methods
telegramInteractionSchema.statics = {
  // Get user interaction history
  async getUserHistory(telegramId, limit = 50) {
    return this.find({ telegramId })
      .sort({ timestamp: -1 })
      .limit(limit)
      .populate("caseId")
      .populate("webUserId");
  },

  // Get interactions by case
  async getCaseInteractions(caseId) {
    return this.find({ caseId }).sort({ timestamp: 1 }).populate("webUserId");
  },

  // Get interactions by language
  async getInteractionsByLanguage(language, startDate, endDate) {
    const query = { detectedLanguage: language };
    if (startDate && endDate) {
      query.timestamp = { $gte: startDate, $lte: endDate };
    }
    return this.find(query).sort({ timestamp: -1 });
  },

  // Get location-based interactions
  async getNearbyInteractions(longitude, latitude, maxDistance = 50000) {
    return this.find({
      location: {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [longitude, latitude],
          },
          $maxDistance: maxDistance,
        },
      },
    }).sort({ timestamp: -1 });
  },

  // Clean up old data (GDPR compliance)
  async cleanupOldData() {
    const cutoffDate = new Date(Date.now() - 2 * 365 * 24 * 60 * 60 * 1000); // 2 years ago
    const result = await this.deleteMany({
      timestamp: { $lt: cutoffDate },
      dataRetention: { $lt: new Date() },
    });
    return result.deletedCount;
  },

  // Sync with web platform
  async syncWithWeb(telegramId, webUserId) {
    return this.updateMany(
      { telegramId, webSynced: false },
      {
        webSynced: true,
        webUserId: webUserId,
      },
    );
  },
};

// Instance methods
telegramInteractionSchema.methods = {
  // Mark as processed by AI
  markAIProcessed(response, confidence) {
    this.aiProcessed = true;
    this.aiResponse = response;
    this.aiConfidence = confidence;
    return this.save();
  },

  // Link to case
  linkToCase(caseId) {
    this.caseCreated = true;
    this.caseId = caseId;
    return this.save();
  },

  // Update user language preference
  setUserLanguage(language) {
    this.userLanguage = language;
    return this.save();
  },

  // Get formatted interaction summary
  getSummary() {
    return {
      id: this._id,
      type: this.interactionType,
      user: {
        telegramId: this.telegramId,
        name:
          `${this.firstName || ""} ${this.lastName || ""}`.trim() ||
          this.username,
      },
      content: this.messageText || this.callbackData,
      language: this.detectedLanguage,
      hasMedia: !!this.media,
      hasLocation: !!this.location,
      aiProcessed: this.aiProcessed,
      caseCreated: this.caseCreated,
      timestamp: this.timestamp,
    };
  },
};

const TelegramInteraction = mongoose.model(
  "TelegramInteraction",
  telegramInteractionSchema,
);

export default TelegramInteraction;
