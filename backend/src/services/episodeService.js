import { prisma } from '../database/prisma.js';
import { bot } from '../config/bot.js';
import { withTelegramRetry } from '../utils/telegramRetry.js';
import { shouldProtectChannelContent } from '../utils/groupModeration.js';
import { logger } from '../utils/logger.js';

import {
  buildFreeChannelActionKeyboard,
  getActiveBackupChannelId,
  getActiveChannelId,
  getActiveFreeChannelId,
  getActiveStorageChannelId,
  getChannelDiscussionId,
  updateTelegramVideoPosts,
} from './channelService.js';

const isVipSentPost = (post, vipChannelId) =>
  Boolean(
    post &&
      (post.role === 'VIP' ||
        post.targetType === 'VIP' ||
        (vipChannelId && String(post.chatId) === String(vipChannelId)))
  );

const isStorageSentPost = (post, storageChannelId) =>
  Boolean(
    post &&
      (post.role === 'STORAGE' ||
        post.targetType === 'STORAGE' ||
        (storageChannelId && String(post.chatId) === String(storageChannelId)))
  );

const isFreeSentPost = (post, freeChannelId) =>
  Boolean(
    post &&
      (post.role === 'FREE' ||
        post.targetType === 'FREE' ||
        (freeChannelId && String(post.chatId) === String(freeChannelId)))
  );

const isBackupSentPost = (post, backupChannelId) =>
  Boolean(
    post &&
      (post.role === 'BACKUP' ||
        post.targetType === 'BACKUP' ||
        (backupChannelId && String(post.chatId) === String(backupChannelId)))
  );

const getFreeMaxCommentEpisodes = () => {
  const n = Number(process.env.FREE_MAX_COMMENT_EPISODES);
  return Number.isInteger(n) && n >= 0 ? n : 2;
};

