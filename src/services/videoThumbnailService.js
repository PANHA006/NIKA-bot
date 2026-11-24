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
