import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import pinoHttp from 'pino-http';
import { randomUUID } from 'node:crypto';
import authRouter from './routes/auth.js';
import usersRouter from './routes/users.js';
import thumbnailsRouter from './routes/thumbnails.js';
import statsRouter from './routes/stats.js';
import paymentRouter from './routes/payment.js';
import backupRouter from './routes/backup.js';
import channelsRouter from './routes/channels.js';
import promotionsRouter from './routes/promotions.js';
import settingsRouter from './routes/settings.js';
import logsRouter from './routes/logs.js';
import { pushLogEntry } from '../services/logBufferService.js';
import { requireAdminAuth } from '../middlewares/auth.js';
import { prisma } from '../database/prisma.js';
import { bot } from '../config/bot.js';
import { getJobQueueState } from '../services/jobQueue.js';
import { logger } from '../utils/logger.js';

/**
 * F21 — Strict CORS in production.
 * ក្នុង production ត្រូវកំណត់ CORS_ORIGIN ជាក់លាក់។ បើទទេ ➜ បដិសេធគ្រប់ cross-origin request។
 */
export const resolveCorsOrigin = () => {
  const allowList = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (allowList.length > 0) return allowList;
  // ក្នុង dev/test អនុញ្ញាតទាំងអស់ ដើម្បីកុំឱ្យរំខានការអភិវឌ្ឍ
  if (process.env.NODE_ENV === 'production') return false;
  return true;
};

const createHttpLogger = () =>
  pinoHttp({
    level: process.env.LOG_LEVEL || 'info',
    genReqId: (req, res) => {
      const id = req.headers['x-request-id'] || randomUUID();
      res.setHeader('x-request-id', id);
      return id;
    },
    // មិនកត់ត្រា header សម្ងាត់
    redact: ['req.headers.authorization', 'req.headers["x-webhook-secret"]'],
    customLogLevel: (req, res, err) => {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    customSuccessMessage: (req, res) => `${req.method} ${req.url} → ${res.statusCode}`,
  });

/**
 * Health check — ពិនិត្យ Database និង Bot (F22)
 */
export const buildHealthPayload = async () => {
  const startedAt = Date.now();
  const checks = { database: 'unknown', bot: 'unknown', jobQueue: 'unknown' };

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = 'ok';
  } catch (error) {
    checks.database = `error: ${error.message}`;
  }

  try {
    // Telegraf ដាក់ botInfo លើ `bot.botInfo` (មិនមែន `bot.telegram.botInfo`) — ត្រូវពិនិត្យទាំងពីរ
    const me = bot?.botInfo || bot?.telegram?.botInfo;
    checks.bot = me?.username ? `ok: @${me.username}` : 'not_ready';
  } catch {
    checks.bot = 'not_ready';
  }

  const queue = getJobQueueState();
  checks.jobQueue = queue.ready ? `ok (${queue.workers} workers)` : 'disabled';

  const healthy = checks.database === 'ok';

  return {
    status: healthy ? 'ok' : 'degraded',
    service: 'Telegram Bot & Admin API',
    checks,
    uptimeSeconds: Math.round(process.uptime()),
    latencyMs: Date.now() - startedAt,
    timestamp: new Date().toISOString(),
  };
};

/**
 * បង្កើត Express app សម្រាប់ Admin REST API
 * @param {object} [options]
 * @param {boolean} [options.rateLimit] - បង្ខំបើក/បិទ Rate Limit (default: បើក លើកលែងពេលរត់ test)
 * @param {boolean} [options.httpLogging] - បង្ខំបើក/បិទ HTTP logging
 */
