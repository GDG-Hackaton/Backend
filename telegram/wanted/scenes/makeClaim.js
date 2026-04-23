import { Scenes } from 'telegraf';
import { Claim } from '../../../modules/wanted/models/Claim.js';
import { WantedPost } from '../../../modules/wanted/models/WantedPost.js';
import { WantedProfile } from '../../../modules/wanted/models/WantedProfile.js';
import { getCancelKeyboard, removeKeyboard } from '../keyboards.js';
import bcrypt from 'bcrypt';

export const makeClaimScene = new Scenes.WizardScene(
  'makeClaim',
  // Step 1: Get post ID from callback
  async (ctx) => {
    // Post ID should be passed in state
    return ctx.wizard.next();
  },

  async (ctx) => {
    const answer = ctx.message.text;
    
    if (answer === '❌ Cancel' || answer === '❌ ሰርዝ') {
      await ctx.reply(
        ctx.session.language === 'am' ? 'ጥያቄ መጠየቅ ተሰርዟል።' : 'Claim cancelled.',
        removeKeyboard
      );
      return ctx.scene.leave();
    }
    
    try {
      const telegramId = ctx.from.id.toString();
      const profile = await WantedProfile.findOne({ telegramId });
      
      if (!profile) {
        await ctx.reply(
          ctx.session.language === 'am'
            ? 'ጥያቄ ለመጠየቅ መጀመሪያ መገለጫዎን ያገናኙ።'
            : 'Please link your profile first to submit a claim.',
          removeKeyboard
        );
        return ctx.scene.leave();
      }
      
      const post = ctx.wizard.state.post;
      
      
      // Create claim regardless of answer (poster will review)
      const claim = await Claim.create({
        post: post._id,
        claimant: profile.userId,
        claimantProfile: profile._id,
        status: 'pending',
      });
      
      let message = ctx.session.language === 'am'
        ? `✅ *የይገባኛል ጥያቄዎ ቀርቧል!*\n\nለጣፊው ለመገምገም ተልኳል። ውሳኔ ሲደረግ እናሳውቅዎታለን።`
        : `✅ *Your claim has been submitted!*\n\nIt has been sent to the poster for review. We'll notify you when there's a decision.`;
      
      if (isCorrect) {
        message += ctx.session.language === 'am'
          ? '\n\n✨ መልስዎ ከሚጠበቀው ጋር ይዛመዳል!'
          : '\n\n✨ Your answer matches what was expected!';
      }
      
      await ctx.reply(message, { parse_mode: 'Markdown', ...removeKeyboard });
      
    } catch (error) {
      console.error('Error submitting claim:', error);
      await ctx.reply(
        ctx.session.language === 'am'
          ? '❌ ጥያቄ ማቅረብ አልተሳካም። እባክዎ እንደገና ይሞክሩ።'
          : '❌ Failed to submit claim. Please try again.',
        removeKeyboard
      );
    }
    
    return ctx.scene.leave();
  }
);

// Handle claim action from post view
makeClaimScene.action(/^claim_(.+)$/, async (ctx) => {
  const postId = ctx.match[1];
  ctx.wizard.state.postId = postId;
  
  await ctx.answerCbQuery();
  await ctx.wizard.next();
  await ctx.wizard.steps[ctx.wizard.cursor](ctx);
});
