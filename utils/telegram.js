export function getSafeTelegramId(ctx) {
  return ctx?.from?.id ? ctx.from.id.toString() : null;
}

export function getSafeLanguage(ctx) {
  return ctx?.session?.language || 'en';
}
