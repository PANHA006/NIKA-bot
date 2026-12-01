const TOKEN_STORAGE_KEY = 'nika_admin_token';
const RETRYABLE_STATUSES = new Set([500, 502, 503, 504]);

export function getStoredToken() {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function clearStoredToken() {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Safely parse a Response body as JSON, returning null if the body is HTML or invalid JSON.
 */
export async function parseSafeJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * Wrapper around fetch that automatically attaches the Admin Bearer token,
 * retries transient GET failures during server/DB startup, and clears credentials on 401.
 */
export async function apiFetch(
  url,
  options = {},
  { onUnauthorized, retries, delayMs = 1500, fetchImpl = fetch } = {}
) {
  const method = String(options.method || 'GET').toUpperCase();
  const maxRetries = retries ?? (method === 'GET' ? 2 : 0);

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const token = getStoredToken();
    const headers = {
      ...(options.headers || {}),
    };

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const response = await fetchImpl(url, {
        ...options,
        headers,
      });

      if (response.status === 401) {
        clearStoredToken();
        if (typeof onUnauthorized === 'function') {
          onUnauthorized();
        }
        return response;
      }

      if (RETRYABLE_STATUSES.has(response.status) && attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }

      return response;
    } catch (err) {
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    }
  }
}
