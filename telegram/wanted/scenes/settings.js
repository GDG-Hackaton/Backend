import { Scenes, Markup } from 'telegraf';
import { WantedProfile } from '../../../modules/wanted/models/WantedProfile.js';
import { getMainKeyboard, removeKeyboard } from '../keyboards.js';

export const settingsScene = new Scenes.WizardScene(
  'settings',
  // Step 1: Show settings menu
  async (ctx) => {
    const telegramId = ctx.from.id.toString();
    const profile = await WantedProfile.findOne({ telegramId });
    
    if (!profile) {
      await ctx.reply(
        ctx.session.language === 'am'
          ? 'መጀመሪያ መገለጫዎን ያገናኙ።'
          : 'Please link your profile first.',
        getMainKeyboard(ctx.session.language, false)
      );
      return ctx.scene.leave();
    }

    ctx.wizard.state.profile = profile;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback(
        ctx.session.language === 'am' ? '🌐 ቋንቋ ቀይር' : '🌐 Change Language',
        'settings_language'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '🔔 ማሳወቂያዎች' : '🔔 Notifications',
        'settings_notifications'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '🔗 መገለጫ አላቅቅ' : '🔗 Unlink Profile',
        'settings_unlink'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '📊 የግላዊነት ቅንብሮች' : '📊 Privacy Settings',
        'settings_privacy'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '🔙 ተመለስ' : '🔙 Back',
        'settings_back'
      )],
    ]);

    await ctx.reply(
      ctx.session.language === 'am'
        ? '⚙️ *ቅንብሮች*\n\nምን ማስተካከል ይፈልጋሉ?'
        : '⚙️ *Settings*\n\nWhat would you like to adjust?',
      { parse_mode: 'Markdown', ...keyboard }
    );

    return ctx.wizard.next();
  },
  // Step 2: Handle settings actions
  async (ctx) => {
    // Actions handled by callbacks
    return ctx.wizard.next();
  }
);

// Language settings
settingsScene.action('settings_language', async (ctx) => {
  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback('🇺🇸 English', 'lang_en')],
    [Markup.button.callback('🇪🇹 አማርኛ', 'lang_am')],
    [Markup.button.callback(
      ctx.session.language === 'am' ? '🔙 ተመለስ' : '🔙 Back',
      'back_to_settings'
    )],
  ]);

  await ctx.editMessageText(
    ctx.session.language === 'am'
      ? '🌐 *ቋንቋ ይምረጡ*'
      : '🌐 *Select Language*',
    { parse_mode: 'Markdown', ...keyboard }
  );
});

settingsScene.action('lang_en', async (ctx) => {
  ctx.session.language = 'en';
  const profile = ctx.wizard.state.profile;
  if (profile) {
    profile.preferredLanguage = 'en';
    await profile.save();
  }
  
  await ctx.answerCbQuery('Language set to English');
  await backToSettings(ctx);
});

settingsScene.action('lang_am', async (ctx) => {
  ctx.session.language = 'am';
  const profile = ctx.wizard.state.profile;
  if (profile) {
    profile.preferredLanguage = 'am';
    await profile.save();
  }
  
  await ctx.answerCbQuery('ቋንቋ ወደ አማርኛ ተቀይሯል');
  await backToSettings(ctx);
});

// Notification settings
settingsScene.action('settings_notifications', async (ctx) => {
  const profile = ctx.wizard.state.profile;
  const notificationsEnabled = profile.privacySettings?.allowNotifications !== false;

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback(
      notificationsEnabled 
        ? (ctx.session.language === 'am' ? '🔕 አሰናክል' : '🔕 Disable')
        : (ctx.session.language === 'am' ? '🔔 አንቃ' : '🔔 Enable'),
      'toggle_notifications'
    )],
    [Markup.button.callback(
      ctx.session.language === 'am' ? '🔙 ተመለስ' : '🔙 Back',
      'back_to_settings'
    )],
  ]);

  await ctx.editMessageText(
    ctx.session.language === 'am'
      ? `🔔 *ማሳወቂያ ቅንብሮች*\n\nሁኔታ: ${notificationsEnabled ? '✅ ነቅቷል' : '❌ ሰናክሏል'}\n\nከቴሌግራም በኩል ማሳወቂያዎችን መቀበል ይፈልጋሉ?`
      : `🔔 *Notification Settings*\n\nStatus: ${notificationsEnabled ? '✅ Enabled' : '❌ Disabled'}\n\nWould you like to receive notifications via Telegram?`,
    { parse_mode: 'Markdown', ...keyboard }
  );
});

