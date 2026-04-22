// server/telegram/wanted/actions/shareHandler.js
import { Markup } from 'telegraf';
import { WantedPost } from '../../../modules/wanted/models/WantedPost.js';

export const shareHandler = {
  // Handle share button click
  action: /^share_(.+)$/,
  handler: async (ctx) => {
    const postId = ctx.match[1];
    const post = await WantedPost.findById(postId).lean();
    
    if (!post) {
      await ctx.answerCbQuery(
        ctx.session.language === 'am' ? 'ልጥፍ አልተገኘም' : 'Post not found'
      );
      return;
    }

    const shareUrl = `${process.env.FRONTEND_URL}/wanted/post/${postId}`;
    const shareText = ctx.session.language === 'am'
      ? `🔍 *ፈላጊዬ ላይ ያለ ልጥፍ*\n\n${post.city}, ${post.year}\n\n${shareUrl}`
      : `🔍 *Post on Falagiye*\n\n${post.city}, ${post.year}\n\n${shareUrl}`;

    const keyboard = Markup.inlineKeyboard([
      [Markup.button.switchToChat(
        ctx.session.language === 'am' ? '📤 አጋራ' : '📤 Share',
        shareText
      )],
      [Markup.button.url(
        ctx.session.language === 'am' ? '🌐 ድህረ ገጽ ላይ ክፈት' : '🌐 Open on Web',
        shareUrl
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '📋 ሊንክ ቅዳ' : '📋 Copy Link',
        `copy_${postId}`
      )],
    ]);

    await ctx.answerCbQuery();
    await ctx.reply(shareText, { parse_mode: 'Markdown', ...keyboard });
  },
};

export const copyHandler = {
  action: /^copy_(.+)$/,
  handler: async (ctx) => {
    const postId = ctx.match[1];
    const shareUrl = `${process.env.FRONTEND_URL}/wanted/post/${postId}`;
    
    await ctx.answerCbQuery(
      ctx.session.language === 'am' ? 'ሊንክ ተቀድቷል!' : 'Link copied!'
    );
    await ctx.reply(
      ctx.session.language === 'am'
        ? `📋 ሊንክ: \`${shareUrl}\`\n\nበድህረ ገጹ ላይ መለጠፍ ይችላሉ።`
        : `📋 Link: \`${shareUrl}\`\n\nYou can paste this in your browser.`,
      { parse_mode: 'Markdown' }
    );
  },
};
