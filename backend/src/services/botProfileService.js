import { prisma } from '../database/prisma.js';
import { logger } from '../utils/logger.js';

const SHORT_DESC_MAX = 120;
const DESC_MAX = 512;
const SYNC_THROTTLE_MS = 5000;

let lastSyncAt = 0;

const clampText = (text, maxLen) => {
  const str = String(text || '').trim();
  if (str.length <= maxLen) return str;
  return `${str.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
};

export const getLibraryStats = async (db = prisma) => {
  try {
    const [videoCount, episodeCount] = await Promise.all([
      typeof db.videoThumbnail?.count === 'function' ? db.videoThumbnail.count() : 0,
      typeof db.videoEpisode?.count === 'function' ? db.videoEpisode.count() : 0,
    ]);
    return {
      videoCount: Number(videoCount) || 0,
      episodeCount: Number(episodeCount) || 0,
    };
  } catch (error) {
    logger.warn({ error: error.message }, 'Could not fetch library stats for bot description:');
    return { videoCount: 0, episodeCount: 0 };
  }
};

export const buildBotShortDescription = ({ videoCount = 0, episodeCount = 0 } = {}) => {
  const epPart = episodeCount > 0 ? ` (${episodeCount} ភាគ)` : '';
  const text = `🎬 NIKA VIP • មានរឿង ${videoCount} រឿង${epPart} • សាក Free ១ ថ្ងៃ • ទិញ VIP តាម KHQR ស្វ័យប្រវត្តិ!`;
  return clampText(text, SHORT_DESC_MAX);
};

export const buildBotDescription = ({ videoCount = 0, episodeCount = 0 } = {}) => {
  const epPart = episodeCount > 0 ? ` (${episodeCount} ភាគ)` : '';
  const text =
    `🎬 សូមស្វាគមន៍មកកាន់ NIKA VIP Private Channel!\n\n` +
    `📚 បណ្ណាល័យបច្ចុប្បន្ន៖ ${videoCount} រឿង${epPart} (ច្បាស់ HD)\n` +
    `🎁 មាន Free Trial សាកល្បង ១ ថ្ងៃ (២៤ ម៉ោង)\n` +
    `💳 ទិញ VIP តាម KHQR ស្វ័យប្រវត្តិ ទទួល Link ចូលភ្លាមៗ\n` +
    `🛡️ ធានាការពារចូល Channel ថ្មីបានរហូត (/mychannel)\n\n` +
    `👉 ចុច START ខាងក្រោមដើម្បីចាប់ផ្ដើម!`;
  return clampText(text, DESC_MAX);
};

export const buildShareMessage = ({ botUsername, videoCount = 0, episodeCount = 0 } = {}) => {
  const cleanUser = String(botUsername || 'nika_plus_bot').replace(/^@/, '').trim();
  const botUrl = `https://t.me/${cleanUser}`;
  const epPart = episodeCount > 0 ? ` (${episodeCount} ភាគ)` : '';
  return (
    `🎬 <b>NIKA VIP Private Channel</b>\n` +
    `📚 បណ្ណាល័យវីដេអូ៖ <b>${videoCount} រឿង${epPart}</b> (ច្បាស់ HD)\n` +
    `🎁 មានសាកល្បង Free ១ ថ្ងៃ & ទិញ VIP តាម KHQR ស្វ័យប្រវត្តិ ២៤ ម៉ោង!\n\n` +
    `👉 ចូលប្រើ Bot ឥឡូវនេះ៖ ${botUrl}`
  );
};

export const syncBotDescription = async (
  telegramBot,
  { db = prisma, force = false, nowMs = Date.now() } = {}
) => {
  if (!telegramBot?.telegram) return { skipped: true, reason: 'NO_BOT' };
  if (!force && nowMs - lastSyncAt < SYNC_THROTTLE_MS) {
    return { skipped: true, reason: 'THROTTLED' };
  }
  lastSyncAt = nowMs;

  const stats = await getLibraryStats(db);
  const shortDesc = buildBotShortDescription(stats);
  const fullDesc = buildBotDescription(stats);

  try {
    if (typeof telegramBot.telegram.setMyShortDescription === 'function') {
      await telegramBot.telegram.setMyShortDescription(shortDesc);
    }
    if (typeof telegramBot.telegram.setMyDescription === 'function') {
      await telegramBot.telegram.setMyDescription(fullDesc);
    }
    logger.info({ ...stats }, 'Synced Bot description & video count with Telegram');
    return { success: true, ...stats, shortDesc, fullDesc };
  } catch (error) {
    logger.warn({ error: error.message }, 'Could not sync Bot description with Telegram:');
    return { success: false, error: error.message };
  }
};
