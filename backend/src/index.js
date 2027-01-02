import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

import { bot } from './config/bot.js';
import { prisma, connectDatabase } from './database/prisma.js';
import { registerBotMenuCommands } from './config/commands.js';
import { logger } from './utils/logger.js';
import { registerBotHandlers } from './botHandlers.js';

import { startApiServer } from './api/server.js';
import {
  cleanupExpiredPayments,
  expireFreeTrials,
  expireSubscriptions,
  purgeNonVipMembersFromVipChats,
  pollPendingBakongPayments,
  resolvePaymentProvider,
} from './services/paymentService.js';
import { createFulfillActivatedPaymentUseCase } from './application/use-cases/fulfillActivatedPayment.js';
import {
  prismaPaymentUserRepository,
  prismaUserStateStore,
} from './infrastructure/persistence/prisma/paymentRepository.js';
import { telegramPaymentNotifier } from './infrastructure/telegram/telegramPaymentNotifier.js';
import { startExpiryReminderCron } from './services/subscriptionReminderService.js';
import { loadSupportSettingsFromDb } from './services/supportSettingsService.js';
import { startJobQueue, registerJobWorkers, stopJobQueue } from './services/jobQueue.js';
import {
  deleteTelegramVideoPosts,
  migrateSubscribersToNewChannel,
  postVideoToTargets,
  repostMissingVideosToChannel,
  seedDefaultChannelsIfEmpty,
  loadActiveChannelsFromDb,
  checkAllChannelsHealth,
  updateTelegramVideoPosts,
} from './services/channelService.js';

// ចុះឈ្មោះ Middlewares, Commands និង Handlers ទាំងអស់
registerBotHandlers(bot);

