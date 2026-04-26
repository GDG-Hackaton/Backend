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

  async sendEmail(payload) {
    return this.sendMail(payload);
  }

  buildHtmlEmail(title, lines = [], ctaLabel = "", ctaUrl = "") {
    const body = lines
      .filter(Boolean)
      .map((line) => `<p style="margin: 0 0 12px;">${line}</p>`)
      .join("");

    const cta = ctaLabel && ctaUrl
      ? `<p style="margin-top: 20px;"><a href="${ctaUrl}" style="display: inline-block; background: #1f4fd1; color: #ffffff; padding: 12px 18px; text-decoration: none; border-radius: 8px;">${ctaLabel}</a></p>`
      : "";

    return `
      <div style="font-family: Arial, sans-serif; max-width: 640px; margin: 0 auto; padding: 24px; background: #f7f9fc; color: #1f2937;">
        <div style="background: #ffffff; border-radius: 12px; padding: 24px; border: 1px solid #e5e7eb;">
          <h2 style="margin: 0 0 16px;">${title}</h2>
          ${body}
          ${cta}
        </div>
      </div>
    `;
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

  async sendClaimNotification({
    to,
    claimantName = "Someone",
    postTitle = "your post",
    message = "",
    reviewUrl = "",
  }) {
    const subject = "New claim on your post";
    const lines = [
      `${claimantName} submitted a connection claim for ${postTitle}.`,
      message ? `Message: ${message}` : "",
    ];

    return this.sendMail({
      to,
      subject,
      text: lines.filter(Boolean).join("\n"),
      html: this.buildHtmlEmail(subject, lines, "Review claim", reviewUrl),
    });
  }

  async sendClaimApproved({ to, postTitle = "your post", chatUrl = "" }) {
    const subject = "Your claim was approved";
    const lines = [
      `Good news. Your claim for ${postTitle} was approved.`,
      "You can continue the conversation in the private chat room.",
    ];

    return this.sendMail({
      to,
      subject,
      text: lines.join("\n"),
      html: this.buildHtmlEmail(subject, lines, "Open chat", chatUrl),
    });
  }

  async sendClaimRejected({ to, postTitle = "your post", reason = "" }) {
    const subject = "Your claim was not approved";
    const lines = [
      `Your claim for ${postTitle} was not approved.`,
      reason ? `Reason: ${reason}` : "",
    ];

    return this.sendMail({
      to,
      subject,
      text: lines.filter(Boolean).join("\n"),
      html: this.buildHtmlEmail(subject, lines),
    });
  }

  async sendNewMessageNotification({
    to,
    senderName = "Someone",
    preview = "",
    chatUrl = "",
  }) {
    const subject = "You have a new message";
    const lines = [
      `${senderName} sent you a new message on Reunite.`,
      preview ? `Preview: ${preview}` : "",
    ];

    return this.sendMail({
      to,
      subject,
      text: lines.filter(Boolean).join("\n"),
      html: this.buildHtmlEmail(subject, lines, "Open chat", chatUrl),
    });
  }

  async sendVerificationCode({ to, code = "" }) {
    const subject = "Your verification code";
    const lines = [
      "Use the code below to verify your account.",
      code ? `Code: ${code}` : "",
    ];

    return this.sendMail({
      to,
      subject,
      text: lines.filter(Boolean).join("\n"),
      html: this.buildHtmlEmail(subject, lines),
    });
  }

  async sendWelcome({ to, name = "there" }) {
    const subject = "Welcome to Reunite";
    const lines = [
      `Hi ${name}, welcome to Reunite.`,
      "Your account is ready and you can now use the platform.",
    ];

    return this.sendMail({
      to,
      subject,
      text: lines.join("\n"),
      html: this.buildHtmlEmail(subject, lines),
    });
  }

  async sendReconnectionCelebration({
    to,
    postTitle = "your post",
    storyUrl = "",
  }) {
    const subject = "A reconnection was completed";
    const lines = [
      `A reconnection has been recorded for ${postTitle}.`,
      "Thank you for helping make that happen.",
    ];

    return this.sendMail({
      to,
      subject,
      text: lines.join("\n"),
      html: this.buildHtmlEmail(subject, lines, "View story", storyUrl),
    });
  }
}

export const emailService = new EmailService();
export default emailService;
