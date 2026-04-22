import emailService from './emailService.js';
import notificationHandler from '../telegram/wanted/actions/notificationHandler.js';
import { WantedProfile } from '../modules/wanted/models/WantedProfile.js';
import logger from '../utils/logger.js';

class NotificationService {
  constructor() {
    this.supportedTypes = new Set([
      'claim_notification',
      'claim_approved',
      'claim_rejected',
      'new_message',
      'verification_code',
      'welcome',
      'reconnection',
    ]);
  }

  enrichNotificationData(profile, type, data, language) {
    const enrichedData = {
      ...data,
      language,
    };

    if (type === 'claim_notification' && !enrichedData.posterName) {
      enrichedData.posterName = profile.realName || profile.displayName || 'Falagiye user';
    }

    if (
      (type === 'claim_approved' || type === 'claim_rejected') &&
      !enrichedData.claimantName
    ) {
      enrichedData.claimantName = profile.realName || profile.displayName || 'Falagiye user';
    }

    return enrichedData;
  }

  async sendNotification(userId, { type, data = {} }) {
    if (!userId) {
      throw new Error('NOTIFICATION_USER_ID_REQUIRED');
    }

    if (!this.supportedTypes.has(type)) {
      throw new Error(`UNSUPPORTED_NOTIFICATION_TYPE:${type}`);
    }

    try {
      const profile = await WantedProfile.findOne({ userId }).populate('userId', 'email');
      const baseResult = {
        email: false,
        telegram: false,
        skipped: [],
      };

      if (!profile) {
        logger.warn('Notification skipped because profile was not found', { userId, type });
        return { ...baseResult, skipped: ['profile_not_found'] };
      }

      const notificationsAllowed = profile.privacySettings?.allowNotifications !== false;

      if (!notificationsAllowed) {
        logger.info('Notification skipped because user disabled notifications', { userId, type });
        return { ...baseResult, skipped: ['notifications_disabled'] };
      }

      const language = profile.preferredLanguage || 'en';
      const enrichedData = this.enrichNotificationData(profile, type, data, language);
      const results = { ...baseResult };

      if (profile.userId?.email) {
        results.email = await this.sendEmailNotification(profile.userId.email, type, enrichedData);
      } else {
        results.skipped.push('email_unavailable');
      }

      if (profile.telegramId) {
        results.telegram = await this.sendTelegramNotification(type, {
          ...enrichedData,
          telegramId: profile.telegramId,
          userId: userId.toString(),
        });
      } else {
        results.skipped.push('telegram_unavailable');
      }

      if (!results.email && !results.telegram) {
        logger.warn('Notification was not delivered to any channel', {
          userId,
          type,
          skipped: results.skipped,
        });
      }

      return results;
    } catch (error) {
      logger.error('Failed to send notification', { error: error.message, stack: error.stack, userId, type });
      return { email: false, telegram: false, skipped: ['send_failed'] };
    }
  }

  async sendEmailNotification(email, type, data) {
    const handlers = {
      claim_notification: () => emailService.sendClaimNotification({ to: email, ...data }),
      claim_approved: () => emailService.sendClaimApproved({ to: email, ...data }),
      claim_rejected: () => emailService.sendClaimRejected({ to: email, ...data }),
      new_message: () => emailService.sendNewMessageNotification({ to: email, ...data }),
      verification_code: () => emailService.sendVerificationCode({ to: email, ...data }),
      welcome: () => emailService.sendWelcome({ to: email, ...data }),
      reconnection: () => emailService.sendReconnectionCelebration({ to: email, ...data }),
    };

    const handler = handlers[type];

    if (!handler) {
      logger.warn('Email notification skipped because handler was not found', { email, type });
      return false;
    }

    const result = await handler();
    return result.success;
  }

  async sendTelegramNotification(type, data) {
    const handlers = {
      claim_notification: () =>
        data.posterId && data.claim && data.claimantProfile
          ? notificationHandler.sendClaimNotification(data.posterId, data.claim, data.claimantProfile)
          : false,
      claim_approved: () =>
        data.claimantId && data.post
          ? notificationHandler.sendApprovalNotification(data.claimantId, data.post)
          : false,
      new_message: () =>
        data.userId && data.chatRoom && data.message
          ? notificationHandler.sendMessageNotification(data.userId, data.chatRoom, data.message)
          : false,
    };

    const handler = handlers[type];

    if (!handler) {
      logger.info('Telegram notification skipped because the type has no Telegram handler', {
        type,
      });
      return false;
    }

    return handler();
  }

  async sendBulkNotification(userIds, { type, data }) {
    const results = [];

    for (const userId of userIds) {
      const result = await this.sendNotification(userId, { type, data });
      results.push({ userId, ...result });
    }

    return results;
  }
}

export default new NotificationService();
