import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createStartHandler } from '../src/handlers/commands/start.js';

const createMockContext = (firstName = 'Nika') => {
  const calls = {
    reply: [],
  };

  const ctx = {
    from: { id: 123456, first_name: firstName },
    reply: async (text, extra) => {
      calls.reply.push({ text, extra });
    },
  };

  return { ctx, calls };
};

describe('Start / 🚀 /start command feature', () => {
  it('shows redesigned welcome + plans card without lorndavid.online for non-VIP user', async () => {
    const handler = createStartHandler({
      getOrCreateUser: async () => ({ user: { id: 1 }, isNew: true }),
      checkSubscription: async () => ({ hasAccess: false }),
      fetchFreeChannelLinks: async () => ({
        serviceUrl: 'https://t.me/+serviceFree',
        freeUrl: 'https://t.me/+freeChannel',
      }),
    });

    const { ctx, calls } = createMockContext('Dara <VIP>');
    await handler(ctx);

    assert.equal(calls.reply.length, 2);
    assert.ok(Array.isArray(calls.reply[0].extra.reply_markup.keyboard));
    assert.match(calls.reply[0].text, /Dara &lt;VIP&gt;/);

    // VIP plans card without lorndavid.online and 4 inline rows
    const card = calls.reply[1];
    assert.doesNotMatch(card.text, /Dara &lt;VIP&gt;/);
    assert.doesNotMatch(card.text, /lorndavid\.online/);
    assert.match(card.text, /VIP Monthly/);
    assert.match(card.text, /VIP Lifetime/);
    assert.match(card.text, /មានវីដេអូ និងរឿងភាគថ្មីៗជាច្រើន/);

    const rows = card.extra.reply_markup.inline_keyboard;
    assert.equal(rows.length, 4);
    assert.equal(rows[0][0].text, '📢 ចូល VIP Channel របស់ខ្ញុំ');
    assert.equal(rows[0][0].callback_data, 'btn_view_plans');
    assert.equal(rows[1][0].url, 'https://t.me/+serviceFree');
    assert.equal(rows[1][1].url, 'https://t.me/+freeChannel');
    assert.equal(rows[2][0].callback_data, 'btn_free_trial');
    assert.equal(rows[3][0].callback_data, 'btn_pay_admin');
  });

  it('shows active VIP status card with channel, free channels, check_sub, and admin buttons', async () => {
    const handler = createStartHandler({
      getOrCreateUser: async () => ({ user: { id: 1 }, isNew: false }),
      checkSubscription: async () => ({
        hasAccess: true,
        planType: 'MONTHLY',
        expireDate: '2026-12-25T00:00:00.000Z',
      }),
      fetchFreeChannelLinks: async () => ({
        serviceUrl: 'https://t.me/+serviceFree',
        freeUrl: 'https://t.me/+freeChannel',
      }),
      createInviteLink: async () => ({
        inviteLink: 'https://t.me/+vipInvite123',
      }),
    });

    const { ctx, calls } = createMockContext('Nika');
    await handler(ctx);

    assert.equal(calls.reply.length, 2);
    assert.ok(Array.isArray(calls.reply[0].extra.reply_markup.keyboard));
    const card = calls.reply[1];
    assert.match(card.text, /💎 <b>សមាជិកភាព:<\/b> 🌟 VIP Monthly\n⏳ <b>ផុតកំណត់នៅ:<\/b>/);
    assert.match(card.text, /សូមស្វាគមន៍មកកាន់ Channel VIP/);

    const rows = card.extra.reply_markup.inline_keyboard;
    assert.equal(rows.length, 3);
    assert.equal(rows[0][0].url, 'https://t.me/+vipInvite123');
    assert.equal(rows[1][0].url, 'https://t.me/+serviceFree');
    assert.equal(rows[1][1].url, 'https://t.me/+freeChannel');
    assert.equal(rows[2].length, 1);
    assert.equal(rows[2][0].callback_data, 'btn_pay_admin');
  });
});
