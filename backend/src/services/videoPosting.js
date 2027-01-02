/**
 * Video posting, updating, deleting, coverage tracking, and missing-video reposting.
 *
 * បំបែកចេញពី `channelService.js` ដើម្បីឱ្យ module នីមួយៗមានទំហំតូច និងងាយថែទាំ។
 */
import { Markup } from 'telegraf';
import { bot } from '../config/bot.js';
import { prisma } from '../database/prisma.js';
import { withTelegramRetry } from '../utils/telegramRetry.js';
import { sendTelegramMediaBuffer } from '../utils/telegramPhoto.js';
import { logger } from '../utils/logger.js';
import {
  isContentProtectionEnabled,
  shouldProtectChannelContent,
} from '../utils/groupModeration.js';
import {
  getActiveBackupChannelId,
  getActiveChannelId,
  getActiveFreeChannelId,
  getActiveStorageChannelId,
} from './channelState.js';
import { getFreeChannelLinks } from './channelRecovery.js';
import { escapeHtml } from '../domain/channel/masking.js';
import {
  buildVideoCaption,
  computeVideoChannelCoverage,
  parseMediaInput,
} from '../domain/video/videoRules.js';

export { buildVideoCaption, computeVideoChannelCoverage, parseMediaInput };

let cachedBotUsername = process.env.BOT_USERNAME?.replace(/^@/, '').trim() || null;

const resolveFreeActionUrls = async (telegram = bot.telegram) => {
  if (!cachedBotUsername) {
    if (bot?.botInfo?.username) {
      cachedBotUsername = bot.botInfo.username;
    } else if (typeof telegram?.getMe === 'function') {
      const me = await telegram.getMe().catch(() => null);
      if (me?.username) cachedBotUsername = me.username;
    }
  }
  const username = cachedBotUsername || 'nika_plus_bot';
  const botUrl = `https://t.me/${username}?start=buy_vip`;
  const { serviceUrl } = await getFreeChannelLinks(telegram).catch(() => ({}));
  return { botUrl, serviceUrl: serviceUrl || null };
};

/**
 * បង្កើត Text Link HTML សម្រាប់ Caption ក្នុង Channel FREE (រក្សាប៊ូតុង Leave a comment ឱ្យបង្ហាញ)
 */
export const buildFreeChannelCaptionLinks = async (
  telegram = bot.telegram,
  { includeCommentHint = true } = {}
) => {
  try {
    const { botUrl, serviceUrl } = await resolveFreeActionUrls(telegram);
    const receiptPart = serviceUrl ? `  |  <a href="${escapeHtml(serviceUrl)}">🧾 មើលវិក្កយបត្រ</a>` : '';
    const actionLine = `\n\n👉 <a href="${escapeHtml(botUrl)}">🤖 បើក Bot / ទិញ VIP</a>${receiptPart}`;
    const commentHint = includeCommentHint
      ? `\n👇 <b>សូមចុចមើលរឿងពេញនៅក្នុង Comment ខាងក្រោម 👇</b>`
      : '';
    return `${actionLine}${commentHint}`;
  } catch {
    return '';
  }
};

/**
 * បង្កើត Inline Buttons (បើក Bot ទិញ VIP + មើលវិក្កយបត្រ) សម្រាប់ EP Comments ក្នុង Group FREE
 */
export const buildFreeChannelActionKeyboard = async (telegram = bot.telegram) => {
  try {
    const { botUrl, serviceUrl } = await resolveFreeActionUrls(telegram);
    const row = [Markup.button.url('🤖 បើក Bot / ទិញ VIP', botUrl)];
    if (serviceUrl) {
      row.push(Markup.button.url('🧾 មើលវិក្កយបត្រ', serviceUrl));
    }
    return Markup.inlineKeyboard([row]);
  } catch {
    return null;
  }
};

/**
 * Post Video Title, Thumbnail និង Description ទៅ Channel ឬ Chat (គាំទ្រ Document និង Photo)
 */
