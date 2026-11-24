import { prisma } from '../database/prisma.js';

/**
 * ស្វែងរក ឬរក្សាទុក User ចូលក្នុង PostgreSQL Database
 * @param {object} from - Telegram User object (ctx.from)
 * @returns {Promise<{ user: object|null, isNew: boolean }>}
 */
export const findOrCreateUser = async (from) => {
  if (!from || !from.id) {
    return { user: null, isNew: false };
  }

  const telegramId = from.id.toString();
  const firstName = from.first_name || '';
  const lastName = from.last_name || null;
  const username = from.username || null;

  try {
    const existingUser = await prisma.user.findUnique({
      where: { telegramId },
    });

    if (existingUser) {
      // ធ្វើបច្ចុប្បន្នភាពម៉ោងសកម្មភាពចុងក្រោយ (last_active)
      const updatedUser = await prisma.user.update({
        where: { telegramId },
        data: {
          firstName,
          lastName,
          username,
          lastActive: new Date(),
        },
      });
      return { user: updatedUser, isNew: false };
    }

    // បញ្ចូល User ថ្មី
    const newUser = await prisma.user.create({
      data: {
        telegramId,
        firstName,
        lastName,
        username,
      },
    });

    console.log(`🎉 បានរក្សាទុក User ថ្មីក្នុង Database: ${firstName} (@${username || 'N/A'}) [ID: ${telegramId}]`);
    return { user: newUser, isNew: true };
  } catch (error) {
    console.error('❌ មានបញ្ហាក្នុងការរក្សាទុកទិន្នន័យ User ទៅកាន់ Database:', error.message);
    return { user: null, isNew: false };
  }
};
