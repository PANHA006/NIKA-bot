import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import authRouter from './routes/auth.js';
import usersRouter from './routes/users.js';
import thumbnailsRouter from './routes/thumbnails.js';
import statsRouter from './routes/stats.js';
import paymentRouter from './routes/payment.js';
import broadcastRouter from './routes/broadcast.js';
import channelsRouter from './routes/channels.js';
import { requireAdminAuth } from '../middlewares/auth.js';

/**
 * បង្កើត Express app សម្រាប់ Admin REST API
 * @param {object} [options]
 * @param {boolean} [options.rateLimit] - បង្ខំបើក/បិទ Rate Limit (default: បើក លើកលែងពេលរត់ test)
 */
export const createApiApp = ({ rateLimit: rateLimitOption } = {}) => {
  const app = express();

  // Node test runner កំណត់ NODE_TEST_CONTEXT — បិទ Rate Limit ដើម្បីកុំឱ្យ test ប៉ះ 429
  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);
  const enableRateLimit = rateLimitOption ?? !isTestEnv;

  // Middlewares
  const corsOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use(corsOrigins.length > 0 ? cors({ origin: corsOrigins }) : cors());
  app.use(express.json({ limit: '5mb' }));

  // Health check (Public) — ដាក់មុន Rate Limit ដើម្បីកុំឱ្យ monitoring ជួប 429
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'Telegram Bot & Admin API' });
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

  // Mount Protected Admin API Routes
  app.use('/api/users', requireAdminAuth, usersRouter);
  app.use('/api/thumbnails', requireAdminAuth, thumbnailsRouter);
  app.use('/api/stats', requireAdminAuth, statsRouter);
  app.use('/api/broadcast', requireAdminAuth, broadcastRouter);
  app.use('/api/channels', requireAdminAuth, channelsRouter);

  // Payment Routes (/webhook is public, admin endpoints are protected inside router)
  app.use('/api/payment', paymentRouter);

  return app;
};

export const startApiServer = (port = process.env.PORT || 5000) => {
  const app = createApiApp();
  return app.listen(port, () => {
    console.log(`🌐 Admin REST API Server កំពុងដំណើរការលើ http://localhost:${port}`);
  });
};
