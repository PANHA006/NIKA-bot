/**
 * Logger Middleware - កត់ត្រាព័ត៌មានរាល់ពេលមាន User ផ្ញើសារ ឬបញ្ជាមកកាន់ Bot
 */
export const loggerMiddleware = async (ctx, next) => {
  const start = Date.now();
  const user = ctx.from;
  const username = user?.username ? `@${user.username}` : user?.first_name || 'Unknown User';
  const messageType = ctx.updateType;
  const text = ctx.message?.text || ctx.callbackQuery?.data || '(Non-text interaction)';

  console.log(`[${new Date().toLocaleTimeString()}] 📩 [${username}] (${messageType}): ${text}`);

  await next();

  const ms = Date.now() - start;
  console.log(`[${new Date().toLocaleTimeString()}] ⚡ ឆ្លើយតបទៅកាន់ [${username}] រយៈពេល ${ms}ms`);
};
