import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import { createVideoThumbnail } from '../../services/videoThumbnailService.js';
import {
  collectEpisodeCommentPosts,
  computeVideoChannelCoverage,
  deleteTelegramEpisodeComments,
  deleteTelegramVideoPosts,
  getActiveVideoTargetChannels,
  postVideoToTargets,
  repostVideoToMissingChannels,
  updateTelegramVideoPosts,
} from '../../services/channelService.js';
import { jobQueue } from '../../services/jobQueue.js';
import { createCreateVideoUseCase } from '../../application/use-cases/createVideo.js';
import { uploadDataUrlToObjectStorage } from '../../services/storageService.js';
import {
  postPendingEpisodesToDiscussion,
  syncEpisodesForVideo,
} from '../../services/episodeService.js';
import { buildPaginationMeta, parsePaginationParams } from '../../utils/pagination.js';
import { sendServerError } from '../../utils/httpError.js';
import { bot } from '../../config/bot.js';
import { syncBotDescription } from '../../services/botProfileService.js';

const router = Router();

const VALID_VIDEO_STATUSES = new Set(['ONGOING', 'COMPLETE']);

const createVideoUseCase = createCreateVideoUseCase({
  uploadMedia: uploadDataUrlToObjectStorage,
  createThumbnailRecord: createVideoThumbnail,
  syncEpisodes: syncEpisodesForVideo,
  postToTargets: postVideoToTargets,
});

