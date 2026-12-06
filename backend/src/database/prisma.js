import { PrismaClient } from '@prisma/client';
import { logger } from '../utils/logger.js';


export const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
});

export const connectDatabase = async () => {
  try {
    await prisma.$connect();
    logger.info('Connected to PostgreSQL database');
    return true;
  } catch (error) {
    logger.warn({ error: error.message }, 'Could not connect to database (check DATABASE_URL or start Docker DB):');
    return false;
  }
};
