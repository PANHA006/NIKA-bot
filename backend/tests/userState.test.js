import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createUserStateService } from '../src/services/userStateService.js';
import {
  USER_STATES,
  canTransition,
  isValidUserState,
  resolveStateTransition,
} from '../src/domain/user/userStateMachine.js';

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

  it('validates states and transitions in userStateMachine', () => {
    assert.equal(isValidUserState(USER_STATES.AWAITING_PAYMENT), true);
    assert.equal(isValidUserState('UNKNOWN_STATE'), false);
    assert.equal(canTransition(USER_STATES.IDLE, USER_STATES.VIEWING_PLANS), true);
    assert.equal(canTransition(USER_STATES.AWAITING_PAYMENT, USER_STATES.VIP_EXPIRED), false);

    const invalidTarget = resolveStateTransition(USER_STATES.IDLE, 'BOGUS');
    assert.equal(invalidTarget.allowed, false);
    assert.equal(invalidTarget.nextState, USER_STATES.IDLE);
  });

  it('transitions user state via transitionUserState and rejects unknown target states', async () => {
    let storedState = { userId: 7, currentState: USER_STATES.VIEWING_PLANS };
    const mockDb = {
      userState: {
        findUnique: async () => storedState,
        upsert: async (args) => {
          storedState = { id: 1, userId: args.where.userId, ...args.update };
          return storedState;
        },
      },
    };

    const { transitionUserState } = createUserStateService(mockDb);
    const next = await transitionUserState({
      userId: 7,
      toState: USER_STATES.AWAITING_PAYMENT,
      pendingOrderId: 'INV-999',
    });
    assert.equal(next.currentState, USER_STATES.AWAITING_PAYMENT);
    assert.equal(next.pendingOrderId, 'INV-999');

    const rejected = await transitionUserState({
      userId: 7,
      toState: 'INVALID_STATE',
    });
    assert.equal(rejected, null);
  });
});
