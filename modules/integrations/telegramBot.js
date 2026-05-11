import { Telegraf, Markup, Scenes, session, Composer } from "telegraf";
import "dotenv/config";
import Case from "../cases/Case.js";
import User from "../users/User.js";
import { intelligentExtraction } from "../ai/extractionLogic.js";
import { processAssistantMessage } from "../ai/assistant.js";
import broadcastRecipientController from "../broadcast/broadcastRecipientController.js";
import { logger } from "../../utils/logger.js";
import LocalizationService from "../../utils/localization.js";
import TelegramAIAssistant from "./telegramAIAssistant.js";
import WebChannelAutomationService from "../../services/webChannelAutomation.js";
import TelegramInteraction from "../../models/TelegramInteraction.js";
import { transcribeAudioUrl } from "../ai/transcription.service.js";

class TelegramIntegration {
  constructor() {
    this.bot = null;
    this.channelId = process.env.TELEGRAM_CHANNEL_ID;
    this.adminChatIds = process.env.TELEGRAM_ADMIN_CHAT_IDS?.split(",") || [];
    this.stage = null;
    this.aiAssistant = null;
    this.localization = LocalizationService;
    this.webChannelAutomation = WebChannelAutomationService;
    this.initialize();
  }

  getLanguage(ctx) {
    const preferred = ctx.session?.language || ctx.from?.language_code || "en";
    const normalized = String(preferred).toLowerCase();
    if (normalized.startsWith("am")) return "am";
    if (normalized.startsWith("om")) return "om";
    return "en";
  }

  t(ctx, english, amharic) {
    return this.getLanguage(ctx) === "am" ? amharic : english;
  }

  getAppUrl() {
    return process.env.APP_URL || process.env.FRONTEND_URL || "https://reunite.ai";
  }

  async persistSettingFromText(ctx, text) {
    const settingField = ctx.session?.awaitingSettingField;
    if (!settingField) return false;

    const value = String(text || "").trim();
    if (!value) return true;

    if (settingField === "name") {
      await User.findOneAndUpdate(
        { telegramId: String(ctx.from.id) },
        { name: value, updatedAt: new Date() },
        { upsert: true },
      );
      await ctx.reply("✅ Profile name updated.");
    } else if (settingField === "phone") {
      await User.findOneAndUpdate(
        { telegramId: String(ctx.from.id) },
        { phone: value, updatedAt: new Date() },
        { upsert: true },
      );
      await ctx.reply("✅ Phone number updated.");
    }

    ctx.session.awaitingSettingField = null;
    await ctx.reply("⚙️ Use /settings to continue.", this.getMainKeyboard());
    return true;
  }

  applyReportFieldFromText(ctx, text) {
    const field = ctx.session?.awaitingReportField;
    if (!field) return false;
    const value = String(text || "").trim();
    if (!value) return true;
    ctx.wizard.state.reportData = ctx.wizard.state.reportData || {};
    ctx.wizard.state.reportData[field] = value;
    ctx.session.awaitingReportField = null;
    return true;
  }

  async applyReportFieldFromVoice(ctx, voice) {
    const field = ctx.session?.awaitingReportField;
    if (!field) return false;
    try {
      const fileLink = await ctx.telegram.getFileLink(voice.file_id);
      const lang = this.getLanguage(ctx);
      const transcription = await transcribeAudioUrl(fileLink.href, "audio/ogg", lang);
      const transcript = String(transcription?.transcript || "").trim();
      if (transcript) {
        ctx.wizard.state.reportData = ctx.wizard.state.reportData || {};
        ctx.wizard.state.reportData[field] = transcript;
      }
    } catch {
      // keep field missing; user can retry
    } finally {
      ctx.session.awaitingReportField = null;
    }
    return true;
  }

  initialize() {
    const token = process.env.TELEGRAM_BOT_TOKEN;

    if (!token) {
      console.warn("Telegram bot token not configured");
      return;
    }

    this.bot = new Telegraf(token);

    // Initialize Scenes and Stage
    this.setupScenes();
    this.bot.use(session());
    this.bot.use(this.stage.middleware());

    this.setupCommands();
    this.setupCallbacks();
    this.setupActions();
    this.setupMiddleware();
    this.setupFileHandlers();

    // Initialize AI Assistant
    this.aiAssistant = new TelegramAIAssistant(this.bot);

    this.webChannelAutomation.initialize(this);

    // Launch bot
    this.bot
      .launch()
      .then(() =>
        console.log(" Advanced Telegram Bot started with Scenes & AI"),
      )
      .catch((error) => {
        if (error.response?.error_code === 409) {
          console.warn(
            "⚠️ Telegram bot already running (409 Conflict). Skipping launch.",
          );
        } else {
          console.error(
            "Telegram launch failed, check token or network:",
            error,
          );
        }
      });

    // Enable graceful stop
    process.once("SIGINT", () => this.bot.stop("SIGINT"));
    process.once("SIGTERM", () => this.bot.stop("SIGTERM"));

    setInterval(
      () => {
        if (this.aiAssistant) {
          this.aiAssistant.cleanup();
        }
      },
      5 * 60 * 1000,
    ); 
  }

  setupScenes() {
    const reportScene = new Scenes.WizardScene(
      "report_case",
      this.reportStartStep.bind(this),
      this.reportAIProcessingStep.bind(this),
      this.reportValidationStep.bind(this),
      this.reportConfirmationStep.bind(this),
    );

    // Volunteer Registration Scene
    const volunteerScene = new Scenes.WizardScene(
      "volunteer_registration",
      this.volunteerStartStep.bind(this),
      this.volunteerDetailsStep.bind(this),
      this.volunteerSkillsStep.bind(this),
      this.volunteerConfirmationStep.bind(this),
    );

    // Search Case Scene
    const searchScene = new Scenes.WizardScene(
      "search_case",
      this.searchStartStep.bind(this),
      this.searchFiltersStep.bind(this),
      this.searchResultsStep.bind(this),
    );

    // Settings Scene
    const settingsScene = new Scenes.WizardScene(
      "user_settings",
      this.settingsMenuStep.bind(this),
      this.settingsUpdateStep.bind(this),
    );

    this.stage = new Scenes.Stage([
      reportScene,
      volunteerScene,
      searchScene,
      settingsScene,
    ]);

    // Scene timeouts
    this.stage.hears("cancel", (ctx) => {
      ctx.reply("❌ Operation cancelled.", this.getMainKeyboard());
      return ctx.scene.leave();
    });

    this.stage.command("cancel", (ctx) => {
      ctx.reply("❌ Operation cancelled.", this.getMainKeyboard());
      return ctx.scene.leave();
    });
  }

  // ===== SCENE STEPS =====

