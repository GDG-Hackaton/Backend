import axios from "axios";
import { env } from "../config/env.js";
import logger from "../utils/logger.js";

class TelegramChannelService {
  escapeHtml(value = "") {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  getFrontendUrl(path = "") {
    const base = String(env.FRONTEND_URL || "").replace(/\/+$/, "");
    const normalizedPath = path ? `/${String(path).replace(/^\/+/, "")}` : "";
    return `${base}${normalizedPath}`;
  }

  buildWantedLinks(postId) {
    return {
      postUrl: this.getFrontendUrl(`/wanted/post/${postId}`),
      browseUrl: this.getFrontendUrl("/wanted"),
    };
  }

  buildWantedReplyMarkup(postUrl, browseUrl) {
    return {
      inline_keyboard: [
        [{ text: "ሙሉውን ለመመልከት | View This Post", url: postUrl }],
        [{ text: "ሁሉንም ፍለጋዎችን ለማየት | Browse All Posts", url: browseUrl }],
      ],
    };
  }

  buildBrowseReplyMarkup(browseUrl) {
    return {
      inline_keyboard: [[{ text: "አሁኑኑ ያስሱ | Browse Now", url: browseUrl }]],
    };
  }

  get isConfigured() {
    return Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHANNEL_ID);
  }

  async sendToChannel(text, options = {}) {
    if (!this.isConfigured) {
      logger.warn("Telegram not configured; skipping channel post");
      return null;
    }

    try {
      const response = await axios.post(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          chat_id: env.TELEGRAM_CHANNEL_ID,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: false,
          link_preview_options: {
            is_disabled: false,
            prefer_large_media: true,
            show_above_text: true,
          },
          ...options,
        },
      );

      logger.info("Posted message to Telegram channel", {
        messageId: response.data.result?.message_id,
      });
      return response.data.result;
    } catch (error) {
      logger.error("Failed to post to Telegram channel", {
        error: error.response?.data?.description || error.message,
      });
      return null;
    }
  }

  async postNewWantedPost(post, profile) {
    const personName = this.escapeHtml(
      post.personDetails?.personName || "Someone",
    );
    const nickname = post.personDetails?.nickname
      ? `"${this.escapeHtml(post.personDetails.nickname)}"`
      : "";
    const city = this.escapeHtml(post.city || "Unknown City");
    const country = this.escapeHtml(post.country || "");
    const location = country ? `${city}, ${country}` : city;
    const year = this.escapeHtml(post.year || "");
    const timeframe = post.timeframe
      ? ` (${this.escapeHtml(post.timeframe)})`
      : "";
    const memorySource = post.memoryText?.en || post.memoryText?.am || "";
    const memory = this.escapeHtml(memorySource.slice(0, 200));
    const { postUrl, browseUrl } = this.buildWantedLinks(post._id);
    const posterName = this.escapeHtml(
      profile?.realName || "A community member",
    );

    const categoryLabels = {
      childhood_friend: "Childhood Friend | የልጅነት ጓደኛ",
      old_neighbor: "Old Neighbor | የቀድሞ ጎረቤት",
      former_colleague: "Former Colleague | የቀድሞ የስራ ባልደረባ",
      school_friend: "School Friend | የትምህርት ቤት ጓደኛ",
      community_member: "Community | አብሮ አደግ",
      event_connection: "Met at Event | ኢቨንት ላይ የተዋወቁ",
      family_connection: "Family | የቤተሰብ ግንኙነት",
      other: "Other | ሌላ",
    };

    const category = categoryLabels[post.category] || "Other | ሌላ";

    const message = [
      `🆕 <b>አዲስ ፍለጋ | NEW SEARCH</b>`,
      ``,
      `<b>ፈላጊ ${posterName}</b>  <b>ተፈላጊ ${personName}${nickname ? ` ${nickname}` : ""}</b>`,
      `<b>${personName} is looking for ${personName}${nickname ? ` ${nickname}` : ""}</b>`,
      `${category}`,
      `${location}`,
      `${year}${timeframe}`,
      ``,
      `<b>ያጋሩት ትዝታ | Shared Memory:</b>`,
      `<i>"${memory}${memorySource.length > 200 ? "..." : ""}"</i>`,
      ``,
      `#Felagiye #Reunite #${city.replace(/\s+/g, "_")} #Ethiopia`,
    ].join("\n");

    return this.sendToChannel(message, {
      link_preview_options: {
        is_disabled: false,
      },
      reply_markup: this.buildWantedReplyMarkup(postUrl, browseUrl),
    });
  }

  async postReconnection(post, successStory) {
    const personName = this.escapeHtml(
      post.personDetails?.personName || "Someone",
    );
    const city = this.escapeHtml(post.city || "");
    const year = this.escapeHtml(post.year || "");
    const { postUrl, browseUrl } = this.buildWantedLinks(post._id);
    const storySource =
      successStory?.story?.en || successStory?.story?.am || "";
    const story = this.escapeHtml(storySource);
    const posterName = this.escapeHtml(
      successStory?.poster?.realName || "A community member",
    );

    const message = [
      `🎉 <b>ዳግም የተገናኙ!</b>`,
      `🎉 <b>REUNITED!</b>`,
      ``,
      `<b>${posterName} ${personName} </b>  ተገናኝተዋል!`,
      `<b>${posterName} ${personName}</b> have been reunited!`,
      ``,
      `$<b>${city}, ${new Date().getFullYear()} </b>`,
      story
        ? `<i>"${story.slice(0, 250)}${storySource.length > 250 ? "..." : ""}"</i>`
        : "",
      story ? `` : "",
      `<b>እርስዎም የሚፈልጉትን ሰው ያግኙ!</b>`,
      `<b>Find who you're looking for too!</b>`,
      ``,
      `#Reunited #Success #Felagiye #Hope`,
    ].join("\n");

    return this.sendToChannel(message, {
      reply_markup: this.buildWantedReplyMarkup(postUrl, browseUrl),
    });
  }

  async postDailySummary() {
    const { WantedPost } =
      await import("../modules/wanted/models/WantedPost.js");
    const { WantedProfile } =
      await import("../modules/wanted/models/WantedProfile.js");

    const [activeCount, todayCount, totalReunited, totalProfiles] =
      await Promise.all([
        WantedPost.countDocuments({ status: "active" }),
        WantedPost.countDocuments({
          status: "active",
          createdAt: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        }),
        WantedPost.countDocuments({ status: "reconnected" }),
        WantedProfile.countDocuments(),
      ]);

    const successRate =
      activeCount > 0
        ? Math.round((totalReunited / (activeCount + totalReunited)) * 100)
        : 0;

    const message = [
      `<b>ዕለታዊ ማጠቃለያ | DAILY SUMMARY</b>`,
      `${new Date().toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      })}`,
      ``,
      `🔍 <b>በፍለጋ ላይ ያሉ | Active:</b> ${activeCount}`,
      `🆕 <b>ዛሬ የተጨመሩ | New Today:</b> ${todayCount}`,
      `<b>የተገናኙ | Reunited:</b> ${totalReunited}`,
      `<b>አባላት | Members:</b> ${totalProfiles}`,
      `<b>የተሳኩ ፊላጋዎች መጠን | Success Rate:</b> ${successRate}%`,
      ``,
      `<b>የቅርብ ጊዜ ፍለጋዎች | Recent Searches:</b>`,
    ].join("\n");

    const recentPosts = await WantedPost.find({ status: "active" })
      .sort({ createdAt: -1 })
      .limit(3)
      .lean();

    let fullMessage = message;

    if (recentPosts.length > 0) {
      recentPosts.forEach((post, index) => {
        const name = this.escapeHtml(
          post.personDetails?.personName || "Someone",
        );
        const city = this.escapeHtml(post.city || "");
        const url = this.getFrontendUrl(`/wanted/post/${post._id}`);
        fullMessage += `\n${index + 1}. <a href="${url}">${name}</a> - ${city}`;
      });
    }

    fullMessage += [
      ``,
      `💫 <b>እርስዎም የኛ አባል በመሆን ሰዎችን ማገናኘት ይችላሉ!</b>`,
      `💫 <b>You can help reconnect people!</b>`,
      ``,
      `#Felagiye #DailyStats #Reunite`,
    ].join("\n");

    return this.sendToChannel(fullMessage, {
      reply_markup: this.buildBrowseReplyMarkup(this.getFrontendUrl("/wanted")),
    });
  }
}

export default new TelegramChannelService();
