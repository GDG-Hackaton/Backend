import { Scenes, Markup } from 'telegraf';
import { WantedProfile } from '../../../modules/wanted/models/WantedProfile.js';
import { getMainKeyboard, removeKeyboard } from '../keyboards.js';

export const profileEditScene = new Scenes.WizardScene(
  'profileEdit',
  // Step 1: Show edit options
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
        ctx.session.language === 'am' ? '✏️ ስም አርትዕ' : '✏️ Edit Name',
        'edit_name'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '📍 ከተማ አርትዕ' : '📍 Edit City',
        'edit_city'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '📞 ስልክ አርትዕ' : '📞 Edit Phone',
        'edit_phone'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '🔙 ተመለስ' : '🔙 Back',
        'edit_back'
      )],
    ]);

    await ctx.reply(
      ctx.session.language === 'am'
        ? `✏️ *መገለጫ አርትዕ*\n\nስም: ${profile.realName}\nከተማ: ${profile.connectionCity}\nስልክ: ${profile.phoneNumber || 'አልተሰጠም'}\n\nምን ማርትዕ ይፈልጋሉ?`
        : `✏️ *Edit Profile*\n\nName: ${profile.realName}\nCity: ${profile.connectionCity}\nPhone: ${profile.phoneNumber || 'Not provided'}\n\nWhat would you like to edit?`,
      { parse_mode: 'Markdown', ...keyboard }
    );

    return ctx.wizard.next();
  },
  // Step 2: Handle field selection
  async (ctx) => {
    // Handled by actions
    return ctx.wizard.next();
  }
);

profileEditScene.action('edit_name', async (ctx) => {
  ctx.wizard.state.editing = 'realName';
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  await ctx.reply(
    ctx.session.language === 'am'
      ? 'አዲሱን ስምዎን ያስገቡ፡'
      : 'Enter your new name:',
    Markup.keyboard([[ctx.session.language === 'am' ? '❌ ሰርዝ' : '❌ Cancel']]).resize()
  );
});

profileEditScene.action('edit_city', async (ctx) => {
  ctx.wizard.state.editing = 'connectionCity';
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  await ctx.reply(
    ctx.session.language === 'am'
      ? 'አዲሱን ከተማ ያስገቡ፡'
      : 'Enter your new city:',
    Markup.keyboard([[ctx.session.language === 'am' ? '❌ ሰርዝ' : '❌ Cancel']]).resize()
  );
});

profileEditScene.action('edit_phone', async (ctx) => {
  ctx.wizard.state.editing = 'phoneNumber';
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  await ctx.reply(
    ctx.session.language === 'am'
      ? 'አዲሱን ስልክ ቁጥር ያስገቡ፡\n(ለምሳሌ +251912345678)'
      : 'Enter your new phone number:\n(e.g., +251912345678)',
    Markup.keyboard([[ctx.session.language === 'am' ? '❌ ሰርዝ' : '❌ Cancel']]).resize()
  );
});

profileEditScene.action('edit_back', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  await ctx.reply(
    ctx.session.language === 'am' ? 'ወደ ዋና ምናሌ ተመለስ።' : 'Returned to main menu.',
    getMainKeyboard(ctx.session.language, true)
  );
  return ctx.scene.leave();
});

profileEditScene.on('text', async (ctx) => {
  const text = ctx.message.text;
  
  if (text === '❌ Cancel' || text === '❌ ሰርዝ') {
    await ctx.reply(
      ctx.session.language === 'am' ? 'ማርትዕ ተሰርዟል።' : 'Edit cancelled.',
      getMainKeyboard(ctx.session.language, true)
    );
    return ctx.scene.leave();
  }

  const editing = ctx.wizard.state.editing;
  const profile = ctx.wizard.state.profile;

  if (editing === 'realName') {
    profile.realName = text;
  } else if (editing === 'connectionCity') {
    profile.connectionCity = text;
  } else if (editing === 'phoneNumber') {
    profile.phoneNumber = text;
  }

  await profile.save();

  await ctx.reply(
    ctx.session.language === 'am'
      ? '✅ መገለጫዎ ተዘምኗል!'
      : '✅ Your profile has been updated!',
    getMainKeyboard(ctx.session.language, true)
  );

  return ctx.scene.leave();
});


