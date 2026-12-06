import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { shouldProtectChannelContent } from '../src/utils/groupModeration.js';
import { postVideoToFreeChannel } from '../src/services/videoPosting.js';

describe('Free Channel & Free Chat Forwarding Policy', () => {
  it('shouldProtectChannelContent protects only VIP and allows FREE/SERVICE/STORAGE/BACKUP', () => {
    assert.equal(shouldProtectChannelContent('FREE'), false);
    assert.equal(shouldProtectChannelContent('free'), false);
    assert.equal(shouldProtectChannelContent('SERVICE'), false);
    assert.equal(shouldProtectChannelContent('STORAGE'), false);
    assert.equal(shouldProtectChannelContent('BACKUP'), false);
    assert.equal(shouldProtectChannelContent('VIP'), true);
    assert.equal(shouldProtectChannelContent('vip'), true);
  });

  it('postVideoToFreeChannel honors explicit protectContent=false for FREE channel and true for VIP', async () => {
    const sentOptions = [];
    const fakeTelegram = {
      sendDocument: async (_chatId, _media, opts) => {
        sentOptions.push(opts);
        return { message_id: 101 };
      },
    };

    await postVideoToFreeChannel(
      {
        videoTitle: 'Free Movie',
        videoThumbnail: 'https://example.com/thumb.jpg',
        protectContent: shouldProtectChannelContent('FREE'),
      },
      fakeTelegram,
      '-100free'
    );
    await postVideoToFreeChannel(
      {
        videoTitle: 'VIP Movie',
        videoThumbnail: 'https://example.com/thumb.jpg',
        protectContent: shouldProtectChannelContent('VIP'),
      },
      fakeTelegram,
      '-100vip'
    );

    assert.equal(sentOptions.length, 2);
    assert.equal(sentOptions[0].protect_content, false);
    assert.equal(sentOptions[1].protect_content, true);
  });
});
