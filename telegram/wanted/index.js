import { Telegraf, Scenes, session } from 'telegraf';
import { createPostScene } from './scenes/createPost.js';
import { browsePostsScene } from './scenes/browsePosts.js';
import { makeClaimScene } from './scenes/makeClaim.js';
import { settingsScene } from './scenes/settings.js';
import { profileEditScene } from './scenes/profileEdit.js';
import { shareHandler, copyHandler } from './actions/shareHandler.js';
import { getMainKeyboard, getProfileKeyboard } from './keyboards.js';
import { WantedProfile } from '../../modules/wanted/models/WantedProfile.js';
import { WantedPost } from '../../modules/wanted/models/WantedPost.js';
import { Claim } from '../../modules/wanted/models/Claim.js';
import verificationService from '../../modules/wanted/services/verificationService.js';
import notificationHandler from './actions/notificationHandler.js';
import { redis } from '../../config/redis.js';

const bot = process.env.TELEGRAM_BOT_TOKEN
  ? new Telegraf(process.env.TELEGRAM_BOT_TOKEN)
  : null;

if (bot) {

// Session setup
const stage = new Scenes.Stage([
  createPostScene,
  browsePostsScene,
  makeClaimScene,
  settingsScene,
  profileEditScene,
]);

bot.use(session());
bot.use(stage.middleware());

// Store user language preference
bot.use(async (ctx, next) => {
  if (!ctx.session) ctx.session = {};
  if (!ctx.session.language) {
    const profile = await WantedProfile.findOne({ telegramId: ctx.from.id.toString() });
    ctx.session.language = profile?.preferredLanguage || 'en';
  }
  await next();
});

// COMMANDS

bot.command('start', async (ctx) => {
  const telegramId = ctx.from.id.toString();
  const args = ctx.message.text.split(' ')[1];

  // Check if this is a verification link
  if (args && args.startsWith('verify_')) {
    const code = args.replace('verify_', '');
    try {
      const result = await verificationService.verifyTelegram(code, telegramId);
      
      if (result.success) {
        await ctx.reply(
          ctx.session.language === 'am'
            ? '✅ የቴሌግራም መለያዎ በተሳካ ሁኔታ ተረጋግጧል!'
            : '✅ Your Telegram account has been successfully verified!',
          getMainKeyboard(ctx.session.language)
        );
      }
    } catch (error) {
      await ctx.reply(
        ctx.session.language === 'am'
          ? '❌ ማረጋገጥ አልተሳካም። እባክዎ እንደገና ይሞክሩ።'
          : '❌ Verification failed. Please try again.'
      );
    }
    return;
  }

  const profile = await WantedProfile.findOne({ telegramId });

  const welcomeMessage = profile
    ? (ctx.session.language === 'am'
        ? `እንኳን ደህና መጡ፣ ${profile.realName || 'ተጠቃሚ'}! 👋\n\nበፈላጊዬ ቴሌግራም ቦት እንዴት ልረዳዎት?`
        : `Welcome back, ${profile.realName || 'User'}! 👋\n\nHow can I help you with Falagiye today?`)
    : (ctx.session.language === 'am'
        ? 'እንኳን ወደ ፈላጊዬ ቴሌግራም ቦት በደህና መጡ! 🇪🇹\n\nሰዎችን እንደገና ለማግኘት እንረዳዎታለን።\n\nለመጀመር መገለጫዎን ያገናኙ።'
        : 'Welcome to Falagiye Telegram Bot! 🇪🇹\n\nWe help you reconnect with people from your past.\n\nLink your profile to get started.');

  await ctx.reply(welcomeMessage, getMainKeyboard(ctx.session.language, !!profile));
});

bot.command('help', async (ctx) => {
  const helpText = ctx.session.language === 'am'
    ? `📚 *የእርዳታ ማዕከል*\n\n*የሚገኙ ትዕዛዞች፡*\n/start - ዋና ምናሌ\n/profile - መገለጫዎን ይመልከቱ\n/create - አዲስ ልጥፍ ይፍጠሩ\n/browse - ልጥፎችን ያስሱ\n/claims - የይገባኛል ጥያቄዎች\n/settings - ቅንብሮች\n/language - ቋንቋ ይቀይሩ\n/notifications - ማሳወቂያ ቅንብሮች\n/stats - ስታቲስቲክስዎ\n/feedback - አስተያየት ይላኩ\n/help - ይህን መልእክት አሳይ\n\nጥያቄ ካለዎት @falagiye_support ያግኙ።`
    : `📚 *Help Center*\n\n*Available Commands:*\n/start - Main menu\n/profile - View your profile\n/create - Create a new post\n/browse - Browse posts\n/claims - Your claims\n/settings - Settings\n/language - Change language\n/notifications - Notification settings\n/stats - Your statistics\n/feedback - Send feedback\n/help - Show this message\n\nQuestions? Contact @falagiye_support`;

  await ctx.reply(helpText, { parse_mode: 'Markdown' });
});

bot.command('language', async (ctx) => {
  ctx.session.language = ctx.session.language === 'en' ? 'am' : 'en';
  
  await ctx.reply(
    ctx.session.language === 'am'
      ? '🌐 ቋንቋ ወደ አማርኛ ተቀይሯል።'
      : '🌐 Language changed to English.',
    getMainKeyboard(ctx.session.language)
  );
});

bot.command('settings', async (ctx) => {
  ctx.scene.enter('settings');
});

bot.command('notifications', async (ctx) => {
  const telegramId = ctx.from.id.toString();
  const profile = await WantedProfile.findOne({ telegramId });
  
  if (!profile) {
    await ctx.reply(
      ctx.session.language === 'am'
        ? 'መጀመሪያ መገለጫዎን ያገናኙ።'
        : 'Please link your profile first.'
    );
    return;
  }

  ctx.scene.enter('settings');
  // Navigate to notifications section
  setTimeout(() => {
    settingsScene.action('settings_notifications')(ctx);
  }, 100);
});

bot.command('stats', async (ctx) => {
  const telegramId = ctx.from.id.toString();
  const profile = await WantedProfile.findOne({ telegramId });
  
  if (!profile) {
    await ctx.reply(
      ctx.session.language === 'am'
        ? 'መጀመሪያ መገለጫዎን ያገናኙ።'
        : 'Please link your profile first.'
    );
    return;
  }

  const [activePosts, reconnectedPosts, totalClaims] = await Promise.all([
    WantedPost.countDocuments({ poster: profile.userId, status: 'active' }),
    WantedPost.countDocuments({ poster: profile.userId, status: 'reconnected' }),
    Claim.countDocuments({ claimant: profile.userId }),
  ]);

  const message = ctx.session.language === 'am'
    ? `📊 *የእርስዎ ስታቲስቲክስ*\n\n👤 ስም: ${profile.realName}\n⭐ የእምነት ነጥብ: ${profile.trustScore}/100\n📝 ንቁ ልጥፎች: ${activePosts}\n🎉 የተገናኙ: ${reconnectedPosts}\n📬 የቀረቡ ጥያቄዎች: ${totalClaims}\n📅 ከ: ${new Date(profile.createdAt).toLocaleDateString('am-ET')}`
    : `📊 *Your Statistics*\n\n👤 Name: ${profile.realName}\n⭐ Trust Score: ${profile.trustScore}/100\n📝 Active Posts: ${activePosts}\n🎉 Reconnected: ${reconnectedPosts}\n📬 Claims Submitted: ${totalClaims}\n📅 Member since: ${new Date(profile.createdAt).toLocaleDateString()}`;

  await ctx.reply(message, { parse_mode: 'Markdown' });
});

bot.command('feedback', async (ctx) => {
  await ctx.reply(
    ctx.session.language === 'am'
      ? '💬 *አስተያየት ይላኩ*\n\nእባክዎ አስተያየትዎን፣ ጥቆማዎን ወይም ያጋጠመዎትን ችግር በመልእክት ይላኩልን።\n\nወይም @falagiye_support በቀጥታ ያግኙ።'
      : '💬 *Send Feedback*\n\nPlease send us your feedback, suggestions, or any issues you encountered.\n\nOr contact @falagiye_support directly.',
    { parse_mode: 'Markdown' }
  );
});

// MENU HANDLERS

bot.hears(ctx => ctx.session.language === 'am' ? '👤 መገለጫ' : '👤 Profile', async (ctx) => {
  const telegramId = ctx.from.id.toString();
  const profile = await WantedProfile.findOne({ telegramId });

  if (!profile) {
    await ctx.reply(
      ctx.session.language === 'am'
        ? 'እስካሁን መገለጫ አላገናኙም። ለማገናኘት የተሰጠውን ኮድ ይላኩ።'
        : 'You haven\'t linked your profile yet. Send the verification code to link.'
    );
    return;
  }

  const stats = await getProfileStats(profile.userId);
  
  const profileText = ctx.session.language === 'am'
    ? `👤 *${profile.realName}*\n📍 ${profile.connectionCity}${profile.connectionCountry ? `, ${profile.connectionCountry}` : ''}\n⭐ የእምነት ነጥብ: ${profile.trustScore}/100\n✅ የተረጋገጠ: ${profile.verifiedReconnector ? 'አዎ' : 'አይደለም'}\n\n*ስታቲስቲክስ*\n📝 ንቁ ልጥፎች: ${stats.activePosts}\n🎉 የተገናኙ: ${stats.reconnectedPosts}\n📬 በመጠባበቅ ላይ ያሉ ጥያቄዎች: ${stats.pendingClaims}`
    : `👤 *${profile.realName}*\n📍 ${profile.connectionCity}${profile.connectionCountry ? `, ${profile.connectionCountry}` : ''}\n⭐ Trust Score: ${profile.trustScore}/100\n✅ Verified Reconnector: ${profile.verifiedReconnector ? 'Yes' : 'No'}\n\n*Statistics*\n📝 Active Posts: ${stats.activePosts}\n🎉 Reconnected: ${stats.reconnectedPosts}\n📬 Pending Claims: ${stats.pendingClaims}`;

  await ctx.reply(profileText, {
    parse_mode: 'Markdown',
    ...getProfileKeyboard(ctx.session.language),
  });
});

bot.hears(ctx => ctx.session.language === 'am' ? '📝 አዲስ ልጥፍ' : '📝 New Post', async (ctx) => {
  const telegramId = ctx.from.id.toString();
  const profile = await WantedProfile.findOne({ telegramId });

  if (!profile) {
    await ctx.reply(
      ctx.session.language === 'am'
        ? 'ልጥፍ ለመፍጠር መጀመሪያ መገለጫዎን ያገናኙ።'
        : 'Please link your profile first to create a post.'
    );
    return;
  }

  ctx.scene.enter('createPost');
});

bot.hears(ctx => ctx.session.language === 'am' ? '🔍 አስስ' : '🔍 Browse', async (ctx) => {
  ctx.scene.enter('browsePosts');
});

bot.hears(ctx => ctx.session.language === 'am' ? '📬 ጥያቄዎች' : '📬 Claims', async (ctx) => {
  const telegramId = ctx.from.id.toString();
  const profile = await WantedProfile.findOne({ telegramId });

  if (!profile) {
    await ctx.reply(
      ctx.session.language === 'am'
        ? 'ጥያቄዎችን ለማየት መጀመሪያ መገለጫዎን ያገናኙ።'
        : 'Please link your profile first to view claims.'
    );
    return;
  }

  await showClaims(ctx, profile.userId);
});

bot.hears(ctx => ctx.session.language === 'am' ? '⚙️ ቅንብሮች' : '⚙️ Settings', async (ctx) => {
  ctx.scene.enter('settings');
});

bot.hears(ctx => ctx.session.language === 'am' ? '❓ እርዳታ' : '❓ Help', async (ctx) => {
  await ctx.reply(
    ctx.session.language === 'am'
      ? 'ትዕዛዞችን ለማየት /help ይጠቀሙ።'
      : 'Use /help to see available commands.'
  );
});

// Profile keyboard actions
bot.hears('📊 Statistics', async (ctx) => {
  await bot.command('stats')(ctx);
});

bot.hears('📊 ስታቲስቲክስ', async (ctx) => {
  await bot.command('stats')(ctx);
});

bot.hears(ctx => ctx.message.text === '✏️ Edit' || ctx.message.text === '✏️ አርትዕ', async (ctx) => {
  ctx.scene.enter('profileEdit');
});

bot.hears(ctx => ctx.message.text === '🔙 Back to Main' || ctx.message.text === '🔙 ወደ ዋና ምናሌ', async (ctx) => {
  const telegramId = ctx.from.id.toString();
  const profile = await WantedProfile.findOne({ telegramId });
  
  await ctx.reply(
    ctx.session.language === 'am' ? 'ዋና ምናሌ' : 'Main Menu',
    getMainKeyboard(ctx.session.language, !!profile)
  );
});

// ACTION HANDLERS
bot.action(/^share_channel_(.+)$/, async (ctx) => {
  const postId = ctx.match[1];
  const post = await WantedPost.findById(postId).lean();
  
  if (!post) {
    await ctx.answerCbQuery('Post not found');
    return;
  }

  const shareUrl = `${process.env.FRONTEND_URL}/wanted/post/${postId}`;
  const shareText = `🔍 *Falagiye Reconnection Post*\n\n${post.city}, ${post.year}\n\n${shareUrl}\n\n🤖 @reunite_bot`;

  await ctx.answerCbQuery();
  
  // Let user forward to their contacts
  await ctx.reply(
    `📤 *Share this post*\n\nForward this message or copy the link:\n\n${shareUrl}`,
    { 
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        [Markup.button.switchToChat('📤 Share to Chat', shareText)],
        [Markup.button.url('🌐 Open on Web', shareUrl)],
      ])
    }
  );
});

