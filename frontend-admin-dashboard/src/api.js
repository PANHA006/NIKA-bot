const RETRYABLE_STATUSES = new Set([500, 502, 503, 504]);

/**
 * សម្អាត Response body ជា JSON ដោយសុវត្ថិភាព (ត្រឡប់ null បើជា HTML ឬ JSON ខូច)។
 */
export async function parseSafeJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/**
 * បង្កើតសារកំហុសច្បាស់លាស់ពី API response ឬ Proxy error (502/504/500 non-JSON)។
 */
export function formatApiError(response, data, fallback = 'ប្រតិបត្តិការបរាជ័យ') {
  if (data?.message) return data.message;
  if (data?.error) return data.error;
  if (!data && response?.status >= 500) {
    return `មិនអាចភ្ជាប់ទៅ Backend Server បានទេ — សូមពិនិត្យថា Backend កំពុងដំណើរការ (HTTP ${response.status})`;
  }
  return fallback;
}

/**
 * Wrapper ជុំវិញ fetch សម្រាប់ Admin API។
 *
 * ការផ្ទៀងផ្ទាត់ធ្វើតាម **httpOnly cookie** (`nika_admin_token`) ដែល browser
 * ផ្ញើស្វ័យប្រវត្តិ — JS មិនអាចអាន token បានទេ ដូច្នេះ XSS មិនអាចលួចបាន។
 * (Nginx និង Vite សុទ្ធតែ proxy `/api` → same-origin ដូច្នេះ cookie ដំណើរការ។)
 */
export async function apiFetch(
  url,
  options = {},
  { onUnauthorized, retries, delayMs = 1500, fetchImpl = fetch } = {}
) {
  const method = String(options.method || 'GET').toUpperCase();
  const maxRetries = retries ?? (method === 'GET' ? 2 : 0);

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        ...options,
        credentials: 'include',
        headers: { ...(options.headers || {}) },
      });

      if (response.status === 401) {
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

/** ចេញពីប្រព័ន្ធ — ប្រាប់ server ឱ្យលុប cookie */
export async function logoutAdmin(fetchImpl = fetch) {
  try {
    await fetchImpl('/api/auth/logout', { method: 'POST', credentials: 'include' });
  } catch {
    // បើ network ធ្លាក់ ក៏ត្រូវលុប state ក្នុង UI ដែរ
  }
}
