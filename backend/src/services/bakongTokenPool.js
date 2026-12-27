import { logger } from '../utils/logger.js';

/**
 * បំបែកបញ្ជី Bakong API Tokens ពី BAKONG_API_TOKENS (comma-separated) និង BAKONG_API_TOKEN
 * @returns {string[]}
 */
export const parseBakongTokens = () => {
  const rawList = String(process.env.BAKONG_API_TOKENS || '')
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const single = String(process.env.BAKONG_API_TOKEN || '').trim();
  if (single) rawList.push(single);

  return [...new Set(rawList)];
};

/**
 * បិទបាំង Token ពេល Log (បង្ហាញតែ 6 តួអក្សរចុងក្រោយ)
 * @param {string} token
 * @returns {string}
 */
export const maskBakongToken = (token) => {
  const str = String(token || '');
  if (str.length <= 6) return '***';
  return `...${str.slice(-6)}`;
};

/**
 * ពិនិត្យថា JWT Token ផុតកំណត់ឬនៅ (បើមិនមែន JWT ឬគ្មាន exp នឹងត្រឡប់ false)
 * @param {string} token
 * @param {number} [nowMs]
 * @returns {boolean}
 */
export const isJwtExpired = (token, nowMs = Date.now()) => {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return false;
  try {
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(payloadJson);
    if (typeof payload?.exp === 'number') {
      return payload.exp * 1000 <= nowMs;
    }
    return false;
  } catch {
    return false;
  }
};

export const msUntilNextPhnomPenhMidnight = (nowMs = Date.now()) => {
  const offsetMs = 7 * 60 * 60 * 1000;
  const dayMs = 24 * 60 * 60 * 1000;
  const msIntoDay = (nowMs + offsetMs) % dayMs;
  return dayMs - msIntoDay + 5 * 60 * 1000;
};

/**
 * បង្កើត Token Pool សម្រាប់ Round-Robin និង Auto-Failover ពេលជួប 429 / 401
 */
export const createBakongTokenPool = () => {
  let cursor = 0;
  // Map<token, { cooldownUntil: number, disabled: boolean }>
  const stateByToken = new Map();

  const getState = (token) => {
    let entry = stateByToken.get(token);
    if (!entry) {
      entry = { cooldownUntil: 0, disabled: false };
      stateByToken.set(token, entry);
    }
    return entry;
  };

  const getConfiguredTokens = () => parseBakongTokens();

  const getAvailableTokens = (excludeSet = null, nowMs = Date.now()) => {
    const tokens = getConfiguredTokens();
    return tokens.filter((token) => {
      if (excludeSet?.has(token)) return false;
      const st = getState(token);
      if (st.disabled) return false;
      if (st.cooldownUntil > nowMs) return false;
      if (isJwtExpired(token, nowMs)) {
        st.disabled = true;
        logger.warn({ token: maskBakongToken(token) }, 'Bakong API token has expired — skipping');
        return false;
      }
      return true;
    });
  };

  const acquireToken = (excludeSet = null, nowMs = Date.now()) => {
    const available = getAvailableTokens(excludeSet, nowMs);
    if (available.length === 0) return null;
    if (excludeSet && excludeSet.size > 0) {
      return available[0];
    }
    const idx = cursor % available.length;
    cursor = (cursor + 1) % available.length;
    return available[idx];
  };

  const markRateLimited = (token, cooldownMs = null, nowMs = Date.now()) => {
    const st = getState(token);
    const waitMs =
      typeof cooldownMs === 'number' && cooldownMs >= 0
        ? cooldownMs
        : msUntilNextPhnomPenhMidnight(nowMs);
    st.cooldownUntil = nowMs + waitMs;
  };

  const markInvalid = (token) => {
    const st = getState(token);
    st.disabled = true;
  };

  const hasAnyConfiguredToken = () => getConfiguredTokens().length > 0;

  const reset = () => {
    cursor = 0;
    stateByToken.clear();
  };

  return {
    getConfiguredTokens,
    getAvailableTokens,
    acquireToken,
    markRateLimited,
    markInvalid,
    hasAnyConfiguredToken,
    reset,
  };
};

export const bakongTokenPool = createBakongTokenPool();
