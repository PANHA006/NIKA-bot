import { PgBoss } from 'pg-boss';
import { logger } from '../utils/logger.js';


/**
 * Background Job Queue (pg-boss) — ប្រើ PostgreSQL ដែលមានស្រាប់
 * គោលបំណង៖ ការផ្ញើសារទៅ User ច្រើន (Broadcast / Video) មិនត្រូវរត់ក្នុង HTTP Request ទេ។
 *
 * ⚠️ Module នេះមិនភ្ជាប់ Database ពេល Import ឡើយ — ត្រូវហៅ startJobQueue() ដោយដៃ។
 */

export const VIDEO_POST_QUEUE = 'video.post';
export const VIDEO_UPDATE_QUEUE = 'video.update_posts';
export const VIDEO_DELETE_QUEUE = 'video.delete_posts';
export const CHANNEL_SYNC_QUEUE = 'channel.sync_videos';
export const CHANNEL_MIGRATE_QUEUE = 'channel.migrate_vip';

const state = {
  boss: null,
  ready: false,
  starting: null,
  workerIds: [],
};

const isEnabled = () =>
  String(process.env.JOB_QUEUE_ENABLED ?? 'true').toLowerCase() !== 'false';

const defaultJobOptions = () => ({
  retryLimit: 3,
  retryDelay: 30,
  retryBackoff: true,
  expireInSeconds: 3600,
});

/**
 * ចាប់ផ្ដើម pg-boss និងបង្កើត Queues
 * @returns {Promise<PgBoss|null>}
 */
export const startJobQueue = async ({
  connectionString = process.env.DATABASE_URL,
  bossFactory = (options) => new PgBoss(options),
} = {}) => {
  if (state.ready) return state.boss;
  if (state.starting) return state.starting;

  if (!isEnabled()) {
    logger.warn('JOB_QUEUE_ENABLED=false — running bulk jobs synchronously');
    return null;
  }

  if (!connectionString) {
    logger.warn('DATABASE_URL missing — cannot start job queue');
    return null;
  }

  state.starting = (async () => {
    let boss = null;
    try {
      boss = bossFactory({ connectionString, schema: 'pgboss' });
      boss.on('error', (error) => logger.error({ error: error.message }, 'pg-boss error:'));

      await boss.start();
      await boss.createQueue(VIDEO_POST_QUEUE);
      await boss.createQueue(VIDEO_UPDATE_QUEUE);
      await boss.createQueue(VIDEO_DELETE_QUEUE);
      await boss.createQueue(CHANNEL_SYNC_QUEUE);
      await boss.createQueue(CHANNEL_MIGRATE_QUEUE);

      state.boss = boss;
      state.ready = true;
      logger.info('Job Queue (pg-boss) started');
      return boss;
    } catch (error) {
      logger.error({ error: error.message }, 'Failed to start job queue:');
      if (boss) {
        await boss.stop({ graceful: false }).catch(() => {});
      }
      state.boss = null;
      state.ready = false;
      return null;
    } finally {
      state.starting = null;
    }
  })();

  return state.starting;
};

/**
 * ចុះឈ្មោះ Worker សម្រាប់ Queue ទាំងពីរ
 * @param {object} handlers
 * @param {(payload: object) => Promise<void>} handlers.onBroadcast
 * @param {(payload: object) => Promise<void>} handlers.onVideoPost
 */
export const registerJobWorkers = async ({
  onVideoPost,
  onVideoUpdate,
  onVideoDelete,
  onChannelSync,
  onChannelMigrate,
} = {}) => {
  if (!state.ready || !state.boss) return false;

  try {
    const handlers = [
      [VIDEO_POST_QUEUE, onVideoPost],
      [VIDEO_UPDATE_QUEUE, onVideoUpdate],
      [VIDEO_DELETE_QUEUE, onVideoDelete],
      [CHANNEL_SYNC_QUEUE, onChannelSync],
      [CHANNEL_MIGRATE_QUEUE, onChannelMigrate],
    ];

    for (const [queueName, handler] of handlers) {
      if (typeof handler !== 'function') continue;
      const id = await state.boss.work(queueName, { batchSize: 1 }, async (jobs) => {
        for (const job of jobs) {
          await handler(job.data);
        }
      });
      state.workerIds.push(id);
    }

    logger.info('Job workers registered');
    return true;
  } catch (error) {
    logger.error({ error: error.message }, 'Failed to register job workers:');
    return false;
  }
};

/**
 * Object ដែល Route ហៅ — អនុញ្ញាតឱ្យ Test ជំនួស Method បាន (monkey-patch)
 */
export const jobQueue = {
  isReady: () => state.ready,

  enqueueVideoPost: async (payload) => {
    if (!state.ready || !state.boss) return null;
    return state.boss.send(VIDEO_POST_QUEUE, payload, defaultJobOptions());
  },

  enqueueVideoUpdate: async (payload) => {
    if (!state.ready || !state.boss) return null;
    return state.boss.send(VIDEO_UPDATE_QUEUE, payload, defaultJobOptions());
  },

  enqueueVideoDelete: async (payload) => {
    if (!state.ready || !state.boss) return null;
    return state.boss.send(VIDEO_DELETE_QUEUE, payload, defaultJobOptions());
  },

  enqueueChannelSync: async (payload) => {
    if (!state.ready || !state.boss) return null;
    return state.boss.send(CHANNEL_SYNC_QUEUE, payload, defaultJobOptions());
  },

  enqueueChannelMigration: async (payload) => {
    if (!state.ready || !state.boss) return null;
    return state.boss.send(CHANNEL_MIGRATE_QUEUE, payload, defaultJobOptions());
  },
};

export const stopJobQueue = async () => {
  if (state.starting) {
    await state.starting.catch(() => {});
  }
  if (!state.boss) return;
  try {
    await state.boss.stop({ graceful: true, wait: true });
    logger.info('Job queue stopped gracefully');
  } catch (error) {
    logger.warn({ error: error.message }, 'Error stopping job queue:');
  } finally {
    state.boss = null;
    state.ready = false;
    state.workerIds = [];
  }
};

export const getJobQueueState = () => ({
  ready: state.ready,
  workers: state.workerIds.length,
});
