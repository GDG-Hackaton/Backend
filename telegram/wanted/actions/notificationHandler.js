import { getBot } from '../../index.js';
import { WantedProfile } from '../../../modules/wanted/models/WantedProfile.js';
import { Markup } from 'telegraf';

class NotificationHandler {
  /**
   * Send claim notification to poster via Telegram
   */
  async sendClaimNotification(posterId, claim, claimantProfile) {
    try {
      const profile = await WantedProfile.findOne({ userId: posterId });
      
      if (!profile?.telegramId || !profile.privacySettings?.allowNotifications) {
        return false;
      }

      const bot = getBot();
      if (!bot) return false;

      const language = profile.preferredLanguage || 'en';
      
      const message = language === 'am'
        ? `📬 *አዲስ የይገባኛል ጥያቄ!*\n\n${claimantProfile.realName} ልጥፍዎን ጠይቀዋል።\n\nለመገምገም የሚከተለውን ይጫኑ፡`
        : `📬 *New Claim Received!*\n\n${claimantProfile.realName} has claimed your post.\n\nTap below to review:`;

      const keyboard = Markup.inlineKeyboard([
        [Markup.button.url(
          language === 'am' ? '📋 ገምግም' : '📋 Review',
          `${process.env.FRONTEND_URL}/wanted/claims/${claim._id}`
        )],
        [Markup.button.callback(
          language === 'am' ? '🔕 ለዚህ ልጥፍ ዝም በል' : '🔕 Mute for this post',
          `mute_claim_${claim._id}`
        )],
      ]);

      await bot.telegram.sendMessage(profile.telegramId, message, {
        parse_mode: 'Markdown',
        ...keyboard,
      });

      return true;
    } catch (error) {
      console.error('Failed to send claim notification:', error);
      return false;
    }
  }

  /**
   * Send approval notification to claimant
   */
  async sendApprovalNotification(claimantId, post) {
    try {
      const profile = await WantedProfile.findOne({ userId: claimantId });
      
      if (!profile?.telegramId || !profile.privacySettings?.allowNotifications) {
        return false;
      }

      const bot = getBot();
      if (!bot) return false;

      const language = profile.preferredLanguage || 'en';
      
      const message = language === 'am'
        ? `🎉 *የምስራች! ጥያቄዎ ጸድቋል!*\n\nአሁን ከ${post.posterProfile?.realName || 'ለጣፊው'} ጋር መወያየት ይችላሉ።`
        : `🎉 *Good News! Your claim was approved!*\n\nYou can now chat with ${post.posterProfile?.realName || 'the poster'}.`;

      const keyboard = Markup.inlineKeyboard([
        [Markup.button.url(
          language === 'am' ? '💬 ቻት ክፈት' : '💬 Open Chat',
          `${process.env.FRONTEND_URL}/wanted/chat/${post._id}`
        )],
      ]);

      await bot.telegram.sendMessage(profile.telegramId, message, {
        parse_mode: 'Markdown',
        ...keyboard,
      });

      return true;
    } catch (error) {
      console.error('Failed to send approval notification:', error);
      return false;
    }
  }

  /**
   * Send new message notification
   */
  async sendMessageNotification(userId, chatRoom, message) {
    try {
      const profile = await WantedProfile.findOne({ userId });
      
      if (!profile?.telegramId || !profile.privacySettings?.allowNotifications) {
        return false;
      }

      const bot = getBot();
      if (!bot) return false;

      const language = profile.preferredLanguage || 'en';
      
      const preview = message.type === 'text' 
        ? message.content.slice(0, 50) 
        : `[${message.type}]`;
      
      const notificationMessage = language === 'am'
        ? `💬 *አዲስ መልእክት*\n\n${preview}${message.content?.length > 50 ? '...' : ''}`
        : `💬 *New Message*\n\n${preview}${message.content?.length > 50 ? '...' : ''}`;

      const keyboard = Markup.inlineKeyboard([
        [Markup.button.url(
          language === 'am' ? '💬 ምላሽ ስጥ' : '💬 Reply',
          `${process.env.FRONTEND_URL}/wanted/chat/${chatRoom._id}`
        )],
      ]);

      await bot.telegram.sendMessage(profile.telegramId, notificationMessage, {
        parse_mode: 'Markdown',
        ...keyboard,
      });

      return true;
    } catch (error) {
      console.error('Failed to send message notification:', error);
      return false;
    }
  }
}

export default new NotificationHandler();
