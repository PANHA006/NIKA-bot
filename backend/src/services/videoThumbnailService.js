import { prisma } from '../database/prisma.js';
import { logger } from '../utils/logger.js';


/**
 * បញ្ចូលទិន្នន័យ Video Thumbnail ថ្មីចូលទៅក្នុង Database
 * @param {object} data
 * @param {string} data.videoTitle - ចំណងជើងវីដេអូ
 * @param {string} data.videoThumbnail - Link រូបភាព Thumbnail
 * @param {string} [data.description] - អត្ថបទពិពណ៌នា (Nullable)
 * @returns {Promise<object>}
 */
export const createVideoThumbnail = async ({ videoTitle, videoThumbnail, description = null, status = 'ONGOING' }) => {
  try {
    const record = await prisma.videoThumbnail.create({
      data: {
        videoTitle,
        videoThumbnail,
        description,
        status: String(status || 'ONGOING').toUpperCase() === 'COMPLETE' ? 'COMPLETE' : 'ONGOING',
      },
    });
    logger.info({ videoTitle, record_id: record.id }, 'Saved new video thumbnail "{videoTitle}" [ID: {record_id}]');
    return record;
  } catch (error) {
    logger.error({ error: error.message }, 'Error saving video thumbnail:');
    throw error;
  }
};

/**
 * ស្វែងរក Video Thumbnail តាមរយៈ ID
 * @param {number} id
 * @returns {Promise<object|null>}
 */
export const getVideoThumbnailById = async (id) => {
  try {
    return await prisma.videoThumbnail.findUnique({
      where: { id: Number(id) },
      include: { _count: { select: { episodes: true } } },
    });
  } catch (error) {
    logger.error({ id, error: error.message }, 'Error fetching video thumbnail ID {id}:');
    return null;
  }
};

/**
 * ទាញយកបញ្ជី Video Thumbnails ថ្មីៗបំផុត
 * @param {number} [limit=10]
 * @returns {Promise<Array>}
 */
export const getRecentVideoThumbnails = async (limit = 10) => {
  try {
    return await prisma.videoThumbnail.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  } catch (error) {
    logger.error({ error: error.message }, 'Error fetching recent video thumbnails:');
    return [];
  }
};

/**
 * ទាញយកបញ្ជី Video Thumbnails ដោយគាំទ្រ Pagination (10 ធាតុក្នុង ១ ទំព័រ)
 */
export const getPaginatedVideoThumbnails = async ({ page = 1, limit = 10 } = {}) => {
  try {
    const safeLimit = Math.max(1, Number(limit) || 10);
    const total = await prisma.videoThumbnail.count();
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));
    const safePage = Math.min(totalPages, Math.max(1, Number(page) || 1));
    const skip = (safePage - 1) * safeLimit;

    const items = await prisma.videoThumbnail.findMany({
      orderBy: { createdAt: 'desc' },
      skip,
      take: safeLimit,
    });

    return { items, total, page: safePage, totalPages };
  } catch (error) {
    logger.error({ error: error.message }, 'Error fetching paginated video thumbnails:');
    return { items: [], total: 0, page: 1, totalPages: 1 };
  }
};
