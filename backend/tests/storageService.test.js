import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSigV4Headers,
  isObjectStorageConfigured,
  uploadDataUrlToObjectStorage,
} from '../src/services/storageService.js';

describe('F17 — Object Storage (S3 / Cloudflare R2)', () => {
  const envKeys = [
    'S3_ENDPOINT',
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'S3_REGION',
    'S3_PUBLIC_URL',
  ];
  const originalEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));

  afterEach(() => {
    for (const k of envKeys) {
      if (originalEnv[k] === undefined) delete process.env[k];
      else process.env[k] = originalEnv[k];
    }
  });

  it('reports unconfigured when S3 env vars are missing and falls back safely', async () => {
    for (const k of envKeys) delete process.env[k];
    assert.equal(isObjectStorageConfigured(), false);

    const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const result = await uploadDataUrlToObjectStorage(dataUrl);
    assert.equal(result.uploaded, false);
    assert.equal(result.url, dataUrl);
  });

  it('ignores regular https URLs without calling fetch', async () => {
    process.env.S3_ENDPOINT = 'https://r2.example.com';
    process.env.S3_BUCKET = 'nika-media';
    process.env.S3_ACCESS_KEY_ID = 'key';
    process.env.S3_SECRET_ACCESS_KEY = 'secret';

    let called = false;
    const result = await uploadDataUrlToObjectStorage('https://cdn.example.com/pic.jpg', {
      fetchImpl: async () => {
        called = true;
        return { ok: true };
      },
    });

    assert.equal(called, false);
    assert.equal(result.uploaded, false);
    assert.equal(result.url, 'https://cdn.example.com/pic.jpg');
  });

  it('uploads data URL with SigV4 headers and returns S3_PUBLIC_URL', async () => {
    process.env.S3_ENDPOINT = 'https://r2.example.com';
    process.env.S3_BUCKET = 'nika-media';
    process.env.S3_ACCESS_KEY_ID = 'AKIA_TEST';
    process.env.S3_SECRET_ACCESS_KEY = 'SECRET_TEST';
    process.env.S3_REGION = 'auto';
    process.env.S3_PUBLIC_URL = 'https://cdn.nika.example.com';

    let capturedRequest = null;
    const dataUrl = 'data:image/jpeg;base64,/9j/4AAQ';
    const result = await uploadDataUrlToObjectStorage(dataUrl, {
      now: new Date('2026-12-01T00:00:00Z'),
      fetchImpl: async (url, init) => {
        capturedRequest = { url, init };
        return { ok: true, status: 200 };
      },
    });

    assert.equal(result.uploaded, true);
    assert.match(result.url, /^https:\/\/cdn\.nika\.example\.com\/thumbnails\/.*\.jpg$/);
    assert.equal(capturedRequest.init.method, 'PUT');
    assert.equal(capturedRequest.init.headers['Content-Type'], 'image/jpeg');
    assert.match(capturedRequest.init.headers.Authorization, /^AWS4-HMAC-SHA256 Credential=AKIA_TEST\/20261201\/auto\/s3\/aws4_request/);
  });

  it('falls back to original data URL when upload returns non-2xx', async () => {
    process.env.S3_ENDPOINT = 'https://r2.example.com';
    process.env.S3_BUCKET = 'nika-media';
    process.env.S3_ACCESS_KEY_ID = 'AKIA_TEST';
    process.env.S3_SECRET_ACCESS_KEY = 'SECRET_TEST';

    const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    const result = await uploadDataUrlToObjectStorage(dataUrl, {
      fetchImpl: async () => ({ ok: false, status: 403 }),
    });

    assert.equal(result.uploaded, false);
    assert.equal(result.url, dataUrl);
  });

  it('builds deterministic SigV4 Authorization headers', () => {
    const headers = buildSigV4Headers({
      url: 'https://s3.us-east-1.amazonaws.com/my-bucket/thumbnails/test.png',
      region: 'us-east-1',
      accessKeyId: 'AKIAEXAMPLE',
      secretAccessKey: 'SECRETEXAMPLE',
      body: Buffer.from('hello'),
      contentType: 'image/png',
      now: new Date('2026-12-01T12:00:00Z'),
    });

    assert.equal(headers['x-amz-date'], '20261201T120000Z');
    assert.ok(headers['x-amz-content-sha256']);
    assert.match(headers.Authorization, /SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date/);
  });
});
