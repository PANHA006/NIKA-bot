import { logger } from '../utils/logger.js';

const truncateLabel = (value, max = 60) => {
  const s = String(value || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.length > max ? `${s.slice(0, max)}...` : s;
};

const resolveInteractionLabel = (ctx) => {
  if (ctx.message?.text) return truncateLabel(ctx.message.text, 80);
  if (ctx.callbackQuery?.data) return truncateLabel(ctx.callbackQuery.data, 80);

  const msg = ctx.message;
  if (msg?.video) {
    const name = truncateLabel(msg.video.file_name || msg.caption || 'video');
    return `[Video] ${name}`;
  }
  if (msg?.document) {
    const name = truncateLabel(msg.document.file_name || msg.caption || 'file');
    return `[Document] ${name}`;
  }
  if (msg?.photo) return '[Photo]';
  return `(${ctx.updateType || 'interaction'})`;
};

/**
 * Logger Middleware - កត់ត្រាព័ត៌មានរាល់ពេលមាន User ផ្ញើសារ ឬចុចប៊ូតុងមកកាន់ Bot (១ បន្ទាត់ក្នុង ១ សកម្មភាព)
 */
export const loggerMiddleware = async (ctx, next) => {
  const start = Date.now();
  const user = ctx.from;
  const userId = user?.id ?? 'unknown';
  const username = user?.username ? `@${user.username}` : user?.first_name || 'Unknown User';
  const messageType = ctx.updateType;
  const text = resolveInteractionLabel(ctx);

  try {
    await next();
  } finally {
    const ms = Date.now() - start;
    const msg = `User ${userId} (${username}) "${text}" (${ms}ms)`;
    if (messageType && messageType !== 'message') {
      logger.info({ type: messageType }, msg);
    } else {
      logger.info(msg);
    }
  }
};
