import { Scenes, Markup } from 'telegraf';
import { WantedPost } from '../../../modules/wanted/models/WantedPost.js';
import { getCancelKeyboard, getPostActionsKeyboard, getPaginationKeyboard, removeKeyboard } from '../keyboards.js';

export const browsePostsScene = new Scenes.WizardScene(
  'browsePosts',
  // Step 1: Choose filter
  async (ctx) => {
    const keyboard = Markup.inlineKeyboard([
      [Markup.button.callback(
        ctx.session.language === 'am' ? '📍 በከተማ' : '📍 By City',
        'filter_city'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '📅 በዓመት' : '📅 By Year',
        'filter_year'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '🔍 ሁሉንም' : '🔍 All Posts',
        'filter_all'
      )],
      [Markup.button.callback(
        ctx.session.language === 'am' ? '❌ ሰርዝ' : '❌ Cancel',
        'cancel'
      )],
    ]);
    
    await ctx.reply(
      ctx.session.language === 'am'
        ? '🔍 *ልጥፎችን ያስሱ*\n\nእንዴት ማጣራት ይፈልጋሉ?'
        : '🔍 *Browse Posts*\n\nHow would you like to filter?',
      { parse_mode: 'Markdown', ...keyboard }
    );
    
    ctx.wizard.state.data = { page: 1 };
    return ctx.wizard.next();
  },
  // Step 2: Handle filter selection or show posts
  async (ctx) => {
    // This step is handled by action handlers
    return ctx.wizard.next();
  },
  // Step 3: Show posts
  async (ctx) => {
    await showPosts(ctx);
  }
);

// Handle filter actions
browsePostsScene.action('filter_all', async (ctx) => {
  ctx.wizard.state.data.filter = {};
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  await showPosts(ctx);
});

browsePostsScene.action('filter_city', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  
  await ctx.reply(
    ctx.session.language === 'am'
      ? '📍 የከተማ ስም ያስገቡ፡'
      : '📍 Enter city name:',
    getCancelKeyboard(ctx.session.language)
  );
  
  // Wait for city input
  ctx.wizard.state.data.waitingFor = 'city';
});

browsePostsScene.action('filter_year', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  
  await ctx.reply(
    ctx.session.language === 'am'
      ? '📅 ዓመት ያስገቡ (ለምሳሌ 2010)፡'
      : '📅 Enter year (e.g., 2010):',
    getCancelKeyboard(ctx.session.language)
  );
  
  ctx.wizard.state.data.waitingFor = 'year';
});

browsePostsScene.action('cancel', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  await ctx.reply(
    ctx.session.language === 'am' ? 'ማሰስ ተሰርዟል።' : 'Browsing cancelled.',
    removeKeyboard
  );
  return ctx.scene.leave();
});

// Handle pagination
browsePostsScene.action(/^page_(\d+)$/, async (ctx) => {
  const page = parseInt(ctx.match[1]);
  ctx.wizard.state.data.page = page;
  await ctx.answerCbQuery();
  await ctx.editMessageReplyMarkup(undefined);
  await showPosts(ctx);
});

// Handle text input for filters
browsePostsScene.on('text', async (ctx) => {
  const text = ctx.message.text;
  const waitingFor = ctx.wizard.state.data.waitingFor;
  
  if (text === '❌ Cancel' || text === '❌ ሰርዝ') {
    await ctx.reply(
      ctx.session.language === 'am' ? 'ማሰስ ተሰርዟል።' : 'Browsing cancelled.',
      removeKeyboard
    );
    return ctx.scene.leave();
  }
  
  if (waitingFor === 'city') {
    ctx.wizard.state.data.filter = { city: text };
    await showPosts(ctx);
  } else if (waitingFor === 'year') {
    const year = parseInt(text);
    if (isNaN(year)) {
      await ctx.reply(
        ctx.session.language === 'am'
          ? 'እባክዎ ትክክለኛ ዓመት ያስገቡ'
          : 'Please enter a valid year'
      );
      return;
    }
    ctx.wizard.state.data.filter = { year };
    await showPosts(ctx);
  }
});

