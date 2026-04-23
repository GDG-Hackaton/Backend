import axios from "axios";
import crypto from "crypto";
import { logger } from "../utils/logger.js";
import "dotenv/config";
class WhatsAppService {
  constructor() {
    this.token = process.env.WHATSAPP_TOKEN;
    this.phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    this.businessAccountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
    this.verifyToken =
      process.env.WHATSAPP_VERIFY_TOKEN || "reunite_verify_token_2026";
    this.apiVersion = "v22.0";
    this.baseURL = `https://graph.facebook.com/${this.apiVersion}`;

    this.messageQueue = [];
    this.processingQueue = false;
    this.rateLimitRemaining = 1000;

    console.log(
      this.token ? "✅ WhatsApp Service Ready" : "⚠️ WhatsApp not configured",
    );
  }

  /**
   * Verify webhook (Meta requirement)
   */
  verifyWebhook(mode, token, challenge) {
    if (mode === "subscribe" && token === this.verifyToken) {
      console.log("✅ WhatsApp webhook verified");
      return challenge;
    }
    return null;
  }

  /**
   * Send text message
   */
  async sendTextMessage(to, text) {
    return this.sendMessage(to, {
      type: "text",
      text: { body: text },
    });
  }

  /**
   * Send image message
   */
  async sendImageMessage(to, imageUrl, caption = "") {
    return this.sendMessage(to, {
      type: "image",
      image: { link: imageUrl, caption },
    });
  }

  /**
   * Send location message
   */
  async sendLocationMessage(to, lat, lng, name = "", address = "") {
    return this.sendMessage(to, {
      type: "location",
      location: {
        latitude: lat,
        longitude: lng,
        name: name,
        address: address,
      },
    });
  }

