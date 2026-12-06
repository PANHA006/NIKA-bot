import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_COMMANDS } from '../src/config/commands.js';

describe('Bot Menu Commands config', () => {
  it('defines all 8 expected menu commands in valid Telegram format', () => {
    const names = BOT_COMMANDS.map((c) => c.command);
    assert.deepEqual(names, [
      'start',
      'join_channel',
      'buy_channel',
      'profile',
      'video_thumbnail',
      'share',
      'help',
      'admin',
    ]);

    for (const item of BOT_COMMANDS) {
      assert.match(item.command, /^[a-z0-9_]{1,32}$/);
      assert.ok(item.description.length > 0);
    }
  });
});