// Helper function to show posts
async function showPosts(ctx) {
  const filter = ctx.wizard.state.data.filter || {};
  const page = ctx.wizard.state.data.page || 1;
  const limit = 5;
  
  const query = { status: 'active', ...filter };
  
  const [posts, total] = await Promise.all([
    WantedPost.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    WantedPost.countDocuments(query),
  ]);
  
  if (posts.length === 0) {
    await ctx.reply(
      ctx.session.language === 'am'
        ? '😔 ምንም ልጥፎች አልተገኙም።'
        : '😔 No posts found.',
      removeKeyboard
    );
    return ctx.scene.leave();
  }
  
  const totalPages = Math.ceil(total / limit);
  
  let message = ctx.session.language === 'am'
    ? `📋 *ልጥፎች (${total} ተገኝተዋል)*\nገጽ ${page}/${totalPages}\n\n`
    : `📋 *Posts (${total} found)*\nPage ${page}/${totalPages}\n\n`;
  
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    const memory = post.memoryText?.[ctx.session.language] || 
                   post.memoryText?.en || 
                   post.memoryText?.am || 
                   '';
    const preview = memory.slice(0, 100) + (memory.length > 100 ? '...' : '');
    
    message += ctx.session.language === 'am'
      ? `*${i + 1}. ${post.city}, ${post.year}*\n${preview}\n\n`
      : `*${i + 1}. ${post.city}, ${post.year}*\n${preview}\n\n`;
  }
  
  const keyboard = [];
  
  // Post selection buttons
  for (let i = 0; i < posts.length; i++) {
    keyboard.push([Markup.button.callback(
      `${i + 1}. ${posts[i].city}, ${posts[i].year}`,
      `view_${posts[i]._id}`
    )]);
  }
  
  // Pagination
  const paginationRow = [];
  if (page > 1) {
    paginationRow.push(Markup.button.callback('⬅️', `page_${page - 1}`));
  }
  paginationRow.push(Markup.button.callback(`${page}/${totalPages}`, 'noop'));
  if (page < totalPages) {
    paginationRow.push(Markup.button.callback('➡️', `page_${page + 1}`));
  }
  keyboard.push(paginationRow);
  
  keyboard.push([Markup.button.callback(
    ctx.session.language === 'am' ? '🔙 ተመለስ' : '🔙 Back',
    'back_to_filters'
  )]);
  
  await ctx.reply(message, {
    parse_mode: 'Markdown',
    ...Markup.inlineKeyboard(keyboard),
  });
}

// Handle post view
browsePostsScene.action(/^view_(.+)$/, async (ctx) => {
  const postId = ctx.match[1];
  const post = await WantedPost.findById(postId).lean();
  
  if (!post) {
    await ctx.answerCbQuery(
      ctx.session.language === 'am' ? 'ልጥፍ አልተገኘም' : 'Post not found'
    );
    return;
  }
  
  const memory = post.memoryText?.[ctx.session.language] || 
                 post.memoryText?.en || 
                 post.memoryText?.am || '';
  
  const message = ctx.session.language === 'am'
    ? `📍 *${post.city}, ${post.year}*\n\n${memory}\n\n👤 በፈለገው: ${post.posterProfile?.realName || 'ስም የለም'}`
    : `📍 *${post.city}, ${post.year}*\n\n${memory}\n\n👤 Posted by: ${post.posterProfile?.realName || 'Anonymous'}`;
  
  await ctx.answerCbQuery();
  await ctx.reply(message, {
    parse_mode: 'Markdown',
    ...getPostActionsKeyboard(postId, ctx.session.language),
  });
});

browsePostsScene.action('back_to_filters', async (ctx) => {
  await ctx.answerCbQuery();
  ctx.wizard.state.data = { page: 1 };
  ctx.wizard.cursor = 0;
  await ctx.wizard.steps[0](ctx);
});

browsePostsScene.action('noop', async (ctx) => {
  await ctx.answerCbQuery();
});
