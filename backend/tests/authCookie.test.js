import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApiApp } from '../src/api/server.js';
import { prisma } from '../src/database/prisma.js';

/**
 * 3.6 (ដំណាក់កាល backend) — httpOnly cookie សម្រាប់ Admin Dashboard។
 * Bearer token នៅតែដំណើរការ ដើម្បីកុំឱ្យ API clients ចាស់បែក។
 */
describe('Admin auth cookie', () => {
  const original = {
    ADMIN_USERNAME: process.env.ADMIN_USERNAME,
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    ADMIN_TOKEN_SECRET: process.env.ADMIN_TOKEN_SECRET,
    NODE_ENV: process.env.NODE_ENV,
    COOKIE_SECURE: process.env.COOKIE_SECURE,
  };
  const originalQueryRaw = prisma.$queryRaw;

  let server;
  let baseUrl;

  const start = async () => {
    const app = createApiApp({ rateLimit: false, httpLogging: false });
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  };

  const login = (password = 'test-password') =>
    fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password }),
    });

  beforeEach(async () => {
    process.env.ADMIN_USERNAME = 'admin';
    process.env.ADMIN_PASSWORD = 'test-password';
    process.env.ADMIN_TOKEN_SECRET = 'test-secret-0123456789';
    delete process.env.COOKIE_SECURE;
    prisma.$queryRaw = async () => [{ '?column?': 1 }];
    await start();
  });

  afterEach(async () => {
    prisma.$queryRaw = originalQueryRaw;
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('sets an httpOnly SameSite=Strict cookie on login', async () => {
    const res = await login();
    assert.equal(res.status, 200);

    const setCookie = res.headers.get('set-cookie');
    assert.ok(setCookie, 'login ត្រូវ Set-Cookie');
    assert.match(setCookie, /nika_admin_token=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    assert.match(setCookie, /Path=\//);
    assert.match(setCookie, /Max-Age=\d+/);

    const body = await res.json();
    assert.equal(body.success, true);
    assert.ok(body.token, 'bearer token នៅតែមានសម្រាប់ API clients');
  });

  it('authenticates with the cookie alone', async () => {
    const loginRes = await login();
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];

    const me = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
    assert.equal(me.status, 200);
    const body = await me.json();
    assert.equal(body.user.username, 'admin');
  });

  it('still authenticates with a bearer token', async () => {
    const loginRes = await login();
    const { token } = await loginRes.json();

    const me = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(me.status, 200);
  });

  it('rejects a tampered cookie', async () => {
    const loginRes = await login();
    const cookie = loginRes.headers.get('set-cookie').split(';')[0];
    const tampered = `${cookie.split('.')[0]}.deadbeef`;

    const me = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: tampered } });
    assert.equal(me.status, 401);
  });

  it('clears the cookie on logout', async () => {
    const res = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST' });
    assert.equal(res.status, 200);

    const setCookie = res.headers.get('set-cookie');
    assert.match(setCookie, /nika_admin_token=;/);
    assert.match(setCookie, /Max-Age=0/);
  });

  it('omits Secure on plain HTTP so local development can log in', async () => {
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_SECURE = '';
    const plain = await login();
    assert.doesNotMatch(plain.headers.get('set-cookie'), /Secure/i);
  });

  it('honors COOKIE_SECURE overrides in both directions', async () => {
    process.env.NODE_ENV = 'production';

    process.env.COOKIE_SECURE = 'true';
    const forced = await login();
    assert.match(forced.headers.get('set-cookie'), /Secure/i);

    process.env.COOKIE_SECURE = 'false';
    const disabled = await login();
    assert.doesNotMatch(disabled.headers.get('set-cookie'), /Secure/i);
  });
});
