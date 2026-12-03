/**
 * Channel runtime state — **module តែមួយ** សម្រាប់រក្សា Channel ID ដែលកំពុងសកម្ម និង cache តូចៗ។
 *
 * ហេតុអ្វីបំបែក៖
 * - ពីមុន `channelService.js` រក្សា `let activeChannelId…` ៥ តួ និង ៣ cache ក្នុង module។
 *   វាធ្វើឱ្យការបំបែកឯកសារទៅ module តូចៗមិនអាចធ្វើបាន (state រួមមិនអាចចម្លង)។
 * - ឥឡូវ state ទាំងអស់នៅទីនេះ → module ដទៃអាន/សរសេរបានដោយផ្ទាល់ ហើយ
 *   `channelService.js` នៅតែ re-export API ចាស់ (មិនបំបែក importer ណាមួយ)។
 *
 * ⚠️ State នេះជា process-level (ដូចមុន) — បើអនាគតរត់ backend ច្រើន instance
 * ត្រូវផ្លាស់ទៅ Redis/DB មិនមែន here។
 */
import { logger } from '../utils/logger.js';

/** Channel ID ចាប់ផ្ដើមពី Environment (អាចប្តូរពេលរត់តាម DB) */
export const SERVICE_CHANNEL_ID = process.env.SERVICE_CHANNEL_ID?.trim() || null;
export const FREE_CHANNEL_ID = process.env.FREE_CHANNEL_ID?.trim() || null;
export const STORAGE_CHANNEL_ID = process.env.STORAGE_CHANNEL_ID?.trim() || null;
const BACKUP_CHANNEL_ID = process.env.BACKUP_CHANNEL_ID?.trim() || null;

const state = {
  vip: process.env.CHANNEL_ID?.trim() || null,
  service: SERVICE_CHANNEL_ID,
  free: FREE_CHANNEL_ID,
  storage: STORAGE_CHANNEL_ID,
  backup: BACKUP_CHANNEL_ID,
};

const publicInviteLinkCache = new Map();
const channelDiscussionCache = new Map();

// F15 — Negative cache: ចងចាំ Channel ដែល getChat បរាជ័យ ៥ នាទី
// (Channel ត្រូវ Ban ឬ Bot ត្រូវគេដកចេញ) ដើម្បីកុំឱ្យ dashboard poll វាយ Telegram ច្រើនដង
const CHAT_LOOKUP_FAILURE_TTL_MS = 5 * 60 * 1000;
const chatLookupFailureCache = new Map();

/* ------------------------------- VIP ------------------------------- */

export const getActiveChannelId = () => state.vip;

export const setActiveChannelId = (newChannelId) => {
  state.vip = newChannelId ?? null;
  logger.info({ channelId: newChannelId }, '📢 Channel ID ត្រូវបានផ្លាស់ប្ដូរ');
};

/* ---------------------------- Other roles --------------------------- */

export const getActiveServiceChannelId = () => state.service;
export const setActiveServiceChannelId = (id) => {
  state.service = id ? String(id).trim() : null;
};

export const getActiveFreeChannelId = () => state.free;
export const setActiveFreeChannelId = (id) => {
  state.free = id ? String(id).trim() : null;
};

export const getActiveStorageChannelId = () => state.storage;
export const setActiveStorageChannelId = (id) => {
  state.storage = id ? String(id).trim() : null;
};

export const getActiveBackupChannelId = () => state.backup;
export const setActiveBackupChannelId = (id) => {
  state.backup = id ? String(id).trim() : null;
};

/**
 * កំណត់ Channel ID តាម role តែមួយកន្លែង (ប្រើពេល load ពី DB ឬ recover)
 * @param {'VIP'|'SERVICE'|'FREE'|'STORAGE'|'BACKUP'} role
 * @param {string|null} channelId
 */
export const setActiveChannelByRole = (role, channelId) => {
  switch (String(role || '').toUpperCase()) {
    case 'VIP':
      state.vip = channelId ? String(channelId).trim() : null;
      break;
    case 'SERVICE':
      setActiveServiceChannelId(channelId);
      break;
    case 'FREE':
      setActiveFreeChannelId(channelId);
      break;
    case 'STORAGE':
      setActiveStorageChannelId(channelId);
      break;
    case 'BACKUP':
      setActiveBackupChannelId(channelId);
      break;
    default:
      break;
  }
};

/* --------------------------- Chat lookup ---------------------------- */

export const isChatLookupFailing = (channelId, nowMs = Date.now()) => {
  const entry = chatLookupFailureCache.get(String(channelId));
  if (!entry) return false;
  if (entry.expiresAt <= nowMs) {
    chatLookupFailureCache.delete(String(channelId));
    return false;
  }
  return true;
};

export const markChatLookupFailure = (channelId, nowMs = Date.now()) => {
  chatLookupFailureCache.set(String(channelId), {
    expiresAt: nowMs + CHAT_LOOKUP_FAILURE_TTL_MS,
  });
};

export const clearChatLookupFailure = (channelId) => {
  chatLookupFailureCache.delete(String(channelId));
};

/* ------------------------------ Caches ------------------------------ */

export const clearChannelCaches = () => {
  chatLookupFailureCache.clear();
  channelDiscussionCache.clear();
  publicInviteLinkCache.clear();
};

export const getChannelDiscussionId = (channelId) =>
  channelDiscussionCache.get(String(channelId)) || null;

export const setChannelDiscussionId = (channelId, linkedChatId) => {
  if (linkedChatId) {
    channelDiscussionCache.set(String(channelId), String(linkedChatId));
    clearChatLookupFailure(channelId);
  } else {
    channelDiscussionCache.delete(String(channelId));
  }
};

/** Cache invite link សាធារណៈ (ប្រើដើម្បីកុំហៅ createChatInviteLink ម្តងហើយម្តងទៀត) */
export const getPublicInviteLinkCache = () => publicInviteLinkCache;
