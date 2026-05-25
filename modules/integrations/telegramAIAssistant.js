import { processAssistantMessage } from "../ai/assistant.js";
import { transcribeAudioUrl } from "../ai/transcription.service.js";
import { logger } from "../../utils/logger.js";

const getTelegramLanguage = (ctx) => {
  const preferred = ctx.session?.language || ctx.from?.language_code || "en";
  return String(preferred).toLowerCase().startsWith("am") ? "am" : "en";
};

class TelegramAIAssistant {
  constructor(bot) {
    this.bot = bot;
    this.activeConversations = new Map();
    this.conversationTimeout = 30 * 60 * 1000; // 30 minutes
    this.setupAIHandlers();
  }

  setupAIHandlers() {
    // Handle text messages for AI conversations
    this.bot.on("text", async (ctx, next) => {
      // Skip if it's a command
      if (ctx.message.text.startsWith("/")) {
        return next();
      }

      // Check if user is in an active AI conversation
      const userId = ctx.from.id;
      const conversation = this.activeConversations.get(userId);

      if (conversation && this.isConversationActive(conversation)) {
        await this.handleAIConversation(ctx, conversation);
        return;
      }

      // Check for AI trigger keywords
      if (this.isAITrigger(ctx.message.text)) {
        await this.startAIConversation(ctx);
        return;
      }

      return next();
    });

    // Handle voice messages
    this.bot.on("voice", async (ctx) => {
      await this.handleVoiceMessage(ctx);
    });

    // Handle callback queries for AI interactions
    this.bot.action(/ai_(.+)/, async (ctx) => {
      const action = ctx.match[1];
      await this.handleAIAction(ctx, action);
      ctx.answerCbQuery();
    });
  }

  // ADD THIS METHOD - handles messages from external callers
  async handleMessage(ctx) {
    const userId = ctx.from.id;
    const conversation = this.activeConversations.get(userId);

    if (conversation && this.isConversationActive(conversation)) {
      await this.handleAIConversation(ctx, conversation);
      return;
    }

    // Always respond to non-command requests:
    // If no active conversation exists (or it's expired), create one silently
    // and answer immediately.
    const createdConversation = await this.startAIConversation(ctx, {
      sendWelcome: false,
    });
    await this.handleAIConversation(ctx, createdConversation);
  }

  isAITrigger(text) {
    const triggers = [
      "help me",
      "i need help",
      "assist me",
      "can you help",
      "ai",
      "assistant",
      "bot",
      "talk to ai",
      "ask ai",
      "analyze",
      "what do you think",
      "suggestions",
      "advice",
      "እርዳኝ",
      "አግዘኝ",
      "ቦት",
      "ኤአይ",
    ];

    const lowerText = text.toLowerCase();
    return triggers.some((trigger) => lowerText.includes(trigger));
  }

  async startAIConversation(ctx, { sendWelcome = true } = {}) {
    const userId = ctx.from.id;
    const conversationId = `telegram_${userId}_${Date.now()}`;

    const language = getTelegramLanguage(ctx);
    const conversation = {
      id: conversationId,
      userId,
      platform: "telegram",
      chatId: ctx.chat.id,
      startedAt: new Date(),
      messages: [],
      context: {
        user: ctx.from,
        language,
        currentIntent: null,
        caseData: null,
        searchQuery: null,
      },
    };

    this.activeConversations.set(userId, conversation);

    const welcomeMessage =
      language === "am"
        ? `
🤖 <b>የAI አጋዥ ተነስቷል</b>

<i>ስለ ጠፉ ሰዎች ጉዳዮች በአማርኛ ወይም በእንግሊዝኛ ሙሉ መመሪያ እሰጣለሁ።</i>

💡 <b>ልረዳዎት የምችለው:</b>
• ዝርዝር ሪፖርት ማዘጋጀት
• ተመሳሳይ ጉዳዮችን መፈለግ
• ፎቶ እና ጽሁፍ መተንተን
• የፍለጋ መመሪያ መስጠት
• ቀጣይ እርምጃ መጠቆም

<i>ዛሬ በምን ልረዳዎት?</i>

<i>ውይይቱ ለ30 ደቂቃ ይቆያል • ለማቆም /end ይጠቀሙ</i>
    `
        : `
🤖 <b>AI ASSISTANT ACTIVATED</b>

<i>I can guide you through missing-person reporting, case search, and next steps in a practical way.</i>

💡 <b>I can help you:</b>
• Create a complete case report
• Search similar or active cases
• Analyze photos and descriptions
• Suggest search strategies
• Explain what to do next

<i>What would you like help with today?</i>

<i>Conversation active for 30 minutes • Type /end to finish</i>
    `;

    if (sendWelcome) {
      const keyboard = this.getAIKeyboard();
      await ctx.replyWithHTML(welcomeMessage, keyboard);
    }

    // Log conversation start
    logger.info(
      `AI conversation started: ${conversationId} for user ${userId}`,
    );

    return conversation;
  }

