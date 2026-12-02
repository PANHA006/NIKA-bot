import os from 'node:os';
import multer from 'multer';
import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import { createVideoThumbnail } from '../../services/videoThumbnailService.js';
import {
  deleteTelegramVideoPosts,
  postVideoToTargets,
  updateTelegramVideoPosts,
} from '../../services/channelService.js';
import { jobQueue } from '../../services/jobQueue.js';
import { uploadDataUrlToObjectStorage } from '../../services/storageService.js';
import {
  postPendingEpisodesToDiscussion,
  syncEpisodesForVideo,
  uploadEpisodeFileToStorageChannel,
} from '../../services/episodeService.js';
import { buildPaginationMeta, parsePaginationParams } from '../../utils/pagination.js';

const router = Router();
const MAX_EPISODE_UPLOAD_BYTES = 50 * 1024 * 1024; // Telegram Bot API 50MB limit
const episodeUpload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_EPISODE_UPLOAD_BYTES },
});

const getVideoSyncThreshold = () => {
  const raw = Number(process.env.VIDEO_POST_SYNC_THRESHOLD);
  return Number.isFinite(raw) && raw >= 0 ? raw : 200;
};

// GET /api/thumbnails - ទាញយកបញ្ជី Video Thumbnails ដោយគាំទ្រ Pagination និង Search
router.get('/', async (req, res) => {
  try {
    const { page, limit, skip, search } = parsePaginationParams(req.query);
    const where = search
      ? {
          OR: [
            { videoTitle: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {};

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [thumbnails, total, totalVideos, videosToday] = await Promise.all([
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
    ]);

    res.json({
      success: true,
      count: thumbnails.length,
      data: thumbnails,
      pagination: buildPaginationMeta(page, limit, total),
      summary: {
        totalVideos,
        videosToday,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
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
    return res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/thumbnails/upload-episode - Upload File វីដេអូ EP ទៅ Telegram Storage Channel (≤ 50MB)
router.post('/upload-episode', (req, res) => {
  episodeUpload.single('video')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg =
        uploadErr.code === 'LIMIT_FILE_SIZE'
          ? 'ទំហំវីដេអូលើសពី 50MB (Telegram Bot API កំណត់អតិបរមា 50MB — សូម upload ផ្ទាល់ទៅ Storage Channel សម្រាប់ file ធំ)'
          : uploadErr.message;
      return res.status(400).json({ success: false, error: msg });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, error: 'សូមជ្រើសរើស File វីដេអូ' });
    }

    try {
      const result = await uploadEpisodeFileToStorageChannel({
        filePath: req.file.path,
        originalName: req.file.originalname,
        title: req.body?.title,
        episodeNumber: Number(req.body?.episodeNumber) || 1,
      });
      return res.json({ success: true, data: result });
    } catch (error) {
      const status = Number(error.statusCode) || 500;
      return res.status(status).json({ success: false, error: error.message });
    }
  });
});

// POST /api/thumbnails - បង្កើត Thumbnail ថ្មី
router.post('/', async (req, res) => {
  try {
    const { videoTitle, videoThumbnail, description, sendAs = 'DOCUMENT' } = req.body;
    if (!videoTitle || !videoThumbnail) {
      return res.status(400).json({
        success: false,
        message: 'videoTitle និង videoThumbnail គឺចាំបាច់',
      });
    }

    const normalizedSendAs = String(sendAs || 'DOCUMENT').toUpperCase() === 'PHOTO' ? 'PHOTO' : 'DOCUMENT';
    const storedMedia = await uploadDataUrlToObjectStorage(videoThumbnail);
    const resolvedThumbnail = storedMedia.url;

    const record = await createVideoThumbnail({
      videoTitle,
      videoThumbnail: resolvedThumbnail,
      description,
    });

    const episodes = Array.isArray(req.body.episodes) && req.body.episodes.length > 0
      ? await syncEpisodesForVideo(record.id, req.body.episodes)
      : [];

    const targets = req.body.postTargets
      ? {
          bot: Boolean(req.body.postTargets.bot),
          free: Boolean(req.body.postTargets.free),
          vip: Boolean(req.body.postTargets.vip),
          backup: Boolean(req.body.postTargets.backup),
        }
      : req.body.postToChannel === false
      ? { bot: false, free: false, vip: false, backup: false }
      : { bot: true, free: true, vip: true, backup: true };

    const anyTargetSelected = targets.bot || targets.free || targets.vip || targets.backup;

    // 🧵 បើផ្ញើទៅ Bot DM ហើយអ្នកទទួលច្រើន → ដាក់ក្នុង Queue ជំនួសការផ្ញើក្នុង Request
    if (anyTargetSelected && targets.bot && jobQueue.isReady()) {
      const botAudience = await prisma.user
        .count({ where: { isBanned: false } })
        .catch(() => 0);

      if (botAudience > getVideoSyncThreshold()) {
        const jobId = await jobQueue.enqueueVideoPost({
          thumbnailId: record.id,
          videoTitle,
          videoThumbnail,
          description,
          sendAs: normalizedSendAs,
          targets,
        });

        if (jobId) {
          return res.status(201).json({
            success: true,
            data: record,
            channelPosted: false,
            queued: true,
            jobId,
            message: `បានដាក់ការផ្សាយវីដេអូទៅ ${botAudience} នាក់ក្នុងជួរ (Background)។`,
            postResult: {
              postedChannels: [],
              failedChannels: [],
              botSentCount: 0,
              botFailedCount: 0,
              sentPosts: [],
            },
          });
        }
      }
    }

    const postResult = anyTargetSelected
      ? await postVideoToTargets({
          thumbnailId: record.id,
          videoTitle,
          videoThumbnail: resolvedThumbnail,
          description,
          sendAs: normalizedSendAs,
          targets,
        })
      : { postedChannels: [], failedChannels: [], botSentCount: 0, botFailedCount: 0, sentPosts: [] };

    if (postResult.sentPosts?.length > 0 && prisma.videoThumbnail?.update) {
      await prisma.videoThumbnail
        .update({
          where: { id: record.id },
          data: {
            sendAs: normalizedSendAs,
            sentPosts: postResult.sentPosts,
          },
        })
        .catch(() => {});
    }

    const channelPosted = postResult.postedChannels.length > 0;
    res.status(201).json({
      success: true,
      data: { ...record, episodes },
      channelPosted,
      postResult,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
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
    return res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/thumbnails/upload-episode - Upload File វីដេអូ EP ទៅ Telegram Storage Channel (≤ 50MB)
router.post('/upload-episode', (req, res) => {
  episodeUpload.single('video')(req, res, async (uploadErr) => {
    if (uploadErr) {
      const msg =
        uploadErr.code === 'LIMIT_FILE_SIZE'
          ? 'ទំហំវីដេអូលើសពី 50MB (Telegram Bot API កំណត់អតិបរមា 50MB — សូម upload ផ្ទាល់ទៅ Storage Channel សម្រាប់ file ធំ)'
          : uploadErr.message;
      return res.status(400).json({ success: false, error: msg });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, error: 'សូមជ្រើសរើស File វីដេអូ' });
    }

    try {
      const result = await uploadEpisodeFileToStorageChannel({
        filePath: req.file.path,
        originalName: req.file.originalname,
        title: req.body?.title,
        episodeNumber: Number(req.body?.episodeNumber) || 1,
      });
      return res.json({ success: true, data: result });
    } catch (error) {
      const status = Number(error.statusCode) || 500;
      return res.status(status).json({ success: false, error: error.message });
    }
  });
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

    const { videoTitle, videoThumbnail, description } = req.body || {};
    const cleanTitle = videoTitle !== undefined ? String(videoTitle).trim() : existing.videoTitle;
    const rawUrl = videoThumbnail !== undefined ? String(videoThumbnail).trim() : existing.videoThumbnail;
    const cleanDesc = description !== undefined ? String(description || '').trim() || null : existing.description;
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
      },
    });

    const episodes = Array.isArray(req.body?.episodes)
      ? await syncEpisodesForVideo(id, req.body.episodes)
      : undefined;

    const mediaChanged = cleanUrl !== existing.videoThumbnail;
    const telegramSync = await updateTelegramVideoPosts({
      sentPosts: existing.sentPosts || [],
      videoTitle: cleanTitle,
      videoThumbnail: cleanUrl,
      description: cleanDesc,
      mediaChanged,
    });

    return res.json({
      success: true,
      data: episodes ? { ...updated, episodes } : updated,
      telegramSync,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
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
    return res.status(500).json({ success: false, error: error.message });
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
    await prisma.videoEpisode.deleteMany({
      where: { id: epId, videoId: id },
    });
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// DELETE /api/thumbnails/:id - លុប Video Thumbnail និងលុប Post លើ Telegram ផងដែរ
router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid thumbnail ID' });
    }
    const existing = await prisma.videoThumbnail.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ Thumbnail នេះទេ' });
    }

    const telegramSync = await deleteTelegramVideoPosts(existing.sentPosts || []);
    await prisma.videoThumbnail.delete({ where: { id } });
    return res.json({ success: true, message: 'បានលុប Video Thumbnail ជោគជ័យ', telegramSync });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
