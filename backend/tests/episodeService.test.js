import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import {
  getActiveStorageChannelId,
  setActiveStorageChannelId,
} from '../src/services/channelService.js';
import {
  ingestEpisodeFromStorageComment,
  linkDiscussionPostToVideo,
  parseTelegramMessageLink,
  postPendingEpisodesToDiscussion,
  saveStorageMediaFromChannelPost,
  syncEpisodesForVideo,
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
    // ការពារ DB ពិត៖ បើ prisma.channel ជា client ពិត នោះ findMany/findFirst នឹងអាន
    // channel ពិត (ឧ. BANNED) ហើយធ្វើឱ្យ test ធ្លាក់តាមស្ថានភាព DB របស់ម៉ាស៊ីន។
    prisma.channel = {
      findFirst: async () => null,
      findMany: async () => [],
    };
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

  it('links STORAGE auto-forward discussion thread without posting VIP comments yet', async () => {
    let savedSentPosts = null;
    prisma.channel = {
      findFirst: async () => ({ channelId: '-1005850396273' }),
    };
    prisma.videoThumbnail = {
      findMany: async () => [
        {
          id: 9,
          videoTitle: 'Storage Linked Video',
          sentPosts: [
            { chatId: '-1005850396273', messageId: 300, method: 'document', targetType: 'channel', role: 'STORAGE' },
          ],
        },
      ],
      update: async ({ data }) => {
        savedSentPosts = data.sentPosts;
        return { id: 9, sentPosts: savedSentPosts };
      },
      findUnique: async () => ({
        id: 9,
        videoTitle: 'Storage Linked Video',
        sentPosts: savedSentPosts,
        episodes: [],
      }),
    };

    const res = await linkDiscussionPostToVideo({
      mainChannelId: '-1005850396273',
      channelMessageId: 300,
      discussionChatId: '-1005947069889',
      discussionMessageId: 401,
    });

    assert.equal(res.videoId, 9);
    assert.equal(res.linkedRole, 'STORAGE');
    assert.equal(savedSentPosts[0].discussionChatId, '-1005947069889');
    assert.equal(savedSentPosts[0].discussionMessageId, 401);
  });

  it('ingests EP video from Storage Discussion Comment, stores in DB, and posts to VIP Comment', async () => {
    process.env.STORAGE_DISCUSSION_CHAT_ID = '-1005947069889';
    prisma.channel = {
      findFirst: async () => ({ channelId: '-1005850396273' }),
    };

    const createdEpisode = {
      id: 21,
      videoId: 9,
      episodeNumber: 1,
      title: 'EP 1 - ភាគដំបូង',
      storageChannelId: '-1005947069889',
      storageMessageId: 455,
      telegramFileId: 'FILE_455',
      postedComments: [],
    };

    prisma.videoThumbnail = {
      findMany: async () => [
        {
          id: 9,
          videoTitle: 'រឿងថ្មី',
          sentPosts: [
            {
              chatId: '-1005850396273',
              messageId: 300,
              role: 'STORAGE',
              discussionChatId: '-1005947069889',
              discussionMessageId: 401,
            },
            {
              chatId: '-1005691131194',
              messageId: 100,
              role: 'VIP',
              discussionChatId: '-100444555666',
              discussionMessageId: 505,
            },
          ],
          episodes: [],
        },
      ],
      findUnique: async () => ({
        id: 9,
        videoTitle: 'រឿងថ្មី',
        sentPosts: [
          {
            chatId: '-1005691131194',
            messageId: 100,
            role: 'VIP',
            discussionChatId: '-100444555666',
            discussionMessageId: 505,
          },
        ],
        episodes: [createdEpisode],
      }),
    };

    const epUpdates = [];
    prisma.videoEpisode = {
      create: async ({ data }) => ({ ...createdEpisode, ...data }),
      update: async (args) => {
        epUpdates.push(args);
        return args;
      },
    };
    prisma.storageMedia = {
      upsert: async () => ({}),
    };

    const copied = [];
    const mockTelegram = {
      copyMessage: async (chatId, fromChatId, messageId, extra) => {
        copied.push({ chatId, fromChatId, messageId, extra });
        return { message_id: 999 };
      },
    };

    const res = await ingestEpisodeFromStorageComment(
      {
        chat: { id: -1005947069889, type: 'supergroup' },
        message_id: 455,
        reply_to_message: { message_id: 401 },
        caption: 'EP 1 - ភាគដំបូង',
        video: { file_id: 'FILE_455', file_unique_id: 'U455', duration: 600 },
      },
      mockTelegram
    );

    assert.equal(res.videoId, 9);
    assert.equal(res.episode.episodeNumber, 1);
    assert.equal(res.vipCommentResult.postedCount, 1);
    assert.equal(copied.length, 1);
    assert.equal(copied[0].chatId, '-100444555666');
    assert.equal(copied[0].fromChatId, '-1005947069889');
    assert.equal(copied[0].messageId, 455);
    assert.equal(copied[0].extra.reply_to_message_id, 505);
    assert.equal(epUpdates.length, 1);

    delete process.env.STORAGE_DISCUSSION_CHAT_ID;
  });

  it('posts only EP 1 and EP 2 with VIP CTA to FREE comments while VIP receives all EPs', async () => {
    const episodes = [1, 2, 3, 4].map((num) => ({
      id: 100 + num,
      videoId: 55,
      episodeNumber: num,
      title: `ភាគ ${num}`,
      storageChannelId: '-1005947069889',
      storageMessageId: 500 + num,
      postedComments: [],
    }));

    prisma.videoThumbnail = {
      findUnique: async () => ({
        id: 55,
        videoTitle: 'រឿងភាគ ៤ ភាគ',
        sentPosts: [
          {
            chatId: '-1005691131194',
            messageId: 10,
            role: 'VIP',
            discussionChatId: '-100111000111',
            discussionMessageId: 701,
          },
          {
            chatId: '-1006016542925',
            messageId: 20,
            role: 'FREE',
            discussionChatId: '-100222000222',
            discussionMessageId: 801,
          },
        ],
        episodes,
      }),
    };

    prisma.videoEpisode = {
      update: async () => ({}),
    };

    const vipPosts = [];
    const freePosts = [];
    const mockTelegram = {
      copyMessage: async (chatId, _from, msgId, extra) => {
        if (String(chatId) === '-100111000111') {
          vipPosts.push({ msgId, extra });
        } else if (String(chatId) === '-100222000222') {
          freePosts.push({ msgId, extra });
        }
        return { message_id: 9000 + msgId };
      },
    };

    const res = await postPendingEpisodesToDiscussion(55, mockTelegram, { delayMs: 0 });
    assert.equal(res.postedCount, 6); // 4 VIP + 2 FREE
    assert.equal(res.skippedCount, 2); // EP 3 & EP 4 skipped for FREE
    assert.equal(vipPosts.length, 4);
    assert.equal(freePosts.length, 2);
    assert.deepEqual(
      freePosts.map((p) => p.msgId),
      [501, 502]
    );
    assert.match(freePosts[0].extra.caption, /ទិញ VIP/);
    assert.doesNotMatch(vipPosts[0].extra.caption, /ទិញ VIP/);
  });

  it('mirrors STORAGE episodes to BACKUP and restores new STORAGE from BACKUP', async () => {
    const ep = {
      id: 301,
      videoId: 77,
      episodeNumber: 1,
      title: 'ភាគ ១',
      storageChannelId: '-1005947069889',
      storageMessageId: 401,
      backupChannelId: null,
      backupMessageId: null,
      postedComments: [],
    };

    // 1. Mirror STORAGE -> BACKUP
    prisma.videoThumbnail = {
      findUnique: async () => ({
        id: 77,
        videoTitle: 'Mirror Test',
        sentPosts: [
          {
            chatId: '-1005697585622',
            messageId: 88,
            role: 'BACKUP',
            discussionChatId: '-1005670237667',
            discussionMessageId: 777,
          },
        ],
        episodes: [ep],
      }),
    };

    const epUpdates = [];
    prisma.videoEpisode = {
      update: async ({ data }) => {
        epUpdates.push(data);
        Object.assign(ep, data);
        return ep;
      },
    };

    const mirrorRes = await postPendingEpisodesToDiscussion(
      77,
      {
        copyMessage: async (chatId, fromChatId, messageId, extra) => {
          assert.equal(chatId, '-1005670237667');
          assert.equal(fromChatId, '-1005947069889');
          assert.equal(messageId, 401);
          assert.equal(extra.reply_to_message_id, 777);
          return { message_id: 901 };
        },
      },
      { delayMs: 0 }
    );

    assert.equal(mirrorRes.postedCount, 1);
    assert.equal(ep.backupChannelId, '-1005670237667');
    assert.equal(ep.backupMessageId, 901);

    // 2. Restore BACKUP -> New STORAGE (after old STORAGE was banned)
    prisma.channel = {
      findFirst: async () => ({ channelId: '-100888000111' }),
    };
    prisma.videoThumbnail = {
      findUnique: async () => ({
        id: 77,
        videoTitle: 'Mirror Test',
        sentPosts: [
          {
            chatId: '-100888000111',
            messageId: 12,
            role: 'STORAGE',
            discussionChatId: '-100888000222',
            discussionMessageId: 333,
          },
        ],
        episodes: [ep],
      }),
    };

    const restoreRes = await postPendingEpisodesToDiscussion(
      77,
      {
        copyMessage: async (chatId, fromChatId, messageId, extra) => {
          assert.equal(chatId, '-100888000222');
          assert.equal(fromChatId, '-1005670237667'); // fetched from BACKUP!
          assert.equal(messageId, 901);
          assert.equal(extra.reply_to_message_id, 333);
          return { message_id: 1201 };
        },
      },
      { delayMs: 0 }
    );

    assert.equal(restoreRes.postedCount, 1);
    assert.equal(ep.storageChannelId, '-100888000222');
    assert.equal(ep.storageMessageId, 1201);
  });

  it('self-heals missing STORAGE discussionChatId/discussionMessageId from reply_to_message forward origin', async () => {
    process.env.STORAGE_DISCUSSION_CHAT_ID = '-1005947069889';
    prisma.channel = {
      findFirst: async () => ({ channelId: '-1005850396273' }),
    };

    let savedSentPosts = [
      {
        chatId: '-1005850396273',
        messageId: 300,
        role: 'STORAGE',
        // discussionChatId & discussionMessageId intentionally missing (race condition)
      },
      {
        chatId: '-1005691131194',
        messageId: 100,
        role: 'VIP',
        discussionChatId: '-100444555666',
        discussionMessageId: 505,
      },
    ];

    const createdEpisode = {
      id: 31,
      videoId: 6,
      episodeNumber: 1,
      title: 'EP 1',
      storageChannelId: '-1005947069889',
      storageMessageId: 777,
      telegramFileId: 'FILE_777',
      postedComments: [],
    };

    prisma.videoThumbnail = {
      findMany: async () => [
        {
          id: 6,
          videoTitle: 'Self Heal Video',
          sentPosts: savedSentPosts,
          episodes: [],
        },
      ],
      update: async ({ data }) => {
        savedSentPosts = data.sentPosts;
        return { id: 6, sentPosts: savedSentPosts };
      },
      findUnique: async () => ({
        id: 6,
        videoTitle: 'Self Heal Video',
        sentPosts: savedSentPosts,
        episodes: [createdEpisode],
      }),
    };

    prisma.storageMedia = {
      upsert: async () => ({}),
    };

    prisma.videoEpisode = {
      create: async ({ data }) => ({ ...createdEpisode, ...data }),
      update: async (args) => args,
    };

    const copiedTo = [];
    const res = await ingestEpisodeFromStorageComment(
      {
        chat: { id: -1005947069889 },
        message_id: 777,
        reply_to_message: {
          message_id: 401,
          forward_origin: {
            type: 'channel',
            chat: { id: -1005850396273 },
            message_id: 300,
          },
        },
        document: {
          file_id: 'FILE_777',
          file_unique_id: 'UNIQ_777',
          file_name: 'Movie - Ep 1.mp4',
        },
      },
      {
        copyMessage: async (chatId, fromChatId, messageId, extra) => {
          copiedTo.push({ chatId, fromChatId, messageId, extra });
          return { message_id: 888 };
        },
      }
    );

    assert.equal(res.videoId, 6);
    assert.equal(res.episode.episodeNumber, 1);
    assert.equal(savedSentPosts[0].discussionChatId, '-1005947069889');
    assert.equal(savedSentPosts[0].discussionMessageId, 401);
    assert.equal(copiedTo.length, 1);
    assert.equal(copiedTo[0].chatId, '-100444555666');
    assert.equal(copiedTo[0].extra.reply_to_message_id, 505);
  });

  it('serializes concurrent album EP uploads and parses EP number from file_name', async () => {
    process.env.STORAGE_DISCUSSION_CHAT_ID = '-1005947069889';
    prisma.channel = {
      findFirst: async () => ({ channelId: '-1005850396273' }),
    };

    const storedEpisodes = [];
    prisma.videoThumbnail = {
      findMany: async () => [
        {
          id: 10,
          videoTitle: 'Album Video',
          sentPosts: [
            {
              chatId: '-1005850396273',
              messageId: 300,
              role: 'STORAGE',
              discussionChatId: '-1005947069889',
              discussionMessageId: 401,
            },
          ],
          episodes: [...storedEpisodes],
        },
      ],
      findUnique: async () => ({
        id: 10,
        videoTitle: 'Album Video',
        sentPosts: [
          {
            chatId: '-1005850396273',
            messageId: 300,
            role: 'STORAGE',
            discussionChatId: '-1005947069889',
            discussionMessageId: 401,
          },
        ],
        episodes: [...storedEpisodes],
      }),
    };

    prisma.storageMedia = {
      upsert: async () => ({}),
    };

    prisma.videoEpisode = {
      create: async ({ data }) => {
        if (storedEpisodes.some((e) => e.episodeNumber === data.episodeNumber)) {
          throw new Error(`Duplicate episodeNumber ${data.episodeNumber}`);
        }
        const created = { id: storedEpisodes.length + 1, postedComments: [], ...data };
        storedEpisodes.push(created);
        return created;
      },
      update: async (args) => args,
    };

    const mockTelegram = { copyMessage: async () => ({ message_id: 999 }) };
    const results = await Promise.all(
      [1, 2, 3].map((n) =>
        ingestEpisodeFromStorageComment(
          {
            chat: { id: -1005947069889 },
            message_id: 800 + n,
            reply_to_message: { message_id: 401 },
            document: {
              file_id: `FILE_${n}`,
              file_unique_id: `UNIQ_${n}`,
              file_name: `Movie - Ep ${n} - COMPRESS.mp4`,
            },
          },
          mockTelegram
        )
      )
    );

    assert.equal(results.length, 3);
    assert.deepEqual(
      storedEpisodes.map((e) => e.episodeNumber),
      [1, 2, 3]
    );
  });

  it('attaches Bot deep-link and Receipt buttons on FREE discussion EP comments', async () => {
    prisma.videoThumbnail = {
      findUnique: async () => ({
        id: 11,
        videoTitle: 'Free Promo Movie',
        sentPosts: [
          {
            chatId: '-1006016542925',
            messageId: 10,
            role: 'FREE',
            discussionChatId: '-1005900577210',
            discussionMessageId: 20,
          },
        ],
        episodes: [
          {
            id: 51,
            episodeNumber: 1,
            title: 'ភាគ 1',
            storageChannelId: '-1005947069889',
            storageMessageId: 101,
            postedComments: [],
          },
        ],
      }),
    };
    prisma.videoEpisode = { update: async (args) => args };

    const calls = [];
    const res = await postPendingEpisodesToDiscussion(
      11,
      {
        getMe: async () => ({ username: 'nika_plus_bot' }),
        getChat: async () => ({ invite_link: 'https://t.me/+ServiceReceiptLink' }),
        copyMessage: async (chatId, fromChatId, messageId, extra) => {
          calls.push({ chatId, fromChatId, messageId, extra });
          return { message_id: 301 };
        },
      },
      { delayMs: 0 }
    );

    assert.equal(res.postedCount, 1);
    assert.equal(calls.length, 1);
    assert.ok(!calls[0].extra.caption.includes('/buy_channel'));
    const buttons = calls[0].extra.reply_markup?.inline_keyboard?.[0] || [];
    assert.equal(buttons.length, 2);
    assert.match(buttons[0].url, /^https:\/\/t\.me\/.+\?start=buy_vip$/);
    assert.ok(buttons[1].url.startsWith('https://t.me/'));
  });

  it('restores EP comments to new STORAGE thread via telegramFileId when old STORAGE post was deleted', async () => {
    const ep = {
      id: 81,
      videoId: 8,
      episodeNumber: 1,
      title: 'ភាគ 1',
      storageChannelId: '-1005947069889',
      storageMessageId: 37, // older than new thread discussionMessageId 44
      backupChannelId: null,
      backupMessageId: null,
      telegramFileId: 'FILE_ID_81',
      postedComments: [],
    };
    prisma.videoThumbnail = {
      findUnique: async () => ({
        id: 8,
        videoTitle: 'Restored Video',
        sentPosts: [
          {
            chatId: '-1005850396273',
            messageId: 9,
            role: 'STORAGE',
            discussionChatId: '-1005947069889',
            discussionMessageId: 44,
          },
        ],
        episodes: [ep],
      }),
    };
    let updatedData = null;
    prisma.videoEpisode = {
      update: async ({ data }) => {
        updatedData = data;
        return data;
      },
    };

    const sentDocs = [];
    const res = await postPendingEpisodesToDiscussion(
      8,
      {
        sendDocument: async (chatId, fileId, extra) => {
          sentDocs.push({ chatId, fileId, extra });
          return { message_id: 55 };
        },
      },
      { delayMs: 0 }
    );

    assert.equal(res.postedCount, 1);
    assert.equal(sentDocs.length, 1);
    assert.equal(sentDocs[0].chatId, '-1005947069889');
    assert.equal(sentDocs[0].fileId, 'FILE_ID_81');
    assert.equal(sentDocs[0].extra.reply_to_message_id, 44);
    assert.equal(updatedData.storageMessageId, 55);
  });

  it('posts EP comments to multiple channels of the same role and skips BANNED channels', async () => {
    prisma.channel = {
      findMany: async () => [{ channelId: '-100111' }], // BANNED VIP #1
    };
    prisma.videoThumbnail = {
      findUnique: async () => ({
        id: 22,
        videoTitle: 'Multi Channel Video',
        sentPosts: [
          {
            chatId: '-100111',
            messageId: 10,
            role: 'VIP',
            discussionChatId: '-1001119',
            discussionMessageId: 11,
          },
          {
            chatId: '-100222',
            messageId: 20,
            role: 'VIP',
            discussionChatId: '-1002229',
            discussionMessageId: 21,
          },
          {
            chatId: '-100333',
            messageId: 30,
            role: 'VIP',
            discussionChatId: '-1003339',
            discussionMessageId: 31,
          },
        ],
        episodes: [
          {
            id: 91,
            episodeNumber: 1,
            title: 'ភាគ 1',
            storageChannelId: '-1005947069889',
            storageMessageId: 101,
            postedComments: [],
          },
        ],
      }),
    };
    prisma.videoEpisode = { update: async (args) => args };

    const postedChats = [];
    const res = await postPendingEpisodesToDiscussion(
      22,
      {
        copyMessage: async (chatId) => {
          postedChats.push(chatId);
          return { message_id: 500 };
        },
      },
      { delayMs: 0 }
    );

    assert.equal(res.postedCount, 2);
    assert.deepEqual(postedChats, ['-1002229', '-1003339']);
  });

  it('stops retrying and unlinks stale thread when reply target is not found', async () => {
    let savedSentPosts = null;
    prisma.videoThumbnail = {
      findUnique: async () => ({
        id: 23,
        videoTitle: 'Stale Thread Drama',
        sentPosts: [
          {
            chatId: '-100444',
            messageId: 40,
            role: 'FREE',
            discussionChatId: '-1004449',
            discussionMessageId: 41,
          },
        ],
        episodes: [
          {
            id: 92,
            episodeNumber: 1,
            title: 'ភាគ 1',
            storageChannelId: '-1005947069889',
            storageMessageId: 101,
            backupChannelId: '-100777',
            backupMessageId: 201,
            telegramFileId: 'FILE_ID_1',
            postedComments: [],
          },
          {
            id: 93,
            episodeNumber: 2,
            title: 'ភាគ 2',
            storageChannelId: '-1005947069889',
            storageMessageId: 102,
            postedComments: [],
          },
        ],
      }),
      update: async ({ data }) => {
        savedSentPosts = data.sentPosts;
        return { id: 23, ...data };
      },
    };
    prisma.videoEpisode = { update: async (args) => args };

    let copyAttempts = 0;
    let docAttempts = 0;
    const res = await postPendingEpisodesToDiscussion(
      23,
      {
        copyMessage: async () => {
          copyAttempts += 1;
          throw new Error('400: Bad Request: message to be replied not found');
        },
        sendDocument: async () => {
          docAttempts += 1;
          return { message_id: 999 };
        },
      },
      { delayMs: 0 }
    );

    assert.equal(copyAttempts, 1);
    assert.equal(docAttempts, 0);
    assert.equal(res.failedCount, 1);
    assert.equal(res.skippedCount, 1);
    assert.ok(Array.isArray(savedSentPosts));
    assert.equal(savedSentPosts[0].discussionChatId, undefined);
    assert.equal(savedSentPosts[0].discussionMessageId, undefined);
  });
});
