import { Resend } from 'resend';
import fs from 'fs/promises';
import path from 'path';
import handlebars from 'handlebars';
import { fileURLToPath } from 'url';
import { env } from '../config/env.js';
import logger from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class EmailService {
  constructor() {
    this.resend = null;
    this.templates = {};
    this.available = false;
    this.sendEmail = this.send.bind(this);
    if (process.env.RESEND_API_KEY) {
      this.resend = new Resend(process.env.RESEND_API_KEY);
      this.available = true;
      console.log('📧 Email service ready (Resend)');
    } else {
      console.log('⚠️ Email disabled — RESEND_API_KEY not set');
    }
  }

  async loadTemplates() {
    if (Object.keys(this.templates).length > 0) return;

    const dir = path.join(__dirname, '../templates/email');
    const names = [
      'claim-notification', 'claim-approved', 'claim-rejected',
      'new-message', 'verification-code', 'welcome',
      'password-reset', 'reconnection-celebration',
    ];

    for (const name of names) {
      try {
        const html = await fs.readFile(path.join(dir, `${name}.html`), 'utf-8');
        this.templates[name] = handlebars.compile(html);
      } catch (err) {
        logger.warn(`Template "${name}" not loaded`);
      }
    }
  }

  async send({ to, subject, template, data = {}, language = 'en', html }) {
    if (!this.available) {
      logger.warn('Email skipped — not configured');
      return { success: false, error: 'Email not configured' };
    }

    await this.loadTemplates();

    const vars = {
      ...data,
      language,
      year: new Date().getFullYear(),
      appName: 'Reunite',
      frontendUrl: env.FRONTEND_URL || 'https://reunite-together.vercel.app',
      supportEmail: 'support@reunite.com',
      amharic: language === 'am',
    };

    let htmlBody = html;
    if (template && this.templates[template]) {
      htmlBody = this.templates[template](vars);
    }

    try {
      const result = await this.resend.emails.send({
        from: env.EMAIL_FROM || 'Reunite <onboarding@resend.dev>',
        to,
        subject,
        html: htmlBody,
      });

      console.log('📧 Email sent:', result.id);
      return { success: true, messageId: result.id };
    } catch (error) {
      logger.error('Email failed:', { error: error.message });
      return { success: false, error: error.message };
    }
  }

  async sendClaimNotification({ to, posterName, postTitle, postUrl, claimId, language = 'en' }) {
    return this.send({
      to,
      subject: `📬 New claim on your post`,
      template: 'claim-notification',
      data: { posterName, postTitle, postUrl, claimId, reviewUrl: `${env.FRONTEND_URL}/wanted/claims/${claimId}` },
      language,
    });
  }

  async sendClaimApproved({ to, claimantName, postTitle, chatUrl, language = 'en' }) {
    return this.send({
      to,
      subject: `🎉 Your claim was approved!`,
      template: 'claim-approved',
      data: { claimantName, postTitle, chatUrl },
      language,
    });
  }

  async sendClaimRejected({ to, claimantName, postTitle, language = 'en' }) {
    return this.send({
      to,
      subject: `Update on your claim`,
      template: 'claim-rejected',
      data: { claimantName, postTitle, browseUrl: `${env.FRONTEND_URL}/wanted` },
      language,
    });
  }

  async sendNewMessage({ to, recipientName, senderName, messagePreview, chatUrl, language = 'en' }) {
    return this.send({
      to,
      subject: `💬 New message from ${senderName}`,
      template: 'new-message',
      data: { recipientName, senderName, messagePreview, chatUrl },
      language,
    });
  }

  async sendVerificationCode({ to, code, language = 'en' }) {
    return this.send({
      to,
      subject: `🔐 Verification code: ${code}`,
      template: 'verification-code',
      data: { code },
      language,
    });
  }

  async sendWelcome({ to, name, language = 'en' }) {
    return this.send({
      to,
      subject: `Welcome to Reunite!`,
      template: 'welcome',
      data: { name, createPostUrl: `${env.FRONTEND_URL}/wanted/create`, browseUrl: `${env.FRONTEND_URL}/wanted` },
      language,
    });
  }

  async sendReconnectionCelebration({ to, name, postTitle, successStory, language = 'en' }) {
    return this.send({
      to,
      subject: `🎊 You've reconnected!`,
      template: 'reconnection-celebration',
      data: { name, postTitle, successStory, shareStoryUrl: `${env.FRONTEND_URL}/wanted/stories/share` },
      language,
    });
  }
}
export default new EmailService();
