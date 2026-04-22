import { Scenes, Markup } from 'telegraf';
import { WantedPost } from '../../../modules/wanted/models/WantedPost.js';
import { WantedProfile } from '../../../modules/wanted/models/WantedProfile.js';
import { getCancelKeyboard, getConfirmKeyboard, getSkipKeyboard, removeKeyboard } from '../keyboards.js';
import bcrypt from 'bcrypt';

const CATEGORIES = {
  en: [
    'Childhood Friend', 'Old Neighbor', 'Former Colleague',
    'School Friend', 'Community Member', 'Event Connection',
    'Family Connection', 'Other'
  ],
  am: [
    'የልጅነት ጓደኛ', 'የቀድሞ ጎረቤት', 'የቀድሞ የስራ ባልደረባ',
    'የትምህርት ቤት ጓደኛ', 'የማህበረሰብ አባል', 'በክስተት የተዋወቅን',
    'የቤተሰብ ግንኙነት', 'ሌላ'
  ],
};

export const createPostScene = new Scenes.WizardScene(
  'createPost',
  // Step 1: Memory Text
  async (ctx) => {
    ctx.wizard.state.data = {};
    
    await ctx.reply(
      ctx.session.language === 'am'
        ? '📝 *ደረጃ 1/5*\n\nስለሚፈልጉት ሰው የሚያስታውሱትን ይጻፉ።\n\nለምሳሌ፡ "በአዲስ አበባ የመጀመሪያ ደረጃ ትምህርት ቤት አብረን ነበርን። ከትምህርት በኋላ አብረን እግር ኳስ እንጫወት ነበር..."'
        : '📝 *Step 1/5*\n\nWrite about your memory with the person you\'re looking for.\n\nExample: "We went to elementary school together in Addis Ababa. We used to play soccer after school..."',
      { parse_mode: 'Markdown', ...getCancelKeyboard(ctx.session.language) }
    );
    return ctx.wizard.next();
  },
  // Step 1: Save Memory
  async (ctx) => {
    const text = ctx.message.text;
    
    if (text === '❌ Cancel' || text === '❌ ሰርዝ') {
      await ctx.reply(
        ctx.session.language === 'am' ? 'ልጥፍ መፍጠር ተሰርዟል።' : 'Post creation cancelled.',
        removeKeyboard
      );
      return ctx.scene.leave();
    }
    
    ctx.wizard.state.data.memoryText = {
      [ctx.session.language]: text,
    };
    
    await ctx.reply(
      ctx.session.language === 'am'
        ? '📍 *ደረጃ 2/5*\n\nየትኛውን ከተማ ነው የሚያስታውሱት?'
        : '📍 *Step 2/5*\n\nWhich city do you associate with this memory?',
      { parse_mode: 'Markdown', ...getCancelKeyboard(ctx.session.language) }
    );
    return ctx.wizard.next();
  },
  // Step 2: Save City
  async (ctx) => {
    const text = ctx.message.text;
    
    if (text === '❌ Cancel' || text === '❌ ሰርዝ') {
      await ctx.reply(
        ctx.session.language === 'am' ? 'ልጥፍ መፍጠር ተሰርዟል።' : 'Post creation cancelled.',
        removeKeyboard
      );
      return ctx.scene.leave();
    }
    
    ctx.wizard.state.data.city = text;
    
    await ctx.reply(
      ctx.session.language === 'am'
        ? '📅 *ደረጃ 3/5*\n\nበየትኛው ዓመት ነበር? (ለምሳሌ 2010)'
        : '📅 *Step 3/5*\n\nWhat year was this? (e.g., 2010)',
      { parse_mode: 'Markdown', ...getCancelKeyboard(ctx.session.language) }
    );
    return ctx.wizard.next();
  },
  // Step 3: Save Year
  async (ctx) => {
    const text = ctx.message.text;
    
    if (text === '❌ Cancel' || text === '❌ ሰርዝ') {
      await ctx.reply(
        ctx.session.language === 'am' ? 'ልጥፍ መፍጠር ተሰርዟል።' : 'Post creation cancelled.',
        removeKeyboard
      );
      return ctx.scene.leave();
    }
    
    const year = parseInt(text);
    if (isNaN(year) || year < 1900 || year > new Date().getFullYear()) {
      await ctx.reply(
        ctx.session.language === 'am'
          ? 'እባክዎ ትክክለኛ ዓመት ያስገቡ (ለምሳሌ 2010)'
          : 'Please enter a valid year (e.g., 2010)'
      );
      return;
    }
    
    ctx.wizard.state.data.year = year;
    
    const categories = CATEGORIES[ctx.session.language];
    const keyboard = categories.map(cat => [Markup.button.callback(cat, `cat_${cat}`)]);
    keyboard.push([Markup.button.callback(
      ctx.session.language === 'am' ? '❌ ሰርዝ' : '❌ Cancel',
      'cancel'
    )]);
    
    await ctx.reply(
      ctx.session.language === 'am'
        ? '🏷️ *ደረጃ 4/5*\n\nምድብ ይምረጡ፡'
        : '🏷️ *Step 4/5*\n\nSelect a category:',
      { parse_mode: 'Markdown', ...Markup.inlineKeyboard(keyboard) }
    );
    return ctx.wizard.next();
  },
  // Step 4: Category selection (handled by action)
  async (ctx) => {
    // This step is handled by action handlers
    return ctx.wizard.next();
  },
  // Step 5: Secret Questions
  async (ctx) => {
    await ctx.reply(
      ctx.session.language === 'am'
        ? '🔐 *ደረጃ 5/5*\n\nማንነት ለማረጋገጥ አንድ ሚስጥራዊ ጥያቄ ይፍጠሩ።\n\nለምሳሌ፡ "የልጅነታችን የቤት እንስሳ ስም ማን ነበር?"'
        : '🔐 *Step 5/5*\n\nCreate a secret question to verify identity.\n\nExample: "What was the name of our childhood pet?"',
      { parse_mode: 'Markdown', ...getCancelKeyboard(ctx.session.language) }
    );
    return ctx.wizard.next();
  },
  // Step 5: Save Question
  async (ctx) => {
    const text = ctx.message.text;
    
    if (text === '❌ Cancel' || text === '❌ ሰርዝ') {
      await ctx.reply(
        ctx.session.language === 'am' ? 'ልጥፍ መፍጠር ተሰርዟል።' : 'Post creation cancelled.',
        removeKeyboard
      );
      return ctx.scene.leave();
    }
    
    ctx.wizard.state.data.questionText = text;
    
    await ctx.reply(
      ctx.session.language === 'am'
        ? '✅ ለዚህ ጥያቄ ትክክለኛው መልስ ምንድን ነው?'
        : '✅ What is the correct answer to this question?',
      getCancelKeyboard(ctx.session.language)
    );
    return ctx.wizard.next();
  },
  // Step 6: Save Answer and Create Post
  async (ctx) => {
    const text = ctx.message.text;
    
    if (text === '❌ Cancel' || text === '❌ ሰርዝ') {
      await ctx.reply(
        ctx.session.language === 'am' ? 'ልጥፍ መፍጠር ተሰርዟል።' : 'Post creation cancelled.',
        removeKeyboard
      );
      return ctx.scene.leave();
    }
    
    try {
      const telegramId = ctx.from.id.toString();
      const profile = await WantedProfile.findOne({ telegramId });
      
      const hashedAnswer = await bcrypt.hash(text.toLowerCase().trim(), 10);
      
      const post = await WantedPost.create({
        poster: profile.userId,
        posterProfile: profile._id,
        memoryText: ctx.wizard.state.data.memoryText,
        city: ctx.wizard.state.data.city,
        year: ctx.wizard.state.data.year,
        category: ctx.wizard.state.data.category,
        secretQuestions: [{
          question: {
            en: ctx.wizard.state.data.questionText,
            am: ctx.wizard.state.data.questionText,
          },
          answerHash: hashedAnswer,
        }],
        status: 'active',
      });
      
      await ctx.reply(
        ctx.session.language === 'am'
          ? `✅ *ልጥፍዎ ታትሟል!*\n\nሌሎች አሁን ሊያዩት እና ሊጠይቁት ይችላሉ።\n\n🔗 ${process.env.FRONTEND_URL}/wanted/post/${post._id}`
          : `✅ *Your post has been published!*\n\nOthers can now see it and submit claims.\n\n🔗 ${process.env.FRONTEND_URL}/wanted/post/${post._id}`,
        { parse_mode: 'Markdown', ...removeKeyboard }
      );
    } catch (error) {
      console.error('Error creating post:', error);
      await ctx.reply(
        ctx.session.language === 'am'
          ? '❌ ልጥፍ መፍጠር አልተሳካም። እባክዎ እንደገና ይሞክሩ።'
          : '❌ Failed to create post. Please try again.',
        removeKeyboard
      );
    }
    
    return ctx.scene.leave();
  }
);

// Handle category selection
createPostScene.action(/^cat_(.+)$/, async (ctx) => {
  const category = ctx.match[1];
  ctx.wizard.state.data.category = category;
  
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  
  // Continue to next step
  ctx.wizard.next();
  await ctx.wizard.steps[ctx.wizard.cursor](ctx);
});

createPostScene.action('cancel', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  await ctx.reply(
    ctx.session.language === 'am' ? 'ልጥፍ መፍጠር ተሰርዟል።' : 'Post creation cancelled.',
    removeKeyboard
  );
  return ctx.scene.leave();
});
