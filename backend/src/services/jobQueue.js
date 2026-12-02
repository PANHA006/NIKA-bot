import { PgBoss } from 'pg-boss';

/**
 * Background Job Queue (pg-boss) — ប្រើ PostgreSQL ដែលមានស្រាប់
 * គោលបំណង៖ ការផ្ញើសារទៅ User ច្រើន (Broadcast / Video) មិនត្រូវរត់ក្នុង HTTP Request ទេ។
 *
 * ⚠️ Module នេះមិនភ្ជាប់ Database ពេល Import ឡើយ — ត្រូវហៅ startJobQueue() ដោយដៃ។
 */

export const BROADCAST_QUEUE = 'broadcast.send';
export const VIDEO_POST_QUEUE = 'video.post';
export const CHANNEL_SYNC_QUEUE = 'channel.sync_videos';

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
    console.warn('⚠️ JOB_QUEUE_ENABLED=false — ប្រព័ន្ធនឹងផ្ញើសារបែប Synchronous');
    return null;
  }

  if (!connectionString) {
    console.warn('⚠️ គ្មាន DATABASE_URL — មិនអាចចាប់ផ្ដើម Job queue បានទេ');
    return null;
  }

  state.starting = (async () => {
    try {
      const boss = bossFactory({ connectionString, schema: 'pgboss' });
      boss.on('error', (error) => console.error('❌ pg-boss error:', error.message));

      await boss.start();
      await boss.createQueue(BROADCAST_QUEUE);
      await boss.createQueue(VIDEO_POST_QUEUE);
      await boss.createQueue(CHANNEL_SYNC_QUEUE);

      state.boss = boss;
      state.ready = true;
      console.log('🧵 Job Queue (pg-boss) ដំណើរការរួចរាល់');
      return boss;
    } catch (error) {
      console.error('⚠️ មិនអាចចាប់ផ្ដើម Job Queue បានទេ:', error.message);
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
export const registerJobWorkers = async ({ onBroadcast, onVideoPost, onChannelSync } = {}) => {
  if (!state.ready || !state.boss) return false;

  try {
    if (typeof onBroadcast === 'function') {
      const id = await state.boss.work(BROADCAST_QUEUE, { batchSize: 1 }, async (jobs) => {
        for (const job of jobs) {
          await onBroadcast(job.data);
        }
      });
      state.workerIds.push(id);
    }

    if (typeof onVideoPost === 'function') {
      const id = await state.boss.work(VIDEO_POST_QUEUE, { batchSize: 1 }, async (jobs) => {
        for (const job of jobs) {
          await onVideoPost(job.data);
        }
      });
      state.workerIds.push(id);
    }

    if (typeof onChannelSync === 'function') {
      const id = await state.boss.work(CHANNEL_SYNC_QUEUE, { batchSize: 1 }, async (jobs) => {
        for (const job of jobs) {
          await onChannelSync(job.data);
        }
      });
      state.workerIds.push(id);
    }

    console.log('👷 Job Workers ចុះឈ្មោះរួចរាល់');
    return true;
  } catch (error) {
    console.error('❌ មិនអាចចុះឈ្មោះ Job Worker បានទេ:', error.message);
    return false;
  }
};

/**
 * Object ដែល Route ហៅ — អនុញ្ញាតឱ្យ Test ជំនួស Method បាន (monkey-patch)
 */
export const jobQueue = {
  isReady: () => state.ready,

  enqueueBroadcast: async (payload) => {
    if (!state.ready || !state.boss) return null;
    return state.boss.send(BROADCAST_QUEUE, payload, defaultJobOptions());
  },

  enqueueVideoPost: async (payload) => {
    if (!state.ready || !state.boss) return null;
    return state.boss.send(VIDEO_POST_QUEUE, payload, defaultJobOptions());
  },

  enqueueChannelSync: async (payload) => {
    if (!state.ready || !state.boss) return null;
    return state.boss.send(CHANNEL_SYNC_QUEUE, payload, defaultJobOptions());
  },
};

export const stopJobQueue = async () => {
  if (!state.boss) return;
  try {
    await state.boss.stop({ graceful: true, wait: true });
    console.log('🧵 Job Queue បានបិទដោយសុវត្ថិភាព');
  } catch (error) {
    console.warn('⚠️ មិនអាចបិទ Job Queue បានទេ:', error.message);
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
