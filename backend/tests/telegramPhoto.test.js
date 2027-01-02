import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sendTelegramPhotoBuffer } from '../src/utils/telegramPhoto.js';

describe('sendTelegramPhotoBuffer', () => {
  it('posts multipart FormData with Blob, caption, and reply_markup', async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { message_id: 99 } }),
      };
    };

    const result = await sendTelegramPhotoBuffer({
      botToken: '123:ABC',
      chatId: '7218162967',
      buffer: Buffer.from([137, 80, 78, 71]),
      caption: '<b>Invoice</b>',
      replyMarkup: { inline_keyboard: [[{ text: 'Check', callback_data: 'check' }]] },
      fetchImpl: mockFetch,
    });

    assert.equal(result.message_id, 99);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.telegram.org/bot123:ABC/sendPhoto');
    assert.equal(calls[0].init.method, 'POST');
    assert.ok(calls[0].init.body instanceof FormData);
    assert.equal(calls[0].init.body.get('chat_id'), '7218162967');
    assert.equal(calls[0].init.body.get('caption'), '<b>Invoice</b>');
    assert.equal(calls[0].init.body.get('parse_mode'), 'HTML');
    assert.match(calls[0].init.body.get('reply_markup'), /inline_keyboard/);
    const photo = calls[0].init.body.get('photo');
    assert.ok(photo instanceof Blob);
    assert.equal(photo.type, 'image/png');
  });

  it('throws clear error when Telegram API returns ok:false', async () => {
    const mockFetch = async () => ({
      ok: false,
      status: 400,
      json: async () => ({ ok: false, description: 'Bad Request: chat not found' }),
    });

    await assert.rejects(
      () =>
        sendTelegramPhotoBuffer({
          botToken: '123:ABC',
          chatId: '999',
          buffer: Buffer.from([1, 2, 3]),
          fetchImpl: mockFetch,
        }),
      /Telegram sendPhoto failed: Bad Request: chat not found/
    );
  });
});
