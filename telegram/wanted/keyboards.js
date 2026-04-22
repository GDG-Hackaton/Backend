// server/telegram/wanted/keyboards.js
import { Markup } from 'telegraf';

export const getMainKeyboard = (language = 'en', isLinked = false) => {
  const buttons = language === 'am'
    ? [
        ['👤 መገለጫ', '📝 አዲስ ልጥፍ'],
        ['🔍 አስስ', '📬 ጥያቄዎች'],
        ['⚙️ ቅንብሮች', '❓ እርዳታ'],
      ]
    : [
        ['👤 Profile', '📝 New Post'],
        ['🔍 Browse', '📬 Claims'],
        ['⚙️ Settings', '❓ Help'],
      ];

  return Markup.keyboard(buttons).resize();
};

export const getProfileKeyboard = (language = 'en') => {
  const buttons = language === 'am'
    ? [
        ['📊 ስታቲስቲክስ', '✏️ አርትዕ'],
        ['🔙 ወደ ዋና ምናሌ'],
      ]
    : [
        ['📊 Statistics', '✏️ Edit'],
        ['🔙 Back to Main'],
      ];

  return Markup.keyboard(buttons).resize();
};

export const getCancelKeyboard = (language = 'en') => {
  const button = language === 'am' ? '❌ ሰርዝ' : '❌ Cancel';
  return Markup.keyboard([[button]]).resize();
};

export const getConfirmKeyboard = (language = 'en') => {
  const buttons = language === 'am'
    ? [['✅ አረጋግጥ', '❌ ሰርዝ']]
    : [['✅ Confirm', '❌ Cancel']];
  
  return Markup.keyboard(buttons).resize();
};

export const getSkipKeyboard = (language = 'en') => {
  const buttons = language === 'am'
    ? [['⏭️ ዝለል', '❌ ሰርዝ']]
    : [['⏭️ Skip', '❌ Cancel']];
  
  return Markup.keyboard(buttons).resize();
};

export const getLanguageKeyboard = () => {
  return Markup.inlineKeyboard([
    [Markup.button.callback('🇺🇸 English', 'lang_en')],
    [Markup.button.callback('🇪🇹 አማርኛ', 'lang_am')],
  ]);
};

export const getPostActionsKeyboard = (postId, language = 'en') => {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        language === 'am' ? '📝 ጠይቅ' : '📝 Claim',
        `claim_${postId}`
      ),
      Markup.button.callback(
        language === 'am' ? '🔗 አጋራ' : '🔗 Share',
        `share_${postId}`
      ),
    ],
    [
      Markup.button.url(
        language === 'am' ? '🌐 ድህረ ገጽ ላይ ተመልከት' : '🌐 View on Web',
        `${process.env.FRONTEND_URL}/wanted/post/${postId}`
      ),
    ],
  ]);
};

export const getPaginationKeyboard = (currentPage, totalPages, language = 'en') => {
  const buttons = [];
  
  if (currentPage > 1) {
    buttons.push(
      Markup.button.callback('⬅️', `page_${currentPage - 1}`)
    );
  }
  
  buttons.push(
    Markup.button.callback(`${currentPage}/${totalPages}`, 'noop')
  );
  
  if (currentPage < totalPages) {
    buttons.push(
      Markup.button.callback('➡️', `page_${currentPage + 1}`)
    );
  }
  
  return Markup.inlineKeyboard([buttons]);
};

export const removeKeyboard = Markup.removeKeyboard();
