import { bot } from './config/bot.js';
import { prisma, connectDatabase } from './database/prisma.js';
import { registerBotMenuCommands } from './config/commands.js';
import { loggerMiddleware } from './middlewares/logger.js';
import { logger } from './utils/logger.js';

import { bannedUserMiddleware } from './middlewares/bannedUser.js';
import { startApiServer } from './api/server.js';
import { KEYBOARD_BUTTONS } from './config/keyboards.js';
import {
  cleanupExpiredPayments,
  expireFreeTrials,
  expireSubscriptions,
} from './services/paymentService.js';
import { startExpiryReminderCron } from './services/subscriptionReminderService.js';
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
import {
  ingestEpisodeFromStorageComment,
  linkDiscussionPostToVideo,
  saveStorageMediaFromChannelPost,
} from './services/episodeService.js';
import {
  handleGroupServiceMessage,
  handleUnauthorizedGroupMedia,
} from './utils/groupModeration.js';

// Import Handlers
import {
  startCommandHandler,
  welcomeButtonHandler,
  infoButtonHandler,
  myChannelButtonHandler,
  checkSubscriptionButtonHandler,
  freeTrialButtonHandler,
  freeTrialEndedButtonHandler,
} from './handlers/commands/start.js';
import {
  helpCommandHandler,
  helpChannelHandler,
  helpThumbHandler,
  helpPayHandler,
  helpProfileHandler,
  helpSupportHandler,
  helpBackHandler,
} from './handlers/commands/help.js';
import { profileCommandHandler } from './handlers/commands/profile.js';
import {
  videoThumbnailCommandHandler,
  videoThumbnailButtonHandler,
  videoPageHandler,
  videoViewHandler,
  videoBackHandler,
} from './handlers/commands/videoThumbnail.js';
import {
  cancelPaymentButtonHandler,
  paymentCommandHandler,
  selectPlanHandler,
  verifyPaymentButtonHandler,
  paymentAdminHandler,
} from './handlers/commands/payment.js';
import { myChannelCommandHandler } from './handlers/commands/mychannel.js';
import { contactAdminHandler } from './handlers/commands/support.js';
import { textMessageHandler } from './handlers/messages/welcome.js';

// ១. ចុះឈ្មោះ Middlewares
bot.use(loggerMiddleware);
bot.use(bannedUserMiddleware);

// លុបសារ Join/Leave (new_chat_members / left_chat_member) ដោយស្វ័យប្រវត្តិក្នុងគ្រប់ Group/Discussion
bot.use(async (ctx, next) => {
  if (await handleGroupServiceMessage(ctx)) {
    return;
  }
  if (await handleUnauthorizedGroupMedia(ctx)) {
    return;
  }
  return next();
});

// ចាប់យក Auto-forwarded post ពី VIP/Storage Channel ទៅ Discussion Group ដើម្បីភ្ជាប់ Thread
// និងចាប់យក EP Video ដែល Admin ផ្ញើចូល Comment របស់ Storage Channel
bot.use(async (ctx, next) => {
  const fwdChatId =
    ctx.message?.forward_from_chat?.id || ctx.message?.forward_origin?.chat?.id;
  const fwdMsgId =
    ctx.message?.forward_from_message_id || ctx.message?.forward_origin?.message_id;

  if (ctx.message?.is_automatic_forward && fwdChatId && fwdMsgId) {
    await linkDiscussionPostToVideo(
      {
        mainChannelId: fwdChatId,
        channelMessageId: fwdMsgId,
        discussionChatId: ctx.chat?.id,
        discussionMessageId: ctx.message.message_id,
      },
      ctx.telegram
    ).catch((err) => logger.warn({ error: err.message }, '⚠️ មិនអាចភ្ជាប់ Discussion thread:'));
    return;
  }

  if (
    ctx.chat?.type !== 'private' &&
    (ctx.message?.video || ctx.message?.document) &&
    (ctx.message?.reply_to_message?.message_id || ctx.message?.message_thread_id)
  ) {
    await ingestEpisodeFromStorageComment(ctx.message, ctx.telegram).catch((err) =>
      logger.warn({ error: err.message }, '⚠️ មិនអាចរក្សាទុក EP ពី Storage Comment:')
    );
    return;
  }

  return next();
});

