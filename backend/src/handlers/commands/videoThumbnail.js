import { Markup } from 'telegraf';
import {
  getPaginatedVideoThumbnails,
  getVideoThumbnailById,
} from '../../services/videoThumbnailService.js';
import { checkUserActiveSubscription } from '../../services/paymentService.js';
import {
  buildVideoCaption,
  createOneTimeInviteLink,
  getFreeChannelLinks,
  parseMediaInput,
} from '../../services/channelService.js';
import { appendFreeAdFooter } from '../../utils/freeAdFooter.js';
import { BASE_PRICES, formatUsdShort } from '../../config/pricing.js';

const PAGE_LIMIT = 10;

const truncateLabel = (title, maxLen = 40) => {
  const str = String(title || 'Untitled').trim();
  return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
};

/**
 * បង្កើតសារ និង Inline Keyboard សម្រាប់បញ្ជីវីដេអូ 10 ចំណងជើង + Pagination
 */
export const buildVideoListView = ({ items = [], total = 0, page = 1, totalPages = 1 }) => {
  if (total === 0 || items.length === 0) {
    return {
      text: '📭 <b>មិនទាន់មានវីដេអូនៅឡើយទេ</b>\n\nសូមរង់ចាំ Admin បន្ថែមវីដេអូថ្មីៗឆាប់ៗនេះ!',
      keyboard: Markup.inlineKeyboard([
        [Markup.button.callback(`💳 ទិញកញ្ចប់ VIP (${formatUsdShort(BASE_PRICES.MONTHLY)} / ${formatUsdShort(BASE_PRICES.LIFETIME)})`, 'btn_view_plans')],
        [Markup.button.callback('📞 ទំនាក់ទំនង Admin', 'btn_pay_admin')],
      ]),
    };
  }

  const text =
    `🎬 <b>បញ្ជីវីដេអូថ្មីៗ (សរុប ${total} វីដេអូ)</b>\n` +
    `📄 ទំព័រទី <b>${page}</b> នៃ <b>${totalPages}</b>\n\n` +
    `👉 <i>សូមចុចលើចំណងជើងវីដេអូខាងក្រោមដើម្បីមើលរូបភាព និងព័ត៌មានលម្អិត៖</i>`;

  const rows = items.map((item) => {
    const isComplete = String(item.status || 'ONGOING').toUpperCase() === 'COMPLETE';
    const icon = isComplete ? '✅' : '⏳';
    const statusLabel = isComplete ? 'មានដល់ចប់' : 'នៅមានភាគបន្ត';
    return [
      Markup.button.callback(
        `${icon} ${truncateLabel(item.videoTitle, 30)} (${statusLabel})`,
        `vid_view:${item.id}:${page}`
      ),
    ];
  });

  if (totalPages > 1) {
    const navRow = [];
    if (page > 1) {
      navRow.push(Markup.button.callback('⬅️ មុន', `vid_page:${page - 1}`));
    }
    navRow.push(Markup.button.callback(`📄 ${page} / ${totalPages}`, 'vid_noop'));
    if (page < totalPages) {
      navRow.push(Markup.button.callback('បន្ទាប់ ➡️', `vid_page:${page + 1}`));
    }
    rows.push(navRow);
  }

  return {
    text,
    keyboard: Markup.inlineKeyboard(rows),
  };
};

/**
 * Handle /video_thumbnail និងប៊ូតុង [🖼️ Video]
 */
export const videoThumbnailCommandHandler = async (
  ctx,
  { getVideos = getPaginatedVideoThumbnails } = {}
) => {
  const result = await getVideos({ page: 1, limit: PAGE_LIMIT });
  const { text, keyboard } = buildVideoListView(result);
  await ctx.reply(text, { parse_mode: 'HTML', ...keyboard });
};

/**
 * Handle pagination button clicks (vid_page:<page>)
 */
export const videoPageHandler = async (
  ctx,
  { getVideos = getPaginatedVideoThumbnails } = {}
) => {
  if (ctx.callbackQuery) {
    await ctx.answerCbQuery();
  }
  const page = Number(ctx.match?.[1]) || 1;
  const result = await getVideos({ page, limit: PAGE_LIMIT });
  const { text, keyboard } = buildVideoListView(result);

  await ctx.editMessageText(text, { parse_mode: 'HTML', ...keyboard });
};

