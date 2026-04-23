import nodemailer from "nodemailer";
import { logger } from "../utils/logger.js";

class EmailService {
  constructor() {
    this.transporter = null;
    this.isConfigured = false;
  }

  async initialize() {
    if (this.transporter || this.isConfigured) {
      return;
    }

    const host = process.env.SMTP_HOST || process.env.EMAIL_HOST;
    const port = parseInt(
      process.env.SMTP_PORT || process.env.EMAIL_PORT || "587",
      10,
    );
    const user = process.env.SMTP_USER || process.env.EMAIL_USER;
    const pass = process.env.SMTP_PASS || process.env.EMAIL_PASS;

    if (!host || !user || !pass) {
      logger.warn(
        "Email service not configured (set SMTP_* or EMAIL_* variables)",
      );
      this.isConfigured = false;
      return;
    }

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });

    try {
      await this.transporter.verify();
      this.isConfigured = true;
      logger.info("Email service initialized");
    } catch (error) {
      this.transporter = null;
      this.isConfigured = false;
      logger.error("Email service verification failed", {
        message: error.message,
      });
    }
  }

  async sendMail({ to, subject, text, html }) {
    await this.initialize();

    if (!this.transporter) {
      return { success: false, error: "Email service not configured" };
    }

    try {
      const result = await this.transporter.sendMail({
        from:
          process.env.SMTP_FROM ||
          process.env.EMAIL_FROM ||
          process.env.SMTP_USER ||
          process.env.EMAIL_USER,
        to,
        subject,
        text,
        html,
      });

      return { success: true, messageId: result.messageId };
    } catch (error) {
      logger.error("Email send failed", { message: error.message });
      return { success: false, error: error.message };
    }
  }

  async sendCaseAlert(to, caseData) {
    const subject = `Reunite Alert: ${caseData.person?.name || "Missing person"}`;
    const text = [
      "A missing person alert has been created.",
      `Case ID: ${caseData.caseId}`,
      `Priority: ${caseData.priority?.level || "MEDIUM"}`,
      `Last Seen: ${caseData.lastSeen?.address || "Unknown"}`,
      `Summary: ${caseData.aiData?.summary || caseData.person?.description || "No summary"}`,
    ].join("\n");

    return this.sendMail({ to, subject, text });
  }
}

export const emailService = new EmailService();
