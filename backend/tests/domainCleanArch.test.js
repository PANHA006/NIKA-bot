import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, maskText } from '../src/domain/channel/masking.js';
import {
  VIDEO_STATUSES,
  buildVideoCaption,
  computeVideoChannelCoverage,
  normalizeVideoStatus,
  parseMediaInput,
} from '../src/domain/video/videoRules.js';
import {
  DAY_MS,
  calculateSubscriptionOutcome,
  isPaymentAmountValid,
} from '../src/domain/payment/subscriptionPolicy.js';

describe('Clean Architecture Phase 1 — Pure Domain Layer', () => {
  it('escapes HTML and masks sensitive strings cleanly', () => {
    assert.equal(escapeHtml('<script>&"'), '&lt;script&gt;&amp;"');
    assert.equal(maskText('Sokha', 2, 0), 'So***');
    assert.equal(maskText('721998867', 3, 2), '721***67');
  });

  it('normalizes video status, builds captions, and computes channel coverage', () => {
    assert.equal(normalizeVideoStatus('complete'), VIDEO_STATUSES.COMPLETE);
    assert.equal(normalizeVideoStatus('invalid'), VIDEO_STATUSES.ONGOING);

    assert.match(buildVideoCaption('Movie <1>', 'Desc', 'COMPLETE'), /Movie &lt;1&gt;/);
    assert.match(buildVideoCaption('Movie <1>', 'Desc', 'COMPLETE'), /Complete/);
    assert.match(buildVideoCaption('Movie <1>', 'Desc', 'ONGOING'), /Ongoing/);

    const dataMedia = parseMediaInput('data:image/jpeg;base64,aGVsbG8=');
    assert.equal(dataMedia.isDataUrl, true);
    assert.equal(dataMedia.mediaInput.filename, 'thumbnail.jpg');

    const cov = computeVideoChannelCoverage(
      [{ chatId: '-1001', messageId: 10 }],
      [
        { role: 'VIP', name: 'VIP', channelId: '-1001' },
        { role: 'FREE', name: 'Free', channelId: '-1002' },
        { role: 'SERVICE', name: 'Svc', channelId: '-1003' },
      ]
    );
    assert.equal(cov.postedCount, 1);
    assert.equal(cov.totalTarget, 2);
    assert.equal(cov.missing[0].role, 'FREE');
  });

  it('calculates subscription expiration outcomes and validates payment amounts', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const createdMonthly = calculateSubscriptionOutcome({ planType: 'MONTHLY', now });
    assert.equal(createdMonthly.action, 'CREATE');
    assert.equal(createdMonthly.expireDate.getTime(), now.getTime() + 30 * DAY_MS);

    const existingActive = {
      planType: 'MONTHLY',
      expireDate: new Date('2026-12-10T00:00:00Z'),
    };
    const extended = calculateSubscriptionOutcome({
      planType: 'MONTHLY',
      existingSubscription: existingActive,
      now,
    });
    assert.equal(extended.action, 'UPDATE');
    assert.equal(extended.expireDate.getTime(), existingActive.expireDate.getTime() + 30 * DAY_MS);

    const upgraded = calculateSubscriptionOutcome({
      planType: 'LIFETIME',
      existingSubscription: existingActive,
      now,
    });
    assert.equal(upgraded.planType, 'LIFETIME');
    assert.equal(upgraded.expireDate, null);

    const trialUpgraded = calculateSubscriptionOutcome({
      planType: 'MONTHLY',
      existingSubscription: { planType: 'TRIAL', expireDate: new Date('2026-12-02T00:00:00Z') },
      now,
    });
    assert.equal(trialUpgraded.action, 'UPDATE');
    assert.equal(trialUpgraded.planType, 'MONTHLY');

    assert.equal(isPaymentAmountValid(1.0, 1.0), true);
    assert.equal(isPaymentAmountValid(5.0, 1.0), false);
    assert.equal(isPaymentAmountValid(5.0, undefined), true);
  });
});