export const createApiApp = ({ rateLimit: rateLimitOption, httpLogging } = {}) => {
  const app = express();

  // នៅក្រោយ Reverse Proxy (ALB/Nginx) ត្រូវអាន IP ពិតពី X-Forwarded-For។
  // បើមិនកំណត់ គ្រប់ client មាន IP តែមួយ (របស់ proxy) → rate limit រាប់រួមគ្នា
  // ហើយ user ពិតប្រាកដនឹងជួប 429 ទាំងអស់គ្នា។
  const trustProxy = (process.env.TRUST_PROXY || '').trim();
  if (trustProxy && trustProxy.toLowerCase() !== 'true' && trustProxy.toLowerCase() !== 'false') {
    app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
  } else if (trustProxy.toLowerCase() === 'true') {
    logger.warn(
      'TRUST_PROXY=true is not accepted because it allows IP spoofing; set it to a hop count such as 1'
    );
  }

  // Node test runner កំណត់ NODE_TEST_CONTEXT — បិទ Rate Limit ដើម្បីកុំឱ្យ test ប៉ះ 429
  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);
  const enableRateLimit = rateLimitOption ?? !isTestEnv;

  // F21 — Security headers
  // contentSecurityPolicy បិទ ព្រោះ API ផ្ញើតែ JSON (frontend ដាច់ដោយឡែក)
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: false }));

  // F21 — CORS whitelist
  const corsOrigin = resolveCorsOrigin();
  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
    })
  );

  // F22 — Request ID គ្រប់ request (សម្រាប់ trace) — ត្រូវមានទោះបិទ logging
  app.use((req, res, next) => {
    const id = req.headers['x-request-id'] || randomUUID();
    req.id = id;
    res.setHeader('x-request-id', id);
    next();
  });

  // F22 — Structured logging ជាមួយ request ID
  const wantLogging = httpLogging ?? !isTestEnv;
  if (wantLogging) app.use(createHttpLogger());

  // Webhook ត្រូវការ raw body សម្រាប់ HMAC (បើមាន header signature) — ដូច្នេះរក្សា rawBody
  app.use(
    express.json({
      limit: '16mb',
      verify: (req, res, buf) => {
        if (req.originalUrl?.includes('/api/payment/webhook')) {
          req.rawBody = buf?.toString('utf8') || '';
        }
      },
    })
  );

  // Health check (Public) — ដាក់មុន Rate Limit ដើម្បីកុំឱ្យ monitoring ជួប 429
  app.get('/api/health', async (req, res) => {
    try {
      const payload = await buildHealthPayload();
      res.status(payload.status === 'ok' ? 200 : 503).json(payload);
    } catch (error) {
      res.status(503).json({ status: 'error', error: error.message });
    }
  });

  // 🚦 Rate limiting — ការពារ brute force និង abuse
  if (enableRateLimit) {
    const apiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
      message: { success: false, error: 'សំណើច្រើនពេក សូមរង់ចាំមួយភ្លែត' },
    });

    const loginLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 5,
      standardHeaders: true,
      legacyHeaders: false,
      // រាប់តែការព្យាយាមបរាជ័យ — admin ដែល login ត្រូវមិនត្រូវបានរារាំង
      skipSuccessfulRequests: true,
      message: { success: false, error: 'ព្យាយាមចូលច្រើនដងពេក សូមរង់ចាំ ១៥ នាទី' },
    });

    app.use('/api', apiLimiter);
    app.use('/api/auth/login', loginLimiter);
  }

  // Auth Routes
  app.use('/api/auth', authRouter);

  // កត់ត្រាសកម្មភាព Admin API ចូល Logs Buffer (មិនរាប់ការ polling GET /api/logs)
  app.use('/api', (req, res, next) => {
    const startedAt = Date.now();
    res.on('finish', () => {
      const pathOnly = (req.originalUrl || req.url || '').split('?')[0];
      if (pathOnly === '/api/health' || pathOnly.startsWith('/api/logs')) return;
      if (req.method === 'GET' && !pathOnly.startsWith('/api/backup/download')) return;
      const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
      pushLogEntry({
        level,
        message: `Admin ${req.method} ${pathOnly} -> ${res.statusCode} (${Date.now() - startedAt}ms)`,
        meta: {
          category: pathOnly.startsWith('/api/payment/webhook') ? 'TOOL' : 'ADMIN',
          method: req.method,
          path: pathOnly,
          statusCode: res.statusCode,
          adminUsername: req.admin?.username || undefined,
        },
      });
    });
    next();
  });

  // Mount Protected Admin API Routes
  app.use('/api/users', requireAdminAuth, usersRouter);
  app.use('/api/thumbnails', requireAdminAuth, thumbnailsRouter);
  app.use('/api/stats', requireAdminAuth, statsRouter);
  app.use('/api/channels', requireAdminAuth, channelsRouter);
  app.use('/api/promotions', requireAdminAuth, promotionsRouter);
  app.use('/api/settings', requireAdminAuth, settingsRouter);
  app.use('/api/logs', requireAdminAuth, logsRouter);

  // Payment Routes (/webhook is public, admin endpoints are protected inside router)
  app.use('/api/payment', paymentRouter);

  // Backup & Windows Auto-Sync Routes
  app.use('/api/backup', backupRouter);

  // Unknown API route → JSON 404 (ជំនួស HTML)
  app.use('/api', (req, res) => {
    res.status(404).json({ success: false, error: 'រកមិនឃើញ API endpoint នេះទេ' });
  });

  // Central error handler — មិនលេច stack trace ក្នុង production
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = Number(err.status || err.statusCode) || 500;
    if (req.log) req.log.error({ err }, 'Unhandled API error');
    else logger.error({ err }, 'Unhandled API error');

    res.status(status).json({
      success: false,
      error: status >= 500 && process.env.NODE_ENV === 'production' ? 'មានបញ្ហាខាងក្នុង system' : err.message,
      requestId: req.id,
    });
  });

  return app;
};

export const startApiServer = (port = process.env.PORT || 5000) => {
  const app = createApiApp();
  return app.listen(port, () => {
    logger.info({ port }, 'Admin REST API server listening');
  });
};