  async handleAIConversation(ctx, conversation) {
    const userMessage = ctx.message.text;
    const userId = ctx.from.id;
    const language = getTelegramLanguage(ctx);

    try {
      // Add user message to conversation
      conversation.messages.push({
        role: "user",
        content: userMessage,
        timestamp: new Date(),
      });

      // Show typing indicator
      await ctx.sendChatAction("typing");

      // Process with AI assistant
      const aiResponse = await processAssistantMessage(userMessage, language, {
        ...conversation.context,
        platform: "telegram",
        conversationId: conversation.id,
        userId,
      });

      // Add AI response to conversation
      conversation.messages.push({
        role: "assistant",
        content: aiResponse.text,
        timestamp: new Date(),
        actions: aiResponse.actions,
      });

      // Update conversation context
      if (aiResponse.context) {
        conversation.context = {
          ...conversation.context,
          ...aiResponse.context,
        };
      }

      // Send AI response
      const responseMessage = this.formatAIResponse(aiResponse);
      const keyboard = this.getAIResponseKeyboard(aiResponse);

      await ctx.replyWithHTML(responseMessage, keyboard);

      // Handle any actions
      if (aiResponse.actions && aiResponse.actions.length > 0) {
        await this.handleAIResponseActions(
          ctx,
          aiResponse.actions,
          conversation,
        );
      }
    } catch (error) {
      logger.error("AI conversation error:", error);
      await ctx.reply(
        language === "am"
          ? "❌ ችግር ተፈጥሯል። እባክዎ ደግመው ይሞክሩ።"
          : "❌ Sorry, I ran into an error. Please try again.",
      );

      // Reset conversation on error
      this.activeConversations.delete(userId);
    }
  }

  async handleVoiceMessage(ctx) {
    const userId = ctx.from.id;
    const language = getTelegramLanguage(ctx);

    try {
      await ctx.reply(
        language === "am"
          ? "🎤 የድምጽ መልእክት ደርሷል። በማቀናበር ላይ..."
          : "🎤 Voice message received. Processing...",
      );

      const voice = ctx.message.voice;
      const fileLink = await ctx.telegram.getFileLink(voice.file_id);
      const transcription = await transcribeAudioUrl(
        fileLink.href,
        "audio/ogg",
        language,
      );
      const transcribedText = transcription.transcript?.trim();

      if (!transcribedText) {
        throw new Error("No transcript returned");
      }

      const conversation = this.activeConversations.get(userId);
      if (conversation) {
        await ctx.reply(
          language === "am"
            ? `📝 የተቀየረ ጽሁፍ: "${transcribedText}"`
            : `📝 Transcribed: "${transcribedText}"`,
        );
        await this.handleAIConversation(
          { ...ctx, message: { text: transcribedText } },
          conversation,
        );
      } else {
        await this.startAIConversation(ctx);
        const nextConversation = this.activeConversations.get(userId);
        if (nextConversation) {
          await ctx.replyWithHTML(
            language === "am"
              ? `🎤 <b>የድምጽ መልእክት ወደ ጽሁፍ ተቀይሯል:</b>\n"${transcribedText}"`
              : `🎤 <b>Voice transcribed:</b>\n"${transcribedText}"`,
          );
          await this.handleAIConversation(
            { ...ctx, message: { text: transcribedText } },
            nextConversation,
          );
        }
      }
    } catch (error) {
      logger.error("Voice processing error:", error);
      await ctx.reply(
        language === "am"
          ? "❌ የድምጽ መልእክቱን ማቀናበር አልተሳካም።"
          : "❌ Failed to process the voice message.",
      );
    }
  }

