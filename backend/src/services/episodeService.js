import fsp from 'node:fs/promises';
import { prisma } from '../database/prisma.js';
import { bot } from '../config/bot.js';
import { withTelegramRetry } from '../utils/telegramRetry.js';
import { getActiveChannelId, getActiveStorageChannelId } from './channelService.js';

const isVipSentPost = (post, vipChannelId) =>
  Boolean(
    post &&
      (post.role === 'VIP' ||
        post.targetType === 'VIP' ||
        (vipChannelId && String(post.chatId) === String(vipChannelId)))
  );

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

/**
 * បង្ហោះ Episodes ដែលមិនទាន់បាន Comment ចូល Discussion Thread របស់ VIP Channel
 */
export const postPendingEpisodesToDiscussion = async (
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
  const vipThread = sentPosts.find(
    (p) => isVipSentPost(p, vipChannelId) && p?.discussionChatId && p?.discussionMessageId
  );

  if (!vipThread) {
    return {
      postedCount: 0,
      skippedCount: video.episodes.length,
      failedCount: 0,
      reason: 'No VIP discussion thread linked yet',
    };
  }

  let postedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const ep of video.episodes) {
    const existingComments = Array.isArray(ep.postedComments) ? ep.postedComments : [];
    const alreadyPosted = existingComments.some(
      (c) =>
        String(c.discussionChatId) === String(vipThread.discussionChatId) &&
        Number(c.discussionMessageId) === Number(vipThread.discussionMessageId)
    );

    if (alreadyPosted) {
      skippedCount += 1;
      continue;
    }

    const caption = `🎬 <b>${escapeHtml(video.videoTitle)}</b> — ${escapeHtml(ep.title || `ភាគ ${ep.episodeNumber}`)}`;

    try {
      const copied = await withTelegramRetry(() =>
        telegram.copyMessage(
          vipThread.discussionChatId,
          ep.storageChannelId,
          ep.storageMessageId,
          {
            reply_to_message_id: Number(vipThread.discussionMessageId),
            caption,
            parse_mode: 'HTML',
          }
        )
      );

      const updatedComments = [
        ...existingComments,
        {
          channelId: String(vipThread.chatId),
          discussionChatId: String(vipThread.discussionChatId),
          discussionMessageId: Number(vipThread.discussionMessageId),
          commentMessageId: copied?.message_id ?? null,
        },
      ];

      await prisma.videoEpisode.update({
        where: { id: ep.id },
        data: { postedComments: updatedComments },
      });

      postedCount += 1;
      if (delayMs > 0) await sleep(delayMs);
    } catch (error) {
      failedCount += 1;
      console.warn(
        `⚠️ មិនអាចបង្ហោះ EP ${ep.episodeNumber} ទៅ Comment (${vipThread.discussionChatId}):`,
        error.message
      );
    }
  }

  return { postedCount, skippedCount, failedCount };
};

/**
 * ភ្ជាប់ Auto-forwarded message ក្នុង Discussion Group ទៅ VideoThumbnail (VIP Channel)
 * រួចបាញ់ EP ទាំងអស់ចូល Comment ដោយស្វ័យប្រវត្តិ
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
  const matchedVideo = recentVideos.find((v) => {
    const posts = Array.isArray(v.sentPosts) ? v.sentPosts : [];
    return posts.some(
      (p) =>
        isVipSentPost(p, vipChannelId) &&
        String(p.chatId) === String(mainChannelId) &&
        Number(p.messageId) === Number(channelMessageId)
    );
  });

  if (!matchedVideo) return null;

  const updatedPosts = (Array.isArray(matchedVideo.sentPosts) ? matchedVideo.sentPosts : []).map(
    (p) =>
      isVipSentPost(p, vipChannelId) &&
      String(p.chatId) === String(mainChannelId) &&
      Number(p.messageId) === Number(channelMessageId)
        ? {
            ...p,
            discussionChatId: String(discussionChatId),
            discussionMessageId: Number(discussionMessageId),
          }
        : p
  );

  await prisma.videoThumbnail.update({
    where: { id: matchedVideo.id },
    data: { sentPosts: updatedPosts },
  });

  const postResult = await postPendingEpisodesToDiscussion(matchedVideo.id, telegram);
  return { videoId: matchedVideo.id, ...postResult };
};

/**
 * បង្ហោះ File វីដេអូ EP ពី Admin Dashboard ទៅ Telegram Storage Channel (≤ 50MB)
 * រួចកត់ត្រាចូល storage_media និងលុប temp file វិញជានិច្ច
 */
export const uploadEpisodeFileToStorageChannel = async (
  { filePath, originalName = 'episode.mp4', title = '', episodeNumber = 1 },
  telegram = bot.telegram
) => {
  if (!filePath) {
    throw new Error('រកមិនឃើញ File វីដេអូសម្រាប់ upload ទេ');
  }

  const storageChannelId = await resolveStorageChannelId();
  if (!storageChannelId) {
    await fsp.unlink(filePath).catch(() => {});
    const err = new Error('មិនទាន់បានកំណត់ STORAGE_CHANNEL_ID ទេ — សូមកំណត់ក្នុង .env ឬ Channels');
    err.statusCode = 400;
    throw err;
  }

  const cleanTitle = String(title || '').trim() || `ភាគ ${episodeNumber}`;
  const caption = `🎞️ <b>${escapeHtml(cleanTitle)}</b>`;

  try {
    const fileBuffer = await fsp.readFile(filePath);
    let sent = null;
    let mediaType = 'VIDEO';

    try {
      sent = await withTelegramRetry(() =>
        telegram.sendVideo(
          storageChannelId,
          { source: fileBuffer, filename: originalName },
          { caption, parse_mode: 'HTML', supports_streaming: true }
        )
      );
    } catch (videoErr) {
      console.warn('⚠️ sendVideo បរាជ័យ សាកល្បង sendDocument:', videoErr.message);
      mediaType = 'DOCUMENT';
      sent = await withTelegramRetry(() =>
        telegram.sendDocument(
          storageChannelId,
          { source: fileBuffer, filename: originalName },
          { caption, parse_mode: 'HTML' }
        )
      );
    }

    const media = sent?.video || sent?.document || {};
    const messageId = Number(sent?.message_id);
    if (!Number.isInteger(messageId) || messageId <= 0) {
      throw new Error('Telegram មិនបានត្រឡប់ message_id មកវិញទេ');
    }

    if (prisma.storageMedia?.upsert) {
      await prisma.storageMedia
        .upsert({
          where: {
            channelId_messageId: {
              channelId: String(storageChannelId),
              messageId,
            },
          },
          update: {
            fileId: media.file_id || null,
            fileUniqueId: media.file_unique_id || null,
            mediaType,
            fileName: media.file_name || originalName,
            caption: cleanTitle,
            duration: Number.isFinite(media.duration) ? media.duration : null,
            isAssigned: true,
          },
          create: {
            channelId: String(storageChannelId),
            messageId,
            fileId: media.file_id || null,
            fileUniqueId: media.file_unique_id || null,
            mediaType,
            fileName: media.file_name || originalName,
            caption: cleanTitle,
            duration: Number.isFinite(media.duration) ? media.duration : null,
            isAssigned: true,
          },
        })
        .catch(() => {});
    }

    return {
      storageChannelId: String(storageChannelId),
      storageMessageId: messageId,
      telegramFileId: media.file_id || null,
      fileName: media.file_name || originalName,
      mediaType,
    };
  } finally {
    await fsp.unlink(filePath).catch(() => {});
  }
};
