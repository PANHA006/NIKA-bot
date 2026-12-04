import http from 'k6/http';
import crypto from 'k6/crypto';
import { check, sleep } from 'k6';

/**
 * k6 Load Test — Telegram Bot NIKA Admin API & Payment Webhook
 *
 * របៀបរត់៖
 *   k6 run -e BASE_URL=http://localhost:5000 \
 *          -e ADMIN_USERNAME=admin \
 *          -e ADMIN_PASSWORD=your_pass \
 *          -e WEBHOOK_SECRET=your_secret \
 *          scripts/load-test/k6-api-load.js
 */
const BASE_URL = __ENV.BASE_URL || 'http://localhost:5000';
const ADMIN_USERNAME = __ENV.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = __ENV.ADMIN_PASSWORD || '';
const WEBHOOK_SECRET = __ENV.WEBHOOK_SECRET || '';
const WEBHOOK_HMAC_SECRET = __ENV.WEBHOOK_HMAC_SECRET || '';

export const options = {
  scenarios: {
    dashboard_read: {
      executor: 'ramping-vus',
      exec: 'dashboardRead',
      startVUs: 5,
      stages: [
        { duration: '20s', target: 25 },
        { duration: '40s', target: 50 },
        { duration: '20s', target: 0 },
      ],
    },
    webhook_burst: {
      executor: 'constant-arrival-rate',
      exec: 'webhookBurst',
      rate: 20,
      timeUnit: '1s',
      duration: '30s',
      preAllocatedVUs: 20,
      maxVUs: 50,
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<250', 'p(99)<500'],
    'http_req_failed{scenario:dashboard_read}': ['rate<0.01'],
  },
};

export function setup() {
  if (!ADMIN_PASSWORD) {
    return { cookie: '' };
  }
  const res = http.post(
    `${BASE_URL}/api/auth/login`,
    JSON.stringify({ username: ADMIN_USERNAME, password: ADMIN_PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  const setCookie = res.headers['Set-Cookie'] || '';
  const cookiePair = setCookie.split(';')[0] || '';
  return { cookie: cookiePair };
}

export function dashboardRead(data) {
  const headers = data.cookie ? { Cookie: data.cookie } : {};
  const endpoints = [
    '/api/health',
    '/api/stats',
    '/api/users?page=1&limit=20',
    '/api/payment/list?page=1&limit=20',
    '/api/thumbnails?page=1&limit=20',
    '/api/channels?page=1&limit=20',
  ];

  for (const path of endpoints) {
    const res = http.get(`${BASE_URL}${path}`, { headers });
    check(res, {
      'status is 200 or 429': (r) => r.status === 200 || r.status === 429,
      'no 5xx error': (r) => r.status < 500,
    });
  }
  sleep(0.5);
}

export function webhookBurst() {
  if (!WEBHOOK_SECRET) return;
  const orderId = `LOAD-${__VU}-${__ITER % 10}`;
  const body = JSON.stringify({
    order_id: orderId,
    status: 'SUCCESS',
    amount: 1,
    transaction_ref: `TX-${__VU}-${__ITER}`,
  });

  const headers = {
    'Content-Type': 'application/json',
    'x-webhook-secret': WEBHOOK_SECRET,
  };
  if (WEBHOOK_HMAC_SECRET) {
    headers['x-webhook-signature'] = crypto.hmac('sha256', WEBHOOK_HMAC_SECRET, body, 'hex');
  }

  const res = http.post(`${BASE_URL}/api/payment/webhook`, body, { headers });
  check(res, {
    'webhook handled cleanly (200/404/429)': (r) => [200, 404, 429].includes(r.status),
    'no 5xx error': (r) => r.status < 500,
  });
}
