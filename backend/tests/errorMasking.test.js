import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { createApiApp } from '../src/api/server.js';
import { createAdminToken } from '../src/services/authService.js';

/**
 * Route នីមួយៗមាន catch ផ្ទាល់ខ្លួន ដែលឆ្លងកាត់ central error handler។
 * test នេះធានាថា `error.message` ខាងក្នុង (ឈ្មោះ table, host, port) មិនលេចទៅ client
 * នៅ production ប៉ុន្តែនៅតែបង្ហាញក្នុង dev/test ដើម្បីងាយ debug។
 */
describe('API error masking', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalUsername = process.env.ADMIN_USERNAME;
  const originalPassword = process.env.ADMIN_PASSWORD;
  const originalSecret = process.env.ADMIN_TOKEN_SECRET;
  const originalFindMany = prisma.user.findMany;
  const originalCount = prisma.user.count;

  let server;
  let baseUrl;

  const LEAKY_MESSAGE = 'connect ECONNREFUSED 127.0.0.1:5432 table=payments';

  const start = async () => {
    const app = createApiApp({ rateLimit: false, httpLogging: false });
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  };

  const getUsers = async () => {
    const { token } = createAdminToken('admin');
    return fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  };

  beforeEach(() => {
    process.env.ADMIN_USERNAME = 'admin';
    process.env.ADMIN_PASSWORD = 'test-password';
    process.env.ADMIN_TOKEN_SECRET = 'test-secret-0123456789';
    prisma.user.findMany = async () => {
      throw new Error(LEAKY_MESSAGE);
    };
    prisma.user.count = async () => {
      throw new Error(LEAKY_MESSAGE);
    };
  });

  afterEach(async () => {
    prisma.user.findMany = originalFindMany;
    prisma.user.count = originalCount;

    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;

    if (originalUsername === undefined) delete process.env.ADMIN_USERNAME;
    else process.env.ADMIN_USERNAME = originalUsername;

    if (originalPassword === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = originalPassword;

    if (originalSecret === undefined) delete process.env.ADMIN_TOKEN_SECRET;
    else process.env.ADMIN_TOKEN_SECRET = originalSecret;

    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
  });

  it('hides internal error details in production', async () => {
    process.env.NODE_ENV = 'production';
    await start();

    const res = await getUsers();
    assert.equal(res.status, 500);

    const body = await res.json();
    assert.equal(body.success, false);
    // route ខ្លះប្រើ key `error` ខ្លះប្រើ `message` — យកតម្លៃណាមួយដែលមាន
    assert.equal(body.error ?? body.message, 'មានបញ្ហាខាងក្នុង system');
    assert.doesNotMatch(JSON.stringify(body), /ECONNREFUSED|payments|5432/);
    assert.ok(body.requestId, 'requestId ជួយ trace ក្នុង log');
  });

  it('keeps the real error message outside production', async () => {
    process.env.NODE_ENV = 'test';
    await start();

    const res = await getUsers();
    assert.equal(res.status, 500);

    const body = await res.json();
    assert.equal(body.error ?? body.message, LEAKY_MESSAGE);
  });
});
