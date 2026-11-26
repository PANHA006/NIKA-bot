import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  helpCommandHandler,
  helpChannelHandler,
  helpPayHandler,
  helpThumbHandler,
  helpProfileHandler,
  helpSupportHandler,
  helpBackHandler,
  getHelpKeyboard,
} from '../src/handlers/commands/help.js';

const createMockContext = () => {
  const calls = {
    answerCbQuery: 0,
    replyWithHTML: [],
    editMessageText: [],
  };

  const ctx = {
    answerCbQuery: async () => {
      calls.answerCbQuery += 1;
    },
    replyWithHTML: async (text, extra) => {
      calls.replyWithHTML.push({ text, extra });
    },
    editMessageText: async (text, extra) => {
      calls.editMessageText.push({ text, extra });
    },
  };

  return { ctx, calls };
};

describe('Help / 📖 ការណែនាំ (Help) feature', () => {
  it('builds main help keyboard with 5 navigation buttons including VIP Channel and Admin', () => {
    const keyboard = getHelpKeyboard();
    const callbacks = keyboard.reply_markup.inline_keyboard
      .flat()
      .map((btn) => btn.callback_data);

    assert.deepEqual(callbacks, [
      'help_channel',
      'help_pay',
      'help_thumb',
      'help_profile',
      'help_support',
    ]);
  });

  it('helpCommandHandler sends main help menu including /join_channel, /buy_channel, and /admin', async () => {
    const { ctx, calls } = createMockContext();
    await helpCommandHandler(ctx);

    assert.equal(calls.replyWithHTML.length, 1);
    const { text, extra } = calls.replyWithHTML[0];
    assert.match(text, /\/join_channel/);
    assert.match(text, /\/buy_channel/);
    assert.match(text, /\/admin/);
    assert.equal(extra.reply_markup.inline_keyboard.length, 3);
  });

  it('helpChannelHandler explains One-Time Invite Link and includes back button', async () => {
    const { ctx, calls } = createMockContext();
    await helpChannelHandler(ctx);

    assert.equal(calls.answerCbQuery, 1);
    assert.equal(calls.editMessageText.length, 1);
    const { text, extra } = calls.editMessageText[0];
    assert.match(text, /One-Time Invite Link/);
    assert.equal(extra.reply_markup.inline_keyboard[0][0].callback_data, 'help_back');
  });

  it('helpPayHandler describes automated KHQR flow (no 5-minute manual receipt check)', async () => {
    const { ctx, calls } = createMockContext();
    await helpPayHandler(ctx);

    assert.equal(calls.answerCbQuery, 1);
    const { text, extra } = calls.editMessageText[0];
    assert.match(text, /KHQR/);
    assert.match(text, /\+៣០ ថ្ងៃ/);
    assert.doesNotMatch(text, /រយៈពេល ៥ នាទី/);
    assert.equal(extra.reply_markup.inline_keyboard[0][0].callback_data, 'btn_view_plans');
    assert.equal(extra.reply_markup.inline_keyboard[1][0].callback_data, 'help_back');
  });

  it('helpThumbHandler and helpProfileHandler edit message with back button', async () => {
    const thumb = createMockContext();
    await helpThumbHandler(thumb.ctx);
    assert.equal(thumb.calls.answerCbQuery, 1);
    assert.match(thumb.calls.editMessageText[0].text, /Video Thumbnail/);

    const profile = createMockContext();
    await helpProfileHandler(profile.ctx);
    assert.equal(profile.calls.answerCbQuery, 1);
    assert.match(profile.calls.editMessageText[0].text, /ថ្ងៃផុតកំណត់/);
  });

  it('helpSupportHandler uses @users_your_baby and includes direct chat URL button', async () => {
    const { ctx, calls } = createMockContext();
    await helpSupportHandler(ctx);

    assert.equal(calls.answerCbQuery, 1);
    const { text, extra } = calls.editMessageText[0];
    assert.match(text, /@users_your_baby/);
    assert.match(text, /8:00 AM - 10:00 PM រៀងរាល់ថ្ងៃ/);
    assert.doesNotMatch(text, /@AdminSupport/);
    assert.doesNotMatch(text, /support@nikabot\.com/);
    assert.equal(extra.reply_markup.inline_keyboard[0][0].url, 'https://t.me/users_your_baby');
    assert.equal(extra.reply_markup.inline_keyboard[1][0].callback_data, 'help_back');
  });

  it('helpBackHandler returns to main help menu', async () => {
    const { ctx, calls } = createMockContext();
    await helpBackHandler(ctx);

    assert.equal(calls.answerCbQuery, 1);
    assert.equal(calls.editMessageText.length, 1);
    assert.match(calls.editMessageText[0].text, /មជ្ឈមណ្ឌលជំនួយ/);
    assert.equal(calls.editMessageText[0].extra.reply_markup.inline_keyboard.length, 3);
  });
});
