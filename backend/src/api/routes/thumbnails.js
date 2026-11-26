import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import { createVideoThumbnail } from '../../services/videoThumbnailService.js';
import { postVideoToFreeChannel } from '../../services/channelService.js';

const router = Router();

// GET /api/thumbnails - ទាញយកបញ្ជី Video Thumbnails
router.get('/', async (req, res) => {
  try {
    const thumbnails = await prisma.videoThumbnail.findMany({
      orderBy: { createdAt: 'desc' },
    });
    res.json({
      success: true,
      count: thumbnails.length,
      data: thumbnails,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/thumbnails - បង្កើត Thumbnail ថ្មី
router.post('/', async (req, res) => {
  try {
    const { videoTitle, videoThumbnail, description } = req.body;
    if (!videoTitle || !videoThumbnail) {
      return res.status(400).json({
        success: false,
        message: 'videoTitle និង videoThumbnail គឺចាំបាច់',
      });
    }

    const record = await createVideoThumbnail({
      videoTitle,
      videoThumbnail,
      description,
    });

    let channelPosted = false;
    if (req.body.postToChannel !== false) {
      const postResult = await postVideoToFreeChannel({
        videoTitle,
        videoThumbnail,
        description,
      });
      channelPosted = postResult.success;
    }

    res.status(201).json({ success: true, data: record, channelPosted });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
