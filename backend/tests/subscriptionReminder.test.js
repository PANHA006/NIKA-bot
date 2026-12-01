import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../src/database/prisma.js';
import {
  buildReminderMessage,
  msUntilNextHour,
  sendSubscriptionExpiryReminders,
} from '../src/services/subscriptionReminderService.js';

/**
 * F19 — Subscription expiry reminders
 */
describe('F19 — Subscription expiry reminders', () => {
  const originalSubscription = prisma.subscription;
  const originalReminderDays = process.env.SUBSCRIPTION_REMINDER_DAYS;

  const NOW = new Date('2026-12-01T09:00:00.000Z');

  const daysFromNow = (days) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000);

  beforeEach(() => {
    delete process.env.SUBSCRIPTION_REMINDER_DAYS;
  });

  afterEach(() => {
    prisma.subscription = originalSubscription;
    if (originalReminderDays === undefined) delete process.env.SUBSCRIPTION_REMINDER_DAYS;
    else process.env.SUBSCRIPTION_REMINDER_DAYS = originalReminderDays;
  });

  it('only targets ACTIVE MONTHLY plans expiring within the window and not yet reminded', async () => {
    let where = null;
    prisma.subscription = {
      findMany: async (args) => {
        where = args.where;
        return [];
      },
    };

    await sendSubscriptionExpiryReminders({ now: NOW, daysAhead: 3 });

    assert.equal(where.status, 'ACTIVE');
    assert.equal(where.planType, 'MONTHLY');
    assert.equal(where.renewalRemindedAt, null);
    assert.equal(where.expireDate.gt.getTime(), NOW.getTime());
    assert.equal(where.expireDate.lte.getTime(), daysFromNow(3).getTime());
    assert.deepEqual(where.user, { isBanned: false });
  });

  it('sends one reminder per subscriber and stamps renewalRemindedAt', async () => {
    const subs = [
      {
        id: 1,
        userId: 10,
        expireDate: daysFromNow(2),
        user: { id: 10, telegramId: '111', name: 'សុខា' },
      },
      {
        id: 2,
        userId: 11,
        expireDate: daysFromNow(1),
        user: { id: 11, telegramId: '222', name: 'Dara' },
      },
    ];

    prisma.subscription = {
      findMany: async () => subs,
      update: async ({ where, data }) => ({ id: where.id, ...data }),
    };

    const sent = [];
    const result = await sendSubscriptionExpiryReminders({
      now: NOW,
      daysAhead: 3,
      sendMessage: async (sub) => {
        sent.push({ telegramId: sub.user.telegramId, daysLeft: sub.daysLeft });
      },
    });

    assert.deepEqual(result, { candidates: 2, sentCount: 2, failedCount: 0 });
    assert.equal(sent.length, 2);
    assert.equal(sent[0].telegramId, '111');
    assert.equal(sent[0].daysLeft, 2);
    assert.equal(sent[1].daysLeft, 1);
  });

  it('counts delivery failures without aborting the rest of the batch', async () => {
    prisma.subscription = {
      findMany: async () => [
        { id: 1, expireDate: daysFromNow(2), user: { id: 10, telegramId: '111', name: 'A' } },
        { id: 2, expireDate: daysFromNow(2), user: { id: 11, telegramId: '222', name: 'B' } },
      ],
      update: async () => ({ id: 1 }),
    };

    const result = await sendSubscriptionExpiryReminders({
      now: NOW,
      daysAhead: 3,
      sendMessage: async (sub) => {
        if (sub.user.telegramId === '111') throw new Error('blocked by user');
      },
    });

    assert.equal(result.sentCount, 1);
    assert.equal(result.failedCount, 1);
  });

  it('skips subscribers whose Telegram id is missing', async () => {
    prisma.subscription = {
      findMany: async () => [{ id: 1, expireDate: daysFromNow(2), user: { id: 10, name: 'No TID' } }],
      update: async () => ({ id: 1 }),
    };

    let called = false;
    const result = await sendSubscriptionExpiryReminders({
      now: NOW,
      sendMessage: async () => {
        called = true;
      },
    });

    assert.equal(called, false);
    assert.equal(result.sentCount, 0);
  });

  it('honours SUBSCRIPTION_REMINDER_DAYS from the environment', async () => {
    process.env.SUBSCRIPTION_REMINDER_DAYS = '7';

    let where = null;
    prisma.subscription = {
      findMany: async (args) => {
        where = args.where;
        return [];
      },
    };

    await sendSubscriptionExpiryReminders({ now: NOW });
    assert.equal(where.expireDate.lte.getTime(), daysFromNow(7).getTime());
  });

  it('builds a Khmer reminder message including the expiry date', () => {
    const text = buildReminderMessage({
      name: 'សុខា',
      expireDate: new Date('2026-12-03T00:00:00.000Z'),
      daysLeft: 2,
    });

    assert.match(text, /សុខា/);
    assert.match(text, /2 ថ្ងៃ/);
    assert.match(text, /VIP Monthly/);
    assert.match(text, /Dec 2026/);
  });

  it('schedules the next run for the following day when the hour already passed', () => {
    // ប្រើម៉ោង Local (setHours ជា local) ដើម្បីកុំឱ្យខុសពេលរត់ក្នុង timezone ផ្សេង
    const at10 = new Date(2026, 11, 1, 10, 0, 0, 0);
    const ms = msUntilNextHour(at10, 9);
    assert.equal(ms, 23 * 60 * 60 * 1000);

    // មុនម៉ោង ៩ → គួររត់នៅថ្ងៃដដែល
    const at8 = new Date(2026, 11, 1, 8, 0, 0, 0);
    assert.equal(msUntilNextHour(at8, 9), 60 * 60 * 1000);
  });
});