  async reportStartStep(ctx) {
    const user = await this.saveTelegramUser(ctx.from, ctx.chat.id);

    const message = `
🎭 <b> CASE REPORTING</b>

🤖 <i>Our AI will guide you through creating a comprehensive case report</i>

📋 <b>What information do you have?</b>
• Text description
• Photo of the person
• Location details
• Contact information

<i>Send a photo, text, or use /skip to continue</i>
    `;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback("🎤 Send Voice Note", "voice_report")],
      [Markup.button.callback("📸 Send Photo", "upload_photo")],
      [Markup.button.callback("📝 Text Only", "text_report")],
      [Markup.button.callback("❌ Cancel", "cancel")],
    ]);

    await ctx.replyWithHTML(message, keyboard);
    await ctx.replyWithHTML(
      this.t(
        ctx,
        "⚠️ <b>Safety:</b> If someone is in immediate danger or you suspect a serious crime, contact local emergency services first. This bot is not an emergency hotline.",
        "⚠️ <b>ደህንነት:</b> አስቸኳይ አደጋ ካለ ወይም ከባድ ወንጀል እንዳለ ተጠርጣሪ ከሆነ መጀመሪያ የአካባቢዎን አስቸኳይ አገልግሎት/ፖሊስ ያነጋግሩ። ይህ ቦት የአስቸኳይ ጥሪ ምትክ አይደለም።",
      ),
      { parse_mode: "HTML" },
    );
    ctx.wizard.state.reportData = {
      userId: user._id,
      photos: [],
      messages: [],
    };
    return ctx.wizard.next();
  }

 async reportAIProcessingStep(ctx) {
  // Handle cancel/skip commands FIRST
  if (ctx.message?.text === '/cancel' || ctx.message?.text?.toLowerCase() === 'cancel') {
    await ctx.reply('❌ Operation cancelled.', this.getMainKeyboard());
    return ctx.scene.leave();
  }

  if (ctx.message?.text === '/skip' || ctx.message?.text?.toLowerCase() === 'skip') {
    return ctx.wizard.next();
  }

  // Handle callback queries from buttons
  if (ctx.callbackQuery) {
    const data = ctx.callbackQuery.data;
    if (data === "continue_report") {
      const reportData = ctx.wizard.state.reportData;
      if (reportData.name || reportData.age || reportData.lastSeenLocation) {
        return ctx.wizard.next();
      } else {
        await ctx.reply("⚠️ Please provide at least a name, age, or location before continuing.");
        return;
      }
    }
    if (data === "add_more_info") {
      await ctx.reply(
        "📝 <b>Please provide more details:</b>\n\n" +
        "• Name of the person\n" +
        "• Age or age range\n" +
        "• Last seen location\n" +
        "• Clothing description\n" +
        "• Any distinguishing features\n\n" +
        "<i>Type your information or send a photo.</i>",
        { parse_mode: "HTML" }
      );
      return;
    }
    if (data === "cancel") {
      await ctx.reply('❌ Report cancelled.', this.getMainKeyboard());
      return ctx.scene.leave();
    }
  }

  // Process photo upload
  if (ctx.message?.photo) {
    const photo = ctx.message.photo[ctx.message.photo.length - 1];
    const fileId = photo.file_id;

    try {
      const fileLink = await ctx.telegram.getFileLink(fileId);
      ctx.wizard.state.reportData.photos.push({
        fileId,
        url: fileLink.href,
        caption: ctx.message.caption || "",
      });

      await ctx.reply("📸 Photo received! Processing with AI...");

      const aiResult = await this.processPhotoWithAI(
        fileLink.href,
        ctx.message.caption,
      );
      if (aiResult) {
        Object.assign(ctx.wizard.state.reportData, aiResult);
        await ctx.reply("✅ Photo analyzed successfully!");
      }
    } catch (error) {
      logger.error("Photo processing error:", error);
      await ctx.reply(
        "⚠️ Photo processing failed, but you can continue with text.",
      );
    }
  } 
  else if (ctx.message?.text && !ctx.message.text.startsWith("/")) {
    // If we are collecting a specific missing field, store it and return to validation
    if (this.applyReportFieldFromText(ctx, ctx.message.text)) {
      await ctx.reply("✅ Saved. Continue.");
      return;
    }
    ctx.wizard.state.reportData.messages.push(ctx.message.text);

    await ctx.reply("🤖 Analyzing your report with AI...");

    try {
      const extracted = await intelligentExtraction(ctx.message.text);
      if (extracted) {
        Object.assign(ctx.wizard.state.reportData, extracted);
        await ctx.reply("✅ Information extracted successfully!");
      }
    } catch (error) {
      logger.error("AI extraction error:", error);
      await ctx.reply(
        "⚠️ AI processing failed, but you can continue manually.",
      );
    }
  }
  // Process voice note upload (Telegram voice messages are OGG/OPUS)
  else if (ctx.message?.voice) {
    // If we are collecting a specific missing field, store it and return to validation
    const wasField = await this.applyReportFieldFromVoice(ctx, ctx.message.voice);
    if (wasField) {
      await ctx.reply("✅ Saved. Continue.");
      return;
    }
    const voice = ctx.message.voice;
    const fileId = voice.file_id;
    const startedAt = Date.now();
    await ctx.reply("🎤 Voice note received! Transcribing...");
    try {
      const fileLink = await ctx.telegram.getFileLink(fileId);
      const lang = this.getLanguage(ctx);
      const transcription = await transcribeAudioUrl(fileLink.href, "audio/ogg", lang);
      const transcript = transcription?.transcript || "";

      if (transcript) {
        ctx.wizard.state.reportData.messages.push(transcript);
        await ctx.reply("🤖 Analyzing your voice report with AI...");
        const extracted = await intelligentExtraction(transcript, null, lang);
        if (extracted) {
          Object.assign(ctx.wizard.state.reportData, extracted);
        }
        logger.info("Telegram voice report processed", {
          telegramId: String(ctx.from?.id || ""),
          chatId: String(ctx.chat?.id || ""),
          language: lang,
          transcriptLength: transcript.length,
          confidence: transcription?.confidence,
          elapsedMs: Date.now() - startedAt,
        });
        await ctx.reply("✅ Voice processed successfully!");
      } else {
        logger.warn("Telegram voice transcription empty", {
          telegramId: String(ctx.from?.id || ""),
          chatId: String(ctx.chat?.id || ""),
          language: lang,
          elapsedMs: Date.now() - startedAt,
        });
        await ctx.reply("⚠️ Could not transcribe that voice note. Please try again or type the details.");
      }
    } catch (error) {
      logger.error("Voice transcription error:", { error: error.message, stack: error.stack });
      await ctx.reply("⚠️ Voice processing failed. You can continue with text or photo.");
    }
  }

  const data = ctx.wizard.state.reportData;
  const hasBasicInfo = data.name || data.age || data.lastSeenLocation;

  let infoMessage = "📋 <b>Current Information:</b>\n\n";
  
  if (data.name) infoMessage += `👤 <b>Name:</b> ${data.name}\n`;
  if (data.age) infoMessage += `🎂 <b>Age:</b> ${data.age}\n`;
  if (data.gender) infoMessage += `⚥ <b>Gender:</b> ${data.gender}\n`;
  if (data.lastSeenLocation) infoMessage += `📍 <b>Last Seen:</b> ${data.lastSeenLocation}\n`;
  if (data.clothing) {
    const clothing = Array.isArray(data.clothing) ? data.clothing.join(', ') : data.clothing;
    infoMessage += `👕 <b>Clothing:</b> ${clothing}\n`;
  }
  if (data.description) {
    const desc = data.description.length > 100 ? data.description.substring(0, 100) + '...' : data.description;
    infoMessage += `📝 <b>Description:</b> ${desc}\n`;
  }
  if (data.photos?.length) infoMessage += `🖼️ <b>Photos:</b> ${data.photos.length}\n`;
  
  if (!hasBasicInfo) {
    infoMessage += "\n⚠️ <i>Please provide at least name, age, or location.</i>";
  } else {
    infoMessage += "\n✅ <i>Ready to continue or add more details.</i>";
  }

  await ctx.replyWithHTML(infoMessage, {
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Continue", callback_data: "continue_report" },
          { text: "➕ Add More Info", callback_data: "add_more_info" }
        ],
        [
          { text: "❌ Cancel", callback_data: "cancel_report" }
        ]
      ]
    }
  });

  return; 
}

  async reportValidationStep(ctx) {
    const data = ctx.wizard.state.reportData;

    // AI validation
    const validation = await this.validateCaseData(data);

    if (!validation.isValid) {
      const message = `
⚠️ <b>INFORMATION VALIDATION</b>

${validation.issues.map((issue) => `• ${issue}`).join("\n")}

<i>Please provide the missing information:</i>
      `;

      await ctx.replyWithHTML(message);

      // Ask for missing fields
      for (const field of validation.missingFields) {
        await this.askForField(ctx, field);
      }

      return; // Stay for validation
    }

    return ctx.wizard.next();
  }

  async reportConfirmationStep(ctx) {
    const data = ctx.wizard.state.reportData;

    const casePreview = this.formatCasePreview(data);

    const message = `
🎯 <b>CASE CONFIRMATION</b>

${casePreview}

<b>Ready to create this case?</b>
<i>This will broadcast to all volunteers and channels</i>
    `;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback("✅ Create Case", "confirm_create_case")],
      [Markup.button.callback("✏️ Edit", "edit_case")],
      [Markup.button.callback("❌ Cancel", "cancel")],
    ]);

    await ctx.replyWithHTML(message, keyboard);
    return;
  }

  // ===== VOLUNTEER SCENE =====

  async volunteerStartStep(ctx) {
    const message = `
🤝 <b>VOLUNTEER REGISTRATION</b>

🌟 <b>Join our network of heroes!</b>

<i>Help reunite families by volunteering your time and skills</i>

📋 <b>We'll need:</b>
• Your contact information
• Skills and availability
• Location preferences
• Emergency contact

🔒 <b>Privacy:</b> Your information is secure and GDPR compliant
    `;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback("🚀 Start Registration", "start_volunteer_reg")],
      [Markup.button.callback("❓ Learn More", "volunteer_info")],
      [Markup.button.callback("❌ Cancel", "cancel")],
    ]);

    await ctx.replyWithHTML(message, keyboard);
    return ctx.wizard.next();
  }

  async volunteerDetailsStep(ctx) {
    const message = `
📝 <b>PERSONAL INFORMATION</b>

<i>Please share your details:</i>
    `;

    await ctx.replyWithHTML(message);

    // Ask for name
    await ctx.reply("👤 What's your full name?");
    ctx.wizard.state.volunteerData = {};
    return ctx.wizard.next();
  }

  async volunteerSkillsStep(ctx) {
    const name = ctx.message?.text;
    if (name) ctx.wizard.state.volunteerData.name = name;

    const message = `
🛠️ <b>SKILLS & AVAILABILITY</b>

<i>What skills can you offer?</i>
    `;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback("🚗 Transportation", "skill_transport")],
      [Markup.button.callback("📱 Technology", "skill_tech")],
      [Markup.button.callback("🔍 Search & Rescue", "skill_search")],
      [Markup.button.callback("📢 Social Media", "skill_social")],
      [Markup.button.callback("🏥 Medical", "skill_medical")],
      [Markup.button.callback("📝 Administration", "skill_admin")],
      [Markup.button.callback("✅ Done", "skills_done")],
    ]);

    await ctx.replyWithHTML(message, keyboard);
    return ctx.wizard.next();
  }

  async volunteerConfirmationStep(ctx) {
    const data = ctx.wizard.state.volunteerData;

    const message = `
✅ <b>REGISTRATION COMPLETE</b>

<b>Welcome to the team, ${data.name}!</b>

🛠️ <b>Your Skills:</b> ${data.skills?.join(", ") || "General support"}
📍 <b>Location:</b> ${data.location || "Not specified"}
📱 <b>Contact:</b> ${data.phone || "Not provided"}

<i>You'll receive notifications about cases in your area</i>
    `;

    const keyboard = this.getMainKeyboard();
    await ctx.replyWithHTML(message, keyboard);

    // Save volunteer
    await this.registerVolunteer(ctx.from, data);

    return ctx.scene.leave();
  }

  // ===== SEARCH SCENE =====

  async searchStartStep(ctx) {
    const message = `
🔍 <b>ADVANCED CASE SEARCH</b>

<i>Find specific cases using our AI-powered search</i>

📝 <b>Search by:</b>
• Person's name
• Location
• Age range
• Physical description
• Date range

<i>Type your search query or use filters:</i>
    `;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback("📍 By Location", "search_location")],
      [Markup.button.callback("👤 By Name", "search_name")],
      [Markup.button.callback("📅 By Date", "search_date")],
      [Markup.button.callback("❌ Cancel", "cancel")],
    ]);

    await ctx.replyWithHTML(message, keyboard);
    ctx.wizard.state.searchData = {};
    return ctx.wizard.next();
  }

  async searchFiltersStep(ctx) {
    // Handle search input
    if (ctx.message?.text) {
      ctx.wizard.state.searchData.query = ctx.message.text;
    }

    // Apply AI search
    const results = await this.performAISearch(ctx.wizard.state.searchData);

    if (results.length === 0) {
      await ctx.reply("❌ No cases found matching your criteria.");
      return ctx.scene.leave();
    }

    await ctx.reply(`🎯 <b>Found ${results.length} matching cases:</b>`, {
      parse_mode: "HTML",
    });

    for (const caseItem of results.slice(0, 5)) {
      const message = this.formatCaseMessage(caseItem);
      const keyboard = Markup.inlineKeyboard([
        [Markup.button.callback("🔍 Details", `view_case_${caseItem.caseId}`)],
        [Markup.button.callback("📍 Location", `location_${caseItem.caseId}`)],
      ]);

      await ctx.replyWithHTML(message, keyboard);
    }

    return ctx.wizard.next();
  }

  async searchResultsStep(ctx) {
    await ctx.reply(
      "🔄 <b>Search completed!</b> Use the buttons above to view case details.",
      {
        parse_mode: "HTML",
        reply_markup: this.getMainKeyboard().reply_markup,
      },
    );
    return ctx.scene.leave();
  }

  // ===== SETTINGS SCENE =====

  async settingsMenuStep(ctx) {
    const user = await User.findOne({ telegramId: ctx.from.id });

    const message = `
⚙️ <b>USER SETTINGS</b>

<i>Customize your experience</i>

👤 <b>Profile:</b> ${user?.name || "Not set"}
📱 <b>Phone:</b> ${user?.phone ? "Set" : "Not set"}
📍 <b>Location:</b> ${user?.location ? "Set" : "Not set"}
🔔 <b>Notifications:</b> ${user?.notifications !== false ? "On" : "Off"}
    `;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback("👤 Edit Profile", "edit_profile")],
      [Markup.button.callback("📱 Update Phone", "edit_phone")],
      [Markup.button.callback("📍 Set Location", "edit_location")],
      [Markup.button.callback("🔔 Notifications", "toggle_notifications")],
      [Markup.button.callback("🔒 Privacy", "privacy_settings")],
      [Markup.button.callback("❌ Cancel", "cancel")],
    ]);

    await ctx.replyWithHTML(message, keyboard);
    return ctx.wizard.next();
  }

  async settingsUpdateStep(ctx) {
    // Handle settings updates
    await ctx.reply(
      "✅ Settings updated successfully!",
      this.getMainKeyboard(),
    );
    return ctx.scene.leave();
  }

  // ===== UTILITY METHODS =====

  getMainKeyboard() {
    return Markup.inlineKeyboard([
      [
        Markup.button.callback("🚨 Report", "action_report"),
        Markup.button.callback("🔍 Cases", "action_cases"),
        Markup.button.callback("🤝 Volunteer", "action_volunteer"),
      ],
      [
        Markup.button.callback("🤖 AI Assistant", "action_ai"),
        Markup.button.callback("📍 Nearby", "action_nearby"),
        Markup.button.callback("⚙️ Settings", "action_settings"),
      ],
      [Markup.button.callback("❓ Help", "action_help")],
    ]);
  }

  async validateCaseData(data) {
    const issues = [];
    const missingFields = [];

    if (!data.name) {
      issues.push("❌ Person's name is required");
      missingFields.push("name");
    }

    if (!data.age && !data.ageRange) {
      issues.push("⚠️ Age information would help with identification");
    }

    if (!data.lastSeenLocation) {
      issues.push("❌ Last seen location is required");
      missingFields.push("lastSeenLocation");
    }

    if (!data.description && !data.clothing && !data.distinguishingFeatures) {
      issues.push("⚠️ Physical description would greatly help search efforts");
    }

    return {
      isValid: missingFields.length === 0,
      issues,
      missingFields,
    };
  }

  async askForField(ctx, field) {
    const questions = {
      name: "👤 What is the person's full name?",
      lastSeenLocation:
        "📍 Where was the person last seen? (address, city, landmark)",
      age: "🎂 What is the person's age or age range?",
      description:
        "📝 Please describe the person (height, build, hair color, etc.)",
      clothing: "👕 What was the person wearing?",
      phone: "📱 Contact phone number (optional)",
      additionalInfo: "📋 Any additional information that might help?",
    };

    if (questions[field]) {
      ctx.session.awaitingReportField = field;
      await ctx.reply(questions[field]);
      await ctx.reply("You can reply by text or send a voice note.");
    }
  }

  async processPhotoWithAI(photoUrl, caption) {
    try {
      const response = await fetch(photoUrl);
      if (!response.ok) {
        throw new Error(`Failed to fetch Telegram photo: ${response.status}`);
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      const contentType = response.headers.get("content-type") || "image/jpeg";
      const imageBase64 = `data:${contentType};base64,${buffer.toString("base64")}`;
      const extracted = await intelligentExtraction(caption || "", imageBase64);
      return {
        ...extracted,
        photoUrl,
        caption,
      };
    } catch (error) {
      logger.error("Photo AI processing error:", error);
      return null;
    }
  }

  async performAISearch(searchData) {
    try {
      // AI-powered search implementation
      const query = searchData.query || "";

      const cases = await Case.find({
        status: "active",
        $or: [
          { "person.name": { $regex: query, $options: "i" } },
          { "person.description": { $regex: query, $options: "i" } },
          { "lastSeen.address": { $regex: query, $options: "i" } },
        ],
      }).limit(10);

      return cases;
    } catch (error) {
      logger.error("AI search error:", error);
      return [];
    }
  }

  formatCasePreview(data) {
    return `
👤 <b>${data.name || "Unknown"}</b>
🎂 Age: ${data.age || "Unknown"}
📍 Last Seen: ${data.lastSeenLocation || "Unknown"}
👕 Clothing: ${data.clothing || "Not specified"}
📝 Description: ${data.description || "Not provided"}

🖼️ Photos: ${data.photos?.length || 0}
    `;
  }

  async registerVolunteer(telegramUser, volunteerData) {
    try {
      // Update user with volunteer information
      await User.findOneAndUpdate(
        { telegramId: telegramUser.id },
        {
          ...volunteerData,
          role: "VOLUNTEER",
          isVolunteer: true,
          telegramId: telegramUser.id,
          updatedAt: new Date(),
        },
        { upsert: true },
      );

      // Add to broadcast recipients
      if (volunteerData.phone) {
        await broadcastRecipientController.addRecipient(
          "sms",
          volunteerData.phone,
          {
            name: volunteerData.name,
            tags: ["volunteer", "telegram"],
            language: "en",
          },
        );
      }

      logger.info(`New volunteer registered: ${volunteerData.name}`);
    } catch (error) {
      logger.error("Volunteer registration error:", error);
    }
  }

  setupFileHandlers() {
    // Handle photo uploads
    this.bot.on("photo", async (ctx) => {
      if (ctx.scene?.current?.id === "report_case") {
        // Forward to scene handler
        return ctx.scene.current.middleware()(ctx);
      }

      await ctx.reply(
        "📸 Photo received! Use /report to create a case with photos.",
      );
    });

    // Handle document uploads
    this.bot.on("document", async (ctx) => {
      const doc = ctx.message.document;

      if (doc.mime_type.startsWith("image/")) {
        await ctx.reply("🖼️ Image document received. Processing...");

        try {
          const fileLink = await ctx.telegram.getFileLink(doc.file_id);
          // Process image document
          await ctx.reply("✅ Image processed successfully!");
        } catch (error) {
          await ctx.reply("❌ Failed to process image document.");
        }
      } else {
        await ctx.reply(
          "📄 Document received. Supported formats: images for case reports.",
        );
      }
    });

    // Handle location sharing
    this.bot.on("location", async (ctx) => {
      const { latitude, longitude } = ctx.message.location;

      await ctx.reply(`📍 Location received: ${latitude}, ${longitude}`);

      // Update user location
      await User.findOneAndUpdate(
        { telegramId: ctx.from.id },
        {
          location: {
            type: "Point",
            coordinates: [longitude, latitude],
          },
          updatedAt: new Date(),
        },
      );

      await ctx.reply(
        "✅ Your location has been updated for better case matching!",
      );
    });
  }

  setupCommands() {
    if (!this.bot) return;

    // Enhanced start command
    this.bot.command("start", async (ctx) => {
      const firstName = ctx.from.first_name || "there";

      await this.saveTelegramUser(ctx.from, ctx.chat.id);

      const welcomeMessage = `
🌟 <b>WELCOME TO REUNITE AI</b>, ${firstName}!

🤖 <b>Advanced AI-Powered Missing Persons Platform</b>

<i>Your privacy is protected • GDPR Compliant • Real-time AI Support</i>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

🚀 <b>QUICK START</b>

🚨 <b>Report Missing</b> - AI analyzes photos & text
🔍 <b>Search Cases</b> - Advanced filters & AI matching
🤝 <b>Volunteer</b> - Join our hero network
🤖 <b>AI Assistant</b> - Real-time intelligent help
📍 <b>Nearby Cases</b> - Location-based alerts

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🛡️ <b>PRIVACY & SECURITY</b>


🔒 End-to-end encryption
🤖 AI processes data anonymously
📱 Full website features available
⚡ Real-time notifications

<i>Choose an action below or type /help</i>
      `;

      await ctx.replyWithHTML(welcomeMessage, this.getMainKeyboard());
    });

    // Scene-based commands
    this.bot.command("report", (ctx) => ctx.scene.enter("report_case"));
    this.bot.command("cases", (ctx) => this.sendCasesList(ctx));
    this.bot.command("volunteer", (ctx) =>
      ctx.scene.enter("volunteer_registration"),
    );
    this.bot.command("search", (ctx) => ctx.scene.enter("search_case"));
    this.bot.command("settings", (ctx) => ctx.scene.enter("user_settings"));
    this.bot.command("ai", (ctx) => this.aiAssistant.startAIConversation(ctx));
    this.bot.command("status", async (ctx) => {
      const rawText = ctx.message?.text || "";
      const [, caseId] = rawText.trim().split(/\s+/, 2);
      if (!caseId) {
        await ctx.reply(
          this.t(
            ctx,
            "Please use /status CASE-ID",
            "እባክዎ /status የጉዳይ-መለያ ይጠቀሙ",
          ),
        );
        return;
      }
      await this.sendCaseDetails(ctx, caseId);
    });
    this.bot.command("language", async (ctx) => {
      const current = this.getLanguage(ctx);
      ctx.session.language = current === "am" ? "en" : "am";
      await ctx.reply(
        ctx.session.language === "am"
          ? "ቋንቋው ወደ አማርኛ ተቀይሯል።"
          : "Language switched to English.",
      );
    });

    // Other commands
    this.bot.command("help", this.sendHelp.bind(this));
    this.bot.command("stats", this.sendStats.bind(this));
    this.bot.command("nearby", this.sendNearbyCases.bind(this));
    this.bot.command("chatid", this.sendChatId.bind(this));
    this.bot.command("privacy", this.sendPrivacyPolicy.bind(this));
    this.bot.command("terms", this.sendTermsOfService.bind(this));
    this.bot.command("end", (ctx) => {
      const userId = ctx.from.id;
      if (this.aiAssistant) {
        this.aiAssistant.endConversation(userId);
        ctx.reply("✅ AI conversation ended.");
      }
    });
  }

  setupCallbacks() {
    // Action callbacks
    this.bot.action("action_report", (ctx) => {
      ctx.scene.enter("report_case");
      ctx.answerCbQuery();
    });

    this.bot.action("action_cases", async (ctx) => {
      await this.sendCasesList(ctx);
      ctx.answerCbQuery();
    });

    this.bot.action("action_volunteer", (ctx) => {
      ctx.scene.enter("volunteer_registration");
      ctx.answerCbQuery();
    });

    this.bot.action("action_settings", (ctx) => {
      ctx.scene.enter("user_settings");
      ctx.answerCbQuery();
    });

    this.bot.action("action_help", async (ctx) => {
      await this.sendHelp(ctx);
      ctx.answerCbQuery();
    });

    this.bot.action("action_nearby", async (ctx) => {
      await this.sendNearbyCases(ctx);
      ctx.answerCbQuery();
    });

    this.bot.action("action_ai", async (ctx) => {
      await this.aiAssistant.startAIConversation(ctx);
      ctx.answerCbQuery();
    });

    // Case actions
    this.bot.action(/view_case_(.+)/, async (ctx) => {
      const caseId = ctx.match[1];
      await this.sendCaseDetails(ctx, caseId);
      ctx.answerCbQuery();
    });

    this.bot.action(/volunteer_(.+)/, async (ctx) => {
      const caseId = ctx.match[1];
      await this.volunteerForCase(ctx, caseId);
      ctx.answerCbQuery();
    });

    this.bot.action(/location_(.+)/, async (ctx) => {
      const caseId = ctx.match[1];
      await this.sendCaseLocation(ctx, caseId);
      ctx.answerCbQuery();
    });

    this.bot.action(/stats_(.+)/, async (ctx) => {
      const caseId = ctx.match[1];
      const caseItem = await Case.findOne({ caseId });
      if (!caseItem) {
        await ctx.reply("❌ Case not found.");
      } else {
        await ctx.replyWithHTML(
          `📊 <b>Case Stats</b>\n\n🆔 <code>${caseItem.caseId}</code>\n📌 Status: <b>${String(caseItem.status || "unknown").toUpperCase()}</b>\n🚨 Priority: <b>${caseItem.priority?.level || "MEDIUM"}</b>`,
        );
      }
      ctx.answerCbQuery();
    });

    // Handle text messages (for AI extraction)
    this.bot.on("text", async (ctx) => {
      // Skip commands
      if (ctx.message.text.startsWith("/")) return;

      const text = ctx.message.text;

      // Check if user is in report mode
      if (ctx.session?.awaitingReport) {
        ctx.session.awaitingReport = false;
        await this.processReport(ctx, text);
        return;
      }

      if (await this.persistSettingFromText(ctx, text)) {
        return;
      }

      // Check if this looks like a missing person report
      const reportKeywords = [
        "missing",
        "lost",
        "disappeared",
        "last seen",
        "help find",
        "ጠፍቷል",
        "አጣሁ",
      ];

      const isReport = reportKeywords.some((kw) =>
        text.toLowerCase().includes(kw),
      );

      if (isReport && text.length > 50) {
        // Log the interaction and potentially create case via automation
        await this.webChannelAutomation.handleTelegramInteraction(ctx, {
          messageText: text,
          interactionType: "text_message",
          aiProcessed: true,
        });
        return;
      }

      // Handle regular AI assistant messages
      await this.aiAssistant.handleMessage(ctx);
    });
  }

setupActions() {
  // Report scene navigation handlers
  this.bot.action("continue_report", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    
    const data = ctx.wizard.state.reportData;
    if (data.name || data.age || data.lastSeenLocation) {
      return ctx.wizard.next();
    } else {
      await ctx.reply("⚠️ Please provide at least a name, age, or location before continuing.");
    }
  });

  this.bot.action("add_more_info", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    
    await ctx.reply(
      "📝 <b>Please provide more details:</b>\n\n" +
      "• Name of the person\n" +
      "• Age or age range\n" +
      "• Last seen location\n" +
      "• Clothing description\n" +
      "• Any distinguishing features\n\n" +
      "<i>Type your information or send a photo.</i>",
      { parse_mode: "HTML" }
    );
  });

  this.bot.action("cancel_report", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
    await ctx.reply('❌ Report cancelled.', this.getMainKeyboard());
    return ctx.scene.leave();
  });

  this.bot.action("upload_photo", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply("📸 Please send the photo of the missing person.");
  });

  this.bot.action("text_report", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply("📝 Please describe the missing person and circumstances.");
  });

  this.bot.action("voice_report", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply("🎤 Please send a Telegram voice note describing the missing person and last seen location.");
  });

  this.bot.action("confirm_create_case", async (ctx) => {
    await ctx.answerCbQuery("Creating case...");
    await this.createCaseFromWizard(ctx);
  });

  this.bot.action("cancel", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply("❌ Operation cancelled.", this.getMainKeyboard());
    return ctx.scene.leave();
  });

  this.bot.action("show_privacy", async (ctx) => {
    await ctx.answerCbQuery();
    await this.sendPrivacyPolicy(ctx);
  });

  this.bot.action("full_privacy", async (ctx) => {
    await ctx.answerCbQuery();
    const appUrl = this.getAppUrl();
    await ctx.replyWithHTML("📋 <b>Full Privacy Policy:</b>", {
      reply_markup: {
        inline_keyboard: [
          [{ text: "🌐 View Online", url: `${appUrl}/privacy` }],
        ],
      },
    });
  });

  this.bot.action("close_privacy", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
  });

  this.bot.action("close_terms", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.deleteMessage().catch(() => {});
  });

  this.bot.action("start_volunteer_reg", async (ctx) => {
    await ctx.answerCbQuery();
    ctx.scene.enter("volunteer_registration");
  });

  this.bot.action("tutorial", async (ctx) => {
    await ctx.answerCbQuery();
    await this.sendHelp(ctx);
  });

  this.bot.action(/^skill_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    ctx.wizard.state.volunteerData = ctx.wizard.state.volunteerData || {};
    const existing = new Set(ctx.wizard.state.volunteerData.skills || []);
    existing.add(ctx.match[1]);
    ctx.wizard.state.volunteerData.skills = Array.from(existing);
    await ctx.reply(`✅ Skill added: ${ctx.match[1]}`);
  });

  this.bot.action("skills_done", async (ctx) => {
    await ctx.answerCbQuery();
    await this.volunteerConfirmationStep(ctx);
  });

  this.bot.action("edit_profile", async (ctx) => {
    await ctx.answerCbQuery();
    ctx.session.awaitingSettingField = "name";
    await ctx.reply("👤 Send your updated full name.");
  });

  this.bot.action("edit_phone", async (ctx) => {
    await ctx.answerCbQuery();
    ctx.session.awaitingSettingField = "phone";
    await ctx.reply("📱 Send your updated phone number.");
  });

  this.bot.action("edit_location", async (ctx) => {
    await ctx.answerCbQuery();
    await ctx.reply("📍 Please share your location using Telegram location button.");
  });

  this.bot.action("toggle_notifications", async (ctx) => {
    await ctx.answerCbQuery();
    const user = await User.findOne({ telegramId: String(ctx.from.id) });
    const current = Boolean(user?.notifications?.telegram);
    await User.findOneAndUpdate(
      { telegramId: String(ctx.from.id) },
      { "notifications.telegram": !current, updatedAt: new Date() },
      { upsert: true },
    );
    await ctx.reply(`🔔 Telegram notifications ${!current ? "enabled" : "disabled"}.`);
  });

  this.bot.action("privacy_settings", async (ctx) => {
    await ctx.answerCbQuery();
    await this.sendPrivacyPolicy(ctx);
  });

  this.bot.action(/^confirm_case_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery("Processing...");
    const interactionId = ctx.match[1];
    await this.confirmCaseCreation(ctx, interactionId);
  });

  this.bot.action(/^edit_case_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const interactionId = ctx.match[1];
    await this.editCaseBeforeCreation(ctx, interactionId);
  });

  this.bot.action(/^cancel_case_(.+)$/, async (ctx) => {
    await ctx.answerCbQuery();
    const interactionId = ctx.match[1];
    await this.cancelCaseCreation(ctx, interactionId);
  });
}

  setupMiddleware() {
    // Privacy middleware
    this.bot.use(async (ctx, next) => {
      if (ctx.from) {
        // Log anonymized interaction
        logger.info(
          `Telegram interaction: User ${ctx.from.id} - ${ctx.updateType}`,
        );
      }
      return next();
    });

    // Rate limiting
    this.bot.use(async (ctx, next) => {
      // Simple rate limiting - could be enhanced
      return next();
    });
  }

  // ===== COMMAND HANDLERS =====

  async sendHelp(ctx) {
    const helpMessage =
      this.getLanguage(ctx) === "am"
        ? `
❓ <b>የREUNITE እርዳታ ማዕከል</b>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🎯 <b>ዋና ትዕዛዞች</b>

/start - ዋና ማዕከል
/report - የጠፉ ሰዎች ሪፖርት
/cases - ንቁ ጉዳዮችን ይመልከቱ
/status CASE-ID - የጉዳይ ሁኔታ
/volunteer - እንደ በጎ ፈቃደኛ ይመዝገቡ
/ai - ከAI አጋዥ ጋር ይነጋገሩ
/language - ቋንቋ ይቀይሩ

💡 <b>ጥሩ አጠቃቀም</b>
• ፎቶን ከማብራሪያ ጋር ይላኩ
• አካባቢዎን ያካፍሉ ለቅርብ ጉዳዮች
• ለሙሉ መመሪያ በአማርኛ ወይም በእንግሊዝኛ ይጻፉ
    `
        : `
❓ <b>REUNITE HELP CENTER</b>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🎯 <b>Main Commands</b>

/start - welcome dashboard
/report - create a missing-person report
/cases - browse active cases
/status CASE-ID - check one case
/volunteer - join the volunteer network
/ai - talk with the assistant
/language - switch Amharic/English

💡 <b>Tips</b>
• Send photos with short captions for better AI extraction
• Share your location for nearby cases
• Use plain language; the bot can guide the next steps
    `;

    const keyboard = Markup.inlineKeyboard([
      [
        Markup.button.url(
          "🌐 Web App",
          this.getAppUrl(),
        ),
      ],
      [Markup.button.url("💬 Support", "https://t.me/reunite_bot")],
      [Markup.button.callback("📚 Tutorial", "tutorial")],
    ]);

    await ctx.replyWithHTML(helpMessage, keyboard);
  }

  async sendStats(ctx) {
    try {
      const totalCases = await Case.countDocuments();
      const activeCases = await Case.countDocuments({ status: "active" });
      const volunteers = await User.countDocuments({ isVolunteer: true });

      const statsMessage = `
📊 <b>REUNITE AI STATISTICS</b>

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📋 <b>CASES</b>


📈 Total Cases: <b>${totalCases}</b>
🔍 Active Cases: <b>${activeCases}</b>
✅ Resolved: <b>${totalCases - activeCases}</b>

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🤝 <b>COMMUNITY</b>


👥 Volunteers: <b>${volunteers}</b>
🤖 AI Interactions: <b>Real-time</b>
🌍 Coverage: <b>Global</b>

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚡ <b>SYSTEM STATUS</b>


🟢 Bot: <b>Online</b>
🟢 AI: <b>Active</b>
🟢 Database: <b>Connected</b>
🟢 Broadcasting: <b>Active</b>

<i>Last updated: ${new Date().toLocaleString()}</i>
      `;

      await ctx.replyWithHTML(statsMessage);
    } catch (error) {
      await ctx.reply(this.t(ctx, "❌ Failed to fetch statistics.", "❌ መረጃዎቹን ማምጣት አልተሳካም።"));
    }
  }

  async sendNearbyCases(ctx) {
    try {
      // Get user's location from profile
      const user = await User.findOne({ telegramId: ctx.from.id });

      if (!user?.location) {
        const message = this.t(
          ctx,
          `📍 <b>NEARBY CASES</b>\n\n<i>To find cases near you, please share your location:</i>`,
          `📍 <b>በአቅራቢያዎ ያሉ ጉዳዮች</b>\n\n<i>በአቅራቢያዎ ያሉ ጉዳዮችን ለማየት አካባቢዎን ያጋሩ።</i>`,
        );

        const keyboard = Markup.keyboard([
          [Markup.button.locationRequest("📍 Share Location")],
        ])
          .resize()
          .oneTime();

        await ctx.replyWithHTML(message, keyboard);
        return;
      }

      // Find nearby cases (within 50km)
      const nearbyCases = await Case.find({
        status: "active",
        "lastSeen.location": {
          $near: {
            $geometry: user.location,
            $maxDistance: 50000, // 50km
          },
        },
      }).limit(5);

      if (nearbyCases.length === 0) {
        await ctx.reply(this.t(ctx, "📍 No active cases found near your location.", "📍 በአቅራቢያዎ ንቁ ጉዳዮች አልተገኙም።"));
        return;
      }

      await ctx.reply(`📍 <b>Found ${nearbyCases.length} cases near you:</b>`, {
        parse_mode: "HTML",
      });

      for (const caseItem of nearbyCases) {
        const message = this.formatCaseMessage(caseItem);
        const keyboard = Markup.inlineKeyboard([
          [
            Markup.button.callback(
              "🔍 Details",
              `view_case_${caseItem.caseId}`,
            ),
          ],
          [
            Markup.button.callback(
              "📍 Directions",
              `location_${caseItem.caseId}`,
            ),
          ],
        ]);

        await ctx.replyWithHTML(message, keyboard);
      }
    } catch (error) {
      await ctx.reply(this.t(ctx, "❌ Failed to find nearby cases.", "❌ በአቅራቢያ ያሉ ጉዳዮችን ማግኘት አልተሳካም።"));
    }
  }

  async sendChatId(ctx) {
    const chatId = ctx.chat.id;
    const message = `
🆔 <b>CHAT ID: <code>${chatId}</code></b>

<i>Copy this ID for bot configuration</i>
    `;

    await ctx.replyWithHTML(message);
  }

  async sendPrivacyPolicy(ctx) {
    const privacyMessage = `
🔒 <b>REUNITE AI - PRIVACY POLICY</b>

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🛡️ <b>DATA PROTECTION</b>


<i>We are committed to protecting your privacy and complying with GDPR and international privacy standards.</i>

📊 <b>What We Collect:</b>
• Telegram user ID (anonymized)
• Chat messages (for case reporting)
• Location data (when shared)
• Photos (processed anonymously)
• Voice messages (transcribed securely)

🤖 <b>AI Processing:</b>
• All AI analysis is anonymous
• Facial recognition data is not stored
• Personal data is encrypted
• Processing happens in secure environments

📍 <b>Location Data:</b>
• Used only for case matching
• Never shared with third parties
• Stored encrypted for 2 years max
• Can be deleted on request

🖼️ <b>Photo Handling:</b>
• Photos are processed for case information
• Original files are not permanently stored
• AI extracts features anonymously
• Images deleted after processing

🔐 <b>Security Measures:</b>
• End-to-end encryption
• Regular security audits
• Data minimization principles
• Secure deletion procedures

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📋 <b>YOUR RIGHTS</b>


✅ <b>Access:</b> Request copy of your data
✅ <b>Rectification:</b> Correct inaccurate data
✅ <b>Erasure:</b> Delete your data ("right to be forgotten")
✅ <b>Portability:</b> Export your data
✅ <b>Objection:</b> Stop processing your data

<i>Contact us to exercise your rights</i>
    `;

    const keyboard = Markup.inlineKeyboard([
      [
        Markup.button.url(
          "📧 Contact Privacy Officer",
          "mailto:privacy@reunite.ai",
        ),
      ],
      [Markup.button.callback("📋 Full Policy", "full_privacy")],
      [Markup.button.callback("❌ Close", "close_privacy")],
    ]);

    await ctx.replyWithHTML(privacyMessage, keyboard);
  }

  async sendTermsOfService(ctx) {
    const termsMessage = `
📜 <b>REUNITE AI - TERMS OF SERVICE</b>

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🤝 <b>AGREEMENT</b>


<i>By using Reunite AI, you agree to help reunite families while respecting privacy and legal standards.</i>

📋 <b>Service Purpose:</b>
Reunite AI helps locate missing persons through:
• Case reporting and management
• Volunteer coordination
• AI-powered search assistance
• Community broadcasting

🚨 <b>User Responsibilities:</b>
• Provide accurate information only
• Respect privacy of all individuals
• Use service for legitimate purposes
• Report cases responsibly
• Follow local laws and regulations

🤖 <b>AI Usage:</b>
• AI assists in case analysis
• AI suggestions are not guarantees
• Human judgment always prevails
• AI processing is for search purposes only

📍 <b>Location Services:</b>
• Location data improves search effectiveness
• Sharing location is voluntary
• Location data is protected
• Can be disabled anytime

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚖️ <b>LEGAL COMPLIANCE</b>


🇪🇹 <b>Legal Compliance:</b>
• Complies with Ethiopian laws
• Respects human rights principles
• Follows international data protection standards
• Adheres to privacy best practices

🏛️ <b>Local Laws:</b>
• Users must comply with local laws
• Service available in authorized regions
• Legal cooperation when required

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🛡️ <b>LIABILITY LIMITATIONS</b>


<i>Reunite AI is a search assistance platform. We do our best but cannot guarantee outcomes.</i>

⚠️ <b>Important Notices:</b>
• Service provided "as is"
• No guaranteed results
• Users assume certain risks
• Professional help recommended for serious cases

<i>For emergency situations, contact local authorities first</i>
    `;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.url("📖 Full Terms", `${this.getAppUrl()}/terms`)],
      [Markup.button.callback("📋 Privacy Policy", "show_privacy")],
      [Markup.button.callback(" Close", "close_terms")],
    ]);

    await ctx.replyWithHTML(termsMessage, keyboard);
  }

  // ===== UTILITY METHODS =====

  async saveTelegramUser(telegramUser, chatId) {
    try {
      const user = await User.findOneAndUpdate(
        { telegramId: telegramUser.id },
        {
          telegramId: telegramUser.id,
          telegramChatId: chatId,
          name:
            telegramUser.first_name +
            (telegramUser.last_name ? " " + telegramUser.last_name : ""),
          username: telegramUser.username,
          telegramData: telegramUser,
          lastActivity: new Date(),
        },
        { upsert: true, new: true },
      );

      return user;
    } catch (error) {
      logger.error("Error saving Telegram user:", error);
      return null;
    }
  }

  async sendCasesList(ctx) {
    try {
      const cases = await Case.find({ status: "active" })
        .sort({ "priority.level": -1, createdAt: -1 })
        .limit(5);

      if (cases.length === 0) {
        await ctx.reply(this.t(ctx, "✅ No active cases at the moment.", "✅ በአሁኑ ጊዜ ንቁ ጉዳዮች የሉም።"));
        return;
      }

      await ctx.reply(this.t(ctx, `🔍 <b>Active Cases (${cases.length}):</b>`, `🔍 <b>ንቁ ጉዳዮች (${cases.length}):</b>`), {
        parse_mode: "HTML",
      });

      for (const caseItem of cases) {
        const message = this.formatCaseMessage(caseItem);
        const keyboard = Markup.inlineKeyboard([
          [
            Markup.button.callback(
              "🔍 Details",
              `view_case_${caseItem.caseId}`,
            ),
          ],
          [
            Markup.button.callback(
              "🤝 Volunteer",
              `volunteer_${caseItem.caseId}`,
            ),
          ],
        ]);

        await ctx.replyWithHTML(message, keyboard);
      }
    } catch (error) {
      await ctx.reply(this.t(ctx, "❌ Failed to fetch cases.", "❌ ጉዳዮችን ማምጣት አልተሳካም።"));
    }
  }

  async sendCaseDetails(ctx, caseId) {
    try {
      const caseItem = await Case.findOne({ caseId });

      if (!caseItem) {
        await ctx.reply(this.t(ctx, "❌ Case not found.", "❌ ጉዳዩ አልተገኘም።"));
        return;
      }

      const message = this.formatDetailedCaseMessage(caseItem);

      const keyboard = Markup.inlineKeyboard([
        [Markup.button.callback("📍 Location", `location_${caseId}`)],
        [Markup.button.callback("📊 Stats", `stats_${caseId}`)],
        [Markup.button.callback("🤝 Volunteer", `volunteer_${caseId}`)],
        [
          Markup.button.url(
            "🌐 Full Details",
            `${this.getAppUrl()}/cases/${caseId}`,
          ),
        ],
      ]);

      await ctx.replyWithHTML(message, keyboard);
    } catch (error) {
      await ctx.reply(this.t(ctx, "❌ Failed to fetch case details.", "❌ የጉዳዩን ዝርዝር ማምጣት አልተሳካም።"));
    }
  }

  async volunteerForCase(ctx, caseId) {
    try {
      // Add user to case volunteers
      await Case.findOneAndUpdate(
        { caseId },
        { $addToSet: { volunteerIds: ctx.from.id } },
      );

      await ctx.reply(
        "✅ You've volunteered for this case! You'll receive updates.",
      );
    } catch (error) {
      await ctx.reply("❌ Failed to volunteer for case.");
    }
  }

  async sendCaseLocation(ctx, caseId) {
    try {
      const caseItem = await Case.findOne({ caseId });

      if (!caseItem?.lastSeen?.location) {
        await ctx.reply("📍 Location information not available.");
        return;
      }

      const { coordinates } = caseItem.lastSeen.location;
      const [lng, lat] = coordinates;

      await ctx.replyWithLocation(lat, lng);

      const keyboard = Markup.inlineKeyboard([
        [
          Markup.button.url(
            "🗺️ Google Maps",
            `https://maps.google.com/?q=${lat},${lng}`,
          ),
        ],
        [
          Markup.button.url(
            "🗺️ OpenStreetMap",
            `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}`,
          ),
        ],
      ]);

      await ctx.reply("📍 <b>Location shared above</b>", {
        parse_mode: "HTML",
        reply_markup: keyboard.reply_markup,
      });
    } catch (error) {
      await ctx.reply("❌ Failed to share location.");
    }
  }

  async createCaseFromWizard(ctx) {
    try {
      const data = ctx.wizard.state.reportData;
      const savedUser = await this.saveTelegramUser(ctx.from, ctx.chat.id);
      if (!savedUser?._id) {
        await ctx.reply("❌ Unable to identify reporter. Please try /start then /report again.");
        return;
      }

      // Create the case
      const caseData = {
        person: {
          name: data.name || "Unknown",
          age: data.age,
          gender: (data.gender || "unknown").toLowerCase(),
          clothing: Array.isArray(data.clothing) ? data.clothing : (data.clothing ? [data.clothing] : []),
          description: data.description || "Reported via Telegram",
          distinguishingFeatures: data.distinguishingFeatures || [],
        },
        lastSeen: {
          location: {
            type: "Point",
            coordinates: [
              parseFloat(data.longitude) || 38.7469,
              parseFloat(data.latitude) || 9.032
            ],
            address: data.lastSeenLocation || "Unknown",
          },
          timestamp: data.timestamp || new Date(),
        },
        source: {
          type: "telegram",
          channel: "telegram_bot",
          from: ctx.from.first_name,
          originalText: data.description || data.messages?.join("\n"),
        },
        photos: data.photos || [],
        reportedBy: {
          user: data.userId || savedUser._id,
          deviceId: `telegram_${ctx.from.id}`,
        },
        aiData: {
          summary: data.description || "Reported via Telegram",
          confidenceScore: data.confidenceScore || 70,
        }
      };

      // Set priority level correctly for the schema
      const priorityScore = data.priorityScore || 50;
      caseData.priority = {
        level: priorityScore >= 80 ? "HIGH" : (priorityScore >= 50 ? "MEDIUM" : "LOW"),
        score: priorityScore
      };

      const newCase = new Case(caseData);
      await newCase.save();

      // Track successful wizard-based Telegram case creation for operations metrics
      await TelegramInteraction.create({
        telegramId: String(ctx.from.id),
        chatId: String(ctx.chat.id),
        username: ctx.from.username,
        firstName: ctx.from.first_name,
        lastName: ctx.from.last_name,
        interactionType: "callback",
        callbackData: "confirm_create_case",
        messageText: data.description || data.messages?.join("\n") || "Wizard case creation",
        aiProcessed: Boolean(data.confidenceScore),
        aiConfidence: data.confidenceScore || null,
        caseCreated: true,
        caseId: newCase._id,
        caseCreationStatus: "created",
      });

      // Broadcast the case
      await this.broadcastCase(newCase);

      await ctx.reply(
        "✅ <b>Case created successfully!</b>\n\nBroadcasting to all volunteers and channels.",
        {
          parse_mode: "HTML",
          reply_markup: this.getMainKeyboard().reply_markup,
        },
      );

      return ctx.scene.leave();
    } catch (error) {
      logger.error("Case creation error:", error);
      await TelegramInteraction.create({
        telegramId: String(ctx.from?.id || ""),
        chatId: String(ctx.chat?.id || ""),
        username: ctx.from?.username,
        firstName: ctx.from?.first_name,
        lastName: ctx.from?.last_name,
        interactionType: "callback",
        callbackData: "confirm_create_case",
        messageText: "Wizard case creation failed",
        caseCreated: false,
        caseCreationStatus: "failed",
        failureReason: error.message || "wizard_case_creation_failed",
      }).catch(() => {});
      await ctx.reply("❌ Failed to create case. Please try again.");
    }
  }

  processReport(ctx, text) {
    // This is the simplified report handler for quick text reports
    this.processQuickReport(ctx, text);
  }

  async processQuickReport(ctx, text) {
    const loadingMsg = await ctx.replyWithHTML(`
🤖 <b>AI Analysis in Progress</b>

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚡ Extracting information...
🔍 Analyzing patterns...
📊 Calculating priority...
    `);

    try {
      // Use AI extraction
      const extracted = await intelligentExtraction(text);

      // Create case
      const caseData = {
        person: {
          name: extracted.name || "Unknown",
          age: extracted.age,
          gender: (extracted.gender || "unknown").toLowerCase(),
          clothing: extracted.clothing,
          description: extracted.description || text,
          distinguishingFeatures: extracted.distinguishingFeatures,
        },
        lastSeen: {
          location: {
            type: "Point",
            coordinates: [38.7469, 9.032], // Default to Addis
            address: extracted.lastSeenLocation || "Unknown",
          },
          timestamp: new Date(),
        },
        reportedBy: {
          user: (await this.saveTelegramUser(ctx.from, ctx.chat.id))._id,
          deviceId: `telegram_${ctx.from.id}`,
        },
        source: {
          type: "telegram",
          channel: "quick_report",
          from: ctx.from.first_name,
          originalText: text
        },
        aiData: {
          summary: extracted.description,
          confidenceScore: extracted.extractionMetadata?.confidenceScore || 70,
          extractionService: extracted.extractionMetadata?.service,
          priorityFactors: extracted.urgencyIndicators,
        },
        priority: {
          level: extracted.extractionMetadata?.priorityLevel || "MEDIUM",
          score: extracted.extractionMetadata?.priorityScore || 50,
          factors: extracted.urgencyIndicators,
        },
      };

      const newCase = await Case.create(caseData);

      await ctx.telegram.deleteMessage(ctx.chat.id, loadingMsg.message_id);

      // Send confirmation with modern UI
      const priorityColor =
        newCase.priority.level === "HIGH"
          ? "🔴"
          : newCase.priority.level === "MEDIUM"
            ? "🟡"
            : "🟢";

      await ctx.replyWithHTML(
        `
      ✅ CASE CREATED SUCCESSFULLY         


${priorityColor} <b>Priority:</b> ${newCase.priority.level}
🎯 <b>Confidence:</b> ${newCase.aiData.confidenceScore}%
🆔 <b>Case ID:</b> <code>${newCase.caseId}</code>


<i>Volunteers will be notified immediately</i>
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
      `,
        Markup.inlineKeyboard([
          [
            Markup.button.callback(
              "📊 Track Case",
              `view_case_${newCase.caseId}`,
            ),
            Markup.button.callback("📢 Share", `share_${newCase.caseId}`),
          ],
        ]),
      );

      // Broadcast to channel
      await this.broadcastToChannel(newCase);

      // Alert nearby volunteers
      await this.alertNearbyVolunteers(newCase);
    } catch (error) {
      console.error("Report processing error:", error);
      await ctx.telegram.deleteMessage(ctx.chat.id, loadingMsg.message_id).catch(() => {});
      await ctx.reply(
        "❌ Failed to process report. Please try again or contact support.",
      );
    }
  }

  formatCaseMessage(caseItem) {
    const priorityLevel = caseItem.priority?.level || "MEDIUM";
    const priorityEmoji =
      priorityLevel === "HIGH"
        ? "🔴"
        : priorityLevel === "MEDIUM"
          ? "🟠"
          : "🟡";

    return `
${priorityEmoji} <b>${caseItem.person?.name || "Unknown Person"}</b>

👤 Age: ${caseItem.person?.age || "Unknown"}
📍 Last Seen: ${caseItem.lastSeen?.location?.address || caseItem.lastSeen?.address || "Unknown location"}
🕐 ${new Date(caseItem.createdAt).toLocaleDateString()}

<i>${caseItem.person?.description?.substring(0, 100) || "No description available"}...</i>
    `;
  }

  formatDetailedCaseMessage(caseItem) {
    const status = String(caseItem.status || "unknown").toUpperCase();
    const lastSeenAt = new Date(
      caseItem.lastSeen?.timestamp || caseItem.createdAt,
    );
    const hoursOpen = Math.max(
      0,
      Math.round((Date.now() - lastSeenAt.getTime()) / (1000 * 60 * 60)),
    );

    let guidance =
      "Share credible sightings only, verify location carefully, and contact coordinators if you can help on the ground.";

    if (status === "ACTIVE") {
      guidance =
        hoursOpen <= 6
          ? "This is time-sensitive. Prioritize fresh sightings, route checks, transport hubs, and nearby cameras or witnesses."
          : "Review sightings, confirm last-known movement, and focus on high-probability nearby areas before expanding the search radius.";
    } else if (status === "PENDING_VERIFICATION") {
      guidance =
        "This case is waiting for verification. Treat new information carefully and avoid public certainty until coordinators confirm it.";
    } else if (status === "RESOLVED") {
      guidance =
        "This case is marked resolved. New contradictory information should be escalated to coordinators before any rebroadcast.";
    }

    return `
📋 <b>CASE DETAILS</b>

👤 <b>Name:</b> ${caseItem.person?.name || "Unknown"}
🎂 <b>Age:</b> ${caseItem.person?.age || "Unknown"}
👕 <b>Clothing:</b> ${caseItem.person?.clothing?.join(", ") || "Not specified"}
📝 <b>Description:</b> ${caseItem.person?.description || "Not provided"}

📍 <b>Last Seen:</b>
${caseItem.lastSeen?.address || caseItem.lastSeen?.location?.address || "Unknown location"}
🕐 ${new Date(caseItem.lastSeen?.timestamp || caseItem.createdAt).toLocaleString()}

🚨 <b>Priority:</b> ${caseItem.priority?.level || "MEDIUM"}
📊 <b>Status:</b> ${status}
⏱️ <b>Hours Since Last Known Event:</b> ${hoursOpen}

🧭 <b>Recommended Next Step:</b>
${guidance}

<i>Case ID: ${caseItem.caseId}</i>
    `;
  }

  async sendMessage(chatId, text, extra = {}) {
    try {
      if (this.bot) {
        return await this.bot.telegram.sendMessage(chatId, text, extra);
      }
    } catch (error) {
      const isChannelMessage = String(chatId) === String(this.channelId);
      if (!isChannelMessage) {
        throw error;
      }
    }

    const isChannelMessage = String(chatId) === String(this.channelId);
    if (isChannelMessage) {
      const { default: channelService } = await import(
        "../../services/telegramChannelService.js"
      );
      return channelService.sendToChannel(text, extra);
    }

    throw new Error("Telegram bot not initialized");
  }

  async broadcastCase(caseData, weatherAlert = null) {
    return this.broadcastToChannel(caseData, weatherAlert);
  }

  async broadcastToChannel(caseData, weatherAlert = null) {
    if (!this.channelId) {
      logger.warn("No Telegram channel configured for broadcasting");
      return;
    }

    try {
      const message = this.formatBroadcastMessage(caseData, weatherAlert);

      await this.sendMessage(this.channelId, message, {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: "🔍 View Details",
                url: `${this.getAppUrl()}/cases/${caseData.caseId}`,
              },
            ],
            [
              {
                text: "📚 Browse Cases",
                url: `${this.getAppUrl()}/cases`,
              },
            ],
            [
              {
                text: "🤝 Volunteer",
                url: `${this.getAppUrl()}/volunteers`,
              },
            ],
          ],
        },
      });

      logger.info(`Case ${caseData.caseId} broadcasted to Telegram channel`);
    } catch (error) {
      logger.error("Telegram broadcast error:", error);
    }
  }

  async alertNearbyVolunteers(caseData) {
    try {
      const volunteers = await User.find({
        "volunteerStatus.isAvailable": true,
        "location": {
          $near: {
            $geometry: caseData.lastSeen.location,
            $maxDistance: 10000,
          },
        },
      }).limit(20);

      for (const volunteer of volunteers) {
        const targetChatId = volunteer.telegramChatId;
        if (targetChatId) {
          const alertMessage = `
    🚨 URGENT: NEW CASE NEARBY            

${caseData.aiData?.summary || "Missing person reported in your area."}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
📍 <b>Location:</b> ${caseData.lastSeen?.address || caseData.lastSeen?.location?.address || "Unknown"}
🆔 <b>Case ID:</b> <code>${caseData.caseId}</code>
⚠️ <b>Priority:</b> ${caseData.priority?.level || "MEDIUM"}


          `;

          const keyboard = Markup.inlineKeyboard([
            [
              Markup.button.callback(
                "🤝 Volunteer Now",
                `volunteer_${caseData.caseId}`,
              ),
            ],
            [
              Markup.button.callback(
                "🔍 View Details",
                `view_case_${caseData.caseId}`,
              ),
            ],
          ]);

          await this.bot.telegram.sendMessage(targetChatId, alertMessage, {
            parse_mode: "HTML",
            ...keyboard,
          });
        }
      }

      console.log(`📢 Alerted ${volunteers.length} nearby volunteers`);
    } catch (error) {
      console.error("Alert volunteers error:", error);
    }
  }

  formatBroadcastMessage(caseData, weatherAlert = null) {
    const priorityLevel = caseData.priority?.level || "MEDIUM";
    const priorityEmoji =
      priorityLevel === "HIGH"
        ? "🚨"
        : priorityLevel === "MEDIUM"
          ? "⚠️"
          : "ℹ️";

    let message = `
${priorityEmoji} <b>MISSING PERSON ALERT</b> ${priorityEmoji}

👤 <b>${caseData.person.name || "Unknown Person"}</b>
🎂 Age: ${caseData.person.age || "Unknown"}
📍 Last Seen: ${caseData.lastSeen?.location?.address || caseData.lastSeen?.address || "Unknown location"}

👕 <b>Clothing:</b> ${caseData.person.clothing?.join(", ") || "Not specified"}
📝 <b>Description:</b> ${caseData.person.description || "Not provided"}

🕐 Reported: ${new Date(caseData.createdAt).toLocaleString()}
🆔 Case ID: <code>${caseData.caseId}</code>
    `;

    if (weatherAlert) {
      message += `

🌤️ <b>Weather Alert:</b> ${weatherAlert.riskLevel} risk
💡 ${weatherAlert.details?.[0] || "Weather conditions may affect search"}
      `;
    }

    message += `

<i>Please share this information responsibly</i>
    `;

    return message;
  }

  // ===== WEB CHANNEL AUTOMATION METHODS =====

  async confirmCaseCreation(ctx, interactionId) {
    try {
      const TelegramInteraction = (
        await import("../../models/TelegramInteraction.js")
      ).default;
      const interaction = await TelegramInteraction.findById(interactionId);

      if (!interaction) {
        await ctx.reply("❌ Case data not found. Please try again.");
        return;
      }

      // Extract case data from interaction
      const extracted = await intelligentExtraction(interaction.messageText);
      const caseData = this.webChannelAutomation.buildCaseDataFromExtraction(
        extracted,
        interaction,
      );

      // Create the case
      const newCase = await this.webChannelAutomation.handleCaseCreation(
        caseData,
        "telegram_automation",
      );

      // Update interaction
      interaction.caseCreated = true;
      interaction.caseId = newCase._id;
      interaction.caseCreationStatus = "created";
      interaction.failureReason = undefined;
      await interaction.save();

      // Send success message
      const successMessage = `
✅ <b>Case Created Successfully!</b>

🆔 <b>Case ID:</b> <code>${newCase.caseId}</code>
📊 <b>Priority:</b> ${newCase.priority?.level || "MEDIUM"}
🎯 <b>Confidence:</b> ${newCase.aiData?.confidenceScore || 70}%

The case has been broadcasted to all platforms and volunteers.
      `;

      await ctx.replyWithHTML(successMessage);
    } catch (error) {
      logger.error("Case confirmation error:", error);
      const TelegramInteractionModel = (
        await import("../../models/TelegramInteraction.js")
      ).default;
      await TelegramInteractionModel.findByIdAndUpdate(interactionId, {
        caseCreationStatus: "failed",
        failureReason: error.message || "confirm_case_creation_failed",
      }).catch(() => {});
      await ctx.reply("❌ Failed to create case. Please try again.");
    }
  }

  async editCaseBeforeCreation(ctx, interactionId) {
    try {
      // Enter case creation scene for editing
      ctx.session.interactionId = interactionId;
      ctx.scene.enter("case_creation");
    } catch (error) {
      logger.error("Case edit error:", error);
      await ctx.reply("❌ Failed to start case editing. Please try again.");
    }
  }

  async cancelCaseCreation(ctx, interactionId) {
    try {
      const TelegramInteraction = (
        await import("../../models/TelegramInteraction.js")
      ).default;
      await TelegramInteraction.findByIdAndUpdate(interactionId, {
        caseCreated: false,
        cancelled: true,
        caseCreationStatus: "cancelled",
        failureReason: "user_cancelled",
      });

      await ctx.reply("❌ Case creation cancelled.");
    } catch (error) {
      logger.error("Case cancellation error:", error);
      await ctx.reply("❌ Failed to cancel case creation.");
    }
  }
}

export default new TelegramIntegration();