settingsScene.action('toggle_notifications', async (ctx) => {
  const profile = ctx.wizard.state.profile;
  const current = profile.privacySettings?.allowNotifications !== false;
  
  profile.privacySettings = {
    ...profile.privacySettings,
    allowNotifications: !current,
  };
  await profile.save();

  await ctx.answerCbQuery(
    !current 
      ? (ctx.session.language === 'am' ? 'ማሳወቂያዎች ነቅተዋል' : 'Notifications enabled')
      : (ctx.session.language === 'am' ? 'ማሳወቂያዎች ሰናክለዋል' : 'Notifications disabled')
  );

  // Refresh the settings view
  ctx.wizard.state.profile = profile;
  await settingsScene.action('settings_notifications')(ctx);
});

// Privacy settings
settingsScene.action('settings_privacy', async (ctx) => {
  const profile = ctx.wizard.state.profile;
  const showInSearch = profile.privacySettings?.showInSearch !== false;

  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback(
      showInSearch
        ? (ctx.session.language === 'am' ? '👁️ ከፍለጋ ደብቅ' : '👁️ Hide from Search')
        : (ctx.session.language === 'am' ? '👁️ በፍለጋ አሳይ' : '👁️ Show in Search'),
      'toggle_search_visibility'
    )],
    [Markup.button.callback(
      ctx.session.language === 'am' ? '🔙 ተመለስ' : '🔙 Back',
      'back_to_settings'
    )],
  ]);

  await ctx.editMessageText(
    ctx.session.language === 'am'
      ? `📊 *የግላዊነት ቅንብሮች*\n\nበፍለጋ ውጤቶች ውስጥ መታየት: ${showInSearch ? '✅ አዎ' : '❌ አይደለም'}`
      : `📊 *Privacy Settings*\n\nVisible in search results: ${showInSearch ? '✅ Yes' : '❌ No'}`,
    { parse_mode: 'Markdown', ...keyboard }
  );
});

settingsScene.action('toggle_search_visibility', async (ctx) => {
  const profile = ctx.wizard.state.profile;
  const current = profile.privacySettings?.showInSearch !== false;
  
  profile.privacySettings = {
    ...profile.privacySettings,
    showInSearch: !current,
  };
  await profile.save();

  await ctx.answerCbQuery(
    !current
      ? (ctx.session.language === 'am' ? 'አሁን በፍለጋ ይታያሉ' : 'Now visible in search')
      : (ctx.session.language === 'am' ? 'አሁን ከፍለጋ ተደብቀዋል' : 'Now hidden from search')
  );

  ctx.wizard.state.profile = profile;
  await settingsScene.action('settings_privacy')(ctx);
});

// Unlink profile
settingsScene.action('settings_unlink', async (ctx) => {
  const keyboard = Markup.inlineKeyboard([
    [
      Markup.button.callback(
        ctx.session.language === 'am' ? '✅ አዎ አላቅቅ' : '✅ Yes, Unlink',
        'confirm_unlink'
      ),
      Markup.button.callback(
        ctx.session.language === 'am' ? '❌ አይ' : '❌ No',
        'back_to_settings'
      ),
    ],
  ]);

  await ctx.editMessageText(
    ctx.session.language === 'am'
      ? '⚠️ *ማረጋገጫ*\n\nመገለጫዎን ከቴሌግራም ማላቀቅ እንደሚፈልጉ እርግጠኛ ነዎት?\n\nማሳወቂያዎችን መቀበል አይችሉም።'
      : '⚠️ *Confirmation*\n\nAre you sure you want to unlink your profile from Telegram?\n\nYou will no longer receive notifications.',
    { parse_mode: 'Markdown', ...keyboard }
  );
});

settingsScene.action('confirm_unlink', async (ctx) => {
  const profile = ctx.wizard.state.profile;
  
  profile.telegramId = null;
  profile.telegramVerified = false;
  await profile.save();

  await ctx.answerCbQuery(
    ctx.session.language === 'am' ? 'መገለጫ ተላቋል' : 'Profile unlinked'
  );
  
  await ctx.editMessageText(
    ctx.session.language === 'am'
      ? '✅ መገለጫዎ ከቴሌግራም ተላቋል።'
      : '✅ Your profile has been unlinked from Telegram.',
    removeKeyboard
  );
  
  return ctx.scene.leave();
});

settingsScene.action('back_to_settings', async (ctx) => {
  await backToSettings(ctx);
});

settingsScene.action('settings_back', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  await ctx.reply(
    ctx.session.language === 'am' ? 'ወደ ዋና ምናሌ ተመለስ።' : 'Returned to main menu.',
    getMainKeyboard(ctx.session.language, true)
  );
  return ctx.scene.leave();
});

async function backToSettings(ctx) {
  ctx.wizard.cursor = 0;
  await ctx.wizard.steps[0](ctx);
}


