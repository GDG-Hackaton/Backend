import { Telegraf, Scenes, session, Markup } from 'telegraf';
import { createPostScene } from './scenes/createPost.js';
import { browsePostsScene } from './scenes/browsePosts.js';
import { makeClaimScene } from './scenes/makeClaim.js';
import { settingsScene } from './scenes/settings.js';
import { profileEditScene } from './scenes/profileEdit.js';
import { shareHandler, copyHandler } from './actions/shareHandler.js';
import { getMainKeyboard, getProfileKeyboard, removeKeyboard } from './keyboards.js';
import { WantedProfile } from '../../modules/wanted/models/WantedProfile.js';
import { WantedPost } from '../../modules/wanted/models/WantedPost.js';
import { Claim } from '../../modules/wanted/models/Claim.js';
import notificationHandler from './actions/notificationHandler.js';
import logger from '../../utils/logger.js';
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;

const bot = BOT_TOKEN
  ? new Telegraf(BOT_TOKEN, {
      handlerTimeout: 90000,
    })
  : null;

if (bot) {
  console.log('🤖 Initializing Telegram bot...');

  // ==================== SESSION ====================
  bot.use(session());

  // ==================== LANGUAGE MIDDLEWARE ====================
  bot.use(async (ctx, next) => {
    if (!ctx.session) {
      ctx.session = {};
    }
    
    if (!ctx.session.language) {
      try {
        if (ctx.from) {
          const profile = await WantedProfile.findOne({
            telegramId: ctx.from.id.toString(),
          }).select('preferredLanguage').lean();
          ctx.session.language = profile?.preferredLanguage || 'en';
        } else {
          ctx.session.language = 'en';
        }
      } catch (err) {
        ctx.session.language = 'en';
      }
    }

    return next();
  });

  // ==================== SCENES ====================
  const stage = new Scenes.Stage([
    createPostScene,
    browsePostsScene,
    makeClaimScene,
    settingsScene,
    profileEditScene,
  ]);

  bot.use(stage.middleware());

  // ==================== ACTIONS ====================
  bot.action(shareHandler.action, shareHandler.handler);
  bot.action(copyHandler.action, copyHandler.handler);

  // Handle claim from any scene
  bot.action(/^claim_(.+)$/, async (ctx) => {
    try {
      const postId = ctx.match[1];
      await ctx.answerCbQuery();
      await ctx.scene.enter('makeClaim', { postId });
    } catch (error) {
      console.error('Claim action error:', error);
      await ctx.answerCbQuery('Error');
    }
  });

  // ==================== COMMANDS ====================

  // /start
  bot.command('start', async (ctx) => {
    try {
      // Leave any active scene
      if (ctx.scene.current) {
        await ctx.scene.leave();
      }

      const telegramId = ctx.from.id.toString();
      const profile = await WantedProfile.findOne({ telegramId }).lean();
      const isAmharic = ctx.session.language === 'am';

      let message;
      if (profile) {
        message = isAmharic
          ? `👋 *እንኳን ደህና መጡ፣ ${profile.realName || 'ተጠቃሚ'}!*\n\nምን ማድረግ ይፈልጋሉ?`
          : `👋 *Welcome back, ${profile.realName || 'User'}!*\n\nWhat would you like to do?`;
      } else {
        message = isAmharic
          ? `🇪🇹 *እንኳን ወደ ፈላጊዬ በደህና መጡ!*\n\nየቀድሞ ጓደኞችዎን ያግኙ።`
          : `🇪🇹 *Welcome to Falagiye!*\n\nFind your old friends.`;
      }

      const keyboard = getMainKeyboard(ctx.session.language, !!profile);
      await ctx.reply(message, { parse_mode: 'Markdown', ...keyboard });
    } catch (error) {
      console.error('Start error:', error);
      await ctx.reply('Please try /start again');
    }
  });

  // /help
  bot.command('help', async (ctx) => {
    const isAmharic = ctx.session.language === 'am';
    const helpText = isAmharic
      ? `📚 *እርዳታ*\n\n/start - ዋና ምናሌ\n/browse - አስስ\n/create - ፍጠር\n/settings - ቅንብሮች\n/stats - ስታቲስቲክስ`
      : `📚 *Help*\n\n/start - Main menu\n/browse - Browse\n/create - Create\n/settings - Settings\n/stats - Stats`;

    await ctx.reply(helpText, { parse_mode: 'Markdown' });
  });

  // /browse
  bot.command('browse', async (ctx) => {
    try {
      await ctx.scene.enter('browsePosts');
    } catch (error) {
      console.error('Browse command error:', error);
      await ctx.reply('Error entering browse mode. Try /start');
    }
  });

  // /create
  bot.command('create', async (ctx) => {
    try {
      const telegramId = ctx.from.id.toString();
      const profile = await WantedProfile.findOne({ telegramId }).lean();
      
      if (!profile) {
        return ctx.reply(
          ctx.session.language === 'am'
            ? 'መጀመሪያ መገለጫዎን ያገናኙ'
            : 'Please link your profile first.'
        );
      }
      
      await ctx.scene.enter('createPost');
    } catch (error) {
      console.error('Create command error:', error);
      await ctx.reply('Error. Try /start');
    }
  });

  // /settings
  bot.command('settings', async (ctx) => {
    try {
      await ctx.scene.enter('settings');
    } catch (error) {
      console.error('Settings command error:', error);
      await ctx.reply('Error. Try /start');
    }
  });

  // /stats
  bot.command('stats', async (ctx) => {
    try {
      const telegramId = ctx.from.id.toString();
      const profile = await WantedProfile.findOne({ telegramId }).lean();
      
      if (!profile) {
        return ctx.reply(
          ctx.session.language === 'am' ? 'መገለጫ አልተገኘም' : 'No profile found'
        );
      }

      const [activePosts, reconnected] = await Promise.all([
        WantedPost.countDocuments({ poster: profile.userId, status: 'active' }),
        WantedPost.countDocuments({ poster: profile.userId, status: 'reconnected' }),
      ]);

      const isAmharic = ctx.session.language === 'am';
      const message = isAmharic
        ? `📊 *ስታቲስቲክስ*\n\n👤 ${profile.realName}\n📝 ንቁ: ${activePosts}\n🎉 የተገናኙ: ${reconnected}`
        : `📊 *Stats*\n\n👤 ${profile.realName}\n📝 Active: ${activePosts}\n🎉 Reconnected: ${reconnected}`;

      await ctx.reply(message, { parse_mode: 'Markdown' });
    } catch (error) {
      console.error('Stats error:', error);
      await ctx.reply('Error. Try /start');
    }
  });

  // /language
  bot.command('language', async (ctx) => {
    ctx.session.language = ctx.session.language === 'en' ? 'am' : 'en';
    
    // Update profile
    try {
      await WantedProfile.updateOne(
        { telegramId: ctx.from.id.toString() },
        { preferredLanguage: ctx.session.language }
      );
    } catch (e) {}

    // Get fresh keyboard
    const hasProfile = await WantedProfile.exists({ telegramId: ctx.from.id.toString() });
    
    await ctx.reply(
      ctx.session.language === 'am' ? '🌐 አማርኛ' : '🌐 English',
      getMainKeyboard(ctx.session.language, !!hasProfile)
    );
  });

  // ==================== TEXT HANDLERS (KEYBOARD BUTTONS) ====================

  // Handle Profile button
  bot.hears(['👤 Profile', '👤 መገለጫ'], async (ctx) => {
    try {
      const telegramId = ctx.from.id.toString();
      const profile = await WantedProfile.findOne({ telegramId }).lean();
      
      if (!profile) {
        return ctx.reply(
          ctx.session.language === 'am' ? 'መገለጫ የለም' : 'No profile found'
        );
      }

      const [active, reconnected] = await Promise.all([
        WantedPost.countDocuments({ poster: profile.userId, status: 'active' }),
        WantedPost.countDocuments({ poster: profile.userId, status: 'reconnected' }),
      ]);

      const isAmharic = ctx.session.language === 'am';
      const text = isAmharic
        ? `👤 *${profile.realName}*\n⭐ ${profile.trustScore}/100\n📝 ${active} ንቁ\n🎉 ${reconnected} የተገናኙ`
        : `👤 *${profile.realName}*\n⭐ ${profile.trustScore}/100\n📝 ${active} active\n🎉 ${reconnected} reconnected`;

      await ctx.reply(text, {
        parse_mode: 'Markdown',
        ...getProfileKeyboard(ctx.session.language),
      });
    } catch (error) {
      console.error('Profile handler error:', error);
      await ctx.reply('Error. Try /start');
    }
  });

  // Handle New Post button
  bot.hears(['📝 New Post', '📝 አዲስ ልጥፍ'], async (ctx) => {
    try {
      const telegramId = ctx.from.id.toString();
      const profile = await WantedProfile.findOne({ telegramId }).lean();
      
      if (!profile) {
        return ctx.reply(
          ctx.session.language === 'am'
            ? 'መጀመሪያ መገለጫ ያገናኙ'
            : 'Link your profile first'
        );
      }
      
      await ctx.scene.enter('createPost');
    } catch (error) {
      console.error('New post error:', error);
      await ctx.reply('Error. Try /start');
    }
  });

  // Handle Browse button
  bot.hears(['🔍 Browse', '🔍 አስስ'], async (ctx) => {
    try {
      await ctx.scene.enter('browsePosts');
    } catch (error) {
      console.error('Browse error:', error);
      await ctx.reply('Error. Try /start');
    }
  });

  // Handle Claims button
  bot.hears(['📬 Claims', '📬 ጥያቄዎች'], async (ctx) => {
    try {
      const telegramId = ctx.from.id.toString();
      const profile = await WantedProfile.findOne({ telegramId }).lean();
      
      if (!profile) {
        return ctx.reply(
          ctx.session.language === 'am' ? 'መገለጫ የለም' : 'No profile'
        );
      }

      const userPosts = await WantedPost.find({ poster: profile.userId }).distinct('_id');
      const claims = await Claim.find({
        post: { $in: userPosts },
        status: 'pending',
      })
        .populate('claimantProfile', 'realName')
        .lean()
        .limit(10);

      if (claims.length === 0) {
        return ctx.reply(
          ctx.session.language === 'am' ? 'ምንም ጥያቄ የለም' : 'No pending claims'
        );
      }

      const isAmharic = ctx.session.language === 'am';
      let message = isAmharic ? '📬 *ጥያቄዎች*\n\n' : '📬 *Claims*\n\n';
      claims.forEach((c, i) => {
        message += `${i + 1}. ${c.claimantProfile?.realName || 'User'}\n`;
      });

      await ctx.reply(message, { parse_mode: 'Markdown' });
    } catch (error) {
      console.error('Claims error:', error);
      await ctx.reply('Error. Try /start');
    }
  });

  // Handle Settings button
  bot.hears(['⚙️ Settings', '⚙️ ቅንብሮች'], async (ctx) => {
    try {
      await ctx.scene.enter('settings');
    } catch (error) {
      console.error('Settings error:', error);
      await ctx.reply('Error. Try /start');
    }
  });

  // Handle Help button
  bot.hears(['❓ Help', '❓ እርዳታ'], async (ctx) => {
    const isAmharic = ctx.session.language === 'am';
    await ctx.reply(
      isAmharic
        ? '📚 /start /browse /create /settings /stats'
        : '📚 /start /browse /create /settings /stats'
    );
  });

  // Handle Back to Main button
  bot.hears(['🔙 Back to Main', '🔙 ወደ ዋና ምናሌ'], async (ctx) => {
    const telegramId = ctx.from.id.toString();
    const profile = await WantedProfile.findOne({ telegramId }).lean();
    
    await ctx.reply(
      ctx.session.language === 'am' ? 'ዋና ምናሌ' : 'Main Menu',
      getMainKeyboard(ctx.session.language, !!profile)
    );
  });

  // Handle Statistics button
  bot.hears(['📊 Statistics', '📊 ስታቲስቲክስ'], async (ctx) => {
    // Just show stats again
    const telegramId = ctx.from.id.toString();
    const profile = await WantedProfile.findOne({ telegramId }).lean();
    
    if (profile) {
      const [active, reconnected] = await Promise.all([
        WantedPost.countDocuments({ poster: profile.userId, status: 'active' }),
        WantedPost.countDocuments({ poster: profile.userId, status: 'reconnected' }),
      ]);
      
      const isAmharic = ctx.session.language === 'am';
      await ctx.reply(
        isAmharic
          ? `📊 ${profile.realName}\n📝 ንቁ: ${active}\n🎉 የተገናኙ: ${reconnected}`
          : `📊 ${profile.realName}\n📝 Active: ${active}\n🎉 Reconnected: ${reconnected}`
      );
    }
  });

  // Handle Edit button
  bot.hears(['✏️ Edit', '✏️ አርትዕ'], async (ctx) => {
    try {
      await ctx.scene.enter('profileEdit');
    } catch (error) {
      console.error('Edit error:', error);
      await ctx.reply('Error. Try /start');
    }
  });

  // Delete button handler
  bot.hears(['Delete', 'ሰርዝ'], async (ctx) => {
    await ctx.reply('Use /start to go back to main menu');
  });

  // ==================== ERROR HANDLER ====================
  bot.catch((err, ctx) => {
    console.error('Bot error:', err.message);
    ctx.reply('Something went wrong. Please use /start').catch(() => {});
  });

  console.log('✅ Bot setup complete');
}

export const wantedBot = bot;
export { notificationHandler };
export default bot;