export const postVideoToFreeChannel = async (
  {
    videoTitle,
    videoThumbnail,
    description,
    status = 'ONGOING',
    episodeCount = 0,
    sendAs = 'DOCUMENT',
    replyMarkup = null,
    captionSuffix = '',
    protectContent = isContentProtectionEnabled(),
  },
  telegram = bot.telegram,
  channelId = getActiveFreeChannelId()
) => {
  if (!channelId) {
    logger.warn('FREE_CHANNEL_ID is not configured — skipping video post');
    return { success: false, error: 'Free Channel ID not configured' };
  }

  const caption = `${buildVideoCaption(videoTitle, description, status, { episodeCount })}${captionSuffix || ''}`;
  const { mediaInput, isDataUrl } = parseMediaInput(videoThumbnail);
  const normalizedSendAs = String(sendAs || 'DOCUMENT').toUpperCase() === 'PHOTO' ? 'PHOTO' : 'DOCUMENT';
  const extraMarkup = replyMarkup && typeof replyMarkup === 'object' ? replyMarkup : {};

  try {
    const useNativeUpload =
      Buffer.isBuffer(mediaInput?.source) &&
      Boolean(telegram?.token) &&
      telegram.token !== 'DUMMY_TOKEN';

    if (normalizedSendAs === 'DOCUMENT') {
      const sent = useNativeUpload
        ? await sendTelegramMediaBuffer({
            method: 'sendDocument',
            fieldName: 'document',
            mimeType: 'image/jpeg',
            botToken: telegram.token,
            chatId: channelId,
            buffer: mediaInput.source,
            filename: mediaInput.filename || 'thumbnail.jpg',
            caption,
            parseMode: 'HTML',
            protectContent,
            replyMarkup: extraMarkup.reply_markup,
          })
        : await telegram.sendDocument(channelId, mediaInput, {
            caption,
            parse_mode: 'HTML',
            protect_content: protectContent,
            ...extraMarkup,
          });
      return { success: true, method: 'document', messageId: sent?.message_id ?? null };
    }

    const sent = useNativeUpload
      ? await sendTelegramMediaBuffer({
          method: 'sendPhoto',
          fieldName: 'photo',
          mimeType: 'image/jpeg',
          botToken: telegram.token,
          chatId: channelId,
          buffer: mediaInput.source,
          filename: mediaInput.filename || 'thumbnail.jpg',
          caption,
          parseMode: 'HTML',
          protectContent,
          replyMarkup: extraMarkup.reply_markup,
        })
      : await telegram.sendPhoto(channelId, mediaInput, {
          caption,
          parse_mode: 'HTML',
          protect_content: protectContent,
          ...extraMarkup,
        });
    return { success: true, method: 'photo', messageId: sent?.message_id ?? null };
  } catch (mediaError) {
    logger.warn({ normalizedSendAs, channelId, mediaError_message: mediaError.message }, 'Failed to send {normalizedSendAs} to {channelId}, falling back to text:');
    try {
      const fallbackText = isDataUrl
        ? caption
        : `${caption}\n\n🖼️ <a href="${escapeHtml(videoThumbnail)}">មើលរូបភាព Thumbnail</a>`;
      const sent = await telegram.sendMessage(channelId, fallbackText, {
        parse_mode: 'HTML',
        protect_content: protectContent,
        ...extraMarkup,
      });
      return { success: true, method: 'message', messageId: sent?.message_id ?? null };
    } catch (msgError) {
      logger.warn({ channelId, msgError_message: msgError.message }, 'Failed to send fallback message to {channelId}:');
      return { success: false, error: msgError.message };
    }
  }
};

const persistSentPostsMergingLinks = async (thumbnailId, sendAs, sentPosts) => {
  if (!thumbnailId || !prisma.videoThumbnail?.update) return;
  try {
    let mergedPosts = sentPosts;
    if (prisma.videoThumbnail?.findUnique) {
      const existing = await prisma.videoThumbnail
        .findUnique({
          where: { id: Number(thumbnailId) },
          select: { sentPosts: true },
        })
        .catch(() => null);
      const existingPosts = Array.isArray(existing?.sentPosts) ? existing.sentPosts : [];
      if (existingPosts.length > 0) {
        mergedPosts = sentPosts.map((p) => {
          const prev = existingPosts.find(
            (e) =>
              String(e.chatId) === String(p.chatId) &&
              Number(e.messageId) === Number(p.messageId)
          );
          if (prev?.discussionChatId && prev?.discussionMessageId) {
            return {
              ...p,
              discussionChatId: prev.discussionChatId,
              discussionMessageId: prev.discussionMessageId,
            };
          }
          return p;
        });
      }
    }

    await prisma.videoThumbnail.update({
      where: { id: Number(thumbnailId) },
      data: { sendAs, sentPosts: mergedPosts },
    });
  } catch {
    // ignore
  }
};

