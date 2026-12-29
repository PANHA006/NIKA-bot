import fs from 'node:fs/promises';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';

export const DEFAULT_BACKUP_DIR =
  process.env.BACKUP_DIR?.trim() ||
  (process.platform !== 'win32' && existsSync('/backups')
    ? '/backups'
    : path.resolve(process.cwd(), '..', 'backups'));
const SAFE_FILENAME_RE = /^[a-zA-Z0-9_.-]+\.sql\.gz$/;

export const isSafeBackupFilename = (filename) => {
  if (typeof filename !== 'string') return false;
  if (!SAFE_FILENAME_RE.test(filename)) return false;
  return !filename.includes('..') && !filename.includes('/') && !filename.includes('\\');
};

export const computeFileSha256 = async (filePath) => {
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex');
};

export const listBackupFiles = async (backupDir = DEFAULT_BACKUP_DIR) => {
  try {
    const entries = await fs.readdir(backupDir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      if (!entry.isFile() || !isSafeBackupFilename(entry.name)) continue;
      const fullPath = path.join(backupDir, entry.name);
      const stat = await fs.stat(fullPath);
      files.push({
        filename: entry.name,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      });
    }
    files.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return files;
  } catch (err) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }
};

export const getLatestBackupMeta = async (backupDir = DEFAULT_BACKUP_DIR) => {
  const files = await listBackupFiles(backupDir);
  if (files.length === 0) return null;
  const latest = files[0];
  const sha256 = await computeFileSha256(path.join(backupDir, latest.filename));
  return { ...latest, sha256 };
};

let activeBackupPromise = null;

const formatStamp = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
};

const runPgDumpToFile = async ({ cmd, args, tmpPath }) => {
  const dumpProc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });

  let stderrText = '';
  dumpProc.stderr.on('data', (chunk) => {
    stderrText += chunk.toString();
  });

  const exitPromise = new Promise((resolve, reject) => {
    dumpProc.on('error', reject);
    dumpProc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderrText.trim() || `${cmd} exited with code ${code}`));
    });
  });

  try {
    await Promise.all([
      pipeline(dumpProc.stdout, createGzip({ level: 9 }), createWriteStream(tmpPath)),
      exitPromise,
    ]);
  } catch (err) {
    if (!dumpProc.killed) {
      dumpProc.kill('SIGTERM');
    }
    throw err;
  }
};

export const sanitizePgDumpUrl = (rawUrl) => {
  if (!rawUrl) return rawUrl;
  try {
    const parsed = new URL(String(rawUrl));
    parsed.searchParams.delete('schema');
    return parsed.toString();
  } catch {
    return String(rawUrl).replace(/([?&])schema=[^&]*&?/i, (m, sep) => (sep === '?' ? '?' : '')).replace(/\?$/, '');
  }
};

export const createDatabaseBackup = async ({
  backupDir = DEFAULT_BACKUP_DIR,
  databaseUrl = process.env.DATABASE_URL,
  dbName = process.env.POSTGRES_DB || 'nika_vip_bot_db',
  dbUser = process.env.POSTGRES_USER || 'postgres',
  postgresContainer = process.env.POSTGRES_CONTAINER || 'nika_postgres',
} = {}) => {
  if (activeBackupPromise) {
    return activeBackupPromise;
  }

  activeBackupPromise = (async () => {
    if (!databaseUrl) {
      const err = new Error('DATABASE_URL is not configured');
      err.statusCode = 503;
      throw err;
    }

    await fs.mkdir(backupDir, { recursive: true });
    const filename = `${dbName}-${formatStamp()}.sql.gz`;
    const finalPath = path.join(backupDir, filename);
    const tmpPath = `${finalPath}.tmp`;

    const pgDumpUrl = sanitizePgDumpUrl(databaseUrl);

    try {
      try {
        await runPgDumpToFile({
          cmd: 'pg_dump',
          args: ['--clean', '--if-exists', '--no-owner', pgDumpUrl],
          tmpPath,
        });
      } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
        // Fallback សម្រាប់ Windows / Local dev ដែលគ្មាន pg_dump ក្នុង PATH → រត់តាម Docker postgres container
        await runPgDumpToFile({
          cmd: 'docker',
          args: [
            'exec',
            postgresContainer,
            'pg_dump',
            '-U',
            dbUser,
            '--clean',
            '--if-exists',
            '--no-owner',
            dbName,
          ],
          tmpPath,
        });
      }

      await fs.rename(tmpPath, finalPath);
      const stat = await fs.stat(finalPath);
      const sha256 = await computeFileSha256(finalPath);
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        sha256,
      };
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => {});
      if (err?.code === 'ENOENT') {
        throw new Error('មិនមាន pg_dump ឬ Docker នៅលើម៉ាស៊ីននេះទេ — សូមបើក Docker ឬដំឡើង postgresql-client', {
          cause: err,
        });
      }
      throw err;
    }
  })();

  try {
    return await activeBackupPromise;
  } finally {
    activeBackupPromise = null;
  }
};
