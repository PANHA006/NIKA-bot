import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import {
  getActiveStorageChannelId,
  setActiveStorageChannelId,
} from '../src/services/channelService.js';
import {
  linkDiscussionPostToVideo,
  parseTelegramMessageLink,
  postPendingEpisodesToDiscussion,
  saveStorageMediaFromChannelPost,
  syncEpisodesForVideo,
  uploadEpisodeFileToStorageChannel,
} from '../src/services/episodeService.js';

describe('Video Episodes & Storage Channel', () => {
  const originalChannel = prisma.channel;
  const originalStorageMedia = prisma.storageMedia;
  const originalVideoThumbnail = prisma.videoThumbnail;
  const originalVideoEpisode = prisma.videoEpisode;
  const originalStorageEnv = process.env.STORAGE_CHANNEL_ID;
  const originalActiveStorage = getActiveStorageChannelId();

  beforeEach(() => {
    process.env.STORAGE_CHANNEL_ID = '-100999888777';
    setActiveStorageChannelId('-100999888777');
  });

  afterEach(() => {
    prisma.channel = originalChannel;
    prisma.storageMedia = originalStorageMedia;
    prisma.videoThumbnail = originalVideoThumbnail;
    prisma.videoEpisode = originalVideoEpisode;
    setActiveStorageChannelId(originalActiveStorage);
    if (originalStorageEnv === undefined) delete process.env.STORAGE_CHANNEL_ID;
    else process.env.STORAGE_CHANNEL_ID = originalStorageEnv;
  });

  it('parses numeric message IDs and t.me links accurately', () => {
    assert.deepEqual(parseTelegramMessageLink('45', '-100999888777'), {
      channelId: '-100999888777',
      messageId: 45,
    });
    assert.deepEqual(parseTelegramMessageLink('https://t.me/c/1234567890/88'), {
      channelId: '-1001234567890',
      messageId: 88,
    });
    assert.deepEqual(parseTelegramMessageLink('https://t.me/my_storage_ch/12'), {
      channelId: '@my_storage_ch',
      messageId: 12,
    });
    assert.equal(parseTelegramMessageLink('invalid-input', '-100999888777'), null);
    assert.equal(parseTelegramMessageLink('45', null), null);
  });

  it('saves video/document posts only from the configured STORAGE channel', async () => {
    const upserts = [];
    prisma.channel = {
      findFirst: async () => ({ channelId: '-100999888777' }),
    };
    prisma.storageMedia = {
      upsert: async (args) => {
        upserts.push(args);
        return { id: 1, ...args.create };
      },
    };

    const ignored = await saveStorageMediaFromChannelPost({
      chat: { id: -100111222333 },
      message_id: 10,
      video: { file_id: 'FILE_OTHER' },
    });
    assert.equal(ignored, null);
    assert.equal(upserts.length, 0);

    const saved = await saveStorageMediaFromChannelPost({
      chat: { id: -100999888777 },
      message_id: 25,
      caption: 'Episode 1',
      video: { file_id: 'FILE_EP1', file_unique_id: 'UNIQ_1', duration: 120 },
    });
    assert.ok(saved);
    assert.equal(upserts.length, 1);
    assert.equal(upserts[0].create.messageId, 25);
    assert.equal(upserts[0].create.fileId, 'FILE_EP1');
  });

  it('syncs multiple episodes for a video and marks storageMedia assigned', async () => {
    const epUpserts = [];
    const mediaUpdates = [];
    prisma.channel = {
      findFirst: async () => ({ channelId: '-100999888777' }),
    };
    let deletedWhere = null;
    prisma.videoEpisode = {
      deleteMany: async ({ where }) => {
        deletedWhere = where;
        return { count: 0 };
      },
      upsert: async (args) => {
        epUpserts.push(args.create);
        return { id: epUpserts.length, ...args.create };
      },
    };
    prisma.storageMedia = {
      updateMany: async (args) => {
        mediaUpdates.push(args);
        return { count: 1 };
      },
    };

    const result = await syncEpisodesForVideo(7, [
      { episodeNumber: 1, title: 'ភាគ ១', storageInput: '101' },
      { episodeNumber: 2, title: 'ភាគ ២', storageInput: 'https://t.me/c/999888777/102' },
    ]);

    assert.equal(result.length, 2);
    assert.equal(epUpserts[0].storageChannelId, '-100999888777');
    assert.equal(epUpserts[0].storageMessageId, 101);
    assert.equal(epUpserts[1].storageChannelId, '-100999888777');
    assert.equal(epUpserts[1].storageMessageId, 102);
    assert.equal(mediaUpdates.length, 2);
    assert.deepEqual(deletedWhere, { videoId: 7, episodeNumber: { notIn: [1, 2] } });
  });

  it('links VIP auto-forward discussion thread and posts pending episodes as comments', async () => {
    let savedSentPosts = null;
    const episodeRows = [
      {
        id: 11,
        videoId: 5,
        episodeNumber: 1,
        title: 'ភាគ ១',
        storageChannelId: '-100999888777',
        storageMessageId: 101,
        postedComments: [],
      },
      {
        id: 12,
        videoId: 5,
        episodeNumber: 2,
        title: 'ភាគ ២',
        storageChannelId: '-100999888777',
        storageMessageId: 102,
        postedComments: [
          {
            channelId: '-1005691131194',
            discussionChatId: '-100444555666',
            discussionMessageId: 505,
            commentMessageId: 801,
          },
        ],
      },
    ];

    prisma.videoThumbnail = {
      findMany: async () => [
        {
          id: 5,
          videoTitle: 'រឿងភាគ ២០២៦',
          sentPosts: [
            { chatId: '-1005691131194', messageId: 100, method: 'document', targetType: 'channel', role: 'VIP' },
          ],
        },
      ],
      update: async ({ data }) => {
        savedSentPosts = data.sentPosts;
        return { id: 5, sentPosts: savedSentPosts };
      },
      findUnique: async () => ({
        id: 5,
        videoTitle: 'រឿងភាគ ២០២៦',
        sentPosts: savedSentPosts,
        episodes: episodeRows,
      }),
    };

    const epUpdates = [];
    prisma.videoEpisode = {
      update: async (args) => {
        epUpdates.push(args);
        return args;
      },
    };

    const copiedCalls = [];
    const mockTelegram = {
      copyMessage: async (chatId, fromChatId, messageId, extra) => {
        copiedCalls.push({ chatId, fromChatId, messageId, extra });
        return { message_id: 900 + copiedCalls.length };
      },
    };

    const res = await linkDiscussionPostToVideo(
      {
        mainChannelId: '-1005691131194',
        channelMessageId: 100,
        discussionChatId: '-100444555666',
        discussionMessageId: 505,
      },
      mockTelegram
    );

    assert.equal(res.videoId, 5);
    assert.equal(res.postedCount, 1); // EP 1 posted, EP 2 skipped (already posted)
    assert.equal(res.skippedCount, 1);
    assert.equal(copiedCalls.length, 1);
    assert.equal(copiedCalls[0].chatId, '-100444555666');
    assert.equal(copiedCalls[0].fromChatId, '-100999888777');
    assert.equal(copiedCalls[0].messageId, 101);
    assert.equal(copiedCalls[0].extra.reply_to_message_id, 505);
    assert.equal(epUpdates.length, 1);
  });

  it('returns skipped reason when VIP discussion thread is not linked yet', async () => {
    prisma.videoThumbnail = {
      findUnique: async () => ({
        id: 8,
        videoTitle: 'No Thread',
        sentPosts: [{ chatId: '-1005691131194', messageId: 200, targetType: 'VIP' }],
        episodes: [{ id: 1, episodeNumber: 1, storageChannelId: '-100999', storageMessageId: 10 }],
      }),
    };

    const res = await postPendingEpisodesToDiscussion(8);
    assert.equal(res.postedCount, 0);
    assert.equal(res.skippedCount, 1);
    assert.equal(res.reason, 'No VIP discussion thread linked yet');
  });

  it('uploads episode file to STORAGE channel, saves storageMedia, and removes temp file', async () => {
    const tmpFile = path.join(os.tmpdir(), `nika-ep-test-${Date.now()}.mp4`);
    await fs.writeFile(tmpFile, 'fake-mp4-content');

    const upserts = [];
    prisma.channel = {
      findFirst: async () => ({ channelId: '-1005850396273' }),
    };
    prisma.storageMedia = {
      upsert: async (args) => {
        upserts.push(args.create);
        return { id: 1, ...args.create };
      },
    };

    const mockTelegram = {
      sendVideo: async (chatId, media, extra) => {
        assert.equal(chatId, '-1005850396273');
        assert.equal(media.filename, 'ep1.mp4');
        assert.match(extra.caption, /ភាគ ១/);
        return {
          message_id: 77,
          video: { file_id: 'TG_FILE_77', file_unique_id: 'UNIQ_77', file_name: 'ep1.mp4', duration: 60 },
        };
      },
    };

    const result = await uploadEpisodeFileToStorageChannel(
      { filePath: tmpFile, originalName: 'ep1.mp4', title: 'ភាគ ១', episodeNumber: 1 },
      mockTelegram
    );

    assert.equal(result.storageChannelId, '-1005850396273');
    assert.equal(result.storageMessageId, 77);
    assert.equal(result.telegramFileId, 'TG_FILE_77');
    assert.equal(upserts.length, 1);

    await assert.rejects(() => fs.access(tmpFile));
  });

  it('throws 400 and removes temp file when STORAGE_CHANNEL_ID is not configured', async () => {
    delete process.env.STORAGE_CHANNEL_ID;
    setActiveStorageChannelId(null);
    prisma.channel = { findFirst: async () => null };
    const tmpFile = path.join(os.tmpdir(), `nika-ep-missing-${Date.now()}.mp4`);
    await fs.writeFile(tmpFile, 'fake-mp4-content');

    await assert.rejects(
      () =>
        uploadEpisodeFileToStorageChannel({
          filePath: tmpFile,
          originalName: 'ep1.mp4',
          episodeNumber: 1,
        }),
      (err) => err.statusCode === 400
    );

    await assert.rejects(() => fs.access(tmpFile));
  });
});