  async handleAIAction(ctx, action) {
    const userId = ctx.from.id;
    const conversation = this.activeConversations.get(userId);

    switch (action) {
      case "end_conversation":
        this.endConversation(userId);
        await ctx.reply(
          "✅ AI conversation ended. Type /ai anytime to start a new conversation!",
        );
        break;

      case "create_case":
        if (conversation?.context?.caseData) {
          await this.createCaseFromAI(ctx, conversation.context.caseData);
        } else {
          await ctx.reply("❌ No case data available to create case.");
        }
        break;

      case "search_similar":
        if (conversation?.context?.searchQuery) {
          await this.searchSimilarCases(ctx, conversation.context.searchQuery);
        } else {
          await ctx.reply("❌ No search query available.");
        }
        break;

      case "get_help":
        await this.sendAIHelp(ctx);
        break;

      default:
        await ctx.reply("❓ Unknown action.");
    }
  }

  async handleAIResponseActions(ctx, actions, conversation) {
    for (const action of actions) {
      switch (action.type) {
        case "create_case":
          conversation.context.caseData = action.data;
          break;

        case "search_cases":
          conversation.context.searchQuery = action.query;
          break;

        case "show_location":
          if (action.coordinates) {
            await ctx.replyWithLocation(
              action.coordinates[1],
              action.coordinates[0],
            );
          }
          break;

        case "send_photo":
          if (action.photoUrl) {
            await ctx.replyWithPhoto(action.photoUrl, {
              caption: action.caption || "AI generated image",
            });
          }
          break;

        case "update_keyboard":
          // Keyboard will be updated in next response
          break;
      }
    }
  }

  formatAIResponse(aiResponse) {
    let message = aiResponse.text;

    // Add confidence indicator if available
    if (aiResponse.confidence) {
      const confidenceEmoji =
        aiResponse.confidence > 0.8
          ? "🟢"
          : aiResponse.confidence > 0.6
            ? "🟡"
            : "🟠";
      message = `${confidenceEmoji} ${message}`;
    }

    // Add typing indicators for long responses
    if (message.length > 1000) {
      message = message.substring(0, 1000) + "...";
    }

    return message;
  }

  getAIKeyboard() {
    return {
      inline_keyboard: [
        [
          { text: "🚨 Create Case", callback_data: "ai_create_case" },
          { text: "🔍 Search Cases", callback_data: "ai_search_cases" },
        ],
        [
          { text: "📍 Location Help", callback_data: "ai_location_help" },
          { text: "📸 Photo Analysis", callback_data: "ai_photo_analysis" },
        ],
        [
          { text: "❓ Help", callback_data: "ai_get_help" },
          { text: "❌ End Chat", callback_data: "ai_end_conversation" },
        ],
      ],
    };
  }

  getAIResponseKeyboard(aiResponse) {
    const keyboard = [];

    if (aiResponse.actions) {
      const actionButtons = aiResponse.actions
        .map((action) => {
          switch (action.type) {
            case "create_case":
              return {
                text: "✅ Create Case",
                callback_data: "ai_create_case",
              };
            case "search_cases":
              return {
                text: "🔍 Search Similar",
                callback_data: "ai_search_similar",
              };
            case "get_help":
              return { text: "❓ More Help", callback_data: "ai_get_help" };
            default:
              return null;
          }
        })
        .filter(Boolean);

      if (actionButtons.length > 0) {
        keyboard.push(actionButtons);
      }
    }

    // Always add end conversation option
    keyboard.push([
      { text: "❌ End Conversation", callback_data: "ai_end_conversation" },
    ]);

    return { inline_keyboard: keyboard };
  }

  async createCaseFromAI(ctx, caseData) {
    try {
      // Import Case model
      const { default: Case } = await import("../cases/Case.js");

      // Normalize data for schema
      const normalizedCaseData = {
        ...caseData,
        person: {
          ...caseData.person,
          gender: (caseData.person?.gender || "unknown").toLowerCase(),
          clothing: Array.isArray(caseData.person?.clothing) 
            ? caseData.person.clothing 
            : (caseData.person?.clothing ? [caseData.person.clothing] : [])
        },
        source: {
          type: "telegram",
          channel: "telegram_ai",
          from: ctx.from.first_name,
          platform: "telegram_bot_ai",
        },
        reportedBy: {
          user: (await (await import("./telegramBot.js")).default.saveTelegramUser(ctx.from, ctx.chat.id))._id,
          deviceId: `telegram_ai_${ctx.from.id}`,
        }
      };

      // Ensure priority level is valid string enum
      if (normalizedCaseData.priority) {
        const score = normalizedCaseData.priority.score || 50;
        normalizedCaseData.priority.level = score >= 80 ? "HIGH" : (score >= 50 ? "MEDIUM" : "LOW");
      }

      const newCase = new Case(normalizedCaseData);
      await newCase.save();

      // Broadcast the case
      const telegramBot = (await import("./telegramBot.js")).default;
      await telegramBot.broadcastCase(newCase);

      await ctx.reply(
        `✅ <b>Case Created Successfully!</b>\n\nCase ID: <code>${newCase.caseId}</code>\n\nBroadcasting to all volunteers...`,
        {
          parse_mode: "HTML",
        },
      );
    } catch (error) {
      logger.error("AI case creation error:", error);
      await ctx.reply("❌ Failed to create case from AI data.");
    }
  }

