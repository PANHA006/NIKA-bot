import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import { getPaginatedVideoThumbnails } from '../src/services/videoThumbnailService.js';
import {
  buildVideoListView,
  videoBackHandler,
  videoPageHandler,
  videoThumbnailCommandHandler,
  videoViewHandler,
} from '../src/handlers/commands/videoThumbnail.js';

const createMockCtx = ({ match = [], hasCallback = false } = {}) => {
  const calls = {
    answerCbQuery: 0,
    reply: [],
    editMessageText: [],
    replyWithDocument: [],
    replyWithPhoto: [],
  };
  const ctx = {
    from: { id: 123456, first_name: 'Nika' },
    match,
    callbackQuery: hasCallback ? { id: 'cb-1' } : undefined,
    answerCbQuery: async () => {
      calls.answerCbQuery += 1;
    },
    reply: async (text, extra) => {
      calls.reply.push({ text, extra });
    },
    editMessageText: async (text, extra) => {
      calls.editMessageText.push({ text, extra });
    },
    replyWithDocument: async (doc, extra) => {
      calls.replyWithDocument.push({ doc, extra });
    },
    replyWithPhoto: async (photo, extra) => {
      calls.replyWithPhoto.push({ photo, extra });
    },
  };
  return { ctx, calls };
};

describe('Video Browser (/video_thumbnail & 🖼️ Video)', () => {
  const origVideoThumbnail = prisma.videoThumbnail;

  afterEach(() => {
    prisma.videoThumbnail = origVideoThumbnail;
  });

  it('getPaginatedVideoThumbnails returns 10 items per page and totalPages', async () => {
    let capturedArgs = null;
    prisma.videoThumbnail = {
      count: async () => 25,
      findMany: async (args) => {
        capturedArgs = args;
        return Array.from({ length: 10 }, (_, i) => ({ id: i + 11, videoTitle: `Video ${i + 11}` }));
      },
    };

    const res = await getPaginatedVideoThumbnails({ page: 2, limit: 10 });
    assert.equal(res.total, 25);
    assert.equal(res.page, 2);
    assert.equal(res.totalPages, 3);
    assert.equal(res.items.length, 10);
    assert.equal(capturedArgs.skip, 10);
    assert.equal(capturedArgs.take, 10);
  });

  it('buildVideoListView builds 10 title buttons and pagination row', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1,
      videoTitle: `Movie Title ${i + 1}`,
    }));

    const { text, keyboard } = buildVideoListView({ items, total: 22, page: 2, totalPages: 3 });
    assert.match(text, /ទំព័រទី <b>2<\/b> នៃ <b>3<\/b>/);
    const rows = keyboard.reply_markup.inline_keyboard;
    assert.equal(rows.length, 11); // 10 video rows + 1 pagination row
    assert.equal(rows[0][0].callback_data, 'vid_view:1:2');
    assert.equal(rows[10][0].callback_data, 'vid_page:1');
    assert.equal(rows[10][1].callback_data, 'vid_noop');
    assert.equal(rows[10][2].callback_data, 'vid_page:3');
  });

  it('videoThumbnailCommandHandler and videoPageHandler render video list', async () => {
    const mockGetVideos = async ({ page }) => ({
      items: [{ id: 5, videoTitle: 'Demo Clip' }],
      total: 15,
      page,
      totalPages: 2,
    });

    const { ctx: cmdCtx, calls: cmdCalls } = createMockCtx();
    await videoThumbnailCommandHandler(cmdCtx, { getVideos: mockGetVideos });
    assert.equal(cmdCalls.reply.length, 1);
    assert.equal(cmdCalls.reply[0].extra.reply_markup.inline_keyboard[0][0].callback_data, 'vid_view:5:1');

    const { ctx: pageCtx, calls: pageCalls } = createMockCtx({ match: ['vid_page:2', '2'], hasCallback: true });
    await videoPageHandler(pageCtx, { getVideos: mockGetVideos });
    assert.equal(pageCalls.answerCbQuery, 1);
    assert.equal(pageCalls.editMessageText.length, 1);
    assert.match(pageCalls.editMessageText[0].text, /ទំព័រទី <b>2<\/b>/);
  });

  it('videoViewHandler shows Document + VIP Join button + Back button for VIP user', async () => {
    const { ctx, calls } = createMockCtx({ match: ['vid_view:9:2', '9', '2'], hasCallback: true });

    await videoViewHandler(ctx, {
      getVideoById: async () => ({
        id: 9,
        videoTitle: 'VIP Movie',
        videoThumbnail: 'data:image/png;base64,iVBORw0KGgo=',
        description: 'Exclusive VIP clip',
        sendAs: 'DOCUMENT',
      }),
      checkSub: async () => ({ hasAccess: true, planType: 'LIFETIME' }),
      createInviteLink: async () => ({ success: true, inviteLink: 'https://t.me/+vipOneTime' }),
      getFreeLinks: async () => ({ freeUrl: 'https://t.me/+freeTest' }),
    });

    assert.equal(calls.answerCbQuery, 1);
    assert.equal(calls.replyWithDocument.length, 1);
    assert.ok(Buffer.isBuffer(calls.replyWithDocument[0].doc.source));

    const extra = calls.replyWithDocument[0].extra;
    assert.match(extra.caption, /VIP Movie/);
    assert.match(extra.caption, /Exclusive VIP clip/);
    const rows = extra.reply_markup.inline_keyboard;
    assert.equal(rows[0][0].text, '🚀 ចូលរួម VIP Channel ឥឡូវនេះ');
    assert.equal(rows[0][0].url, 'https://t.me/+vipOneTime');
    assert.equal(rows[1][0].text, '🎬 ចូល Free Channel');
    assert.equal(rows[1][0].url, 'https://t.me/+freeTest');
    assert.equal(rows[2][0].callback_data, 'vid_back:2');
  });

  it('videoViewHandler shows Buy VIP + Free Channel + Back button for Free user', async () => {
    const { ctx, calls } = createMockCtx({ match: ['vid_view:9:1', '9', '1'], hasCallback: true });

    await videoViewHandler(ctx, {
      getVideoById: async () => ({
        id: 9,
        videoTitle: 'Free Preview',
        videoThumbnail: 'https://example.com/thumb.jpg',
        description: 'Preview desc',
        sendAs: 'PHOTO',
      }),
      checkSub: async () => ({ hasAccess: false }),
      getFreeLinks: async () => ({ freeUrl: 'https://t.me/+freeChannel' }),
    });

    assert.equal(calls.replyWithPhoto.length, 1);
    const rows = calls.replyWithPhoto[0].extra.reply_markup.inline_keyboard;
    assert.equal(rows[0][0].callback_data, 'btn_view_plans');
    assert.equal(rows[0][1].url, 'https://t.me/+freeChannel');
    assert.equal(rows[1][0].callback_data, 'vid_back:1');
  });

  it('videoBackHandler returns user to the video list at the same page', async () => {
    const { ctx, calls } = createMockCtx({ match: ['vid_back:2', '2'], hasCallback: true });

    await videoBackHandler(ctx, {
      getVideos: async ({ page }) => ({
        items: [{ id: 12, videoTitle: 'Page 2 Video' }],
        total: 12,
        page,
        totalPages: 2,
      }),
    });

    assert.equal(calls.answerCbQuery, 1);
    assert.equal(calls.reply.length, 1);
    assert.match(calls.reply[0].text, /ទំព័រទី <b>2<\/b>/);
  });
});