/**
 * បង្ហោះ Video Thumbnail & Caption ទៅកាន់គោលដៅដែលបានជ្រើស (Bot, Free, VIP, Backup)
 * ដោយមិនបង្ហោះទៅកាន់ Service Channel ឡើយ។
 */
export const postVideoToTargets = async (
  {
    thumbnailId = null,
    videoTitle,
    videoThumbnail,
    description,
    status = 'ONGOING',
    episodeCount = 0,
    sendAs = 'DOCUMENT',
    targets = { bot: false, free: true, vip: true, backup: true },
  },
  telegram = bot.telegram
) => {
  const selectedRoles = [];
  if (targets?.free) selectedRoles.push('FREE');
  if (targets?.vip) selectedRoles.push('VIP');
  if (targets?.backup) selectedRoles.push('BACKUP');
  if (targets?.storage) selectedRoles.push('STORAGE');

  const postedChannels = [];
  const failedChannels = [];
  const sentPosts = [];

  if (selectedRoles.length > 0) {
    let channelRows;
    try {
      channelRows = await prisma.channel.findMany({
        where: {
          status: 'LIVE',
          isActive: true,
          role: { in: selectedRoles },
        },
      });
    } catch {
      channelRows = [];
    }

    // Fallback to active in-memory channel IDs if DB has no matching rows
    const targetList = [];
    const seenIds = new Set();

    for (const ch of channelRows) {
      if (ch.role === 'SERVICE') continue;
      if (!seenIds.has(ch.channelId)) {
        seenIds.add(ch.channelId);
        targetList.push({ name: ch.name, role: ch.role, channelId: ch.channelId });
      }
    }

    const fallbackTargets = [
      { flag: targets?.free, role: 'FREE', name: 'NIKA Free', id: getActiveFreeChannelId() },
      { flag: targets?.vip, role: 'VIP', name: 'NIKA VIP', id: getActiveChannelId() },
      { flag: targets?.backup, role: 'BACKUP', name: 'NIKA Backup', id: getActiveBackupChannelId() },
      { flag: targets?.storage, role: 'STORAGE', name: 'NIKA Storage', id: getActiveStorageChannelId() },
    ];
    for (const fb of fallbackTargets) {
      if (fb.flag && !channelRows.some((c) => c.role === fb.role) && fb.id && !seenIds.has(fb.id)) {
        seenIds.add(fb.id);
        targetList.push({ name: fb.name, role: fb.role, channelId: fb.id });
      }
    }

    const sharedCaptionSuffix = await buildFreeChannelCaptionLinks(telegram);

    for (const target of targetList) {
      const res = await postVideoToFreeChannel(
        {
          videoTitle,
          videoThumbnail,
          description,
          status,
          episodeCount,
          sendAs,
          captionSuffix: sharedCaptionSuffix,
          protectContent: shouldProtectChannelContent(target.role),
        },
        telegram,
        target.channelId
      );
      if (res.success) {
        postedChannels.push(target.role);
        if (res.messageId) {
          sentPosts.push({
            chatId: String(target.channelId),
            messageId: res.messageId,
            method: res.method,
            targetType: 'channel',
            role: target.role,
          });
          // រក្សាទុក sentPosts ភ្លាមៗបន្ទាប់ពី Channel នីមួយៗ (រក្សាទុក discussionChatId ដែលបានភ្ជាប់រួច)
          await persistSentPostsMergingLinks(thumbnailId, sendAs, sentPosts);
        }
      } else {
        failedChannels.push(target.role);
      }
    }
  }

  let botSentCount = 0;
  let botFailedCount = 0;

  if (targets?.bot) {
    let botUsers;
    try {
      botUsers = await prisma.user.findMany({ where: { isBanned: false } });
    } catch {
      botUsers = [];
    }

    const botCaptionSuffix = await buildFreeChannelCaptionLinks(telegram, { includeCommentHint: false });

    for (const user of botUsers) {
      if (!user.telegramId) continue;
      const res = await withTelegramRetry(() =>
        postVideoToFreeChannel(
          { videoTitle, videoThumbnail, description, status, episodeCount, sendAs, captionSuffix: botCaptionSuffix },
          telegram,
          user.telegramId
        )
      ).catch((err) => ({ success: false, error: err?.message }));
      if (res.success) {
        botSentCount += 1;
        if (res.messageId) {
          sentPosts.push({
            chatId: String(user.telegramId),
            messageId: res.messageId,
            method: res.method,
            targetType: 'bot',
          });
        }
      } else {
        botFailedCount += 1;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  if (sentPosts.length > 0) {
    await persistSentPostsMergingLinks(thumbnailId, sendAs, sentPosts);
  }

  return {
    postedChannels,
    failedChannels,
    botSentCount,
    botFailedCount,
    sentPosts,
  };
};

/**
 * កែប្រែ Post លើ Telegram ទាំងអស់នៅពេល Admin Edit Video
 */
export const updateTelegramVideoPosts = async (
  { sentPosts = [], videoTitle, videoThumbnail, description, status = 'ONGOING', episodeCount = null, mediaChanged = false, delayMs },
  telegram = bot.telegram
) => {
  if (!Array.isArray(sentPosts) || sentPosts.length === 0) {
    return { updatedCount: 0, failedCount: 0 };
  }

  const paceMs = delayMs ?? (sentPosts.length > 20 ? 35 : 0);
  const captionSuffix = await buildFreeChannelCaptionLinks(telegram);
  const caption = `${buildVideoCaption(videoTitle, description, status, { episodeCount })}${captionSuffix}`;
  const { mediaInput, isDataUrl } = parseMediaInput(videoThumbnail);
  let updatedCount = 0;
  let failedCount = 0;

  for (const post of sentPosts) {
    if (!post?.chatId || !post?.messageId) continue;
    try {
      await withTelegramRetry(async () => {
        if (post.method === 'message') {
          const text = isDataUrl
            ? caption
            : `${caption}\n\n🖼️ <a href="${escapeHtml(videoThumbnail)}">មើលរូបភាព Thumbnail</a>`;
          await telegram.editMessageText(post.chatId, post.messageId, undefined, text, {
            parse_mode: 'HTML',
          });
        } else if (mediaChanged) {
          const mediaType = post.method === 'photo' ? 'photo' : 'document';
          await telegram.editMessageMedia(post.chatId, post.messageId, undefined, {
            type: mediaType,
            media: mediaInput,
            caption,
            parse_mode: 'HTML',
          });
        } else {
          await telegram.editMessageCaption(post.chatId, post.messageId, undefined, caption, {
            parse_mode: 'HTML',
          });
        }
      });
      updatedCount += 1;
    } catch (err) {
      if (String(err?.message || '').toLowerCase().includes('message is not modified')) {
        updatedCount += 1;
      } else {
        logger.warn({ post_chatId: post.chatId, post_messageId: post.messageId, error: err.message }, 'Failed to edit post ({post_chatId}/{post_messageId}):');
        failedCount += 1;
      }
    }
    if (paceMs > 0) {
      await new Promise((r) => setTimeout(r, paceMs));
    }
  }

  return { updatedCount, failedCount };
};

/**
 * លុប Post លើ Telegram ទាំងអស់នៅពេល Admin Delete Video
 */
export const deleteTelegramVideoPosts = async (
  sentPosts = [],
  telegram = bot.telegram,
  { delayMs } = {}
) => {
  if (!Array.isArray(sentPosts) || sentPosts.length === 0) {
    return { deletedCount: 0, failedCount: 0 };
  }

  const paceMs = delayMs ?? (sentPosts.length > 20 ? 35 : 0);
  let deletedCount = 0;
  let failedCount = 0;

  for (const post of sentPosts) {
    if (!post?.chatId || !post?.messageId) continue;
    try {
      await withTelegramRetry(() => telegram.deleteMessage(post.chatId, post.messageId));
      deletedCount += 1;
    } catch (err) {
      logger.warn({ post_chatId: post.chatId, post_messageId: post.messageId, error: err.message }, 'Failed to delete post ({post_chatId}/{post_messageId}):');
      failedCount += 1;
    }
    if (paceMs > 0) {
      await new Promise((r) => setTimeout(r, paceMs));
    }
  }

  return { deletedCount, failedCount };
};

/**
 * ប្រមូលបញ្ជី { chatId, messageId } ពី postedComments របស់ Episodes
 */
export const collectEpisodeCommentPosts = (episodes = []) => {
  if (!Array.isArray(episodes) || episodes.length === 0) return [];
  const list = [];
  const seen = new Set();

  for (const ep of episodes) {
    const comments = Array.isArray(ep?.postedComments) ? ep.postedComments : [];
    for (const c of comments) {
      if (!c?.discussionChatId || !c?.commentMessageId) continue;
      const key = `${c.discussionChatId}:${c.commentMessageId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({
        chatId: String(c.discussionChatId),
        messageId: Number(c.commentMessageId),
      });
    }
  }

  return list;
};

/**
 * លុប EP Comments លើ Telegram Discussion Groups នៅពេលលុប EP ឬ Video
 */
export const deleteTelegramEpisodeComments = async (
  episodes = [],
  telegram = bot.telegram,
  options = {}
) => {
  const posts = collectEpisodeCommentPosts(episodes);
  return deleteTelegramVideoPosts(posts, telegram, options);
};

export const VIDEO_TARGET_ROLES = ['VIP', 'FREE', 'BACKUP', 'STORAGE'];

/**
 * ទាញបញ្ជី Active LIVE Channels ដែលត្រូវបង្ហោះវីដេអូ (VIP, FREE, BACKUP, STORAGE)
 */
export const getActiveVideoTargetChannels = async () => {
  let rows;
  try {
    rows = await prisma.channel.findMany({
      where: { status: 'LIVE', isActive: true, role: { in: VIDEO_TARGET_ROLES } },
      orderBy: { id: 'asc' },
    });
  } catch {
    rows = [];
  }

  const list = [];
  const seen = new Set();
  for (const ch of rows) {
    if (!seen.has(ch.channelId)) {
      seen.add(ch.channelId);
      list.push({ id: ch.id, name: ch.name, role: ch.role, channelId: ch.channelId });
    }
  }

  if (!rows.some((r) => r.role === 'VIP') && getActiveChannelId() && !seen.has(getActiveChannelId())) {
    seen.add(getActiveChannelId());
    list.push({ name: 'NIKA VIP', role: 'VIP', channelId: getActiveChannelId() });
  }
  if (!rows.some((r) => r.role === 'FREE') && getActiveFreeChannelId() && !seen.has(getActiveFreeChannelId())) {
    seen.add(getActiveFreeChannelId());
    list.push({ name: 'NIKA Free', role: 'FREE', channelId: getActiveFreeChannelId() });
  }
  if (!rows.some((r) => r.role === 'STORAGE') && getActiveStorageChannelId() && !seen.has(getActiveStorageChannelId())) {
    seen.add(getActiveStorageChannelId());
    list.push({ name: 'NIKA Storage', role: 'STORAGE', channelId: getActiveStorageChannelId() });
  }

  return list;
};

const singleFlightLocks = new Map();
const channelSyncProgress = new Map();

export const getChannelSyncProgress = () => Array.from(channelSyncProgress.values());

const runSingleFlight = async (key, task) => {
  if (singleFlightLocks.has(key)) {
    return singleFlightLocks.get(key);
  }
  const promise = Promise.resolve().then(task);
  singleFlightLocks.set(key, promise);
  try {
    return await promise;
  } finally {
    if (singleFlightLocks.get(key) === promise) {
      singleFlightLocks.delete(key);
    }
  }
};

/**
 * បង្ហោះវីដេអូចាស់ៗដែលខ្វះទៅកាន់ Channel ថ្មី/ជាក់លាក់ ជាជំហានៗ (Step-by-Step, Resumable)
 * រក្សាទុក sentPosts ភ្លាមៗបន្ទាប់ពីវីដេអូនីមួយៗ និងបញ្ជូន EP Comments តាមលំដាប់ (សម្រាប់ 100+ Videos)
 */
export const repostMissingVideosToChannel = async (
  { channelId, role, delayMs = 350, syncEpisodes = true },
  telegram = bot.telegram
) => {
  const cleanChannelId = String(channelId || '').trim();
  const cleanRole = String(role || 'BACKUP').trim().toUpperCase();
  if (!cleanChannelId || cleanRole === 'SERVICE') {
    return { totalMissing: 0, postedCount: 0, failedCount: 0, postedEpisodes: 0 };
  }

  return runSingleFlight(`channel:${cleanChannelId}`, async () => {
    const allVideos = await prisma.videoThumbnail.findMany({
      orderBy: { createdAt: 'asc' },
      include: { episodes: { select: { id: true } } },
    });

    const missingVideos = allVideos.filter((v) => {
      const posts = Array.isArray(v.sentPosts) ? v.sentPosts : [];
      return !posts.some((p) => String(p?.chatId) === cleanChannelId && p?.messageId);
    });

    let postedCount = 0;
    let failedCount = 0;
    let processedVideos = 0;
    let postedEpisodes = 0;
    const sharedCaptionSuffix = await buildFreeChannelCaptionLinks(telegram);

    const progressRecord = {
      channelId: cleanChannelId,
      role: cleanRole,
      status: missingVideos.length === 0 ? 'COMPLETED' : 'RUNNING',
      totalVideos: missingVideos.length,
      processedVideos: 0,
      postedCount: 0,
      failedCount: 0,
      postedEpisodes: 0,
      updatedAt: new Date().toISOString(),
    };
    channelSyncProgress.set(cleanChannelId, progressRecord);

    for (const video of missingVideos) {
      try {
        const res = await withTelegramRetry(() =>
          postVideoToFreeChannel(
            {
              videoTitle: video.videoTitle,
              videoThumbnail: video.videoThumbnail,
              description: video.description,
              status: video.status || 'ONGOING',
              sendAs: video.sendAs || 'DOCUMENT',
              captionSuffix: sharedCaptionSuffix,
              protectContent: shouldProtectChannelContent(cleanRole),
            },
            telegram,
            cleanChannelId
          )
        );

        if (res.success && res.messageId) {
          const existingPosts = Array.isArray(video.sentPosts) ? video.sentPosts : [];
          const updatedPosts = [
            ...existingPosts,
            {
              chatId: cleanChannelId,
              messageId: res.messageId,
              method: res.method,
              targetType: 'channel',
              role: cleanRole,
            },
          ];

          await persistSentPostsMergingLinks(
            video.id,
            video.sendAs || 'DOCUMENT',
            updatedPosts
          );
          postedCount += 1;

          // បើ Video មាន EP ហើយ Channel នេះអាចមាន Discussion → រង់ចាំ auto-forward បន្តិច រួចបញ្ជូន EP Comments តាមលំដាប់
          if (syncEpisodes && Array.isArray(video.episodes) && video.episodes.length > 0) {
            if (delayMs > 0) {
              await new Promise((r) => setTimeout(r, Math.max(delayMs, 1200)));
            }
            const { postPendingEpisodesToDiscussion } = await import('./episodeService.js');
            const epRes = await postPendingEpisodesToDiscussion(video.id, telegram, {
              delayMs,
            }).catch(() => ({ postedCount: 0 }));
            postedEpisodes += epRes?.postedCount || 0;
          }
        } else {
          failedCount += 1;
        }
      } catch (err) {
        failedCount += 1;
        logger.warn({ video_id: video.id, cleanChannelId, error: err.message }, 'Repost video #{video_id} to {cleanChannelId} failed:');
      }

      processedVideos += 1;
      channelSyncProgress.set(cleanChannelId, {
        ...progressRecord,
        processedVideos,
        postedCount,
        failedCount,
        postedEpisodes,
        status: processedVideos >= missingVideos.length ? 'COMPLETED' : 'RUNNING',
        updatedAt: new Date().toISOString(),
      });

      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    channelSyncProgress.set(cleanChannelId, {
      ...progressRecord,
      processedVideos,
      postedCount,
      failedCount,
      postedEpisodes,
      status: 'COMPLETED',
      updatedAt: new Date().toISOString(),
    });

    logger.info({ role: cleanRole, channelId: cleanChannelId, postedCount, missingCount: missingVideos.length, postedEpisodes, failedCount }, 'Channel video sync completed');
    return { totalMissing: missingVideos.length, postedCount, failedCount, postedEpisodes };
  });
};

const isDeletedMessageError = (err) =>
  /message to react not found|MESSAGE_ID_INVALID|message not found/i.test(String(err?.message || ''));

/**
 * ពិនិត្យសារ Channel ក្នុង Telegram ហើយដកសារដែលត្រូវបានលុបចេញពី sentPosts (និងសម្អាត postedComments)
 */
export const verifyAndCleanSentPosts = async (videoId, telegram = bot.telegram) => {
  const video = await prisma.videoThumbnail.findUnique({
    where: { id: Number(videoId) },
    include: { episodes: true },
  });
  if (!video || typeof telegram?.callApi !== 'function') {
    return { removedCount: 0, sentPosts: video?.sentPosts || [] };
  }

  const posts = Array.isArray(video.sentPosts) ? video.sentPosts : [];
  const keptPosts = [];
  const removedChatIds = new Set();
  const removedRoles = new Set();

  for (const post of posts) {
    if (post?.targetType !== 'channel' || !post?.chatId || !post?.messageId) {
      keptPosts.push(post);
      continue;
    }

    let exists = true;
    try {
      await telegram.callApi('setMessageReaction', {
        chat_id: post.chatId,
        message_id: Number(post.messageId),
        reaction: [],
      });
    } catch (err) {
      if (isDeletedMessageError(err)) {
        exists = false;
      }
    }

    if (exists) {
      keptPosts.push(post);
    } else {
      removedChatIds.add(String(post.chatId));
      if (post.role) removedRoles.add(String(post.role).toUpperCase());
    }
  }

  if (removedChatIds.size === 0) {
    return { removedCount: 0, sentPosts: posts };
  }

  await prisma.videoThumbnail.update({
    where: { id: video.id },
    data: { sentPosts: keptPosts },
  });

  if (Array.isArray(video.episodes) && prisma.videoEpisode?.update) {
    const clearStorage = removedRoles.has('STORAGE');
    const clearBackup = removedRoles.has('BACKUP');
    for (const ep of video.episodes) {
      const comments = Array.isArray(ep.postedComments) ? ep.postedComments : [];
      const nextComments = comments.filter((c) => !removedChatIds.has(String(c.channelId)));
      if (nextComments.length !== comments.length || clearStorage || clearBackup) {
        const updateData = { postedComments: nextComments };
        if (clearStorage) {
          updateData.storageChannelId = null;
          updateData.storageMessageId = null;
        }
        if (clearBackup) {
          updateData.backupChannelId = null;
          updateData.backupMessageId = null;
        }
        await prisma.videoEpisode
          .update({
            where: { id: ep.id },
            data: updateData,
          })
          .catch(() => {});
      }
    }
  }

  return { removedCount: removedChatIds.size, sentPosts: keptPosts };
};

/**
 * បង្ហោះ Video ១ ទៅកាន់ Active LIVE Channels ដែលមិនទាន់បានបង្ហោះ
 */
export const repostVideoToMissingChannels = async (
  videoId,
  telegram = bot.telegram,
  { delayMs = 200, verify = true } = {}
) => {
  return runSingleFlight(`video:${Number(videoId)}`, async () => {
    let removedCount = 0;
    if (verify && typeof telegram?.callApi === 'function') {
      const verifyRes = await verifyAndCleanSentPosts(videoId, telegram).catch(() => ({
        removedCount: 0,
      }));
      removedCount = verifyRes.removedCount || 0;
    }

    const video = await prisma.videoThumbnail.findUnique({ where: { id: Number(videoId) } });
    if (!video) {
      const err = new Error('រកមិនឃើញ Video នេះទេ');
      err.statusCode = 404;
      throw err;
    }

    const activeChannels = await getActiveVideoTargetChannels();
    const coverage = computeVideoChannelCoverage(video.sentPosts, activeChannels);
    if (coverage.missing.length === 0) {
      return { postedCount: 0, failedCount: 0, missingRemaining: 0, removedCount };
    }

    let updatedPosts = Array.isArray(video.sentPosts) ? [...video.sentPosts] : [];
    let postedCount = 0;
    let failedCount = 0;
    const sharedCaptionSuffix = await buildFreeChannelCaptionLinks(telegram);

    for (const ch of coverage.missing) {
      try {
        const res = await withTelegramRetry(() =>
          postVideoToFreeChannel(
            {
              videoTitle: video.videoTitle,
              videoThumbnail: video.videoThumbnail,
              description: video.description,
              status: video.status || 'ONGOING',
              sendAs: video.sendAs || 'DOCUMENT',
              captionSuffix: sharedCaptionSuffix,
              protectContent: shouldProtectChannelContent(ch.role),
            },
            telegram,
            ch.channelId
          )
        );

        if (res.success && res.messageId) {
          updatedPosts.push({
            chatId: ch.channelId,
            messageId: res.messageId,
            method: res.method,
            targetType: 'channel',
            role: ch.role,
          });
          await persistSentPostsMergingLinks(
            video.id,
            video.sendAs || 'DOCUMENT',
            updatedPosts
          );
          postedCount += 1;
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }

      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }

    return {
      postedCount,
      failedCount,
      missingRemaining: Math.max(0, coverage.missing.length - postedCount),
      removedCount,
    };
  });
};
