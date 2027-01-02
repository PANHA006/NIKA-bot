import { KEYBOARD_BUTTONS } from './config/keyboards.js';
import { loggerMiddleware } from './middlewares/logger.js';
import { bannedUserMiddleware } from './middlewares/bannedUser.js';
import { logger } from './utils/logger.js';
import { createVipChatMemberGuard } from './handlers/vipChatGuard.js';
import { createVipJoinRequestHandler } from './handlers/vipJoinRequest.js';
import {
  ingestEpisodeFromStorageComment,
  linkDiscussionPostToVideo,
  saveStorageMediaFromChannelPost,
} from './services/episodeService.js';
import {
  handleGroupServiceMessage,
  handleUnauthorizedGroupMedia,
} from './utils/groupModeration.js';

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
import { contactAdminHandler, shareCommandHandler } from './handlers/commands/support.js';
import { textMessageHandler } from './handlers/messages/welcome.js';

const registeredBots = new WeakSet();

/**
 * ចុះឈ្មោះ Middlewares, Commands, Actions និង Membership Handlers ទាំងអស់លើ Telegraf bot
 * ប្រើរួមគ្នាទាំង Local (Long Polling) និង Vercel Serverless (Webhook)។
 * @param {import('telegraf').Telegraf} targetBot
 */
export const registerBotHandlers = (targetBot) => {
  if (!targetBot || registeredBots.has(targetBot)) return targetBot;
  registeredBots.add(targetBot);

  // ១. Middlewares
  // ការពារករណី callback_query ផុតកំណត់ (ឧ. Cold Start ឬ Queue ចាស់) កុំឱ្យគាំង Handler
  targetBot.use(async (ctx, next) => {
    if (typeof ctx.answerCbQuery === 'function') {
      const originalAnswerCbQuery = ctx.answerCbQuery.bind(ctx);
      ctx.answerCbQuery = async (...args) => {
        try {
          return await originalAnswerCbQuery(...args);
        } catch (err) {
          const msg = String(err?.description || err?.message || '');
          if (/query is too old|query ID is invalid/i.test(msg)) {
            return false;
          }
          throw err;
        }
      };
    }
    return next();
  });

  targetBot.use(loggerMiddleware);
  targetBot.use(bannedUserMiddleware);

  targetBot.use(async (ctx, next) => {
    if (await handleGroupServiceMessage(ctx)) {
      return;
    }
    if (await handleUnauthorizedGroupMedia(ctx)) {
      return;
    }
    return next();
  });

  targetBot.use(async (ctx, next) => {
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
      ).catch((err) => logger.warn({ error: err.message }, 'Could not link discussion thread:'));
      return;
    }

    if (
      ctx.chat?.type !== 'private' &&
      (ctx.message?.video || ctx.message?.document) &&
      (ctx.message?.reply_to_message?.message_id || ctx.message?.message_thread_id)
    ) {
      await ingestEpisodeFromStorageComment(ctx.message, ctx.telegram).catch((err) =>
        logger.warn({ error: err.message }, 'Could not save EP from storage comment:')
      );
      return;
    }

    return next();
  });

  targetBot.on('channel_post', async (ctx) => {
    await saveStorageMediaFromChannelPost(ctx.channelPost).catch((err) =>
      logger.warn({ error: err.message }, 'Could not save storage media:')
    );
  });

  targetBot.use(async (ctx, next) => {
    if (ctx.chat?.type && ctx.chat.type !== 'private' && ctx.message?.text?.trim().startsWith('/')) {
      await ctx.deleteMessage().catch(() => {});
      return;
    }
    return next();
  });

  // ២. Commands
  targetBot.start(startCommandHandler);
  targetBot.help(helpCommandHandler);
  targetBot.command('profile', profileCommandHandler);
  targetBot.command('video_thumbnail', videoThumbnailCommandHandler);
  targetBot.command('video-thumbnail', videoThumbnailCommandHandler);
  targetBot.command('payment', paymentCommandHandler);
  targetBot.command('buy_channel', paymentCommandHandler);
  targetBot.command('mychannel', myChannelCommandHandler);
  targetBot.command('join_channel', myChannelCommandHandler);
  targetBot.command('admin', contactAdminHandler);
  targetBot.command('share', shareCommandHandler);

  // ៣. Inline Button Callbacks
  targetBot.action('btn_welcome', welcomeButtonHandler);
  targetBot.action('btn_info', infoButtonHandler);
  targetBot.action('btn_my_channel', myChannelButtonHandler);
  targetBot.action('btn_check_sub', checkSubscriptionButtonHandler);
  targetBot.action('btn_view_plans', paymentCommandHandler);
  targetBot.action('btn_thumb_yt', videoThumbnailButtonHandler);
  targetBot.action('btn_thumb_help', videoThumbnailButtonHandler);
  targetBot.action(/^vid_page:(\d+)$/, videoPageHandler);
  targetBot.action(/^vid_view:(\d+):(\d+)$/, videoViewHandler);
  targetBot.action(/^vid_back:(\d+)$/, videoBackHandler);
  targetBot.action('vid_noop', (ctx) => ctx.answerCbQuery());
  targetBot.action('btn_pay_admin', paymentAdminHandler);
  targetBot.action('btn_free_trial', freeTrialButtonHandler);
  targetBot.action('btn_free_trial_ended', freeTrialEndedButtonHandler);

  targetBot.action(/^pay_plan:/, selectPlanHandler);
  targetBot.action(/^verify_pay:/, verifyPaymentButtonHandler);
  targetBot.action(/^cancel_pay:/, cancelPaymentButtonHandler);

  targetBot.action('help_channel', helpChannelHandler);
  targetBot.action('help_thumb', helpThumbHandler);
  targetBot.action('help_pay', helpPayHandler);
  targetBot.action('help_profile', helpProfileHandler);
  targetBot.action('help_support', helpSupportHandler);
  targetBot.action('help_back', helpBackHandler);

  // ៤. Persistent Keyboard Buttons
  targetBot.hears(KEYBOARD_BUTTONS.MY_CHANNEL, myChannelCommandHandler);
  targetBot.hears(KEYBOARD_BUTTONS.PAYMENT, paymentCommandHandler);
  targetBot.hears(KEYBOARD_BUTTONS.PROFILE, profileCommandHandler);
  targetBot.hears(KEYBOARD_BUTTONS.VIDEO_THUMBNAIL, videoThumbnailCommandHandler);
  targetBot.hears(KEYBOARD_BUTTONS.HELP, helpCommandHandler);
  targetBot.hears(KEYBOARD_BUTTONS.SUPPORT, contactAdminHandler);

  // ៥. Message & Membership Handlers
  targetBot.on('chat_member', createVipChatMemberGuard());
  targetBot.on('chat_join_request', createVipJoinRequestHandler());
  targetBot.on('text', textMessageHandler);

  // ៦. Error Handling
  targetBot.catch((err, ctx) => {
    logger.error({ err, updateType: ctx?.updateType }, 'Unhandled bot update error');
  });

  return targetBot;
};
