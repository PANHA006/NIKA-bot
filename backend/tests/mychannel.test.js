import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createMyChannelHandler,
  buildNotSubscribedMessage,
  getNotSubscribedKeyboard,
  escapeHtml,
} from '../src/handlers/commands/mychannel.js';

const createMockContext = ({ hasCallbackQuery = false, firstName = 'Sokha', id = 123456 } = {}) => {
  const calls = {
    answerCbQuery: 0,
    reply: [],
  };

  const ctx = {
    from: { id, first_name: firstName },
    callbackQuery: hasCallbackQuery ? { id: 'cb-mychannel' } : undefined,
    answerCbQuery: async () => {
      calls.answerCbQuery += 1;
    },
    reply: async (text, extra) => {
      calls.reply.push({ text, extra });
    },
  };

  return { ctx, calls };
};

describe('MyChannel / 📢 ចូល VIP Channel feature', () => {
  it('escapes HTML special characters in user first name', () => {
    assert.equal(escapeHtml('<script>A&B</script>'), '&lt;script&gt;A&amp;B&lt;/script&gt;');
  });

  it('builds not-subscribed keyboard with [ចូលរួម VIP Channel -> btn_view_plans], free channels, and [ទំនាក់ទំនង Admin]', () => {
    const keyboard = getNotSubscribedKeyboard({
      serviceUrl: 'https://t.me/+serviceFree',
      freeUrl: 'https://t.me/+freeChannel',
    });
    const rows = keyboard.reply_markup.inline_keyboard;

    assert.equal(rows.length, 3);
    assert.equal(rows[0][0].text, '🚀 ចូលរួម VIP Channel ឥឡូវនេះ');
    assert.equal(rows[0][0].callback_data, 'btn_view_plans');
    assert.equal(rows[1][0].text, '🧾 NIKA Service (Free)');
    assert.equal(rows[1][0].url, 'https://t.me/+serviceFree');
    assert.equal(rows[1][1].text, '🎬 NIKA Free (Free)');
    assert.equal(rows[1][1].url, 'https://t.me/+freeChannel');
    assert.equal(rows[2][0].text, '📞 ទំនាក់ទំនង Admin');
    assert.equal(rows[2][0].callback_data, 'btn_pay_admin');
  });

  it('shows not-subscribed message and plan/free-channel/admin buttons when user has no active subscription (reply keyboard)', async () => {
    const handler = createMyChannelHandler({
      checkSubscription: async () => ({ hasAccess: false }),
      createInviteLink: async () => {
        throw new Error('Should not create invite link for non-subscribed user');
      },
      fetchFreeChannelLinks: async () => ({
        serviceUrl: 'https://t.me/+serviceFree',
        freeUrl: 'https://t.me/+freeChannel',
      }),
    });

    const { ctx, calls } = createMockContext({
      hasCallbackQuery: false,
      firstName: 'Dara <VIP>',
    });

    await handler(ctx);

    assert.equal(calls.answerCbQuery, 0);
    assert.equal(calls.reply.length, 1);

    const { text, extra } = calls.reply[0];
    assert.equal(extra.parse_mode, 'HTML');
    assert.match(text, /Dara &lt;VIP&gt;/);
    assert.match(text, /មិនទាន់ជាសមាជិក VIP/);
    assert.equal(extra.reply_markup.inline_keyboard[0][0].callback_data, 'btn_view_plans');
    assert.equal(extra.reply_markup.inline_keyboard[1][0].url, 'https://t.me/+serviceFree');
    assert.equal(extra.reply_markup.inline_keyboard[1][1].url, 'https://t.me/+freeChannel');
    assert.equal(extra.reply_markup.inline_keyboard[2][0].callback_data, 'btn_pay_admin');
  });

  it('answers callback query and shows not-subscribed message when triggered from inline button', async () => {
    const handler = createMyChannelHandler({
      checkSubscription: async () => ({ hasAccess: false }),
      fetchFreeChannelLinks: async () => ({
        serviceUrl: 'https://t.me/+serviceFree',
        freeUrl: 'https://t.me/+freeChannel',
      }),
    });

    const { ctx, calls } = createMockContext({ hasCallbackQuery: true });

    await handler(ctx);

    assert.equal(calls.answerCbQuery, 1);
    assert.equal(calls.reply.length, 1);
    assert.equal(calls.reply[0].extra.reply_markup.inline_keyboard[0][0].callback_data, 'btn_view_plans');
  });

  it('creates one-time invite link for active MONTHLY subscriber', async () => {
    let inviteArgs = null;
    const handler = createMyChannelHandler({
      checkSubscription: async () => ({
        hasAccess: true,
        planType: 'MONTHLY',
        expireDate: '2026-12-31T00:00:00.000Z',
      }),
      createInviteLink: async (args) => {
        inviteArgs = args;
        return { inviteLink: 'https://t.me/+mockInviteMonthly' };
      },
      fetchFreeChannelLinks: async () => ({
        serviceUrl: 'https://t.me/+serviceFree',
        freeUrl: 'https://t.me/+freeChannel',
      }),
    });

    const { ctx, calls } = createMockContext({ firstName: 'Nika' });

    await handler(ctx);

    assert.deepEqual(inviteArgs, {
      telegramId: 123456,
      name: 'Nika',
      expireHours: 24,
    });
    assert.equal(calls.reply.length, 1);
    assert.match(calls.reply[0].text, /💎 <b>សមាជិកភាព:<\/b> 🌟 VIP Monthly\n⏳ <b>ផុតកំណត់នៅ:<\/b>/);
    assert.doesNotMatch(calls.reply[0].text, /តាម Database/);
    assert.equal(
      calls.reply[0].extra.reply_markup.inline_keyboard[0][0].url,
      'https://t.me/+mockInviteMonthly'
    );
    assert.equal(
      calls.reply[0].extra.reply_markup.inline_keyboard[1][0].url,
      'https://t.me/+serviceFree'
    );
    assert.equal(
      calls.reply[0].extra.reply_markup.inline_keyboard[1][1].url,
      'https://t.me/+freeChannel'
    );
    assert.equal(
      calls.reply[0].extra.reply_markup.inline_keyboard[2][0].callback_data,
      'btn_pay_admin'
    );
  });

  it('creates one-time invite link for active LIFETIME subscriber', async () => {
    const handler = createMyChannelHandler({
      checkSubscription: async () => ({
        hasAccess: true,
        planType: 'LIFETIME',
      }),
      createInviteLink: async () => ({ inviteLink: 'https://t.me/+mockInviteLifetime' }),
      fetchFreeChannelLinks: async () => ({
        serviceUrl: 'https://t.me/+serviceFree',
        freeUrl: 'https://t.me/+freeChannel',
      }),
    });

    const { ctx, calls } = createMockContext({ firstName: 'Vanna' });

    await handler(ctx);

    assert.equal(calls.reply.length, 1);
    assert.match(calls.reply[0].text, /💎 <b>សមាជិកភាព:<\/b> 👑 VIP Lifetime \(មួយជីវិត\)/);
    assert.equal(
      calls.reply[0].extra.reply_markup.inline_keyboard[0][0].url,
      'https://t.me/+mockInviteLifetime'
    );
  });
});