// GET /api/thumbnails - ទាញយកបញ្ជី Video Thumbnails ដោយគាំទ្រ Pagination និង Search
router.get('/', async (req, res) => {
  try {
    const { page, limit, skip, search } = parsePaginationParams(req.query);
    const statusParam = String(req.query.status || '').trim().toUpperCase();
    const where = {
      ...(VALID_VIDEO_STATUSES.has(statusParam) ? { status: statusParam } : {}),
      ...(search
        ? {
            OR: [
              { videoTitle: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [thumbnails, total, totalVideos, videosToday, activeChannels] = await Promise.all([
      prisma.videoThumbnail.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include: {
          episodes: {
            orderBy: { episodeNumber: 'asc' },
          },
        },
      }),
      prisma.videoThumbnail.count({ where }),
      prisma.videoThumbnail.count(),
      prisma.videoThumbnail.count({ where: { createdAt: { gte: startOfToday } } }),
      getActiveVideoTargetChannels(),
    ]);

    const enriched = thumbnails.map((t) => ({
      ...t,
      channelCoverage: computeVideoChannelCoverage(t.sentPosts, activeChannels),
    }));

    res.json({
      success: true,
      count: enriched.length,
      data: enriched,
      pagination: buildPaginationMeta(page, limit, total),
      summary: {
        totalVideos,
        videosToday,
      },
    });
  } catch (error) {
    sendServerError(req, res, error, { field: 'message' });
  }
});

// GET /api/thumbnails/storage-media - ទាញបញ្ជីវីដេអូពី Storage Channel
router.get('/storage-media', async (req, res) => {
  try {
    const items = await prisma.storageMedia.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return res.json({ success: true, data: items });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// POST /api/thumbnails - បង្កើត Thumbnail ថ្មី
router.post('/', async (req, res) => {
  try {
    const { videoTitle, videoThumbnail, description, sendAs = 'DOCUMENT', status = 'ONGOING' } = req.body || {};
    if (!videoTitle || !videoThumbnail) {
      return res.status(400).json({
        success: false,
        message: 'videoTitle និង videoThumbnail គឺចាំបាច់',
      });
    }

    const normalizedStatus = String(status || 'ONGOING').trim().toUpperCase();
    if (!VALID_VIDEO_STATUSES.has(normalizedStatus)) {
      return res.status(400).json({
        success: false,
        message: 'status ត្រូវតែជា ONGOING ឬ COMPLETE',
      });
    }

    const { record, episodes, postResult, channelPosted } = await createVideoUseCase({
      videoTitle,
      videoThumbnail,
      description,
      sendAs,
      status: normalizedStatus,
      postTargets: req.body.postTargets,
      postToChannel: req.body.postToChannel,
      episodes: req.body.episodes,
    });

    syncBotDescription(bot).catch(() => {});

    res.status(201).json({
      success: true,
      data: { ...record, episodes },
      channelPosted,
      postResult,
    });
  } catch (error) {
    sendServerError(req, res, error, { field: 'message' });
  }
});

// PUT /api/thumbnails/:id - កែប្រែ Video Thumbnail និងកែ Post លើ Telegram ផងដែរ
router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid thumbnail ID' });
    }
    const existing = await prisma.videoThumbnail.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ Thumbnail នេះទេ' });
    }

    const { videoTitle, videoThumbnail, description, status } = req.body || {};
    const cleanTitle = videoTitle !== undefined ? String(videoTitle).trim() : existing.videoTitle;
    const rawUrl = videoThumbnail !== undefined ? String(videoThumbnail).trim() : existing.videoThumbnail;
    const cleanDesc = description !== undefined ? String(description || '').trim() || null : existing.description;
    const cleanStatus =
      status !== undefined ? String(status).trim().toUpperCase() : existing.status || 'ONGOING';
    if (!VALID_VIDEO_STATUSES.has(cleanStatus)) {
      return res.status(400).json({ success: false, error: 'status ត្រូវតែជា ONGOING ឬ COMPLETE' });
    }
    if (!cleanTitle || !rawUrl) {
      return res.status(400).json({ success: false, error: 'videoTitle និង videoThumbnail គឺចាំបាច់' });
    }
    const cleanUrl = videoThumbnail !== undefined
      ? (await uploadDataUrlToObjectStorage(rawUrl)).url
      : rawUrl;

    const updated = await prisma.videoThumbnail.update({
      where: { id },
      data: {
        videoTitle: cleanTitle,
        videoThumbnail: cleanUrl,
        description: cleanDesc,
        status: cleanStatus,
      },
    });

    const episodes = Array.isArray(req.body?.episodes)
      ? await syncEpisodesForVideo(id, req.body.episodes)
      : undefined;
    const episodeCount = episodes
      ? episodes.length
      : typeof prisma.videoEpisode?.count === 'function'
        ? await prisma.videoEpisode.count({ where: { videoId: id } }).catch(() => null)
        : null;

    const mediaChanged = cleanUrl !== existing.videoThumbnail;
    const existingSentPosts = Array.isArray(existing.sentPosts) ? existing.sentPosts : [];
    let telegramSync;
    if (existingSentPosts.length > 50 && jobQueue.isReady()) {
      await jobQueue.enqueueVideoUpdate({
        sentPosts: existingSentPosts,
        videoTitle: cleanTitle,
        videoThumbnail: cleanUrl,
        description: cleanDesc,
        status: cleanStatus,
        episodeCount,
        mediaChanged,
      });
      telegramSync = { queued: true, total: existingSentPosts.length };
    } else {
      telegramSync = await updateTelegramVideoPosts({
        sentPosts: existingSentPosts,
        videoTitle: cleanTitle,
        videoThumbnail: cleanUrl,
        description: cleanDesc,
        status: cleanStatus,
        episodeCount,
        mediaChanged,
      });
    }

    return res.json({
      success: true,
      data: episodes ? { ...updated, episodes } : updated,
      telegramSync,
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// POST /api/thumbnails/:id/repost-missing - បង្ហោះ Video ១ ទៅ Channel ដែលខ្វះ
router.post('/:id/repost-missing', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid thumbnail ID' });
    }
    const result = await repostVideoToMissingChannels(id);
    return res.json({ success: true, result });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// POST /api/thumbnails/:id/episodes/post-comments - បាញ់ EP ដែលមិនទាន់ Comment ចូល VIP Discussion Thread
router.post('/:id/episodes/post-comments', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid thumbnail ID' });
    }
    const result = await postPendingEpisodesToDiscussion(id);
    return res.json({ success: true, result });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// DELETE /api/thumbnails/:id/episodes/:epId - លុប Episode
router.delete('/:id/episodes/:epId', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const epId = Number(req.params.epId);
    if (!Number.isFinite(id) || !Number.isFinite(epId)) {
      return res.status(400).json({ success: false, error: 'Invalid ID' });
    }
    const existingEp =
      typeof prisma.videoEpisode?.findFirst === 'function'
        ? await prisma.videoEpisode.findFirst({ where: { id: epId, videoId: id } })
        : null;
    const telegramSync = existingEp ? await deleteTelegramEpisodeComments([existingEp]) : { deletedCount: 0, failedCount: 0 };
    await prisma.videoEpisode.deleteMany({
      where: { id: epId, videoId: id },
    });
    if (
      typeof prisma.videoThumbnail?.findUnique === 'function' &&
      typeof prisma.videoEpisode?.count === 'function'
    ) {
      Promise.all([
        prisma.videoThumbnail.findUnique({ where: { id } }),
        prisma.videoEpisode.count({ where: { videoId: id } }),
      ])
        .then(([vid, epCount]) => {
          const posts = Array.isArray(vid?.sentPosts) ? vid.sentPosts : [];
          if (vid && posts.length > 0) {
            return updateTelegramVideoPosts({
              sentPosts: posts,
              videoTitle: vid.videoTitle,
              videoThumbnail: vid.videoThumbnail,
              description: vid.description,
              status: vid.status,
              episodeCount: epCount,
            });
          }
          return null;
        })
        .catch(() => {});
    }
    syncBotDescription(bot).catch(() => {});
    return res.json({ success: true, telegramSync });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// DELETE /api/thumbnails/:id - លុប Video Thumbnail និងលុប Post លើ Telegram ផងដែរ
router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid thumbnail ID' });
    }
    const existing = await prisma.videoThumbnail.findUnique({
      where: { id },
      include: { episodes: true },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ Thumbnail នេះទេ' });
    }

    const existingSentPosts = Array.isArray(existing.sentPosts) ? existing.sentPosts : [];
    const episodeCommentPosts = collectEpisodeCommentPosts(existing.episodes);
    const allPostsToDelete = [...episodeCommentPosts, ...existingSentPosts];
    let telegramSync;
    if (allPostsToDelete.length > 50 && jobQueue.isReady()) {
      await jobQueue.enqueueVideoDelete({ sentPosts: allPostsToDelete });
      telegramSync = { queued: true, total: allPostsToDelete.length };
    } else {
      telegramSync = await deleteTelegramVideoPosts(allPostsToDelete);
    }
    await prisma.videoThumbnail.delete({ where: { id } });
    syncBotDescription(bot).catch(() => {});
    return res.json({ success: true, message: 'បានលុប Video Thumbnail ជោគជ័យ', telegramSync });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

export default router;
