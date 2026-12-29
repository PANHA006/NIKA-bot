const BAKONG_UPSTREAM_URL = 'https://api-bakong.nbc.gov.kh/v1/check_transaction_by_md5';

/**
 * Forward a Bakong MD5 check request to api-bakong.nbc.gov.kh.
 * @param {object} params
 * @param {string} params.method
 * @param {Record<string, string|string[]|undefined>} params.headers
 * @param {object|string|null} params.body
 * @returns {Promise<{ status: number, headers: Record<string, string>, body: string }>}
 */
export const forwardCheckTransactionByMd5 = async ({ method, headers = {}, body }) => {
  if (String(method || '').toUpperCase() !== 'POST') {
    return {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Method Not Allowed' }),
    };
  }

  const expectedSecret = String(process.env.RELAY_SECRET || '').trim();
  if (expectedSecret) {
    const provided = String(headers['x-relay-secret'] || '').trim();
    if (provided !== expectedSecret) {
      return {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Invalid relay secret' }),
      };
    }
  }

  const auth = String(headers.authorization || headers.Authorization || '').trim();
  if (!auth) {
    return {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Missing Authorization header' }),
    };
  }

  let parsed = body;
  if (typeof body === 'string') {
    try {
      parsed = body ? JSON.parse(body) : {};
    } catch {
      return {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Invalid JSON body' }),
      };
    }
  }

  const md5 = String(parsed?.md5 || '').trim();
  if (!md5) {
    return {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Missing md5 in request body' }),
    };
  }

  try {
    const upstream = await fetch(BAKONG_UPSTREAM_URL, {
      method: 'POST',
      headers: {
        Authorization: auth,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ md5 }),
      signal: AbortSignal.timeout(8000),
    });

    const text = await upstream.text();
    const contentType = upstream.headers.get('content-type') || 'application/json';
    return {
      status: upstream.status,
      headers: { 'Content-Type': contentType },
      body: text,
    };
  } catch (err) {
    return {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: `Upstream Bakong error: ${err.message}` }),
    };
  }
};
