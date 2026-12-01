import { prisma } from '../database/prisma.js';

/**
 * បញ្ចូលទិន្នន័យ Video Thumbnail ថ្មីចូលទៅក្នុង Database
 * @param {object} data
 * @param {string} data.videoTitle - ចំណងជើងវីដេអូ
 * @param {string} data.videoThumbnail - Link រូបភាព Thumbnail
 * @param {string} [data.description] - អត្ថបទពិពណ៌នា (Nullable)
 * @returns {Promise<object>}
 */
export const createVideoThumbnail = async ({ videoTitle, videoThumbnail, description = null }) => {
  try {
    const record = await prisma.videoThumbnail.create({
      data: {
        videoTitle,
        videoThumbnail,
        description,
      },
    });
    console.log(`✅ បានរក្សាទុក Video Thumbnail ថ្មី: "${videoTitle}" [ID: ${record.id}]`);
    return record;
  } catch (error) {
    console.error('❌ មានបញ្ហាក្នុងការរក្សាទុក Video Thumbnail:', error.message);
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
    });
  } catch (error) {
    console.error(`❌ មានបញ្ហាក្នុងការទាញយក Video Thumbnail ID ${id}:`, error.message);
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
    console.error('❌ មានបញ្ហាក្នុងការទាញយកបញ្ជី Video Thumbnails:', error.message);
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
    console.error('❌ មានបញ្ហាក្នុងការទាញយកបញ្ជី Video Thumbnails (paginated):', error.message);
    return { items: [], total: 0, page: 1, totalPages: 1 };
  }
};
