const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Determine whether a user was active within the last 24 hours.
 */
export function getUserActivityStatus(lastActive, nowMs = Date.now()) {
  const timestamp = lastActive ? new Date(lastActive).getTime() : NaN;
  const isActive = Number.isFinite(timestamp) && nowMs - timestamp <= ONE_DAY_MS;
  return isActive
    ? { isActive: true, label: '● Active (24h)', chipClass: 'mat-chip-success' }
    : { isActive: false, label: '○ Inactive', chipClass: 'mat-chip-muted' };
}

/**
 * Map payment status codes to Khmer labels and badge classes.
 */
export function getPaymentStatusMeta(status) {
  const normalized = String(status || '').toUpperCase();
  if (normalized === 'SUCCESS') {
    return { label: '● ជោគជ័យ', chipClass: 'mat-chip-success' };
  }
  if (normalized === 'FAILED') {
    return { label: '✕ បរាជ័យ', chipClass: 'mat-chip-danger' };
  }
  return { label: '⏳ PENDING', chipClass: 'mat-chip-amber' };
}

/**
 * Safely format a numeric currency amount.
 */
export function formatAmount(amount) {
  const num = Number(amount ?? 0);
  return (Number.isFinite(num) ? num : 0).toFixed(2);
}

/**
 * Build URLSearchParams string for paginated list endpoints.
 */
export function buildPaginationQuery({
  page = 1,
  limit = 20,
  search = '',
  status = '',
  filter = '',
  targetGroup = '',
} = {}) {
  const params = new URLSearchParams();
  params.set('page', String(Math.max(1, Number(page) || 1)));
  params.set('limit', String(Math.max(1, Number(limit) || 20)));

  const trimmedSearch = typeof search === 'string' ? search.trim() : '';
  if (trimmedSearch) {
    params.set('search', trimmedSearch);
  }

  const trimmedStatus = typeof status === 'string' ? status.trim().toUpperCase() : '';
  if (trimmedStatus && trimmedStatus !== 'ALL') {
    params.set('status', trimmedStatus);
  }

  const trimmedFilter = typeof filter === 'string' ? filter.trim().toUpperCase() : '';
  if (trimmedFilter && trimmedFilter !== 'ALL') {
    params.set('filter', trimmedFilter);
  }

  const trimmedTarget = typeof targetGroup === 'string' ? targetGroup.trim().toUpperCase() : '';
  if (trimmedTarget && trimmedTarget !== 'ALL_GROUPS') {
    params.set('targetGroup', trimmedTarget);
  }

  return params.toString();
}

/**
 * Return which data resources should be fetched for a given dashboard tab.
 */
export function getEndpointsForTab(activeTab) {
  switch (activeTab) {
    case 'dashboard':
    case 'overview':
      return ['stats', 'users', 'payments', 'channels', 'thumbnails'];
    case 'users':
      return ['stats', 'users'];
    case 'payments':
      return ['stats', 'payments'];
    case 'channels':
      return ['stats', 'channels'];
    case 'videos':
    case 'thumbnails':
      return ['stats', 'thumbnails'];
    default:
      return ['stats'];
  }
}

/**
 * Validate thumbnail form inputs before submitting to POST /api/thumbnails.
 */
export function validateThumbnailInput({ videoTitle, videoThumbnail } = {}) {
  const title = typeof videoTitle === 'string' ? videoTitle.trim() : '';
  const url = typeof videoThumbnail === 'string' ? videoThumbnail.trim() : '';

  if (!title) {
    return { valid: false, error: 'សូមបញ្ចូលចំណងជើងវីដេអូ (Video Title)' };
  }
  if (!url) {
    return { valid: false, error: 'សូមបញ្ចូល URL ឬ Upload រូបភាព Thumbnail' };
  }
  if (/^data:image\/[a-zA-Z0-9+.-]+;base64,/.test(url)) {
    if (url.length > 14 * 1024 * 1024) {
      return { valid: false, error: 'រូបភាពមានទំហំធំពេក (សូមជ្រើសរើសរូបក្រោម 10MB)' };
    }
    return { valid: true, error: null };
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: 'URL រូបភាពត្រូវតែចាប់ផ្ដើមដោយ http:// ឬ https://' };
    }
  } catch {
    return { valid: false, error: 'ទម្រង់ URL រូបភាពមិនត្រឹមត្រូវទេ' };
  }
  return { valid: true, error: null };
}

/**
 * Normalize thumbnail form state into API payload.
 */
export function getVideoStatusMeta(status) {
  const normalized = String(status || 'ONGOING').toUpperCase();
  if (normalized === 'COMPLETE') {
    return { label: '✅ Complete', className: 'mat-chip-success' };
  }
  return { label: '⏳ Ongoing', className: 'mat-chip-amber' };
}

export function buildThumbnailPayload({
  videoTitle,
  videoThumbnail,
  description = '',
  status = 'ONGOING',
  sendAs = 'DOCUMENT',
  postTargets = { bot: false, free: true, vip: true, backup: true },
  episodes,
} = {}) {
  const payload = {
    videoTitle: String(videoTitle || '').trim(),
    videoThumbnail: String(videoThumbnail || '').trim(),
    description: typeof description === 'string' ? description.trim() : '',
    status: String(status || 'ONGOING').toUpperCase() === 'COMPLETE' ? 'COMPLETE' : 'ONGOING',
    sendAs: String(sendAs || 'DOCUMENT').toUpperCase() === 'PHOTO' ? 'PHOTO' : 'DOCUMENT',
    postTargets: {
      bot: false,
      free: Boolean(postTargets?.free),
      vip: Boolean(postTargets?.vip),
      backup: Boolean(postTargets?.backup),
    },
  };

  if (Array.isArray(episodes)) {
    payload.episodes = episodes
      .map((ep, idx) => ({
        episodeNumber: Number(ep.episodeNumber) || idx + 1,
        title: String(ep.title || '').trim(),
        storageInput: String(ep.storageInput || '').trim(),
        storageChannelId: ep.storageChannelId ? String(ep.storageChannelId).trim() : undefined,
        storageMessageId: ep.storageMessageId ? Number(ep.storageMessageId) : undefined,
        telegramFileId: ep.telegramFileId ? String(ep.telegramFileId).trim() : undefined,
      }))
      .filter((ep) => ep.storageInput || (ep.storageChannelId && ep.storageMessageId));
  }

  return payload;
}

/**
 * Map databaseStatus string to indicator color.
 */
export function getDbStatusColor(databaseStatus) {
  if (databaseStatus === 'Connected') return '#10b981';
  if (databaseStatus === 'Disconnected') return '#ef4444';
  return '#f59e0b';
}

/**
 * Validate Add/Edit User form inputs.
 */
export function validateUserInput({ telegramId, name, isEdit = false } = {}) {
  if (!isEdit && !String(telegramId || '').trim()) {
    return { valid: false, error: 'សូមបញ្ចូល Telegram ID' };
  }
  if (!String(name || '').trim()) {
    return { valid: false, error: 'សូមបញ្ចូលឈ្មោះ (Name)' };
  }
  return { valid: true, error: null };
}

/**
 * Compute VIP conversion rate percentage (0.0 - 100.0) safely.
 */
export function calcVipRate(vipCount, totalUsers) {
  const vip = Number(vipCount) || 0;
  const total = Number(totalUsers) || 0;
  if (total <= 0 || vip <= 0) return '0.0';
  return Math.min(100, (vip / total) * 100).toFixed(1);
}
