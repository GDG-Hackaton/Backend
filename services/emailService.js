import nodemailer from 'nodemailer';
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
    this.transporter = null;
    this.templates = {};
    this.initialized = false;
    this.initializing = null;
    this.available = false;
  }

  async initialize() {
    if (this.initialized) {
      return this.available;
    }

    if (this.initializing) {
      return this.initializing;
    }

    this.initializing = this.initializeInternal();

    try {
      return await this.initializing;
    } finally {
      this.initializing = null;
    }
  }

  async initializeInternal() {
    try {
      await this.loadTemplates();

      if (env.isProduction) {
        if (!env.EMAIL_ENABLED) {
          logger.warn('SMTP credentials are not configured. Email sending is disabled.');
          this.initialized = true;
          this.available = false;
          return this.available;
        }

        this.transporter = nodemailer.createTransport({
          host: env.SMTP_HOST,
          port: env.SMTP_PORT,
          secure: env.SMTP_SECURE,
          auth: {
            user: env.SMTP_USER,
            pass: env.SMTP_PASS,
          },
        });

        await this.transporter.verify();
        this.available = true;
      } else {
        try {
          const testAccount = await nodemailer.createTestAccount();
          this.transporter = nodemailer.createTransport({
            host: 'smtp.ethereal.email',
            port: 587,
            secure: false,
            auth: {
              user: testAccount.user,
              pass: testAccount.pass,
            },
          });
          this.available = true;
          logger.info('Development email transport ready', { account: testAccount.user });
        } catch (error) {
          this.transporter = nodemailer.createTransport({ jsonTransport: true });
          this.available = true;
          logger.warn(
            'Unable to initialize Ethereal email transport. Using local JSON email transport.',
            { error: error.message },
          );
        }
      }

      this.initialized = true;
      return this.available;
    } catch (error) {
      this.initialized = true;
      this.available = false;
      this.transporter = null;
      logger.error('Email service initialization failed', {
        error: error.message,
        stack: error.stack,
      });
      return this.available;
    }
  }

  async loadTemplates() {
    if (Object.keys(this.templates).length > 0) {
      return;
    }

    const templateDir = path.join(__dirname, '../templates/email');
    const templates = [
      'claim-notification',
      'claim-approved',
      'claim-rejected',
      'new-message',
      'verification-code',
      'welcome',
      'password-reset',
      'reconnection-celebration',
    ];

    for (const name of templates) {
      try {
        const htmlPath = path.join(templateDir, `${name}.html`);
        const textPath = path.join(templateDir, `${name}.txt`);

        const html = await fs.readFile(htmlPath, 'utf-8');
        const text = await fs.readFile(textPath, 'utf-8').catch(() => null);

        this.templates[name] = {
          html: handlebars.compile(html),
          text: text ? handlebars.compile(text) : null,
        };
      } catch (error) {
        logger.warn(`Failed to load email template ${name}`, { error: error.message });
      }
    }
  }

  async sendEmail({ to, subject, template, data, language = 'en', html, text, from }) {
    try {
      await this.initialize();

      if (!this.available || !this.transporter) {
        const message = 'Email transport is not available';
        logger.warn(message, { to, subject, template });
        return { success: false, error: message };
      }

      const templateData = {
        ...data,
        language,
        year: new Date().getFullYear(),
        appName: language === 'am' ? 'Falagiye' : 'Falagiye',
        frontendUrl: env.FRONTEND_URL,
        supportEmail: env.SUPPORT_EMAIL,
        amharic: language === 'am',
      };

      let compiledHtml = html;
      let compiledText = text;

      if (template) {
        const compiledTemplate = this.templates[template];

        if (!compiledTemplate) {
          throw new Error(`Template ${template} not found`);
        }

        compiledHtml = compiledTemplate.html(templateData);
        compiledText = compiledTemplate.text ? compiledTemplate.text(templateData) : undefined;
      }

      if (!compiledHtml && !compiledText) {
        throw new Error('Either template or raw html/text content is required');
      }

      const info = await this.transporter.sendMail({
        from: from || `"${templateData.appName}" <${env.EMAIL_FROM}>`,
        to,
        subject,
        html: compiledHtml,
        text: compiledText,
      });

      if (!env.isProduction) {
        const previewUrl = nodemailer.getTestMessageUrl(info);
        logger.info('Email sent', {
          to,
          subject,
          previewUrl: previewUrl || null,
        });
      }

      return { success: true, messageId: info.messageId };
    } catch (error) {
      logger.error('Failed to send email', {
        error: error.message,
        stack: error.stack,
        to,
        subject,
        template,
      });
      return { success: false, error: error.message };
    }
  }

  async sendClaimNotification({ to, posterName, postTitle, postUrl, claimId, language = 'en' }) {
    const safePostTitle = postTitle || 'Falagiye Post';
    const subject =
      language === 'am'
        ? `New Claim on Your Post - ${safePostTitle.slice(0, 30)}...`
        : `New Claim on Your Post - ${safePostTitle.slice(0, 30)}...`;

    return this.sendEmail({
      to,
      subject,
      template: 'claim-notification',
      data: {
        posterName,
        postTitle: safePostTitle,
        postUrl,
        claimId,
        reviewUrl: `${env.FRONTEND_URL}/wanted/claims/${claimId}`,
      },
      language,
    });
  }

  async sendClaimApproved({ to, claimantName, postTitle, chatUrl, language = 'en' }) {
    const subject = language === 'am' ? 'Your Claim Was Approved' : 'Your Claim Was Approved';

    return this.sendEmail({
      to,
      subject,
      template: 'claim-approved',
      data: {
        claimantName,
        postTitle,
        chatUrl,
      },
      language,
    });
  }

  async sendClaimRejected({ to, claimantName, postTitle, language = 'en' }) {
    const subject = language === 'am' ? 'Update on Your Claim' : 'Update on Your Claim';

    return this.sendEmail({
      to,
      subject,
      template: 'claim-rejected',
      data: {
        claimantName,
        postTitle,
        browseUrl: `${env.FRONTEND_URL}/wanted`,
      },
      language,
    });
  }

  async sendNewMessageNotification({ to, recipientName, senderName, messagePreview, chatUrl, language = 'en' }) {
    const subject =
      language === 'am'
        ? `New Message from ${senderName}`
        : `New Message from ${senderName}`;

    return this.sendEmail({
      to,
      subject,
      template: 'new-message',
      data: {
        recipientName,
        senderName,
        messagePreview,
        chatUrl,
      },
      language,
    });
  }

  async sendVerificationCode({ to, code, language = 'en' }) {
    const subject = language === 'am' ? 'Your Verification Code' : 'Your Verification Code';

    return this.sendEmail({
      to,
      subject,
      template: 'verification-code',
      data: { code },
      language,
    });
  }

  async sendWelcome({ to, name, language = 'en' }) {
    const subject = language === 'am' ? 'Welcome to Falagiye' : 'Welcome to Falagiye';

    return this.sendEmail({
      to,
      subject,
      template: 'welcome',
      data: {
        name,
        createPostUrl: `${env.FRONTEND_URL}/wanted/create`,
        browseUrl: `${env.FRONTEND_URL}/wanted`,
      },
      language,
    });
  }

  async sendReconnectionCelebration({ to, name, postTitle, successStory, language = 'en' }) {
    const subject =
      language === 'am'
        ? "Congratulations! You've Reconnected!"
        : "Congratulations! You've Reconnected!";

    return this.sendEmail({
      to,
      subject,
      template: 'reconnection-celebration',
      data: {
        name,
        postTitle,
        successStory,
        shareStoryUrl: `${env.FRONTEND_URL}/wanted/stories/share`,
      },
      language,
    });
  }
}

const emailService = new EmailService();

export const initializeEmailService = async () => emailService.initialize();
export default emailService;