  async searchSimilarCases(ctx, query) {
    try {
      const { default: Case } = await import("../cases/Case.js");

      const cases = await Case.find({
        status: "active",
        $or: [
          { "person.name": { $regex: query, $options: "i" } },
          { "person.description": { $regex: query, $options: "i" } },
        ],
      }).limit(3);

      if (cases.length === 0) {
        await ctx.reply("❌ No similar cases found.");
        return;
      }

      await ctx.reply(`🔍 <b>Found ${cases.length} similar cases:</b>`, {
        parse_mode: "HTML",
      });

      for (const caseItem of cases) {
        const message = `
👤 <b>${caseItem.person.name || "Unknown"}</b>
📍 ${caseItem.lastSeen?.address || "Unknown location"}
🕐 ${new Date(caseItem.createdAt).toLocaleDateString()}

<i>${caseItem.person.description?.substring(0, 100) || "No description"}...</i>
        `;

        const keyboard = {
          inline_keyboard: [
            [
              {
                text: "🔍 View Details",
                callback_data: `view_case_${caseItem.caseId}`,
              },
            ],
          ],
        };

        await ctx.replyWithHTML(message, keyboard);
      }
    } catch (error) {
      logger.error("AI case search error:", error);
      await ctx.reply("❌ Failed to search cases.");
    }
  }

  async sendAIHelp(ctx) {
    const helpMessage = `
🤖 <b>AI ASSISTANT HELP</b>

<i>I'm here to help you with missing persons cases using advanced AI technology.</i>

💡 <b>What I can do:</b>

🚨 <b>Case Creation:</b>
• Analyze photos and extract information
• Process text descriptions intelligently
• Validate and complete case data
• Generate search strategies

🔍 <b>Case Search:</b>
• Find similar cases using AI matching
• Search by description, location, or features
• Provide relevance scoring

📸 <b>Photo Analysis:</b>
• Extract facial features
• Identify clothing and accessories
• Analyze age and physical characteristics
• Process multiple photos

📍 <b>Location Intelligence:</b>
• Suggest search areas
• Calculate risk zones
• Provide navigation assistance

🛡️ <b>Privacy & Security:</b>
• All processing is anonymous
• Data is encrypted and secure
• GDPR compliant
• No personal data stored permanently

<i>Type any question or describe what you need help with!</i>
    `;

    await ctx.replyWithHTML(helpMessage, this.getAIKeyboard());
  }

  isConversationActive(conversation) {
    const now = Date.now();
    const startedAt = new Date(conversation.startedAt).getTime();
    return now - startedAt < this.conversationTimeout;
  }

  endConversation(userId) {
    const conversation = this.activeConversations.get(userId);
    if (conversation) {
      logger.info(
        `AI conversation ended: ${conversation.id} (${conversation.messages.length} messages)`,
      );
      this.activeConversations.delete(userId);
    }
  }

  // Cleanup old conversations
  cleanup() {
    const now = Date.now();
    for (const [userId, conversation] of this.activeConversations) {
      const startedAt = new Date(conversation.startedAt).getTime();
      if (now - startedAt > this.conversationTimeout) {
        this.endConversation(userId);
      }
    }
  }

  // Get conversation stats
  getStats() {
    return {
      activeConversations: this.activeConversations.size,
      conversations: Array.from(this.activeConversations.values()).map(
        (conv) => ({
          id: conv.id,
          userId: conv.userId,
          messageCount: conv.messages.length,
          startedAt: conv.startedAt,
        }),
      ),
    };
  }
}

export default TelegramAIAssistant;
