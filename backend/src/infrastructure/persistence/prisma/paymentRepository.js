import { prisma } from '../../../database/prisma.js';
import { clearPendingOrder } from '../../../services/userStateService.js';

/**
 * Prisma Repository Adapter សម្រាប់ User & UserState ក្នុង Payment flow
 */
export const prismaPaymentUserRepository = {
  findById: (userId) => prisma.user.findUnique({ where: { id: userId } }),
};

export const prismaUserStateStore = {
  clearPendingOrder: (userId, nextState = 'VIP_ACTIVE') =>
    clearPendingOrder(userId, nextState),
};