// ចាប់យកវីដេអូដែល upload/forward ចូល Storage Channel (Database Storage)
bot.on('channel_post', async (ctx) => {
  await saveStorageMediaFromChannelPost(ctx.channelPost).catch((err) =>
    logger.warn({ error: err.message }, '⚠️ មិនអាចរក្សាទុក Storage Media:')
  );
});

// ការពារកុំឱ្យ Bot ឆ្លើយតប Command ម៉ឺនុយ/ទិញ VIP នៅក្នុង Group/Discussion Chat (ទុកឱ្យដំណើរការតែក្នុង Private Chat)
bot.use(async (ctx, next) => {
  if (ctx.chat?.type && ctx.chat.type !== 'private' && ctx.message?.text?.trim().startsWith('/')) {
    await ctx.deleteMessage().catch(() => {});
    return;
  }
  return next();
});

// ២. ចុះឈ្មោះ Commands ទាំងអស់
bot.start(startCommandHandler);
bot.help(helpCommandHandler);
bot.command('profile', profileCommandHandler);
bot.command('video_thumbnail', videoThumbnailCommandHandler);
bot.command('video-thumbnail', videoThumbnailCommandHandler);
bot.command('payment', paymentCommandHandler);
bot.command('buy_channel', paymentCommandHandler);
bot.command('mychannel', myChannelCommandHandler);
bot.command('join_channel', myChannelCommandHandler);
bot.command('admin', contactAdminHandler);

// ៣. ចុះឈ្មោះ Button Callback Handlers (Inline Buttons)
bot.action('btn_welcome', welcomeButtonHandler);
bot.action('btn_info', infoButtonHandler);
bot.action('btn_my_channel', myChannelButtonHandler);
bot.action('btn_check_sub', checkSubscriptionButtonHandler);
bot.action('btn_view_plans', paymentCommandHandler);
bot.action('btn_thumb_yt', videoThumbnailButtonHandler);
bot.action('btn_thumb_help', videoThumbnailButtonHandler);
bot.action(/^vid_page:(\d+)$/, videoPageHandler);
bot.action(/^vid_view:(\d+):(\d+)$/, videoViewHandler);
bot.action(/^vid_back:(\d+)$/, videoBackHandler);
bot.action('vid_noop', (ctx) => ctx.answerCbQuery());
bot.action('btn_pay_admin', paymentAdminHandler);
bot.action('btn_free_trial', freeTrialButtonHandler);
bot.action('btn_free_trial_ended', freeTrialEndedButtonHandler);

// Callback Handlers សម្រាប់ជ្រើសរើស Plan និងផ្ទៀងផ្ទាត់ការបង់ប្រាក់
bot.action(/^pay_plan:/, selectPlanHandler);
bot.action(/^verify_pay:/, verifyPaymentButtonHandler);
bot.action(/^cancel_pay:/, cancelPaymentButtonHandler);

// Help Buttons Callback Handlers
bot.action('help_channel', helpChannelHandler);
bot.action('help_thumb', helpThumbHandler);
bot.action('help_pay', helpPayHandler);
bot.action('help_profile', helpProfileHandler);
bot.action('help_support', helpSupportHandler);
bot.action('help_back', helpBackHandler);

// ៤. ចុះឈ្មោះ Keyboard Button Handlers (Persistent Bottom Keyboard)
bot.hears(KEYBOARD_BUTTONS.MY_CHANNEL, myChannelCommandHandler);
bot.hears(KEYBOARD_BUTTONS.PAYMENT, paymentCommandHandler);
bot.hears(KEYBOARD_BUTTONS.PROFILE, profileCommandHandler);
bot.hears(KEYBOARD_BUTTONS.VIDEO_THUMBNAIL, videoThumbnailCommandHandler);
bot.hears(KEYBOARD_BUTTONS.HELP, helpCommandHandler);
bot.hears(KEYBOARD_BUTTONS.SUPPORT, contactAdminHandler);

