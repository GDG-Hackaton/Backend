import axios from "axios";
import "dotenv/config";
import twilio from "twilio";

class SMSGatewayService {
  constructor() {
    this.smsEthiopiaUrl =
      process.env.SMS_GATEWAY_ETHIOTEL || "https://smsethiopia.et/api/send";
    this.smsEthiopiaKey = process.env.SMSETHIOPIA_API_KEY || "";
    this.twilioSid = process.env.TWILIO_ACCOUNT_SID;
    this.twilioToken = process.env.TWILIO_AUTH_TOKEN;
    this.twilioPhone = process.env.TWILIO_PHONE_NUMBER;
    this.twilioClient =
      this.twilioSid && this.twilioToken
        ? twilio(this.twilioSid, this.twilioToken)
        : null;
    this.rateLimit = new Map();
    this.maxMessagesPerHour = 10;

    console.log("📱 SMS Gateway ready:", this.getStatus());
  }

  getStatus() {
    const services = [];
    if (this.twilioSid) services.push("Twilio");
    if (this.smsEthiopiaKey) {
      services.push("EthioSMS");
    }
    return services.length ? services.join(" + ") : "Not configured";
  }

  hasConfiguredProvider() {
    return Boolean(this.smsEthiopiaKey || (this.twilioClient && this.twilioPhone));
  }

  /**
   * Validate Ethiopian phone number
   */
  validatePhoneNumber(phone) {
    if (phone === null || phone === undefined) {
      return {
        valid: false,
        error: "Phone number is required",
      };
    }

    let cleaned = String(phone).trim().replace(/\D/g, "");

    if (cleaned.startsWith("00")) {
      cleaned = cleaned.substring(2);
    }

    if (cleaned.length === 13 && cleaned.startsWith("0251")) {
      cleaned = cleaned.substring(1);
    }

    if (cleaned.length === 9 && /^[79]\d{8}$/.test(cleaned)) {
      cleaned = `251${cleaned}`;
    }

    if (cleaned.length === 10 && /^0[79]\d{8}$/.test(cleaned)) {
      cleaned = `251${cleaned.substring(1)}`;
    }

    if (cleaned.length === 12 && /^251[79]\d{8}$/.test(cleaned)) {
      return {
        valid: true,
        number: cleaned,
        e164: `+${cleaned}`,
        display: `0${cleaned.substring(3)}`,
      };
    }

    return {
      valid: false,
      error: "Invalid Ethiopian phone format. Use 09xxxxxxxx, 07xxxxxxxx, or +251xxxxxxxxx",
    };
  }

  /**
   * Check rate limit
   */
  checkRateLimit(phone) {
    const now = Date.now();
    const hourAgo = now - 60 * 60 * 1000;

    let messages = this.rateLimit.get(phone) || [];
    messages = messages.filter((time) => time > hourAgo);

    if (messages.length >= this.maxMessagesPerHour) {
      return { allowed: false, remaining: 0 };
    }

    return {
      allowed: true,
      remaining: this.maxMessagesPerHour - messages.length,
    };
  }

  recordMessage(phone) {
    const messages = this.rateLimit.get(phone) || [];
    messages.push(Date.now());
    this.rateLimit.set(phone, messages);
  }

  /**
   * Send via EthioSMS Gateway
   */
  async sendViaEthioSMS(phone, message) {
    if (!this.smsEthiopiaKey) {
      return {
        success: false,
        provider: "ethiosms",
        error: "EthioSMS key not configured",
      };
    }

    try {
      const payload = {
        to: phone,
        message,
        key: this.smsEthiopiaKey,
      };

      const response = await axios.post(this.smsEthiopiaUrl, payload, {
        headers: { "Content-Type": "application/json" },
        timeout: 10000,
      });

      if (response.data?.success || response.status === 200) {
        console.log(`📱 EthioSMS sent to ${phone}`);
        return {
          success: true,
          provider: "ethiosms",
          messageId: response.data?.id || null,
        };
      } else {
        throw new Error(response.data?.error || "EthioSMS failed");
      }
    } catch (error) {
      console.warn("EthioSMS gateway failed:", error.message);
      return { success: false, provider: "ethiosms", error: error.message };
    }
  }

