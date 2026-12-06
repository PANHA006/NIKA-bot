import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBotShortDescription,
  buildBotDescription,
  buildShareMessage,
  syncBotDescription,
} from '../src/services/botProfileService.js';
import { createShareCommandHandler } from '../src/handlers/commands/support.js';

describe('Bot Profile Description, Video Count Sync & /share', () => {
  it('buildBotShortDescription includes video count and stays within 120 chars', () => {
    const shortDesc = buildBotShortDescription({ videoCount: 7, episodeCount: 25 });
    assert.ok(shortDesc.length <= 120);
    assert.match(shortDesc, /7 រឿង \(25 ភាគ\)/);

    const huge = buildBotShortDescription({ videoCount: 999999999999, episodeCount: 999999999999 });
    assert.ok(huge.length <= 120);
  });

  it('buildBotDescription includes video count and stays within 512 chars', () => {
    const desc = buildBotDescription({ videoCount: 7, episodeCount: 0 });
    assert.ok(desc.length <= 512);
    assert.match(desc, /7 រឿង/);
    assert.match(desc, /Free Trial/);
  });

  it('syncBotDescription updates Telegram short and full descriptions with DB counts', async () => {
    let sentShort = null;
    let sentFull = null;
    const mockBot = {
      telegram: {
        setMyShortDescription: async (text) => {
          sentShort = text;
        },
        setMyDescription: async (text) => {
          sentFull = text;
        },
      },
    };
    const mockDb = {
      videoThumbnail: { count: async () => 12 },
      videoEpisode: { count: async () => 48 },
    };

    const res = await syncBotDescription(mockBot, { db: mockDb, force: true });
    assert.equal(res.success, true);
    assert.equal(res.videoCount, 12);
    assert.equal(res.episodeCount, 48);
    assert.match(sentShort, /12 រឿង \(48 ភាគ\)/);
    assert.match(sentFull, /12 រឿង \(48 ភាគ\)/);
  });

  it('syncBotDescription handles Telegram API errors without throwing', async () => {
    const mockBot = {
      telegram: {
        setMyShortDescription: async () => {
          throw new Error('429 Too Many Requests');
        },
        setMyDescription: async () => {},
      },
    };
    const mockDb = {
      videoThumbnail: { count: async () => 7 },
      videoEpisode: { count: async () => 0 },
    };

    const res = await syncBotDescription(mockBot, { db: mockDb, force: true });
    assert.equal(res.success, false);
    assert.match(res.error, /429/);
  });

  it('shareCommandHandler replies with clean bot link, video count, and share button', async () => {
    const replies = [];
    const handler = createShareCommandHandler({
      getStats: async () => ({ videoCount: 7, episodeCount: 14 }),
      defaultUsername: 'nika_plus_bot',
    });

    const ctx = {
      botInfo: { username: 'nika_plus_bot' },
      reply: async (text, extra) => {
        replies.push({ text, extra });
      },
    };

    await handler(ctx);
    assert.equal(replies.length, 1);
    assert.match(replies[0].text, /7 រឿង \(14 ភាគ\)/);
    assert.match(replies[0].text, /https:\/\/t\.me\/nika_plus_bot/);
    const rows = replies[0].extra?.reply_markup?.inline_keyboard || [];
    assert.equal(rows.length, 1);
    assert.equal(rows[0][0].text, '📤 ចែករំលែក Bot ទៅមិត្តភក្តិ');
    assert.match(rows[0][0].url, /^https:\/\/t\.me\/share\/url\?/);

    const directMsg = buildShareMessage({ botUsername: '@nika_plus_bot', videoCount: 7 });
    assert.match(directMsg, /https:\/\/t\.me\/nika_plus_bot/);
  });
});
