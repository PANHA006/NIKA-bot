import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import {
  computeVideoChannelCoverage,
  getChannelSyncProgress,
  repostMissingVideosToChannel,
  repostVideoToMissingChannels,
} from '../src/services/channelService.js';

describe('Video Channel Coverage & Step-by-Step Repost', () => {
  const originalVideoThumbnail = prisma.videoThumbnail;
  const originalChannel = prisma.channel;

  afterEach(() => {
    prisma.videoThumbnail = originalVideoThumbnail;
    prisma.channel = originalChannel;
  });

  it('computes posted and missing channels accurately (excluding SERVICE)', () => {
    const activeChannels = [
      { role: 'VIP', name: 'VIP', channelId: '-1001' },
      { role: 'FREE', name: 'Free', channelId: '-1002' },
      { role: 'BACKUP', name: 'Backup', channelId: '-1003' },
      { role: 'STORAGE', name: 'Storage', channelId: '-1004' },
    ];
    const sentPosts = [
      { chatId: '-1001', messageId: 10, role: 'VIP' },
      { chatId: '-1002', messageId: 20, role: 'FREE' },
      { chatId: '-1004', messageId: 40, role: 'STORAGE' },
    ];

    const cov = computeVideoChannelCoverage(sentPosts, activeChannels);
    assert.equal(cov.postedCount, 3);
    assert.equal(cov.totalTarget, 4);
    assert.deepEqual(
      cov.posted.map((p) => p.role),
      ['VIP', 'FREE', 'STORAGE']
    );
    assert.deepEqual(
      cov.missing.map((m) => m.role),
      ['BACKUP']
    );
  });

  it('reposts only missing videos step-by-step and updates sentPosts after each', async () => {
    const videos = [
      {
        id: 1,
        videoTitle: 'Already Posted',
        videoThumbnail: 'https://example.com/1.jpg',
        sentPosts: [{ chatId: '-100999', messageId: 50, role: 'VIP' }],
      },
      {
        id: 2,
        videoTitle: 'Missing Video 1',
        videoThumbnail: 'https://example.com/2.jpg',
        description: 'Desc 2',
        sendAs: 'DOCUMENT',
        sentPosts: [{ chatId: '-100111', messageId: 11, role: 'FREE' }],
      },
      {
        id: 3,
        videoTitle: 'Missing Video 2',
        videoThumbnail: 'https://example.com/3.jpg',
        description: 'Desc 3',
        sendAs: 'PHOTO',
        sentPosts: [],
      },
    ];

    const updates = [];
    prisma.videoThumbnail = {
      findMany: async () => videos,
      update: async ({ where, data }) => {
        updates.push({ id: where.id, sentPosts: data.sentPosts });
        return { id: where.id, sentPosts: data.sentPosts };
      },
    };

    const sentChatIds = [];
    let msgSeq = 700;
    const mockTelegram = {
      sendDocument: async (chatId) => {
        sentChatIds.push({ chatId, method: 'document' });
        msgSeq += 1;
        return { message_id: msgSeq };
      },
      sendPhoto: async (chatId) => {
        sentChatIds.push({ chatId, method: 'photo' });
        msgSeq += 1;
        return { message_id: msgSeq };
      },
    };

    const res = await repostMissingVideosToChannel(
      { channelId: '-100999', role: 'VIP', delayMs: 0 },
      mockTelegram
    );

    assert.equal(res.totalMissing, 2);
    assert.equal(res.postedCount, 2);
    assert.equal(res.failedCount, 0);
    assert.equal(sentChatIds.length, 2);
    assert.equal(updates.length, 2);
    assert.equal(updates[0].id, 2);
    assert.equal(updates[0].sentPosts.length, 2);
    assert.equal(updates[1].id, 3);
    assert.equal(updates[1].sentPosts[0].role, 'VIP');
  });

  it('reposts a single video to its missing active LIVE channels', async () => {
    prisma.channel = {
      findMany: async () => [
        { id: 1, name: 'VIP', role: 'VIP', channelId: '-1001' },
        { id: 2, name: 'Free', role: 'FREE', channelId: '-1002' },
        { id: 3, name: 'Backup', role: 'BACKUP', channelId: '-1003' },
        { id: 4, name: 'Storage', role: 'STORAGE', channelId: '-1004' },
      ],
    };

    const updates = [];
    prisma.videoThumbnail = {
      findUnique: async () => ({
        id: 10,
        videoTitle: 'Single Video',
        videoThumbnail: 'https://example.com/10.jpg',
        sendAs: 'DOCUMENT',
        sentPosts: [
          { chatId: '-1001', messageId: 100, role: 'VIP' },
          { chatId: '-1002', messageId: 200, role: 'FREE' },
          { chatId: '-1004', messageId: 400, role: 'STORAGE' },
        ],
      }),
      update: async ({ data }) => {
        updates.push(data.sentPosts);
        return { id: 10, sentPosts: data.sentPosts };
      },
    };

    const mockTelegram = {
      sendDocument: async (chatId) => {
        assert.equal(chatId, '-1003');
        return { message_id: 301 };
      },
    };

    const res = await repostVideoToMissingChannels(10, mockTelegram, { delayMs: 0 });
    assert.equal(res.postedCount, 1);
    assert.equal(res.missingRemaining, 0);
    assert.equal(updates[0].length, 4);
  });

  it('detects deleted Telegram channel posts, cleans stale sentPosts & postedComments, and reposts to FREE with buttons', async () => {
    prisma.channel = {
      findMany: async () => [
        { channelId: '-1001', role: 'VIP', name: 'VIP' },
        { channelId: '-1002', role: 'FREE', name: 'FREE' },
      ],
    };

    const videoRecord = {
      id: 8,
      videoTitle: 'Deleted Free Video',
      videoThumbnail: 'https://example.com/thumb.jpg',
      description: 'Desc',
      sendAs: 'DOCUMENT',
      sentPosts: [
        { chatId: '-1001', messageId: 36, method: 'document', targetType: 'channel', role: 'VIP' },
        { chatId: '-1002', messageId: 8, method: 'document', targetType: 'channel', role: 'FREE' },
      ],
      episodes: [
        {
          id: 50,
          postedComments: [
            { role: 'VIP', channelId: '-1001', commentMessageId: 10 },
            { role: 'FREE', channelId: '-1002', commentMessageId: 20 },
          ],
        },
      ],
    };

    const epUpdates = [];
    prisma.videoThumbnail = {
      findUnique: async () => ({ ...videoRecord }),
      update: async ({ data }) => {
        videoRecord.sentPosts = data.sentPosts;
        return videoRecord;
      },
    };
    prisma.videoEpisode = {
      update: async (args) => {
        epUpdates.push(args);
        return args;
      },
    };

    const sentDocs = [];
    const mockTelegram = {
      getMe: async () => ({ username: 'nika_plus_bot' }),
      getChat: async () => ({ invite_link: 'https://t.me/+ServiceLink' }),
      callApi: async (_method, { chat_id }) => {
        if (chat_id === '-1002') {
          throw new Error('400: Bad Request: message to react not found');
        }
        throw new Error('400: Bad Request: REACTION_EMPTY');
      },
      sendDocument: async (chatId, _media, extra) => {
        sentDocs.push({ chatId, extra });
        return { message_id: 99 };
      },
    };

    const res = await repostVideoToMissingChannels(8, mockTelegram, { delayMs: 0 });
    assert.equal(res.removedCount, 1);
    assert.ok(res.postedCount >= 1);
    assert.equal(res.missingRemaining, 0);
    const freeDoc = sentDocs.find((d) => d.chatId === '-1002');
    assert.ok(freeDoc);
    assert.equal(freeDoc.extra.reply_markup, undefined);
    assert.match(freeDoc.extra.caption, /\?start=buy_vip/);
    assert.equal(epUpdates.length, 1);
    assert.deepEqual(
      epUpdates[0].data.postedComments.map((c) => c.channelId),
      ['-1001']
    );
  });

  it('tracks live progress and syncs EP comments during bulk channel recovery', async () => {
    const videos = [
      {
        id: 201,
        videoTitle: 'Bulk Movie 1',
        videoThumbnail: 'https://example.com/1.jpg',
        description: 'D1',
        sendAs: 'DOCUMENT',
        sentPosts: [],
        episodes: [{ id: 1, episodeNumber: 1, telegramFileId: 'FILE_201', postedComments: [] }],
      },
    ];
    prisma.videoThumbnail = {
      findMany: async () => videos,
      findUnique: async ({ where }) => {
        const v = videos.find((x) => x.id === where.id);
        return v
          ? {
              ...v,
              sentPosts: [
                ...(v.sentPosts || []),
                {
                  chatId: '-100555666',
                  messageId: 88,
                  role: 'VIP',
                  discussionChatId: '-100777888',
                  discussionMessageId: 99,
                },
              ],
            }
          : null;
      },
      update: async ({ where, data }) => {
        const v = videos.find((x) => x.id === where.id);
        if (v) v.sentPosts = data.sentPosts;
        return v;
      },
    };
    prisma.videoEpisode = { update: async (args) => args };

    const mockTelegram = {
      getMe: async () => ({ username: 'nika_plus_bot' }),
      getChat: async () => ({ invite_link: 'https://t.me/+Service' }),
      sendDocument: async () => ({ message_id: 88 }),
    };

    const res = await repostMissingVideosToChannel(
      { channelId: '-100555666', role: 'VIP', delayMs: 0 },
      mockTelegram
    );
    assert.equal(res.postedCount, 1);
    assert.equal(res.postedEpisodes, 1);
    const progress = getChannelSyncProgress().find((p) => p.channelId === '-100555666');
    assert.equal(progress.status, 'COMPLETED');
    assert.equal(progress.processedVideos, 1);
    assert.equal(progress.postedEpisodes, 1);
  });
});
