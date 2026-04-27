import axios from 'axios';
import { env } from '../config/env.js';
import logger from '../utils/logger.js';

class TelegramChannelService {
  get isConfigured() {
    return Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHANNEL_ID);
  }
  
  /**
   * Send message to channel
   */
  async sendToChannel(text, options = {}) {
    if (!this.isConfigured) {
      logger.warn('Telegram not configured; skipping channel post');
      return null;
    }

    try {
      const response = await axios.post(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          chat_id: env.TELEGRAM_CHANNEL_ID,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: false,
          link_preview_options: {
            is_disabled: false,
            prefer_large_media: true,
            show_above_text: true,
          },
          ...options,
        }
      );
      
      logger.info('Posted message to Telegram channel', {
        messageId: response.data.result?.message_id,
      });
      return response.data.result;
    } catch (error) {
      logger.error('Failed to post to Telegram channel', {
        error: error.response?.data?.description || error.message,
      });
      return null;
    }
  }

  /**
   * Format and post new wanted post
   */
  async postNewWantedPost(post, profile) {
    const personName = post.personDetails?.personName || 'Someone';
    const nickname = post.personDetails?.nickname ? `"${post.personDetails.nickname}"` : '';
    const city = post.city || 'Unknown City';
    const country = post.country || '';
    const location = country ? `${city}, ${country}` : city;
    const year = post.year || '';
    const timeframe = post.timeframe ? ` (${post.timeframe})` : '';
    const memory = (post.memoryText?.en || post.memoryText?.am || '').slice(0, 200);
    const postUrl = `${env.FRONTEND_URL}/wanted/post/${post._id}`;
    const browseUrl = `${env.FRONTEND_URL}/wanted`;
    
  //  poster name
    const posterName = profile?.realName || 'A community member';

    const categoryLabels = {
      childhood_friend: ' Childhood Friend | የልጅነት ጓደኛ ',
      old_neighbor: ' Old Neighbor | የቀድሞ ጎረቤት',
      former_colleague: ' Former Colleague | የቀድሞ የስራ ባልደረባ',
      school_friend: 'School Friend | የትምህርት ቤት ጓደኛ',
      community_member: ' Community | አብሮ አደግ ',
      event_connection: ' Met at Event | ኤቨንት ላይ የተዋወቅን',
      family_connection: ' Family | የቤተሰብ ግንኙነት',
      other: ' Other | ሌላ',
    };

    const category = categoryLabels[post.category] || '💫 Other | ሌላ';

    const message = [
      // ── HEADER ──
      `🆕 <b>አዲስ ፍለጋ | NEW SEARCH</b>`,
      ``,
      // ── PERSON INFO ──
      ` <b> ፈላጊ ${posterName}</b> is looking for`
      ,
      ` <b>ተፈላጊ ${personName}</b>${nickname ? ' ' + nickname : ''}`,
      ` ${category}`,
      ` ${location}`,
      ` ${year}${timeframe}`,
      ``,
      // ── MEMORY ──
      ` <b>ያጋሩት ትዝታ |Shared Memory:</b>`,
      `<i>"${memory}${post.memoryText?.en?.length > 200 ? '...' : ''}"</i>`,
      ``,
      // ── CLICKABLE BUTTON ──
      ` <a href="${postUrl}">👆 ሙሉውን ለመመልከት | View This Post</a>`,
      ``,
      // ── SECONDARY LINK ──
      ` <a href="${browseUrl}">ሁሉንም ፍለጋዎችን ለማየት | Browse All Posts</a>`,
      ``,
      // ── HASHTAGS ──
      `#Felagiye #Reunite #${city.replace(/\s+/g, '_')} #Ethiopia`,
    ].join('\n');

    return this.sendToChannel(message, {
      link_preview_options: {
        is_disabled: false,
      }
    });
  }

  /**
   * Post reconnection celebration
   */
  async postReconnection(post, successStory) {
    const personName = post.personDetails?.personName || 'Someone';
    const city = post.city || '';
    const year = post.year || '';
    const postUrl = `${env.FRONTEND_URL}/wanted/post/${post._id}`;
    const browseUrl = `${env.FRONTEND_URL}/wanted`;
    const story = successStory?.story?.en || successStory?.story?.am || '';
    
    const message = [
      // ── CELEBRATION HEADER ──
      `🎉 <b>ዳግም የተገናኙ!</b>`,
      `🎉 <b>REUNITED!</b>`,
      ``,
      // ── DETAILS ──
      ` <b>${personName}</b> የሚፈልጉትን ሰው አግኝተዋል!`,
      ` <b>${personName}</b> has been reunited!`,
      ``,
      ` ${city}, ${year}`,
      ``,
      // ── STORY ──
      story ? ` <i>"${story.slice(0, 250)}${story.length > 250 ? '...' : ''}"</i>` : '',
      story ? `` : '',
      // ── CTA ──
      ` <b>እርስዎም የሚፈልጉትን ሰው ያግኙ!</b>`,
      `<b>Find who you're looking for too!</b>`,
      ``,
      // ── CLICKABLE LINKS ──
      ` <a href="${postUrl}"> ሙሉውን ታሪክ ያንብቡ | Read Full Story</a>`,
      ` <a href="${browseUrl}">ሌሎችንም ያስሱ | Browse Posts</a>`,
      ``,
      // ── HASHTAGS ──
      `#Reunited #Success #Felagiye #Hope`,
    ].join('\n');

    return this.sendToChannel(message);
  }

  /**
   * Post daily summary
   */
  async postDailySummary() {
    const { WantedPost } = await import('../modules/wanted/models/WantedPost.js');
    const { WantedProfile } = await import('../modules/wanted/models/WantedProfile.js');
    
    const [activeCount, todayCount, totalReunited, totalProfiles] = await Promise.all([
      WantedPost.countDocuments({ status: 'active' }),
      WantedPost.countDocuments({ 
        status: 'active',
        createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
      }),
      WantedPost.countDocuments({ status: 'reconnected' }),
      WantedProfile.countDocuments(),
    ]);

    const successRate = activeCount > 0 
      ? Math.round((totalReunited / (activeCount + totalReunited)) * 100) 
      : 0;

    const message = [
      // ── HEADER ──
      ` <b>ዕለታዊ ማጠቃለያ | DAILY SUMMARY</b>`,
      ` ${new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`,
      ``,
      // ── STATS ──
      `🔍 <b>ፍለጋ ላይ ያሉ | Active:</b> ${activeCount}`,
      `🆕 <b>ዛሬ የተጨመሩ | New Today:</b> ${todayCount}`,
      ` <b>የተገናኙ | Reunited:</b> ${totalReunited}`,
      ` <b>አባላት | Members:</b> ${totalProfiles}`,
      ` <b>የስኬት መጠን | Success Rate:</b> ${successRate}%`,
      ``,
      // ── FEATURED POSTS ──
      ` <b>የቅርብ ጊዜ ፍለጋዎች | Recent Searches:</b>`,
    ].join('\n');

    // Add recent posts
    const recentPosts = await WantedPost.find({ status: 'active' })
      .sort({ createdAt: -1 })
      .limit(3)
      .lean();

    let fullMessage = message;
    
    if (recentPosts.length > 0) {
      recentPosts.forEach((p, i) => {
        const name = p.personDetails?.personName || 'Someone';
        const city = p.city || '';
        const url = `${env.FRONTEND_URL}/wanted/post/${p._id}`;
        fullMessage += `\n${i + 1}. <a href="${url}">${name}</a> - ${city}`;
      });
    }

    fullMessage += [
      ``,
      `💫 <b>እርስዎም የኛ አባል በመሆን ሰዎችን ማገናኘት ይችላሉ!</b>`,
      `💫 <b>You can help reconnect people!</b>`,
      ``,
      `🔗 <a href="${env.FRONTEND_URL}/wanted"> አሁኑኑ ያስሱ </a> | <a href="${env.FRONTEND_URL}/wanted">Browse Now</a>`,
      ``,
      `#Felagiye #DailyStats #Reunite`,
    ].join('\n');

    return this.sendToChannel(fullMessage);
  }
}

export default new TelegramChannelService();
