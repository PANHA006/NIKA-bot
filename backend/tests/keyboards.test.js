import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { KEYBOARD_BUTTONS, mainMenuKeyboard } from '../src/config/keyboards.js';

describe('Reply Keyboard Menu config', () => {
  it('defines all 6 menu button labels with emojis', () => {
    assert.deepEqual(KEYBOARD_BUTTONS, {
      MY_CHANNEL: '📢 VIP Channel',
      PAYMENT: '💳 Buy VIP',
      PROFILE: '👤 Profile',
      VIDEO_THUMBNAIL: '🖼️ Video',
      HELP: '📖 Help',
      SUPPORT: '📞 Admin',
    });
  });

  it('builds mainMenuKeyboard with 3 rows of 2 buttons matching KEYBOARD_BUTTONS', () => {
    const rows = mainMenuKeyboard.reply_markup.keyboard;
    assert.deepEqual(rows, [
      ['📢 VIP Channel', '💳 Buy VIP'],
      ['👤 Profile', '🖼️ Video'],
      ['📖 Help', '📞 Admin'],
    ]);
  });
});