bot.action(shareHandler.action, shareHandler.handler);
bot.action(copyHandler.action, copyHandler.handler);

// MESSAGE HANDLER (for verification codes)

bot.on('text', async (ctx) => {
  const text = ctx.message.text.trim();
  
  if (text.length >= 6 && text.length <= 32 && !text.includes(' ') && !text.startsWith('/')) {
    const telegramId = ctx.from.id.toString();
    
    try {
      const result = await verificationService.verifyTelegram(text, telegramId);
      
      if (result.success) {
        await ctx.reply(
          ctx.session.language === 'am'
            ? '✅ የቴሌግራም መለያዎ በተሳካ ሁኔታ ተረጋግጧል!'
            : '✅ Your Telegram account has been successfully verified!',
          getMainKeyboard(ctx.session.language, true)
        );
      }
    } catch (error) {
      // Not a valid verification code, ignore
    }
    return;
  }
});

// HELPER FUNCTIONS

async function getProfileStats(userId) {
  const [activePosts, reconnectedPosts, pendingClaims] = await Promise.all([
    WantedPost.countDocuments({ poster: userId, status: 'active' }),
    WantedPost.countDocuments({ poster: userId, status: 'reconnected' }),
    Claim.countDocuments({ 
      post: { $in: await WantedPost.find({ poster: userId }).distinct('_id') },
      status: 'pending' 
    }),
  ]);

  return { activePosts, reconnectedPosts, pendingClaims };
}

