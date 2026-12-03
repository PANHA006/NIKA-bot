import { prisma } from '../database/prisma.js';
import { logger } from '../utils/logger.js';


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
  // បញ្ចូល first_name និង last_name ទៅជា name តែមួយ
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || 'Telegram User';
  const username = from.username || null;

  try {
    const existingUser = await prisma.user.findUnique({
      where: { telegramId },
    });

    if (existingUser) {
      // ធ្វើបច្ចុប្បន្នភាពម៉ោងសកម្មភាពចុងក្រោយ និងព័ត៌មាន Profile ថ្មីៗ
      const updatedUser = await prisma.user.update({
        where: { telegramId },
        data: {
          name: name || existingUser.name,
          username: username !== null ? username : existingUser.username,
          lastActive: new Date(),
        },
      });
      return { user: updatedUser, isNew: false };
    }

    // បញ្ចូល User ថ្មី
    const newUser = await prisma.user.create({
      data: {
        telegramId,
        name,
        username,
      },
    });

    logger.info({ name, username: username || null, telegramId }, '🎉 បានរក្សាទុក User ថ្មីក្នុង Database');
    return { user: newUser, isNew: true };
  } catch (error) {
    logger.error({ error: error.message }, '❌ មានបញ្ហាក្នុងការរក្សាទុកទិន្នន័យ User ទៅកាន់ Database:');
    return { user: null, isNew: false };
  }
};
