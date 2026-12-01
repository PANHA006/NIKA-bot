import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  contactAdminHandler,
  getAdminContactInfo,
  buildSupportMessage,
  getSupportKeyboard,
} from '../src/handlers/commands/support.js';
import { paymentAdminHandler } from '../src/handlers/commands/payment.js';

const createMockContext = ({ hasCallbackQuery = false } = {}) => {
  const calls = {
    answerCbQuery: 0,
    reply: [],
  };

  const ctx = {
    callbackQuery: hasCallbackQuery ? { id: 'cb-123' } : undefined,
    answerCbQuery: async () => {
      calls.answerCbQuery += 1;
    },
    reply: async (text, extra) => {
      calls.reply.push({ text, extra });
    },
  };

  return { ctx, calls };
};

describe('Support / 📞 ទាក់ទង Admin feature', () => {
  const originalSupportAdminUsername = process.env.SUPPORT_ADMIN_USERNAME;
  const originalAdminUsername = process.env.ADMIN_USERNAME;

  beforeEach(() => {
    delete process.env.SUPPORT_ADMIN_USERNAME;
    process.env.ADMIN_USERNAME = 'admin';
  });

  afterEach(() => {
    if (originalSupportAdminUsername === undefined) {
      delete process.env.SUPPORT_ADMIN_USERNAME;
    } else {
      process.env.SUPPORT_ADMIN_USERNAME = originalSupportAdminUsername;
    }
    if (originalAdminUsername === undefined) {
      delete process.env.ADMIN_USERNAME;
    } else {
      process.env.ADMIN_USERNAME = originalAdminUsername;
    }
  });

  it('uses https://t.me/users_your_baby as default admin contact even when ADMIN_USERNAME=admin', () => {
    const info = getAdminContactInfo();
    assert.equal(info.username, 'users_your_baby');
    assert.equal(info.url, 'https://t.me/users_your_baby');
  });

  it('normalizes SUPPORT_ADMIN_USERNAME when @ prefix is provided', () => {
    process.env.SUPPORT_ADMIN_USERNAME = '@custom_admin';
    const info = getAdminContactInfo();
    assert.equal(info.username, 'custom_admin');
    assert.equal(info.url, 'https://t.me/custom_admin');
  });

  it('includes description, admin username, url, and service hours in message', () => {
    const message = buildSupportMessage();
    assert.match(message, /ទំនាក់ទំនង Admin/);
    assert.match(message, /@users_your_baby/);
    assert.match(message, /https:\/\/t\.me\/users_your_baby/);
    assert.match(message, /8:00 AM - 10:00 PM រៀងរាល់ថ្ងៃ/);
  });

  it('builds an inline URL button pointing to https://t.me/users_your_baby', () => {
    const keyboard = getSupportKeyboard();
    const firstButton = keyboard.reply_markup.inline_keyboard[0][0];
    assert.equal(firstButton.text, '💬 ឆាតទៅកាន់ Admin');
    assert.equal(firstButton.url, 'https://t.me/users_your_baby');
  });

  it('replies with description and inline button when triggered from reply keyboard (no callbackQuery)', async () => {
    const { ctx, calls } = createMockContext({ hasCallbackQuery: false });

    await contactAdminHandler(ctx);

    assert.equal(calls.answerCbQuery, 0);
    assert.equal(calls.reply.length, 1);

    const { text, extra } = calls.reply[0];
    assert.equal(extra.parse_mode, 'HTML');
    assert.match(text, /@users_your_baby/);
    assert.match(text, /8:00 AM - 10:00 PM រៀងរាល់ថ្ងៃ/);
    assert.equal(
      extra.reply_markup.inline_keyboard[0][0].url,
      'https://t.me/users_your_baby'
    );
  });

  it('answers callback query and replies when triggered from inline button', async () => {
    const { ctx, calls } = createMockContext({ hasCallbackQuery: true });

    await contactAdminHandler(ctx);

    assert.equal(calls.answerCbQuery, 1);
    assert.equal(calls.reply.length, 1);
    assert.equal(
      calls.reply[0].extra.reply_markup.inline_keyboard[0][0].url,
      'https://t.me/users_your_baby'
    );
  });

  it('paymentAdminHandler delegates to contactAdminHandler properly', async () => {
    const { ctx, calls } = createMockContext({ hasCallbackQuery: true });

    await paymentAdminHandler(ctx);

    assert.equal(calls.answerCbQuery, 1);
    assert.equal(calls.reply.length, 1);
    assert.match(calls.reply[0].text, /@users_your_baby/);
  });
});
