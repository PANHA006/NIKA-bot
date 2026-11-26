import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createUserStateService } from '../src/services/userStateService.js';

describe('UserState / users_state service', () => {
  it('upserts user state with currentState, action, and pendingOrderId', async () => {
    let capturedArgs = null;
    const mockDb = {
      userState: {
        upsert: async (args) => {
          capturedArgs = args;
          return { id: 1, ...args.create };
        },
      },
    };

    const { upsertUserState } = createUserStateService(mockDb);
    const result = await upsertUserState({
      userId: 42,
      currentState: 'AWAITING_PAYMENT',
      lastAction: 'pay_plan:MONTHLY',
      pendingOrderId: 'INV-123',
    });

    assert.equal(result.userId, 42);
    assert.equal(result.currentState, 'AWAITING_PAYMENT');
    assert.equal(capturedArgs.where.userId, 42);
    assert.equal(capturedArgs.update.pendingOrderId, 'INV-123');
  });

  it('clears pendingOrderId and updates state when payment completes', async () => {
    let capturedArgs = null;
    const mockDb = {
      userState: {
        upsert: async (args) => {
          capturedArgs = args;
          return { id: 1, userId: 42, ...args.update };
        },
      },
    };

    const { clearPendingOrder } = createUserStateService(mockDb);
    const result = await clearPendingOrder(42, 'VIP_ACTIVE');

    assert.equal(result.currentState, 'VIP_ACTIVE');
    assert.equal(capturedArgs.update.pendingOrderId, null);
  });

  it('returns null safely when userId is missing or DB throws', async () => {
    const mockDb = {
      userState: {
        upsert: async () => {
          throw new Error('DB down');
        },
        findUnique: async () => {
          throw new Error('DB down');
        },
      },
    };

    const { upsertUserState, getUserState } = createUserStateService(mockDb);
    assert.equal(await upsertUserState({ userId: null }), null);
    assert.equal(await upsertUserState({ userId: 1, currentState: 'IDLE' }), null);
    assert.equal(await getUserState(1), null);
  });
});
