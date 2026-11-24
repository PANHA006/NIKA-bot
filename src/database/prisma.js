import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
});

export const connectDatabase = async () => {
  try {
    await prisma.$connect();
    console.log('✅ បានភ្ជាប់ទៅកាន់ PostgreSQL Database ដោយជោគជ័យ!');
    return true;
  } catch (error) {
    console.warn('⚠️ មិនអាចភ្ជាប់ទៅកាន់ Database បានទេ (សូមពិនិត្យមើល DATABASE_URL ឬបើក Docker DB):', error.message);
    return false;
  }
};