async function showClaims(ctx, userId) {
  const pendingClaims = await Claim.find({
    post: { $in: await WantedPost.find({ poster: userId }).distinct('_id') },
    status: 'pending',
  }).populate('claimantProfile', 'realName').limit(10);

  if (pendingClaims.length === 0) {
    await ctx.reply(
      ctx.session.language === 'am'
        ? 'ምንም በመጠባበቅ ላይ ያለ ጥያቄ የለም።'
        : 'No pending claims.'
    );
    return;
  }

  let message = ctx.session.language === 'am'
    ? `📬 *በመጠባበቅ ላይ ያሉ ጥያቄዎች (${pendingClaims.length})*\n\n`
    : `📬 *Pending Claims (${pendingClaims.length})*\n\n`;

  pendingClaims.forEach((claim, i) => {
    message += ctx.session.language === 'am'
      ? `${i + 1}. ${claim.claimantProfile?.realName || 'ተጠቃሚ'}\n`
      : `${i + 1}. ${claim.claimantProfile?.realName || 'User'}\n`;
  });

  message += ctx.session.language === 'am'
    ? '\nለመገምገም ድህረ ገጹን ይጎብኙ።'
    : '\nVisit the website to review them.';

  await ctx.reply(message, { parse_mode: 'Markdown' });
}

// ERROR HANDLER

bot.catch((err, ctx) => {
  console.error('Telegram bot error:', err);
  ctx.reply(
    ctx.session?.language === 'am'
      ? 'የሆነ ችግር ተፈጥሯል። እባክዎ ቆይተው ይሞክሩ።'
      : 'Something went wrong. Please try again later.'
  );
});
}



export const wantedBot = bot;
export { notificationHandler };
export default bot;