/**
 * Handle Back button from a video detail post (vid_back:<page>)
 */
export const videoBackHandler = async (
  ctx,
  { getVideos = getPaginatedVideoThumbnails } = {}
) => {
  if (ctx.callbackQuery) {
    await ctx.answerCbQuery();
  }
  const page = Number(ctx.match?.[1]) || 1;
  const result = await getVideos({ page, limit: PAGE_LIMIT });
  const { text, keyboard } = buildVideoListView(result);

  await ctx.reply(text, { parse_mode: 'HTML', ...keyboard });
};

/**
 * Handle clicking a video title button (vid_view:<id>:<page>)
 * Shows Pic 1 (Document/Photo + Caption) + VIP/Free conditional button + Back button
 */
export const videoViewHandler = async (
  ctx,
  {
    getVideoById = getVideoThumbnailById,
    checkSub = checkUserActiveSubscription,
    createInviteLink = createOneTimeInviteLink,
    getFreeLinks = getFreeChannelLinks,
  } = {}
) => {
  if (ctx.callbackQuery) {
    await ctx.answerCbQuery();
  }

  const videoId = Number(ctx.match?.[1]);
  const page = Number(ctx.match?.[2]) || 1;
  const video = await getVideoById(videoId);

  if (!video) {
    await ctx.reply('❌ រកមិនឃើញវីដេអូនេះទេ (ប្រហែលជាត្រូវបានលុប)។', {
      ...Markup.inlineKeyboard([[Markup.button.callback('⬅️ ត្រឡប់ទៅបញ្ជីវីដេអូ', `vid_back:${page}`)]]),
    });
    return;
  }

  const telegramId = ctx.from?.id;
  const subStatus = telegramId ? await checkSub(telegramId) : { hasAccess: false };

  const actionRows = [];
  if (subStatus.hasAccess) {
    const [inviteRes, freeLinks] = await Promise.all([
      createInviteLink({
        telegramId,
        name: ctx.from?.first_name || 'VIP Member',
        expireHours: 24,
      }),
      getFreeLinks().catch(() => ({})),
    ]);
    if (inviteRes?.inviteLink) {
      actionRows.push([Markup.button.url('🚀 ចូលរួម VIP Channel ឥឡូវនេះ', inviteRes.inviteLink)]);
    }
    if (freeLinks?.freeUrl) {
      actionRows.push([Markup.button.url('🎬 ចូល Free Channel', freeLinks.freeUrl)]);
    }
  } else {
    const freeLinks = await getFreeLinks().catch(() => ({}));
    const freeRow = [
      Markup.button.callback(
        `💳 ទិញកញ្ចប់ VIP (${formatUsdShort(BASE_PRICES.MONTHLY)} / ${formatUsdShort(BASE_PRICES.LIFETIME)})`,
        'btn_view_plans'
      ),
    ];
    if (freeLinks?.freeUrl) {
      freeRow.push(Markup.button.url('🎬 ចូល Free Channel', freeLinks.freeUrl));
    }
    actionRows.push(freeRow);
  }
  actionRows.push([Markup.button.callback('⬅️ ត្រឡប់ទៅបញ្ជីវីដេអូ', `vid_back:${page}`)]);

  const keyboard = Markup.inlineKeyboard(actionRows);
  const episodeCount = video._count?.episodes ?? (Array.isArray(video.episodes) ? video.episodes.length : 0);
  const baseCaption = buildVideoCaption(video.videoTitle, video.description, video.status, {
    episodeCount,
  });
  const caption = appendFreeAdFooter(baseCaption, { isVip: Boolean(subStatus.hasAccess) });
  const { mediaInput } = parseMediaInput(video.videoThumbnail);
  const sendAsPhoto = String(video.sendAs || 'DOCUMENT').toUpperCase() === 'PHOTO';

  try {
    if (sendAsPhoto) {
      await ctx.replyWithPhoto(mediaInput, { caption, parse_mode: 'HTML', ...keyboard });
    } else {
      await ctx.replyWithDocument(mediaInput, { caption, parse_mode: 'HTML', ...keyboard });
    }
  } catch {
    await ctx.reply(caption, { parse_mode: 'HTML', ...keyboard });
  }
};

export const videoThumbnailButtonHandler = async (ctx) => {
  await ctx.answerCbQuery();
  await videoThumbnailCommandHandler(ctx);
};
