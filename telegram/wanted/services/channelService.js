// server/telegram/wanted/services/channelService.js
import { getBot } from '../../index.js';
import { Markup } from 'telegraf';

class ChannelService {
  /**
   * Post new wanted post to channel
   */
  async broadcastNewPost(post, posterProfile) {
    try {
      const bot = getBot();
      if (!bot) return false;

      const channelId = process.env.TELEGRAM_CHANNEL_ID;
      
      // Format memory preview
      const memory = post.memoryText?.en || post.memoryText?.am || '';
      const preview = memory.slice(0, 200) + (memory.length > 200 ? '...' : '');
      
      // Category emoji mapping
      const categoryEmoji = {
        childhood_friend: '🧸',
        old_neighbor: '🏠',
        former_colleague: '💼',
        school_friend: '📚',
        community_member: '🤝',
        event_connection: '🎉',
        family_connection: '👨‍👩‍👧‍👦',
        other: '💫',
      };

      const emoji = categoryEmoji[post.category] || '🔍';
      
      const message = 
        `${emoji} *አዲስ ፍለጋ | New Search*\n\n` +
        `📍 *${post.city}${post.country ? `, ${post.country}` : ''}*\n` +
        `📅 *${post.year}*\n` +
        `👤 *${posterProfile.realName || 'Anonymous'}*\n\n` +
        `📝 *ትዝታ | Memory:*\n${preview}\n\n` +
        `✨ *ማገናኘት ይችላሉ? | Can you help reconnect?*`;

      const keyboard = Markup.inlineKeyboard([
        [
          Markup.button.url(
            '🔗 ልጥፉን ይመልከቱ | View Post', 
            `${process.env.FRONTEND_URL}/wanted/post/${post._id}`
          )
        ],
        [
          Markup.button.url(
            '🤖 @reunite_bot', 
            `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}`
          ),
          Markup.button.callback(
            '📤 አጋራ | Share', 
            `share_channel_${post._id}`
          )
        ]
      ]);

      const sent = await bot.telegram.sendMessage(channelId, message, {
        parse_mode: 'Markdown',
        ...keyboard,
        disable_web_page_preview: false,
      });

      // Return message ID for future updates
      return sent.message_id;
    } catch (error) {
      console.error('Failed to broadcast to channel:', error);
      return null;
    }
  }

  /**
   * Update channel post when claimed
   */
  async broadcastClaimUpdate(post, claimantProfile) {
    try {
      if (!post.channelMessageId) return false;

      const bot = getBot();
      if (!bot) return false;

      const channelId = process.env.TELEGRAM_CHANNEL_ID;
      
      const message = 
        `🔔 *ልጥፍ ተጠይቋል | Post Claimed*\n\n` +
        `📍 ${post.city}, ${post.year}\n` +
        `👤 *${claimantProfile.realName}* የይገባኛል ጥያቄ አቅርበዋል\n\n` +
        `✨ *በቅርቡ ዳግም መገናኘት ይችላሉ!*\n` +
        `✨ *Reconnection might happen soon!*`;

      const keyboard = Markup.inlineKeyboard([
        [Markup.button.url(
          '🔗 ልጥፉን ይመልከቱ | View Post',
          `${process.env.FRONTEND_URL}/wanted/post/${post._id}`
        )]
      ]);

      // Reply to original channel message
      await bot.telegram.sendMessage(channelId, message, {
        parse_mode: 'Markdown',
        reply_to_message_id: post.channelMessageId,
        ...keyboard,
      });

      return true;
    } catch (error) {
      console.error('Failed to broadcast claim update:', error);
      return false;
    }
  }

  /**
   * Announce successful reconnection
   */
  async broadcastReconnection(post, successStory) {
    try {
      const bot = getBot();
      if (!bot) return false;

      const channelId = process.env.TELEGRAM_CHANNEL_ID;
      
      const message = 
        `🎉 *ዳግም ተገናኝተዋል! | REUNITED!* 🎉\n\n` +
        `📍 ${post.city}, ${post.year}\n\n` +
        `❤️ *ሌላ የተሳካ ዳግም ግንኙነት!*\n` +
        `❤️ *Another successful reconnection!*\n\n` +
        (successStory?.story ? 
          `📖 *ታሪክ | Story:*\n${successStory.story.slice(0, 200)}...\n\n` : '') +
        `🌟 *እርስዎም የሚፈልጉትን ሰው ያግኙ!*\n` +
        `🌟 *Find who you're looking for too!*`;

      const keyboard = Markup.inlineKeyboard([
        [
          Markup.button.url(
            '📝 ልጥፍ ይፍጠሩ | Create Post',
            `${process.env.FRONTEND_URL}/wanted/create`
          ),
          Markup.button.url(
            '🔍 አሁን ይፈልጉ | Search Now',
            `${process.env.FRONTEND_URL}/wanted`
          )
        ]
      ]);

      // Send as new message (not reply) for celebration
      await bot.telegram.sendMessage(channelId, message, {
        parse_mode: 'Markdown',
        ...keyboard,
      });

      return true;
    } catch (error) {
      console.error('Failed to broadcast reconnection:', error);
      return false;
    }
  }

  /**
   * Daily summary of active posts
   */
  async broadcastDailySummary() {
    try {
      const bot = getBot();
      if (!bot) return false;

      const channelId = process.env.TELEGRAM_CHANNEL_ID;
      const { WantedPost } = await import('../../../modules/wanted/models/WantedPost.js');
      
      const [activeCount, todayCount, totalReunited] = await Promise.all([
        WantedPost.countDocuments({ status: 'active' }),
        WantedPost.countDocuments({ 
          status: 'active',
          createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
        }),
        WantedPost.countDocuments({ status: 'reconnected' }),
      ]);

      const message = 
        `📊 *ዕለታዊ ማጠቃለያ | Daily Summary*\n\n` +
        `🔍 *ንቁ ፍለጋዎች | Active Searches:* ${activeCount}\n` +
        `🆕 *ዛሬ የተጨመሩ | Added Today:* ${todayCount}\n` +
        `🎉 *አጠቃላይ የተገናኙ | Total Reunited:* ${totalReunited}\n\n` +
        `💫 *እርስዎም ሊረዱ ይችላሉ! አሁኑኑ ያስሱ*\n` +
        `💫 *You can help! Browse now*`;

      const keyboard = Markup.inlineKeyboard([
        [
          Markup.button.url(
            '🔍 አሁን ያስሱ | Browse Now',
            `${process.env.FRONTEND_URL}/wanted`
          ),
          Markup.button.url(
            '🤖 @reunite_bot',
            `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}`
          )
        ]
      ]);

      await bot.telegram.sendMessage(channelId, message, {
        parse_mode: 'Markdown',
        ...keyboard,
      });

      return true;
    } catch (error) {
      console.error('Failed to broadcast daily summary:', error);
      return false;
    }
  }
}

export default new ChannelService();
