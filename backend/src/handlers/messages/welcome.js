import { checkUserActiveSubscription } from '../../services/paymentService.js';
import { appendFreeAdFooter } from '../../utils/freeAdFooter.js';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/**
 * Handle incoming text messages
 * ឆ្លើយតបសារស្វាគមន៍នៅពេល User ផ្ញើសារអក្សរធម្មតា (ឧ. hello, hi, សួស្តី)
 */
export const textMessageHandler = async (
  ctx,
  { checkSub = checkUserActiveSubscription } = {}
) => {
  if (ctx.chat?.type && ctx.chat.type !== 'private') {
    return;
  }

  const text = ctx.message?.text?.toLowerCase() || '';
  const firstName = escapeHtml(ctx.from?.first_name || 'អ្នកទាំងអស់គ្នា');

  let isVip = false;
  if (ctx.from?.id) {
    try {
      const sub = await checkSub(ctx.from.id);
      isVip = Boolean(sub?.hasAccess);
    } catch {
      isVip = false;
    }
  }

  // បើ User ផ្ញើសារពាក្យស្វាគមន៍
  if (text.includes('hello') || text.includes('hi') || text.includes('សួស្តី') || text.includes('សួស្ដី')) {
    const replyText = appendFreeAdFooter(
      `👋 សួស្ដី ${firstName}! រីករាយដែលបានស្គាល់។ សូមចុច /start ដើម្បីបើកម៉ឺនុយពេញលេញ។`,
      { isVip }
    );
    await ctx.reply(replyText, { parse_mode: 'HTML' });
    return;
  }

  // សារទូទៅ
  const replyText = appendFreeAdFooter(
    `🤖 ខ្ញុំបានទទួលសាររបស់អ្នកហើយ៖ "${escapeHtml(ctx.message?.text || '')}"\nសូមចុច /start ដើម្បីមើលជម្រើសផ្សេងៗ។`,
    { isVip }
  );
  await ctx.reply(replyText, { parse_mode: 'HTML' });
};
