import { prisma } from '../database/prisma.js';
import { logger } from '../utils/logger.js';


/**
 * បង្កើត UserState Service ដោយអនុញ្ញាតឱ្យ inject Prisma client សម្រាប់ unit testing
 */
export const createUserStateService = (db = prisma) => {
  const upsertUserState = async ({
    userId,
    currentState = 'IDLE',
    lastCommand,
    lastAction,
    pendingOrderId,
    metadata,
  }) => {
    if (!userId) return null;

    const updateData = { currentState };
    if (lastCommand !== undefined) updateData.lastCommand = lastCommand;
    if (lastAction !== undefined) updateData.lastAction = lastAction;
    if (pendingOrderId !== undefined) updateData.pendingOrderId = pendingOrderId;
    if (metadata !== undefined) updateData.metadata = metadata;

    try {
      return await db.userState.upsert({
        where: { userId },
        create: {
          userId,
          currentState,
          lastCommand: lastCommand ?? null,
          lastAction: lastAction ?? null,
          pendingOrderId: pendingOrderId ?? null,
          metadata: metadata ?? undefined,
        },
        update: updateData,
      });
    } catch (error) {
      logger.error({ error: error.message }, '❌ Error upserting user state:');
      return null;
    }
  };

  const getUserState = async (userId) => {
    if (!userId) return null;

    try {
      return await db.userState.findUnique({
        where: { userId },
      });
    } catch (error) {
      logger.error({ error: error.message }, '❌ Error fetching user state:');
      return null;
    }
  };

  const clearPendingOrder = async (userId, nextState = 'VIP_ACTIVE') => {
    return upsertUserState({
      userId,
      currentState: nextState,
      pendingOrderId: null,
    });
  };

  return {
    upsertUserState,
    getUserState,
    clearPendingOrder,
  };
};

const defaultService = createUserStateService();
export const upsertUserState = defaultService.upsertUserState;
export const getUserState = defaultService.getUserState;
export const clearPendingOrder = defaultService.clearPendingOrder;