  /**
   * Send via Twilio
   */
  async sendViaTwilio(phone, message) {
    if (!this.twilioClient || !this.twilioPhone) {
      return {
        success: false,
        provider: "twilio",
        error: "Twilio not configured",
      };
    }

    try {
      const response = await this.twilioClient.messages.create({
        to: phone.startsWith("+") ? phone : `+${phone}`,
        from: this.twilioPhone,
        body: message,
      });

      if (response.sid) {
        console.log(`📱 Twilio SMS sent to ${phone}: ${response.sid}`);
        return {
          success: true,
          provider: "twilio",
          messageId: response.sid,
          status: response.status,
        };
      }
    } catch (error) {
      console.warn(
        "Twilio failed (check if number is verified if in trial):",
        error.message,
      );
      return {
        success: false,
        provider: "twilio",
        error: error.message,
      };
    }
  }

  /**
   * Send SMS with automatic provider fallback
   */
  async sendSMS(phone, message, options = {}) {
    try {
      // Validate phone
      const validation = this.validatePhoneNumber(phone);
      if (!validation.valid) {
        return { success: false, error: validation.error };
      }

      // Check rate limit
      const rateCheck = this.checkRateLimit(validation.number);
      if (!rateCheck.allowed) {
        return {
          success: false,
          error: "Rate limit exceeded. Try again later.",
        };
      }

      // Truncate message for Ethiopian SMS (usually 160 chars)
      const truncatedMessage =
        message.length > 160 ? message.substring(0, 157) + "..." : message;

      const providerErrors = [];

      // Try EthioSMS first (native provider)
      let result = await this.sendViaEthioSMS(
        validation.number,
        truncatedMessage,
      );

      if (result.success) {
        this.recordMessage(validation.number);
        return { ...result, remaining: rateCheck.remaining - 1 };
      }

      if (result?.error) providerErrors.push(`EthioSMS: ${result.error}`);

      // Fallback to Twilio
      result = await this.sendViaTwilio(validation.number, truncatedMessage);

      if (result.success) {
        this.recordMessage(validation.number);
        return { ...result, remaining: rateCheck.remaining - 1 };
      }

      if (result?.error) providerErrors.push(`Twilio: ${result.error}`);

      return {
        success: false,
        error: providerErrors.length
          ? `All SMS providers failed (${providerErrors.join("; ")})`
          : "All SMS providers failed",
      };
    } catch (error) {
      console.error("SMS send error:", error.message);
      return { success: false, error: error.message };
    }
  }

  /**
   * Send case confirmation SMS
   */
  async sendCaseConfirmation(phone, caseData) {
    const caseId = caseData.caseId.split("-").pop().substring(0, 6);
    const name = (caseData.person?.name || "Person").substring(0, 15);

    const message = `Reunite: Case ${caseId} created. ${name} reported missing. Volunteers notified.`;

    return this.sendSMS(phone, message);
  }

  async sendCaseUpdate(phone, caseId, updateMessage = "A new update is available.") {
    const shortId = String(caseId || "").split("-").pop().substring(0, 6) || "case";
    const body = String(updateMessage || "A new update is available.").trim();
    const message = `Reunite update ${shortId}: ${body}`;

    return this.sendSMS(phone, message);
  }

  async broadcastMessage(message, caseId, language = "en") {
    // This would send to a list of emergency recipients
    // For now, use dummy recipient
    const recipient = process.env.EMERGENCY_SMS_RECIPIENT || "0911223344";

    return this.sendSMS(recipient, message);
  }

  /**
   * Send found notification SMS
   */
  async sendFoundNotification(phone, caseId, personName) {
    const shortId = caseId.split("-").pop().substring(0, 6);
    const name = (personName || "Missing person").substring(0, 20);
    const message = `Reunite: GOOD NEWS! ${name} from case ${shortId} has been FOUND SAFE. Thank you!`;

    return this.sendSMS(phone, message);
  }

  formatForDisplay(phone) {
    const validation = this.validatePhoneNumber(phone);
    return validation.valid ? validation.display : phone;
  }
}

export default new SMSGatewayService();