// ៥. ចុះឈ្មោះ Message Handlers ទូទៅ
bot.on('text', textMessageHandler);

// ៦. គ្រប់គ្រង Errors ទូទៅ (Error Handling)
bot.catch((err, ctx) => {
  logger.error({ err, updateType: ctx?.updateType }, '❌ មានបញ្ហា Error កើតឡើងចំពោះ Update');
});

// ៧. ចាប់ផ្ដើមដំណើរការ Bot និង REST API Server
const launchBot = async () => {
  try {
    logger.info('🔄 កំពុងពិនិត្យការតភ្ជាប់ Database...');
    await connectDatabase();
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
    startApiServer(apiPort);

    // ពិនិត្យ និងសម្អាត Payment ដែលផុតកំណត់ពេលចាប់ផ្ដើម និងរៀងរាល់ ១ នាទីម្ដង
    await cleanupExpiredPayments();
    const cleanupTimer = setInterval(() => {
      cleanupExpiredPayments();
    }, 60 * 1000);
    cleanupTimer.unref();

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

    // 🔔 រំលឹក User ដែលកញ្ចប់ MONTHLY នឹងផុតកំណត់ (រៀងរាល់ថ្ងៃ ម៉ោង ៩:០០)
    if (String(process.env.SUBSCRIPTION_REMINDER_ENABLED ?? 'true').toLowerCase() !== 'false') {
      startExpiryReminderCron({ hour: Number(process.env.SUBSCRIPTION_REMINDER_HOUR) || 9 });
    }

    logger.info('📋 កំពុងចុះឈ្មោះ Telegram Commands Menu...');
    await registerBotMenuCommands(bot);

    logger.info('🚀 កំពុងដំណើរការ Telegram Bot...');
    // ⚠️ Telegraf 4៖ `launch()` ជា long-polling loop ដែលមិន resolve
    // ដូច្នេះមិនត្រូវ `await` ទេ (បើ await នោះ log ជោគជ័យខាងក្រោមនឹងមិនដែលពុះឡើយ)។
    // getMe មុន ដើម្បីធានាថា Token ត្រឹមត្រូវ និងបំពេញ botInfo សម្រាប់ /api/health។
    bot.botInfo = await bot.telegram.getMe();
    bot.launch().catch((error) => {
      if (error.response?.error_code === 401) {
        logger.fatal('❌ BOT TOKEN មិនត្រឹមត្រូវ! សូមពិនិត្យមើល Token ក្នុងឯកសារ .env ម្តងទៀត។');
      } else {
        logger.error({ err: error }, '❌ បរាជ័យក្នុងការ Launch Bot');
      }
    });
    logger.info(
      { botUsername: bot.botInfo.username },
      '✅ Bot បានដំណើរការជោគជ័យ និងកំពុងរង់ចាំទទួលសារ (Listening)...'
    );
  } catch (error) {
    if (error.response?.error_code === 401) {
      logger.fatal('❌ BOT TOKEN មិនត្រឹមត្រូវ! សូមពិនិត្យមើល Token ក្នុងឯកសារ .env ម្តងទៀត។');
    } else {
      logger.error({ err: error }, '❌ បរាជ័យក្នុងការ Launch Bot');
    }
  }
};

launchBot();

// Graceful Stop ពេលបិទកម្មវិធី (Ctrl+C ឬ Kill Process)
const gracefulShutdown = async (signal) => {
  logger.info({ signal }, '🛑 ទទួលបានសញ្ញា — កំពុងបិទ Bot និងផ្ដាច់ Database...');
  bot.stop(signal);
  await stopJobQueue().catch(() => {});
  await prisma.$disconnect();
  logger.info('👋 បានបិទប្រព័ន្ធដោយសុវត្ថិភាព។');
  process.exit(0);
};

process.once('SIGINT', () => gracefulShutdown('SIGINT'));
process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
