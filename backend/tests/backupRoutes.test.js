import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAdminToken } from '../src/services/authService.js';
import { isSafeBackupFilename, sanitizePgDumpUrl } from '../src/services/backupService.js';
import { createBackupRouter } from '../src/api/routes/backup.js';

const startTempServer = async (router) => {
  const app = express();
  app.use(express.json());
  app.use('/api/backup', router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
};

describe('Backup & Windows Auto-Sync API', () => {
  it('validates backup filenames against path traversal', () => {
    assert.equal(isSafeBackupFilename('nika_vip_bot_db-20261204-094500.sql.gz'), true);
    assert.equal(isSafeBackupFilename('../secret.sql.gz'), false);
    assert.equal(isSafeBackupFilename('sub/file.sql.gz'), false);
    assert.equal(isSafeBackupFilename('.env'), false);
    assert.equal(isSafeBackupFilename(''), false);
  });

  it('strips Prisma schema query param from DATABASE_URL for pg_dump', () => {
    assert.equal(
      sanitizePgDumpUrl('postgresql://postgres:secret@postgres:5432/nika_vip_bot_db?schema=public'),
      'postgresql://postgres:secret@postgres:5432/nika_vip_bot_db'
    );
    assert.equal(
      sanitizePgDumpUrl('postgresql://postgres:secret@postgres:5432/nika_vip_bot_db?schema=public&sslmode=require'),
      'postgresql://postgres:secret@postgres:5432/nika_vip_bot_db?sslmode=require'
    );
  });

  it('enforces auth / sync-token on latest-meta and download, and creates backups for admin', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nika-backup-test-'));
    const sampleName = 'nika_vip_bot_db-20261204-094500.sql.gz';
    await fs.writeFile(path.join(tmpDir, sampleName), Buffer.from('gzip-bytes'));

    const prevSync = process.env.BACKUP_SYNC_SECRET;
    const prevTokenSecret = process.env.ADMIN_TOKEN_SECRET;
    process.env.ADMIN_TOKEN_SECRET = 'test-backup-admin-secret';
    delete process.env.BACKUP_SYNC_SECRET;

    const router = createBackupRouter({
      backupDir: tmpDir,
      createBackup: async () => ({
        filename: sampleName,
        sizeBytes: 10,
        createdAt: new Date().toISOString(),
        sha256: 'abc123',
      }),
    });
    const { server, baseUrl } = await startTempServer(router);

    try {
      // Unauthenticated request -> 401
      const unauth = await fetch(`${baseUrl}/api/backup/latest-meta`);
      assert.equal(unauth.status, 401);

      // Sync token without BACKUP_SYNC_SECRET configured -> 503 fail-closed
      const noSecret = await fetch(`${baseUrl}/api/backup/latest-meta`, {
        headers: { 'x-sync-token': 'any' },
      });
      assert.equal(noSecret.status, 503);

      // Valid sync token -> 200 latest-meta & download
      process.env.BACKUP_SYNC_SECRET = 'sync-secret-123';
      const metaRes = await fetch(`${baseUrl}/api/backup/latest-meta`, {
        headers: { 'x-sync-token': 'sync-secret-123' },
      });
      assert.equal(metaRes.status, 200);
      const metaBody = await metaRes.json();
      assert.equal(metaBody.data.filename, sampleName);
      assert.ok(metaBody.data.sha256);

      // Path traversal attempt -> 400
      const traversalRes = await fetch(`${baseUrl}/api/backup/download/..%2Fsecret.sql.gz`, {
        headers: { 'x-sync-token': 'sync-secret-123' },
      });
      assert.equal(traversalRes.status, 400);

      // Valid download -> 200
      const dlRes = await fetch(`${baseUrl}/api/backup/download/${sampleName}`, {
        headers: { 'x-sync-token': 'sync-secret-123' },
      });
      assert.equal(dlRes.status, 200);
      assert.equal(await dlRes.text(), 'gzip-bytes');

      // Admin POST /create -> 201
      const { token: adminToken } = createAdminToken('admin');
      const createRes = await fetch(`${baseUrl}/api/backup/create`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(createRes.status, 201);
      const createBody = await createRes.json();
      assert.equal(createBody.data.filename, sampleName);
    } finally {
      await new Promise((r) => server.close(r));
      await fs.rm(tmpDir, { recursive: true, force: true });
      if (prevSync === undefined) delete process.env.BACKUP_SYNC_SECRET;
      else process.env.BACKUP_SYNC_SECRET = prevSync;
      if (prevTokenSecret === undefined) delete process.env.ADMIN_TOKEN_SECRET;
      else process.env.ADMIN_TOKEN_SECRET = prevTokenSecret;
    }
  });
});