  /**
   * Send interactive button message
   */
  async sendInteractiveMessage(to, body, buttons) {
    return this.sendMessage(to, {
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: body },
        action: {
          buttons: buttons.map((btn) => ({
            type: "reply",
            reply: {
              id: btn.id,
              title: btn.title,
            },
          })),
        },
      },
    });
  }

  /**
   * Send contact message
   */
  async sendContactMessage(to, contacts) {
    return this.sendMessage(to, {
      type: "contacts",
      contacts: contacts.map((c) => ({
        name: {
          formatted_name: c.name,
          first_name: c.firstName || c.name,
        },
        phones: [{ phone: c.phone, type: "MOBILE" }],
      })),
    });
  }

  /**
   * Core send message function
   */
  async sendMessage(to, messageData) {
    if (!this.token || !this.phoneNumberId) {
      console.warn("WhatsApp not configured");
      return { success: false, error: "WhatsApp not configured" };
    }

    // Ensure number has country code
    const formattedTo = this.formatPhoneNumber(to);

    try {
      const response = await axios.post(
        `${this.baseURL}/${this.phoneNumberId}/messages`,
        {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: formattedTo,
          ...messageData,
        },
        {
          headers: {
            Authorization: `Bearer ${this.token}`,
            "Content-Type": "application/json",
          },
          timeout: 15000,
        },
      );

      console.log(
        `📱 WhatsApp message sent to ${formattedTo}: ${response.data.messages?.[0]?.id}`,
      );

      return {
        success: true,
        messageId: response.data.messages?.[0]?.id,
        contact: formattedTo,
      };
    } catch (error) {
      const errorData = error.response?.data?.error;
      console.error(
        "WhatsApp send error:",
        errorData?.message || error.message,
      );

      return {
        success: false,
        error: errorData?.message || error.message,
        code: errorData?.code,
      };
    }
  }

  /**
   * Send case alert to WhatsApp user
   */
  async sendCaseAlert(to, caseData) {
    const priorityEmoji =
      caseData.priority?.level === "HIGH"
        ? "🔴🔴🔴"
        : caseData.priority?.level === "MEDIUM"
          ? "🟡🟡"
          : "🟢";

    const message =
      `*${priorityEmoji} MISSING PERSON ALERT*\n\n` +
      `*${caseData.person?.name || "Unknown"}*\n` +
      `${caseData.person?.age ? `Age: ${caseData.person.age}\n` : ""}` +
      `📍 *Last Seen:* ${caseData.lastSeen?.address || "Unknown"}\n` +
      `👕 *Clothing:* ${caseData.person?.clothing?.join(", ") || "Unknown"}\n\n` +
      `_Reply HELP to volunteer or SHARE to spread the word_`;

    const result = await this.sendTextMessage(to, message);

    // Send location if available
    if (result.success && caseData.lastSeen?.location?.coordinates) {
      const [lng, lat] = caseData.lastSeen.location.coordinates;
      await this.sendLocationMessage(to, lat, lng, "Last Seen Location");
    }

    return result;
  }

  /**
   * Send case confirmation to reporter
   */
  async sendCaseConfirmation(to, caseData) {
    const message =
      `✅ *Case Created Successfully*\n\n` +
      `Case ID: *${caseData.caseId}*\n` +
      `Priority: ${caseData.priority?.level || "MEDIUM"}\n\n` +
      `We've notified volunteers in the area. You'll receive updates here.\n\n` +
      `_Reply STATUS to check case status_`;

    return this.sendTextMessage(to, message);
  }

  /**
   * Broadcast message to configured WhatsApp recipients
   */
  async broadcastMessage(message, caseId, language = "en") {
    const recipients = (process.env.WHATSAPP_BROADCAST_NUMBERS || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    if (recipients.length === 0) {
      throw new Error("WhatsApp broadcast recipients are not configured");
    }

    const results = [];
    for (const recipient of recipients) {
      const result = await this.sendTextMessage(recipient, message);
      results.push({ recipient, ...result });
    }

    return {
      success: results.every((result) => result.success),
      results,
    };
  }

  /**
   * Send found notification
   */
  async sendFoundNotification(to, caseData) {
    const message =
      `🎉 *GREAT NEWS!*\n\n` +
      `*${caseData.person?.name || "The missing person"}* has been *FOUND SAFE*!\n\n` +
      `Thank you for helping with this search. Together we make a difference! ❤️`;

    return this.sendTextMessage(to, message);
  }

  /**
   * Send nearby cases summary
   */
  async sendNearbyCasesSummary(to, cases) {
    if (cases.length === 0) {
      return this.sendTextMessage(
        to,
        "✅ No active missing person cases in your area right now.",
      );
    }

    const summary = cases
      .slice(0, 3)
      .map(
        (c) =>
          `• *${c.person?.name || "Unknown"}* (${c.person?.age || "?"}yo) - ${c.lastSeen?.address?.substring(0, 30) || "Unknown"}`,
      )
      .join("\n");

    const message = `📍 *Active Cases Near You (${cases.length})*\n\n${summary}\n\n_Reply DETAILS [number] for more info_`;

    return this.sendTextMessage(to, message);
  }

  /**
   * Process incoming webhook message
   */
  async processWebhook(entry) {
    try {
      const changes = entry.changes?.[0];
      const value = changes?.value;

      if (!value?.messages) return null;

      const message = value.messages[0];
      const contact = value.contacts?.[0];

      // Ignore messages older than 24 hours (customer service window)
      const messageAge = Date.now() - parseInt(message.timestamp) * 1000;
      if (messageAge > 24 * 60 * 60 * 1000) {
        console.log("⚠️ Message outside 24h window, ignoring");
        return null;
      }

      const result = {
        id: message.id,
        from: message.from,
        name: contact?.profile?.name,
        timestamp: new Date(parseInt(message.timestamp) * 1000),
        type: message.type,
      };

      // Handle different message types
      if (message.type === "text") {
        result.text = message.text.body;
        result.command = this.parseCommand(message.text.body);
      } else if (message.type === "location") {
        result.location = {
          lat: message.location.latitude,
          lng: message.location.longitude,
          name: message.location.name,
          address: message.location.address,
        };
      } else if (message.type === "image") {
        result.image = {
          id: message.image.id,
          caption: message.image.caption,
          mimeType: message.image.mime_type,
        };
      } else if (message.type === "interactive") {
        result.interactive = message.interactive;
      }

      console.log(`📨 WhatsApp message from ${result.from}: ${result.type}`);

      return result;
    } catch (error) {
      console.error("Webhook processing error:", error);
      return null;
    }
  }

  async getMediaUrl(mediaId) {
    if (!this.token) {
      throw new Error("WhatsApp not configured");
    }

    const response = await axios.get(`${this.baseURL}/${mediaId}`, {
      headers: {
        Authorization: `Bearer ${this.token}`,
      },
      timeout: 15000,
    });

    return response.data?.url;
  }

  async downloadMedia(mediaId) {
    const mediaUrl = await this.getMediaUrl(mediaId);
    if (!mediaUrl) {
      throw new Error("Unable to resolve WhatsApp media URL");
    }

    const response = await axios.get(mediaUrl, {
      responseType: "arraybuffer",
      headers: {
        Authorization: `Bearer ${this.token}`,
      },
      timeout: 20000,
    });

    logger.info("WhatsApp media downloaded", {
      mediaId,
      size: response.data?.byteLength || 0,
    });

    return Buffer.from(response.data);
  }

  /**
   * Handle incoming command
   */
  async handleCommand(from, command, context = {}) {
    const cmd = command.toLowerCase().trim();

    if (cmd.startsWith("help") || cmd === "menu") {
      return this.sendHelpMessage(from);
    }

    if (cmd.startsWith("report")) {
      return this.startReportFlow(from);
    }

    if (cmd.startsWith("nearby") || cmd.startsWith("cases")) {
      return this.handleNearbyRequest(from, context.location);
    }

    if (cmd.startsWith("volunteer")) {
      return this.registerVolunteer(from);
    }

    if (cmd.startsWith("status")) {
      return this.sendStatusUpdate(from, context);
    }

    if (cmd.startsWith("share")) {
      return this.sendShareInstructions(from);
    }

    // Default response
    return this.sendTextMessage(
      from,
      "👋 *Reunite AI*\n\n" +
        "Commands:\n" +
        "• REPORT - Report missing person\n" +
        "• NEARBY - Find cases near you\n" +
        "• VOLUNTEER - Help with searches\n" +
        "• HELP - Show this menu",
    );
  }

  /**
   * Parse command from message
   */
  parseCommand(text) {
    const upper = text.toUpperCase();
    if (upper.includes("REPORT") || upper.includes("MISSING")) return "report";
    if (upper.includes("NEARBY") || upper.includes("CASES")) return "nearby";
    if (upper.includes("VOLUNTEER") || upper.includes("HELP"))
      return "volunteer";
    if (upper.includes("STATUS")) return "status";
    if (upper.includes("HELP") || upper.includes("MENU")) return "help";
    return null;
  }

  /**
   * Send help message
   */
  async sendHelpMessage(to) {
    const message =
      `🤖 *Reunite AI - Help Menu*\n\n` +
      `*Commands:*\n` +
      `📝 *REPORT* - Report a missing person\n` +
      `📍 *NEARBY* - See active cases near you\n` +
      `🤝 *VOLUNTEER* - Register to help searches\n` +
      `📊 *STATUS* - Check your reported cases\n` +
      `📤 *SHARE* - Spread the word\n\n` +
      `_Just type a command to get started!_`;

    return this.sendTextMessage(to, message);
  }

  /**
   * Start report flow
   */
  async startReportFlow(to) {
    const buttons = [
      { id: "report_person", title: "👤 Missing Person" },
      { id: "report_sighting", title: "👁️ Sighting" },
      { id: "report_info", title: "ℹ️ Information" },
    ];

    return this.sendInteractiveMessage(
      to,
      "What would you like to report?",
      buttons,
    );
  }

  /**
   * Handle nearby request
   */
  async handleNearbyRequest(to, location) {
    if (!location) {
      return this.sendTextMessage(
        to,
        "📍 *Share your location*\n\n" +
          "Tap the 📎 attachment button and select *Location* to see cases near you.",
      );
    }

    // This would call the case service
    return this.sendTextMessage(to, "🔍 Searching for cases in your area...");
  }

  /**
   * Register as volunteer
   */
  async registerVolunteer(to) {
    const message =
      `🤝 *Volunteer Registration*\n\n` +
      `Thank you for wanting to help!\n\n` +
      `As a volunteer, you'll receive alerts when someone goes missing in your area.\n\n` +
      `_Share your location to start receiving alerts_`;

    return this.sendTextMessage(to, message);
  }

  /**
   * Send status update
   */
  async sendStatusUpdate(to, context) {
    return this.sendTextMessage(
      to,
      "📊 *Case Status*\n\n" +
        "No active reports from this number.\n\n" +
        "Reply *REPORT* to create a new case.",
    );
  }

  /**
   * Send share instructions
   */
  async sendShareInstructions(to) {
    return this.sendTextMessage(
      to,
      "📤 *Spread the Word*\n\n" +
        "Share this number with others:\n" +
        `👉 ${this.phoneNumberId}\n\n` +
        "Every share could help reunite a family! ❤️",
    );
  }

  /**
   * Format phone number with country code
   */
  formatPhoneNumber(phone) {
    let cleaned = phone.replace(/\D/g, "");

    // Ethiopian number: 09xxxxxxxx → 2519xxxxxxxx
    if (cleaned.startsWith("09") && cleaned.length === 10) {
      return "251" + cleaned.substring(1);
    }

    // Already has country code
    if (cleaned.startsWith("251")) {
      return cleaned;
    }

    return cleaned;
  }

  /**
   * Mark message as read
   */
  async markAsRead(messageId) {
    if (!this.token || !this.phoneNumberId) return;

    try {
      await axios.post(
        `${this.baseURL}/${this.phoneNumberId}/messages`,
        {
          messaging_product: "whatsapp",
          status: "read",
          message_id: messageId,
        },
        {
          headers: {
            Authorization: `Bearer ${this.token}`,
            "Content-Type": "application/json",
          },
        },
      );
    } catch (error) {
      console.error("Mark as read error:", error.message);
    }
  }
}

export default new WhatsAppService();
