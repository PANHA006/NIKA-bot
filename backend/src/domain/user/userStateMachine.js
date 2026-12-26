/**
 * Domain Finite State Machine សម្រាប់គ្រប់គ្រងស្ថានភាព User (UserState)។
 * គ្មាន dependency លើ Prisma ឬ Telegraf ទេ — អាច test ជា pure unit tests បាន។
 */

export const USER_STATES = Object.freeze({
  IDLE: 'IDLE',
  VIEWING_PLANS: 'VIEWING_PLANS',
  AWAITING_PAYMENT: 'AWAITING_PAYMENT',
  VIP_ACTIVE: 'VIP_ACTIVE',
  VIP_EXPIRED: 'VIP_EXPIRED',
  SUPPORT: 'SUPPORT',
});

const VALID_STATE_SET = new Set(Object.values(USER_STATES));

export const STATE_TRANSITIONS = Object.freeze({
  [USER_STATES.IDLE]: new Set([
    USER_STATES.IDLE,
    USER_STATES.VIEWING_PLANS,
    USER_STATES.AWAITING_PAYMENT,
    USER_STATES.VIP_ACTIVE,
    USER_STATES.SUPPORT,
  ]),
  [USER_STATES.VIEWING_PLANS]: new Set([
    USER_STATES.VIEWING_PLANS,
    USER_STATES.AWAITING_PAYMENT,
    USER_STATES.IDLE,
    USER_STATES.VIP_ACTIVE,
    USER_STATES.SUPPORT,
  ]),
  [USER_STATES.AWAITING_PAYMENT]: new Set([
    USER_STATES.AWAITING_PAYMENT,
    USER_STATES.VIP_ACTIVE,
    USER_STATES.IDLE,
    USER_STATES.VIEWING_PLANS,
    USER_STATES.SUPPORT,
  ]),
  [USER_STATES.VIP_ACTIVE]: new Set([
    USER_STATES.VIP_ACTIVE,
    USER_STATES.VIP_EXPIRED,
    USER_STATES.VIEWING_PLANS,
    USER_STATES.AWAITING_PAYMENT,
    USER_STATES.IDLE,
    USER_STATES.SUPPORT,
  ]),
  [USER_STATES.VIP_EXPIRED]: new Set([
    USER_STATES.VIP_EXPIRED,
    USER_STATES.VIEWING_PLANS,
    USER_STATES.AWAITING_PAYMENT,
    USER_STATES.VIP_ACTIVE,
    USER_STATES.IDLE,
    USER_STATES.SUPPORT,
  ]),
  [USER_STATES.SUPPORT]: new Set([
    USER_STATES.SUPPORT,
    USER_STATES.IDLE,
    USER_STATES.VIEWING_PLANS,
    USER_STATES.AWAITING_PAYMENT,
    USER_STATES.VIP_ACTIVE,
  ]),
});

export const isValidUserState = (state) => VALID_STATE_SET.has(state);

export const canTransition = (fromState, toState) => {
  if (!isValidUserState(toState)) return false;
  if (!fromState) return true;
  if (!isValidUserState(fromState)) return true;
  return STATE_TRANSITIONS[fromState]?.has(toState) ?? false;
};

export const resolveStateTransition = (fromState, toState) => {
  if (!isValidUserState(toState)) {
    return {
      allowed: false,
      nextState: isValidUserState(fromState) ? fromState : USER_STATES.IDLE,
      reason: `Unknown target state: ${toState}`,
    };
  }

  const normalizedFrom = isValidUserState(fromState) ? fromState : USER_STATES.IDLE;
  const allowed = canTransition(normalizedFrom, toState);
  return {
    allowed,
    nextState: toState,
    reason: allowed ? null : `Unexpected transition: ${normalizedFrom} -> ${toState}`,
  };
};