const parseEpisodeNumberFromCaption = (caption) => {
  const match = String(caption || '').match(/(?:ep|episode|ភាគ)\s*#?\s*(\d+)/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/**
 * បំបែក Telegram Message Link ឬ Message ID ទៅជា { channelId, messageId }
 * គាំទ្រទម្រង់៖
 * - "45" (ប្រើ defaultChannelId)
 * - "https://t.me/c/1234567890/45" -> { channelId: "-1001234567890", messageId: 45 }
 * - "https://t.me/channel_username/45" -> { channelId: "@channel_username", messageId: 45 }
 */
export const parseTelegramMessageLink = (input, defaultChannelId = null) => {
  const raw = String(input ?? '').trim();
  if (!raw) return null;

  if (/^\d+$/.test(raw)) {
    const messageId = Number(raw);
    if (!Number.isInteger(messageId) || messageId <= 0 || !defaultChannelId) return null;
    return { channelId: String(defaultChannelId), messageId };
  }

  const privateMatch = raw.match(/(?:https?:\/\/)?t\.me\/c\/(\d+)\/(\d+)/i);
  if (privateMatch) {
    return {
      channelId: `-100${privateMatch[1]}`,
      messageId: Number(privateMatch[2]),
    };
  }

  const publicMatch = raw.match(/(?:https?:\/\/)?t\.me\/([a-zA-Z0-9_]{3,})\/(\d+)/i);
  if (publicMatch) {
    return {
      channelId: `@${publicMatch[1]}`,
      messageId: Number(publicMatch[2]),
    };
  }

  return null;
};

/**
 * ទាញយក Active Storage Channel ID ពី DB ឬ Environment
 */
export const resolveStorageChannelId = async () => {
  try {
    const row = await prisma.channel.findFirst({
      where: { role: 'STORAGE', isActive: true, status: 'LIVE' },
      orderBy: { updatedAt: 'desc' },
    });
    if (row?.channelId) return row.channelId;
  } catch {
    // fallback to in-memory/env
  }
  return getActiveStorageChannelId() || process.env.STORAGE_CHANNEL_ID?.trim() || null;
};

/**
 * កត់ត្រាវីដេអូដែល Admin upload/forward ចូល Storage Channel ដោយស្វ័យប្រវត្តិ
 */
export const saveStorageMediaFromChannelPost = async (channelPost) => {
  if (!channelPost?.chat?.id || !channelPost?.message_id) return null;

  const media = channelPost.video || channelPost.document;
  if (!media?.file_id) return null;

  const channelId = String(channelPost.chat.id);
  const configuredStorageId = await resolveStorageChannelId();
  if (!configuredStorageId || String(configuredStorageId) !== channelId) {
    return null;
  }

  const mediaType = channelPost.video ? 'VIDEO' : 'DOCUMENT';
  const fileName = media.file_name || null;
  const caption = channelPost.caption || null;
  const duration = Number.isFinite(media.duration) ? media.duration : null;

  return prisma.storageMedia.upsert({
    where: {
      channelId_messageId: {
        channelId,
        messageId: Number(channelPost.message_id),
      },
    },
    update: {
      fileId: media.file_id,
      fileUniqueId: media.file_unique_id || null,
      mediaType,
      fileName,
      caption,
      duration,
    },
    create: {
      channelId,
      messageId: Number(channelPost.message_id),
      fileId: media.file_id,
      fileUniqueId: media.file_unique_id || null,
      mediaType,
      fileName,
      caption,
      duration,
    },
  });
};

/**
 * រក្សាទុក/ធ្វើបច្ចុប្បន្នភាព Episodes សម្រាប់វីដេអូមួយ
 * @param {number} videoId
 * @param {Array<{ episodeNumber?: number, title?: string, storageInput?: string, storageChannelId?: string, storageMessageId?: number, telegramFileId?: string }>} episodesInput
 */
export const syncEpisodesForVideo = async (videoId, episodesInput = []) => {
  if (!Array.isArray(episodesInput)) return [];

  const defaultStorageId = await resolveStorageChannelId();
  const normalized = [];
  const usedNumbers = new Set();

  for (let i = 0; i < episodesInput.length; i += 1) {
    const item = episodesInput[i] || {};
    const epNum = Number(item.episodeNumber) || i + 1;
    if (epNum <= 0 || usedNumbers.has(epNum)) continue;

    let storageChannelId = item.storageChannelId ? String(item.storageChannelId).trim() : null;
    let storageMessageId = item.storageMessageId ? Number(item.storageMessageId) : null;

    if ((!storageChannelId || !storageMessageId) && item.storageInput !== undefined) {
      const parsed = parseTelegramMessageLink(item.storageInput, defaultStorageId);
      if (parsed) {
        storageChannelId = parsed.channelId;
        storageMessageId = parsed.messageId;
      }
    }

    if (!storageChannelId || !Number.isInteger(storageMessageId) || storageMessageId <= 0) {
      continue;
    }

    usedNumbers.add(epNum);
    normalized.push({
      videoId: Number(videoId),
      episodeNumber: epNum,
      title: item.title ? String(item.title).trim() : `ភាគ ${epNum}`,
      storageChannelId,
      storageMessageId,
      telegramFileId: item.telegramFileId ? String(item.telegramFileId).trim() : null,
    });
  }

  if (prisma.videoEpisode?.deleteMany) {
    await prisma.videoEpisode.deleteMany({
      where:
        usedNumbers.size > 0
          ? { videoId: Number(videoId), episodeNumber: { notIn: Array.from(usedNumbers) } }
          : { videoId: Number(videoId) },
    });
  }

  const results = [];
  for (const ep of normalized) {
    const saved = await prisma.videoEpisode.upsert({
      where: {
        videoId_episodeNumber: {
          videoId: ep.videoId,
          episodeNumber: ep.episodeNumber,
        },
      },
      update: {
        title: ep.title,
        storageChannelId: ep.storageChannelId,
        storageMessageId: ep.storageMessageId,
        telegramFileId: ep.telegramFileId,
      },
      create: ep,
    });
    results.push(saved);

    await prisma.storageMedia
      .updateMany({
        where: {
          channelId: ep.storageChannelId,
          messageId: ep.storageMessageId,
        },
        data: { isAssigned: true },
      })
      .catch(() => {});
  }

  return results;
};

const videoQueueById = new Map();

const runSequentiallyForVideo = (videoId, task) => {
  const key = String(videoId);
  const prev = videoQueueById.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  videoQueueById.set(key, next);
  next.finally(() => {
    if (videoQueueById.get(key) === next) {
      videoQueueById.delete(key);
    }
  });
  return next;
};

/**
 * បង្ហោះ Episodes ដែលមិនទាន់បាន Comment ចូល Discussion Thread របស់ VIP Channel
 */
export const postPendingEpisodesToDiscussion = async (
  videoId,
  telegram = bot.telegram,
  { delayMs = 350 } = {}
) => {
  return runSequentiallyForVideo(videoId, () =>
    postPendingEpisodesToDiscussionInternal(videoId, telegram, { delayMs })
  );
};

const postPendingEpisodesToDiscussionInternal = async (
  videoId,
  telegram = bot.telegram,
  { delayMs = 350 } = {}
) => {
  const video = await prisma.videoThumbnail.findUnique({
    where: { id: Number(videoId) },
    include: {
      episodes: {
        orderBy: { episodeNumber: 'asc' },
      },
    },
  });

  if (!video || !Array.isArray(video.episodes) || video.episodes.length === 0) {
    return { postedCount: 0, skippedCount: 0, failedCount: 0 };
  }

  const sentPosts = Array.isArray(video.sentPosts) ? video.sentPosts : [];
  const vipChannelId = getActiveChannelId();
  const freeChannelId = getActiveFreeChannelId();
  const backupChannelId = getActiveBackupChannelId();
  const storageChannelId = await resolveStorageChannelId();
  const maxFreeEpisodes = getFreeMaxCommentEpisodes();

  let bannedChannelIds = new Set();
  if (typeof prisma.channel?.findMany === 'function') {
    const bannedRows = await prisma.channel
      .findMany({ where: { status: 'BANNED' }, select: { channelId: true } })
      .catch(() => []);
    if (Array.isArray(bannedRows)) {
      bannedChannelIds = new Set(bannedRows.map((c) => String(c.channelId)));
    }
  }

  const isLinkedLiveThread = (p) =>
    Boolean(p?.discussionChatId && p?.discussionMessageId) &&
    !bannedChannelIds.has(String(p.chatId || ''));

  const vipThreads = sentPosts.filter((p) => isVipSentPost(p, vipChannelId) && isLinkedLiveThread(p));
  const freeThreads = sentPosts.filter(
    (p) => isFreeSentPost(p, freeChannelId) && isLinkedLiveThread(p)
  );
  const backupThreads = sentPosts.filter(
    (p) => isBackupSentPost(p, backupChannelId) && isLinkedLiveThread(p)
  );
  const storageThreads = sentPosts.filter(
    (p) => isStorageSentPost(p, storageChannelId) && isLinkedLiveThread(p)
  );

  const targetThreads = [];
  const seenThreadKeys = new Set();
  const pushThreads = (role, threads, maxEpisodes) => {
    for (const thread of threads) {
      const key = `${thread.discussionChatId}:${thread.discussionMessageId}`;
      if (seenThreadKeys.has(key)) continue;
      seenThreadKeys.add(key);
      targetThreads.push({ role, thread, maxEpisodes });
    }
  };

  pushThreads('VIP', vipThreads, Infinity);
  if (maxFreeEpisodes > 0) {
    pushThreads('FREE', freeThreads, maxFreeEpisodes);
  }
  pushThreads('BACKUP', backupThreads, Infinity);
  pushThreads('STORAGE', storageThreads, Infinity);

  if (targetThreads.length === 0) {
    return {
      postedCount: 0,
      skippedCount: video.episodes.length,
      failedCount: 0,
      reason: 'No VIP discussion thread linked yet',
    };
  }

  const freeActionMarkup =
    freeThreads.length > 0
      ? await buildFreeChannelActionKeyboard(telegram).catch(() => null)
      : null;

  let postedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const deadThreadKeys = new Set();
  let currentSentPosts = sentPosts;

  const isReplyTargetMissingError = (err) => {
    const msg = String(err?.message || err?.response?.description || '').toLowerCase();
    return msg.includes('message to be replied not found') || msg.includes('reply message not found');
  };

  for (const ep of video.episodes) {
    let existingComments = Array.isArray(ep.postedComments) ? [...ep.postedComments] : [];

    for (const target of targetThreads) {
      const threadKey = `${target.thread.discussionChatId}:${target.thread.discussionMessageId}`;
      if (deadThreadKeys.has(threadKey)) {
        skippedCount += 1;
        continue;
      }

      if (Number(ep.episodeNumber) > target.maxEpisodes) {
        skippedCount += 1;
        continue;
      }

      const alreadyPosted = existingComments.some(
        (c) =>
          String(c.discussionChatId) === String(target.thread.discussionChatId) &&
          Number(c.discussionMessageId) === Number(target.thread.discussionMessageId)
      );

      if (alreadyPosted) {
        skippedCount += 1;
        continue;
      }

      if (
        target.role === 'STORAGE' &&
        ep.storageChannelId &&
        ep.storageMessageId &&
        String(ep.storageChannelId) === String(target.thread.discussionChatId) &&
        Number(ep.storageMessageId) > Number(target.thread.discussionMessageId)
      ) {
        skippedCount += 1;
        continue;
      }

      if (
        target.role === 'BACKUP' &&
        ep.backupChannelId &&
        ep.backupMessageId &&
        String(ep.backupChannelId) === String(target.thread.discussionChatId) &&
        Number(ep.backupMessageId) > Number(target.thread.discussionMessageId)
      ) {
        skippedCount += 1;
        continue;
      }

      // ជ្រើសប្រភព EP៖ STORAGE ទាញពី BACKUP; ផ្សេងទៀតទាញពី STORAGE (fallback ទៅ BACKUP ឬ telegramFileId)
      const primarySource =
        target.role === 'STORAGE'
          ? ep.backupChannelId && ep.backupMessageId
            ? { channelId: ep.backupChannelId, messageId: ep.backupMessageId }
            : null
          : ep.storageChannelId && ep.storageMessageId
          ? { channelId: ep.storageChannelId, messageId: ep.storageMessageId }
          : ep.backupChannelId && ep.backupMessageId
          ? { channelId: ep.backupChannelId, messageId: ep.backupMessageId }
          : null;

      if (!primarySource && !ep.telegramFileId) {
        skippedCount += 1;
        continue;
      }

      const baseCaption = `🎬 <b>${escapeHtml(video.videoTitle)}</b> — ${escapeHtml(ep.title || `ភាគ ${ep.episodeNumber}`)}`;
      const caption =
        target.role === 'FREE'
          ? `${baseCaption}\n\n<blockquote>💎 ចង់មើលភាគបន្ត (EP ${maxFreeEpisodes + 1}+)? ចុចប៊ូតុងខាងក្រោមដើម្បីបើក Bot ទិញ VIP ឬមើលវិក្កយបត្រ!</blockquote>`
          : baseCaption;
      const extraFreeMarkup =
        target.role === 'FREE' && freeActionMarkup && typeof freeActionMarkup === 'object'
          ? freeActionMarkup
          : {};
      const sendOptions = {
        reply_to_message_id: Number(target.thread.discussionMessageId),
        caption,
        parse_mode: 'HTML',
        protect_content: shouldProtectChannelContent(target.role),
        ...extraFreeMarkup,
      };

      const sendByFileId = async () => {
        if (!ep.telegramFileId) throw new Error('No telegramFileId available');
        if (typeof telegram.sendDocument === 'function') {
          try {
            return await withTelegramRetry(() =>
              telegram.sendDocument(target.thread.discussionChatId, ep.telegramFileId, sendOptions)
            );
          } catch (docErr) {
            if (isReplyTargetMissingError(docErr) || typeof telegram.sendVideo !== 'function') {
              throw docErr;
            }
          }
        }
        return await withTelegramRetry(() =>
          telegram.sendVideo(target.thread.discussionChatId, ep.telegramFileId, sendOptions)
        );
      };

      try {
        let copied;
        if (primarySource) {
          try {
            copied = await withTelegramRetry(() =>
              telegram.copyMessage(
                target.thread.discussionChatId,
                primarySource.channelId,
                primarySource.messageId,
                sendOptions
              )
            );
          } catch (primaryErr) {
            if (isReplyTargetMissingError(primaryErr)) {
              throw primaryErr;
            }
            const hasBackupFallback =
              target.role !== 'STORAGE' &&
              target.role !== 'BACKUP' &&
              ep.backupChannelId &&
              ep.backupMessageId &&
              String(primarySource.channelId) !== String(ep.backupChannelId);

            if (hasBackupFallback) {
              try {
                copied = await withTelegramRetry(() =>
                  telegram.copyMessage(
                    target.thread.discussionChatId,
                    ep.backupChannelId,
                    ep.backupMessageId,
                    sendOptions
                  )
                );
              } catch (backupErr) {
                if (!ep.telegramFileId) throw backupErr;
                copied = await sendByFileId();
              }
            } else if (ep.telegramFileId) {
              copied = await sendByFileId();
            } else {
              throw primaryErr;
            }
          }
        } else {
          copied = await sendByFileId();
        }

        existingComments = [
          ...existingComments,
          {
            role: target.role,
            channelId: String(target.thread.chatId),
            discussionChatId: String(target.thread.discussionChatId),
            discussionMessageId: Number(target.thread.discussionMessageId),
            commentMessageId: copied?.message_id ?? null,
          },
        ];

        const updateData = { postedComments: existingComments };
        if (target.role === 'BACKUP' && copied?.message_id) {
          updateData.backupChannelId = String(target.thread.discussionChatId);
          updateData.backupMessageId = Number(copied.message_id);
        } else if (target.role === 'STORAGE' && copied?.message_id) {
          updateData.storageChannelId = String(target.thread.discussionChatId);
          updateData.storageMessageId = Number(copied.message_id);
        }

        await prisma.videoEpisode.update({
          where: { id: ep.id },
          data: updateData,
        });

        postedCount += 1;
        if (delayMs > 0) await sleep(delayMs);
      } catch (error) {
        failedCount += 1;
        if (isReplyTargetMissingError(error)) {
          deadThreadKeys.add(threadKey);
          logger.warn(
            {
              episodeNumber: ep.episodeNumber,
              role: target.role,
              discussionChatId: target.thread.discussionChatId,
              discussionMessageId: target.thread.discussionMessageId,
              error: error.message,
            },
            'Discussion thread message not found — unlinking stale thread'
          );
          currentSentPosts = currentSentPosts.map((p) => {
            if (
              String(p?.discussionChatId) === String(target.thread.discussionChatId) &&
              Number(p?.discussionMessageId) === Number(target.thread.discussionMessageId)
            ) {
              const cleaned = { ...p };
              delete cleaned.discussionChatId;
              delete cleaned.discussionMessageId;
              return cleaned;
            }
            return p;
          });
          if (typeof prisma.videoThumbnail?.update === 'function') {
            await prisma.videoThumbnail
              .update({
                where: { id: video.id },
                data: { sentPosts: currentSentPosts },
              })
              .catch(() => {});
          }
        } else {
          logger.warn(
            {
              episodeNumber: ep.episodeNumber,
              role: target.role,
              discussionChatId: target.thread.discussionChatId,
              error: error.message,
            },
            'Could not post EP comment'
          );
        }
      }
    }
  }

  return { postedCount, skippedCount, failedCount };
};

/**
 * ភ្ជាប់ Auto-forwarded message ក្នុង Discussion Group (VIP, FREE, BACKUP ឬ STORAGE) ទៅ VideoThumbnail
 */
export const linkDiscussionPostToVideo = async (
  { mainChannelId, channelMessageId, discussionChatId, discussionMessageId },
  telegram = bot.telegram
) => {
  if (!mainChannelId || !channelMessageId || !discussionChatId || !discussionMessageId) {
    return null;
  }

  const recentVideos = await prisma.videoThumbnail.findMany({
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  const vipChannelId = getActiveChannelId();
  const freeChannelId = getActiveFreeChannelId();
  const backupChannelId = getActiveBackupChannelId();
  const storageChannelId = await resolveStorageChannelId();

  const matchesTargetPost = (p) =>
    (isVipSentPost(p, vipChannelId) ||
      isFreeSentPost(p, freeChannelId) ||
      isBackupSentPost(p, backupChannelId) ||
      isStorageSentPost(p, storageChannelId)) &&
    String(p.chatId) === String(mainChannelId) &&
    Number(p.messageId) === Number(channelMessageId);

  const matchedVideo = recentVideos.find((v) => {
    const posts = Array.isArray(v.sentPosts) ? v.sentPosts : [];
    return posts.some(matchesTargetPost);
  });

  if (!matchedVideo) return null;

  let linkedRole = null;
  await runSequentiallyForVideo(matchedVideo.id, async () => {
    const freshVideo = await prisma.videoThumbnail
      .findUnique({ where: { id: matchedVideo.id } })
      .catch(() => null);
    const currentPosts = Array.isArray(freshVideo?.sentPosts)
      ? freshVideo.sentPosts
      : Array.isArray(matchedVideo.sentPosts)
      ? matchedVideo.sentPosts
      : [];

    const updatedPosts = currentPosts.map((p) => {
      if (!matchesTargetPost(p)) return p;
      linkedRole = isStorageSentPost(p, storageChannelId)
        ? 'STORAGE'
        : isBackupSentPost(p, backupChannelId)
        ? 'BACKUP'
        : isFreeSentPost(p, freeChannelId)
        ? 'FREE'
        : 'VIP';
      return {
        ...p,
        role: p.role || linkedRole,
        discussionChatId: String(discussionChatId),
        discussionMessageId: Number(discussionMessageId),
      };
    });

    await prisma.videoThumbnail.update({
      where: { id: matchedVideo.id },
      data: { sentPosts: updatedPosts },
    });
  });

  const postResult = await postPendingEpisodesToDiscussion(matchedVideo.id, telegram);
  return { videoId: matchedVideo.id, linkedRole, ...postResult };
};

const ingestQueueByThread = new Map();

const runSequentiallyForThread = (threadKey, task) => {
  const prev = ingestQueueByThread.get(threadKey) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  ingestQueueByThread.set(threadKey, next);
  next.finally(() => {
    if (ingestQueueByThread.get(threadKey) === next) {
      ingestQueueByThread.delete(threadKey);
    }
  });
  return next;
};

/**
 * ចាប់វីដេអូ EP ដែល Admin ផ្ញើចូល Comment ក្រោម Video នៅក្នុង Storage Discussion Group
 * រួចរក្សាទុកចូល Database (video_episodes) និងបាញ់ទៅ Comment VIP Channel ស្វ័យប្រវត្តិ
 */
export const ingestEpisodeFromStorageComment = async (message, telegram = bot.telegram) => {
  if (!message?.chat?.id || !message?.message_id) return null;

  const media = message.video || message.document;
  if (!media?.file_id) return null;

  const threadMsgId = Number(message.message_thread_id || message.reply_to_message?.message_id);
  if (!Number.isInteger(threadMsgId) || threadMsgId <= 0) return null;

  const chatId = String(message.chat.id);
  return runSequentiallyForThread(`${chatId}:${threadMsgId}`, () =>
    processStorageCommentEpisode({ message, media, threadMsgId, chatId, telegram })
  );
};

const processStorageCommentEpisode = async ({
  message,
  media,
  threadMsgId,
  chatId,
  telegram,
}) => {
  const storageChannelId = await resolveStorageChannelId();
  const configuredDiscussionId =
    process.env.STORAGE_DISCUSSION_CHAT_ID?.trim() ||
    (storageChannelId ? getChannelDiscussionId(storageChannelId) : null);

  if (configuredDiscussionId && String(configuredDiscussionId) !== chatId) {
    return null;
  }

  const recentVideos = await prisma.videoThumbnail.findMany({
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      episodes: {
        orderBy: { episodeNumber: 'asc' },
      },
    },
  });

  const replyFwdChatId =
    message.reply_to_message?.forward_from_chat?.id ||
    message.reply_to_message?.forward_origin?.chat?.id;
  const replyFwdMsgId =
    message.reply_to_message?.forward_from_message_id ||
    message.reply_to_message?.forward_origin?.message_id;

  const findLinkedInBatch = (videos) =>
    videos.find((v) => {
      const posts = Array.isArray(v.sentPosts) ? v.sentPosts : [];
      return posts.some(
        (p) =>
          isStorageSentPost(p, storageChannelId) &&
          String(p.discussionChatId || '') === chatId &&
          Number(p.discussionMessageId) === threadMsgId
      );
    });

  const findSelfHealInBatch = (videos) =>
    replyFwdChatId && replyFwdMsgId
      ? videos.find((v) => {
          const posts = Array.isArray(v.sentPosts) ? v.sentPosts : [];
          return posts.some(
            (p) =>
              isStorageSentPost(p, storageChannelId) &&
              String(p.chatId) === String(replyFwdChatId) &&
              Number(p.messageId) === Number(replyFwdMsgId)
          );
        })
      : null;

  let matchedVideo = findLinkedInBatch(recentVideos);
  let needsSelfHeal = false;

  if (!matchedVideo) {
    matchedVideo = findSelfHealInBatch(recentVideos);
    needsSelfHeal = Boolean(matchedVideo);
  }

  // Fallback សម្រាប់ Video ចាស់ៗ (លើស 50 Video ចុងក្រោយ) ពេលផ្ញើ EP បន្ថែមនៅថ្ងៃក្រោយ
  if (!matchedVideo && recentVideos.length >= 50) {
    const olderVideos = await prisma.videoThumbnail
      .findMany({
        orderBy: { createdAt: 'desc' },
        skip: 50,
        take: 500,
        include: {
          episodes: {
            orderBy: { episodeNumber: 'asc' },
          },
        },
      })
      .catch(() => []);
    matchedVideo = findLinkedInBatch(olderVideos);
    if (!matchedVideo) {
      matchedVideo = findSelfHealInBatch(olderVideos);
      needsSelfHeal = Boolean(matchedVideo);
    }
  }

  // Self-healing: បើ is_automatic_forward ត្រូវបានរំលង ប្រើ forward_from លើ reply_to_message ដើម្បីភ្ជាប់ស្វ័យប្រវត្តិ
  if (matchedVideo && needsSelfHeal && replyFwdChatId && replyFwdMsgId) {
    const healedPosts = (Array.isArray(matchedVideo.sentPosts) ? matchedVideo.sentPosts : []).map(
      (p) =>
        isStorageSentPost(p, storageChannelId) &&
        String(p.chatId) === String(replyFwdChatId) &&
        Number(p.messageId) === Number(replyFwdMsgId)
          ? {
              ...p,
              role: p.role || 'STORAGE',
              discussionChatId: chatId,
              discussionMessageId: threadMsgId,
            }
          : p
    );
    await prisma.videoThumbnail
      .update({
        where: { id: matchedVideo.id },
        data: { sentPosts: healedPosts },
      })
      .catch(() => {});
  }

  if (!matchedVideo) return null;

  const existingEps = Array.isArray(matchedVideo.episodes) ? matchedVideo.episodes : [];
  const duplicate = existingEps.find(
    (ep) =>
      String(ep.storageChannelId) === chatId &&
      Number(ep.storageMessageId) === Number(message.message_id)
  );
  if (duplicate) {
    return { videoId: matchedVideo.id, episode: duplicate, duplicate: true };
  }

  const usedNumbers = new Set(existingEps.map((ep) => Number(ep.episodeNumber)));
  const parsedFromCaption =
    parseEpisodeNumberFromCaption(message.caption) ||
    parseEpisodeNumberFromCaption(media.file_name);
  const nextSeq =
    existingEps.length > 0
      ? Math.max(...existingEps.map((ep) => Number(ep.episodeNumber) || 0)) + 1
      : 1;
  const episodeNumber =
    parsedFromCaption && !usedNumbers.has(parsedFromCaption) ? parsedFromCaption : nextSeq;

  const title =
    (message.caption ? String(message.caption).trim().slice(0, 120) : '') ||
    `ភាគ ${episodeNumber}`;

  const createdEpisode = await prisma.videoEpisode.create({
    data: {
      videoId: matchedVideo.id,
      episodeNumber,
      title,
      storageChannelId: chatId,
      storageMessageId: Number(message.message_id),
      telegramFileId: media.file_id,
    },
  });

  await prisma.storageMedia
    .upsert({
      where: {
        channelId_messageId: {
          channelId: chatId,
          messageId: Number(message.message_id),
        },
      },
      update: {
        fileId: media.file_id,
        fileUniqueId: media.file_unique_id || null,
        mediaType: message.video ? 'VIDEO' : 'DOCUMENT',
        fileName: media.file_name || null,
        caption: title,
        duration: Number.isFinite(media.duration) ? media.duration : null,
        isAssigned: true,
      },
      create: {
        channelId: chatId,
        messageId: Number(message.message_id),
        fileId: media.file_id,
        fileUniqueId: media.file_unique_id || null,
        mediaType: message.video ? 'VIDEO' : 'DOCUMENT',
        fileName: media.file_name || null,
        caption: title,
        duration: Number.isFinite(media.duration) ? media.duration : null,
        isAssigned: true,
      },
    })
    .catch(() => {});

  const vipCommentResult = await postPendingEpisodesToDiscussion(matchedVideo.id, telegram);
  const sentPosts = Array.isArray(matchedVideo.sentPosts) ? matchedVideo.sentPosts : [];
  if (sentPosts.length > 0) {
    scheduleVideoCaptionCountRefresh(matchedVideo.id, telegram);
  }
  return {
    videoId: matchedVideo.id,
    episode: createdEpisode,
    vipCommentResult,
  };
};

const captionRefreshTimers = new Map();

const scheduleVideoCaptionCountRefresh = (videoId, telegram, delayMs = 2000) => {
  const key = String(videoId);
  const existingTimer = captionRefreshTimers.get(key);
  if (existingTimer) clearTimeout(existingTimer);

  const timer = setTimeout(async () => {
    captionRefreshTimers.delete(key);
    try {
      const [video, epCount] = await Promise.all([
        typeof prisma.videoThumbnail?.findUnique === 'function'
          ? prisma.videoThumbnail.findUnique({ where: { id: Number(videoId) } })
          : null,
        typeof prisma.videoEpisode?.count === 'function'
          ? prisma.videoEpisode.count({ where: { videoId: Number(videoId) } })
          : null,
      ]);
      const sentPosts = Array.isArray(video?.sentPosts) ? video.sentPosts : [];
      if (video && sentPosts.length > 0 && Number.isFinite(Number(epCount))) {
        await updateTelegramVideoPosts(
          {
            sentPosts,
            videoTitle: video.videoTitle,
            videoThumbnail: video.videoThumbnail,
            description: video.description,
            status: video.status,
            episodeCount: Number(epCount),
          },
          telegram
        );
      }
    } catch {
      // ignore background caption refresh errors
    }
  }, delayMs);

  if (typeof timer.unref === 'function') timer.unref();
  captionRefreshTimers.set(key, timer);
};