// ៧. ចាប់ផ្ដើមដំណើរការ Bot និង REST API Server
const launchBot = async () => {
  try {
    await connectDatabase();
    await loadSupportSettingsFromDb();
    await seedDefaultChannelsIfEmpty();
    await loadActiveChannelsFromDb();
    await checkAllChannelsHealth();
    const channelHealthTimer = setInterval(() => {
      checkAllChannelsHealth();
    }, 5 * 60 * 1000);
    channelHealthTimer.unref();

    // 🧵 ចាប់ផ្ដើម Job Queue (pg-boss) សម្រាប់ Video និង Channel Sync នៅ Background
    await startJobQueue();
    await registerJobWorkers({
      onVideoPost: async (payload) => {
        await postVideoToTargets({
          thumbnailId: payload.thumbnailId,
          videoTitle: payload.videoTitle,
          videoThumbnail: payload.videoThumbnail,
          description: payload.description,
          status: payload.status,
          sendAs: payload.sendAs,
          targets: payload.targets,
        });
      },
      onVideoUpdate: async (payload) => {
        await updateTelegramVideoPosts(payload);
      },
      onVideoDelete: async (payload) => {
        await deleteTelegramVideoPosts(payload.sentPosts || []);
      },
      onChannelSync: async (payload) => {
        await repostMissingVideosToChannel(payload);
      },
      onChannelMigrate: async (payload) => {
        await migrateSubscribersToNewChannel(payload.newChannelId);
      },
    });

    // ដំណើរការ REST API សម្រាប់ Admin Dashboard
    const apiPort = process.env.PORT || 5000;
    apiServer = startApiServer(apiPort);

    // ពិនិត្យ និងសម្អាត Payment ដែលផុតកំណត់ពេលចាប់ផ្ដើម និងរៀងរាល់ ១ នាទីម្ដង
    await cleanupExpiredPayments();
    const cleanupTimer = setInterval(() => {
      cleanupExpiredPayments();
    }, 60 * 1000);
    cleanupTimer.unref();

    // 💳 ពិនិត្យការបង់ប្រាក់ Bakong KHQR (Default = 0 គឺប្រើប៊ូតុង "✅ ពិនិត្យការបង់ប្រាក់" ដើម្បីសន្សំ Quota 100 req/day)
    if (resolvePaymentProvider() === 'bakong_direct') {
      const pollIntervalSec = Number(process.env.BAKONG_POLL_INTERVAL_SECONDS || 0);
      if (Number.isFinite(pollIntervalSec) && pollIntervalSec > 0) {
        const fulfillBakongPayment = createFulfillActivatedPaymentUseCase({
          userRepo: prismaPaymentUserRepository,
          stateStore: prismaUserStateStore,
          notifier: telegramPaymentNotifier,
        });
        const bakongPollTimer = setInterval(() => {
          pollPendingBakongPayments({ fulfillOrder: fulfillBakongPayment }).catch(() => {});
        }, Math.max(10, pollIntervalSec) * 1000);
        bakongPollTimer.unref();
        logger.info({ pollIntervalSec }, 'Bakong Direct auto-polling enabled');
      } else {
        logger.info('Bakong Direct enabled in manual-verify mode (auto-polling disabled to save 100 req/day quota)');
      }
    }

    // កត់ត្រា Subscription ដែលផុតកំណត់ជា EXPIRED រៀងរាល់ ១ ម៉ោង (ដើម្បីឱ្យស្ថិតិ VIP ត្រឹមត្រូវ)
    await expireSubscriptions();
    const expiryTimer = setInterval(() => {
      expireSubscriptions();
    }, 60 * 60 * 1000);
    expiryTimer.unref();

    // 🎁 ពិនិត្យ Free Trial ១ ថ្ងៃដែលផុតកំណត់ រៀងរាល់ ៥ នាទីម្ដង ហើយដកចេញពី VIP Channel/Group ដោយស្វ័យប្រវត្តិ
    await expireFreeTrials();
    const trialExpiryTimer = setInterval(() => {
      expireFreeTrials();
    }, 5 * 60 * 1000);
    trialExpiryTimer.unref();

    // 🧹 ស្កេន និងដក Free/Expired Users ចេញពី VIP Channel/Group រៀងរាល់ ១០ នាទីម្ដង
    purgeNonVipMembersFromVipChats().catch(() => {});
    const vipPurgeTimer = setInterval(() => {
      purgeNonVipMembersFromVipChats().catch(() => {});
    }, 10 * 60 * 1000);
    vipPurgeTimer.unref();

    // 🔔 រំលឹក User ដែលកញ្ចប់ MONTHLY នឹងផុតកំណត់ (រៀងរាល់ថ្ងៃ ម៉ោង ៩:០០)
    if (String(process.env.SUBSCRIPTION_REMINDER_ENABLED ?? 'true').toLowerCase() !== 'false') {
      const rawHour = process.env.SUBSCRIPTION_REMINDER_HOUR;
      const parsedHour = Number(rawHour);
      const reminderHour =
        rawHour !== undefined && rawHour !== '' && Number.isFinite(parsedHour) ? parsedHour : 9;
      startExpiryReminderCron({ hour: reminderHour });
    }

    await registerBotMenuCommands(bot);

    // ⚠️ Telegraf 4៖ `launch()` ជា long-polling loop ដែលមិន resolve
    // ដូច្នេះមិនត្រូវ `await` ទេ (បើ await នោះ log ជោគជ័យខាងក្រោមនឹងមិនដែលពុះឡើយ)។
    // getMe មុន ដើម្បីធានាថា Token ត្រឹមត្រូវ និងបំពេញ botInfo សម្រាប់ /api/health។
    bot.botInfo = await bot.telegram.getMe();
    bot.launch({
      allowedUpdates: ['message', 'callback_query', 'chat_member', 'my_chat_member', 'chat_join_request'],
    }).catch((error) => {
      if (error.response?.error_code === 401) {
        logger.fatal('Invalid BOT_TOKEN. Please check BOT_TOKEN in .env and try again.');
      } else {
        logger.error({ err: error }, 'Failed to launch bot');
      }
    });
    logger.info(
      { botUsername: bot.botInfo.username },
      'Telegram bot started and listening for updates'
    );
  } catch (error) {
    if (error.response?.error_code === 401) {
      logger.fatal('Invalid BOT_TOKEN. Please check BOT_TOKEN in .env and try again.');
    } else {
      logger.error({ err: error }, 'Failed to launch bot');
    }
  }
};

let apiServer = null;

launchBot();

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception — shutting down');
  process.exit(1);
});

// Graceful Stop ពេលបិទកម្មវិធី (Ctrl+C ឬ Kill Process)
const gracefulShutdown = async (signal) => {
  logger.info({ signal }, 'Shutdown signal received — stopping bot and disconnecting database...');
  try {
    bot.stop(signal);
  } catch {
    // Bot may not be running yet during early startup/shutdown
  }
  if (apiServer) {
    await new Promise((resolve) => apiServer.close(() => resolve()));
  }
  await stopJobQueue().catch(() => {});
  await prisma.$disconnect();
  logger.info('Shutdown complete.');
  process.exit(0);
};

process.once('SIGINT', () => gracefulShutdown('SIGINT'));
process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
