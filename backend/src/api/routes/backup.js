import { Router } from 'express';
import path from 'node:path';
import { createReadStream, existsSync } from 'node:fs';
import { requireAdminAuth } from '../../middlewares/auth.js';
import { timingSafeEqualStr } from '../../services/authService.js';
import { sendServerError } from '../../utils/httpError.js';
import {
  DEFAULT_BACKUP_DIR,
  createDatabaseBackup,
  getLatestBackupMeta,
  isSafeBackupFilename,
  listBackupFiles,
} from '../../services/backupService.js';

export const requireAdminOrSyncToken = (req, res, next) => {
  const syncToken = req.headers['x-sync-token'];
  if (syncToken !== undefined) {
    const expected = process.env.BACKUP_SYNC_SECRET || '';
    if (!expected) {
      return res.status(503).json({
        success: false,
        error: 'Backup sync disabled: BACKUP_SYNC_SECRET is not configured',
      });
    }
    if (!timingSafeEqualStr(String(syncToken), expected)) {
      return res.status(401).json({ success: false, error: 'Invalid sync token' });
    }
    return next();
  }
  return requireAdminAuth(req, res, next);
};

export const createBackupRouter = ({
  backupDir = DEFAULT_BACKUP_DIR,
  listFiles = listBackupFiles,
  getLatest = getLatestBackupMeta,
  createBackup = createDatabaseBackup,
} = {}) => {
  const router = Router();

  router.get('/list', requireAdminAuth, async (req, res) => {
    try {
      const files = await listFiles(backupDir);
      return res.json({ success: true, data: files });
    } catch (error) {
      return sendServerError(req, res, error);
    }
  });

  router.post('/create', requireAdminAuth, async (req, res) => {
    try {
      const created = await createBackup({ backupDir });
      return res.status(201).json({ success: true, data: created });
    } catch (error) {
      return sendServerError(req, res, error);
    }
  });

  router.get('/latest-meta', requireAdminOrSyncToken, async (req, res) => {
    try {
      const latest = await getLatest(backupDir);
      if (!latest) {
        return res.status(404).json({ success: false, error: 'No backup files available' });
      }
      return res.json({ success: true, data: latest });
    } catch (error) {
      return sendServerError(req, res, error);
    }
  });

  router.get('/download/:filename', requireAdminOrSyncToken, async (req, res) => {
    try {
      const { filename } = req.params;
      if (!isSafeBackupFilename(filename)) {
        return res.status(400).json({ success: false, error: 'Invalid backup filename' });
      }
      const resolvedDir = path.resolve(backupDir);
      const filePath = path.resolve(resolvedDir, filename);
      if (!filePath.startsWith(`${resolvedDir}${path.sep}`) || !existsSync(filePath)) {
        return res.status(404).json({ success: false, error: 'Backup file not found' });
      }

      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      const stream = createReadStream(filePath);
      stream.on('error', (streamErr) => {
        if (!res.headersSent) {
          sendServerError(req, res, streamErr);
        } else {
          res.destroy(streamErr);
        }
      });
      res.on('close', () => {
        if (!stream.destroyed) {
          stream.destroy();
        }
      });
      return stream.pipe(res);
    } catch (error) {
      return sendServerError(req, res, error);
    }
  });

  return router;
};

export default createBackupRouter();
