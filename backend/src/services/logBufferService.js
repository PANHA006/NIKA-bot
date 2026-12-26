/**
 * In-Memory Ring Buffer សម្រាប់រក្សាទុក និងចាត់ថ្នាក់ Logs (User, Admin, Tool, Error)
 * សម្រាប់បង្ហាញលើ Admin Dashboard (/api/logs) ដោយមិនប៉ះពាល់ទំហំ Database។
 */

const DEFAULT_MAX_LOG_ENTRIES = 1500;
const DEFAULT_TTL_HOURS = 24;
const SENSITIVE_KEY_RE = /password|token|secret|authorization|cookie|qrimage|qrstring/i;
const ERROR_LEVELS = new Set(['warn', 'error', 'fatal']);

let nextLogId = 1;
const logEntries = [];

const getMaxEntries = () => {
  const n = Number(process.env.LOG_BUFFER_MAX_ENTRIES);
  return Number.isFinite(n) && n > 0 ? Math.min(10000, Math.floor(n)) : DEFAULT_MAX_LOG_ENTRIES;
};

const getTtlMs = () => {
  const raw = process.env.LOG_BUFFER_TTL_HOURS;
  if (raw === undefined || raw === '') return DEFAULT_TTL_HOURS * 3600 * 1000;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n * 3600 * 1000;
};

export const pruneExpiredLogs = (nowMs = Date.now()) => {
  const ttlMs = getTtlMs();
  if (ttlMs <= 0 || logEntries.length === 0) return 0;

  const cutoffMs = nowMs - ttlMs;
  let removeCount = 0;
  while (removeCount < logEntries.length) {
    const ts = Date.parse(logEntries[removeCount].timestamp);
    if (Number.isFinite(ts) && ts < cutoffMs) {
      removeCount += 1;
    } else {
      break;
    }
  }
  if (removeCount > 0) {
    logEntries.splice(0, removeCount);
  }
  return removeCount;
};

const sanitizeMetaValue = (value, depth = 0) => {
  if (value === null || value === undefined) return value;
  if (depth > 2) return '[Object]';
  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }
  if (typeof value === 'string') {
    return value.length > 300 ? `${value.slice(0, 300)}...` : value;
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => sanitizeMetaValue(item, depth + 1));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[redacted]';
    } else {
      out[k] = sanitizeMetaValue(v, depth + 1);
    }
  }
  return out;
};

export const classifyLogCategory = ({ message = '', meta = {} } = {}) => {
  const explicit = String(meta?.category || '').trim().toUpperCase();
  if (explicit === 'USER' || explicit === 'ADMIN' || explicit === 'TOOL') {
    return explicit;
  }

  const msg = String(message || '');
  if (
    msg.startsWith('User ') ||
    msg.startsWith('Incoming user') ||
    msg.startsWith('Handled user') ||
    msg.includes('user state')
  ) {
    return 'USER';
  }

  if (
    meta?.adminUsername ||
    meta?.source === 'admin-api' ||
    (msg.startsWith('Admin ') && !msg.startsWith('Admin REST API'))
  ) {
    return 'ADMIN';
  }

  return 'TOOL';
};

export const pushLogEntry = ({ level = 'info', message = '', meta = {}, timestamp } = {}) => {
  const normalizedLevel = String(level || 'info').toLowerCase();
  if (normalizedLevel === 'debug' || normalizedLevel === 'trace') return null;

  const cleanMeta = meta && typeof meta === 'object' ? sanitizeMetaValue(meta) : {};
  const category = classifyLogCategory({ message, meta: cleanMeta });

  const entry = {
    id: nextLogId++,
    timestamp: timestamp || new Date().toISOString(),
    level: normalizedLevel,
    category,
    isError: ERROR_LEVELS.has(normalizedLevel),
    message: String(message || ''),
    meta: cleanMeta,
  };

  pruneExpiredLogs();
  logEntries.push(entry);
  const maxEntries = getMaxEntries();
  if (logEntries.length > maxEntries) {
    logEntries.splice(0, logEntries.length - maxEntries);
  }
  return entry;
};

export const queryLogEntries = ({
  category = 'ALL',
  level = 'ALL',
  search = '',
  limit = 100,
} = {}) => {
  pruneExpiredLogs();
  const normCategory = String(category || 'ALL').trim().toUpperCase();
  const normLevel = String(level || 'ALL').trim().toLowerCase();
  const normSearch = String(search || '').trim().toLowerCase();
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));

  const counts = {
    all: logEntries.length,
    user: 0,
    admin: 0,
    tool: 0,
    error: 0,
  };

  for (const item of logEntries) {
    if (item.category === 'USER') counts.user += 1;
    else if (item.category === 'ADMIN') counts.admin += 1;
    else counts.tool += 1;
    if (item.isError) counts.error += 1;
  }

  const filtered = [];
  for (let i = logEntries.length - 1; i >= 0; i -= 1) {
    const item = logEntries[i];

    if (normCategory === 'ERROR') {
      if (!item.isError) continue;
    } else if (normCategory !== 'ALL' && item.category !== normCategory) {
      continue;
    }

    if (normLevel !== 'all' && item.level !== normLevel) {
      continue;
    }

    if (normSearch) {
      const metaText = item.meta ? JSON.stringify(item.meta).toLowerCase() : '';
      const hit =
        item.message.toLowerCase().includes(normSearch) ||
        item.category.toLowerCase().includes(normSearch) ||
        item.level.toLowerCase().includes(normSearch) ||
        metaText.includes(normSearch);
      if (!hit) continue;
    }

    filtered.push(item);
    if (filtered.length >= safeLimit) break;
  }

  return { counts, items: filtered };
};

export const clearLogEntries = () => {
  const cleared = logEntries.length;
  logEntries.length = 0;
  return cleared;
};
