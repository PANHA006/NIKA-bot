import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createProfileHandler } from '../src/handlers/commands/profile.js';

const createMockContext = () => {
  const calls = {
    replyWithHTML: [],
    reply: [],
  };

  const ctx = {
    from: { id: 7218162967, first_name: 'user_your_baby', username: 'users_your_baby' },
    replyWithHTML: async (text, extra) => {
      calls.replyWithHTML.push({ text, extra });
    },
    reply: async (text) => {
      calls.reply.push(text);
    },
  };

  return { ctx, calls };
};

const mockUser = {
  telegramId: '7218162967',
  name: 'user_your_baby',
  username: 'users_your_baby',
  createdAt: '2026-11-24T00:00:00.000Z',
};

describe('Profile / 👤 គណនីរបស់ខ្ញុំ feature', () => {
  it('shows separate membership and expiration lines for VIP Monthly user', async () => {
    const handler = createProfileHandler({
      getOrCreateUser: async () => ({ user: mockUser }),
      checkSubscription: async () => ({
        hasAccess: true,
        planType: 'MONTHLY',
        expireDate: '2026-12-25T00:00:00.000Z',
      }),
    });

    const { ctx, calls } = createMockContext();
    await handler(ctx);

    assert.equal(calls.replyWithHTML.length, 1);
    const { text } = calls.replyWithHTML[0];
    assert.match(text, /💎 <b>សមាជិកភាព:<\/b> 🌟 <b>VIP Monthly<\/b>\n⏳ <b>ផុតកំណត់នៅ:<\/b>/);
    assert.doesNotMatch(text, /ស្ថានភាពសមាជិកភាព/);
    assert.doesNotMatch(text, /ក្នុង PostgreSQL ដោយសុវត្ថិភាព/);
  });

  it('shows separate membership and validity lines for VIP Lifetime user', async () => {
    const handler = createProfileHandler({
      getOrCreateUser: async () => ({ user: mockUser }),
      checkSubscription: async () => ({
        hasAccess: true,
        planType: 'LIFETIME',
        expireDate: null,
      }),
    });

    const { ctx, calls } = createMockContext();
    await handler(ctx);

    assert.equal(calls.replyWithHTML.length, 1);
    const { text } = calls.replyWithHTML[0];
    assert.match(text, /💎 <b>សមាជិកភាព:<\/b> 👑 <b>VIP Lifetime<\/b>\n⏳ <b>សុពលភាព:<\/b> គ្មានថ្ងៃផុតកំណត់/);
  });

  it('shows VIP Free Trial membership label and upgrade button for TRIAL user', async () => {
    const handler = createProfileHandler({
      getOrCreateUser: async () => ({ user: mockUser }),
      checkSubscription: async () => ({
        hasAccess: true,
        planType: 'TRIAL',
        expireDate: '2026-12-06T14:18:33.000Z',
      }),
      getPricing: async () => ({
        monthly: { effectivePrice: 1 },
        lifetime: { effectivePrice: 7 },
      }),
    });

    const { ctx, calls } = createMockContext();
    await handler(ctx);

    assert.equal(calls.replyWithHTML.length, 1);
    const { text, extra } = calls.replyWithHTML[0];
    assert.match(text, /💎 <b>សមាជិកភាព:<\/b> 🎁 <b>VIP Free Trial \(១ ថ្ងៃ\)<\/b>\n⏳ <b>ផុតកំណត់នៅ:<\/b>/);
    assert.doesNotMatch(text, /VIP Monthly/);
    assert.equal(extra.reply_markup.inline_keyboard.length, 2);
    assert.equal(extra.reply_markup.inline_keyboard[1][0].callback_data, 'btn_view_plans');
    assert.equal(extra.reply_markup.inline_keyboard[1][0].text, '🌟 ជាវកញ្ចប់ VIP ($1 / $7)');
  });

  it('shows Free User membership label when user has no active subscription', async () => {
    const handler = createProfileHandler({
      getOrCreateUser: async () => ({ user: mockUser }),
      checkSubscription: async () => ({ hasAccess: false }),
    });

    const { ctx, calls } = createMockContext();
    await handler(ctx);

    assert.equal(calls.replyWithHTML.length, 1);
    const { text } = calls.replyWithHTML[0];
    assert.match(text, /💎 <b>សមាជិកភាព:<\/b> ⚪ <b>Free User<\/b>/);
  });
});
