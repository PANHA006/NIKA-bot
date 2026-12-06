import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPaginationQuery,
  buildThumbnailPayload,
  calcVipRate,
  formatAmount,
  getDbStatusColor,
  getEndpointsForTab,
  getPaymentStatusMeta,
  getUserActivityStatus,
  getVideoStatusMeta,
  validateThumbnailInput,
  validateUserInput,
} from '../src/utils/dashboardHelpers.js';
import { apiFetch, formatApiError, parseSafeJson } from '../src/api.js';

describe('dashboardHelpers unit tests', () => {
  it('computes user activity status based on 24h window', () => {
    const now = 1_700_000_000_000;
    const recent = new Date(now - 2 * 60 * 60 * 1000).toISOString();
    const stale = new Date(now - 25 * 60 * 60 * 1000).toISOString();

    assert.equal(getUserActivityStatus(recent, now).isActive, true);
    assert.equal(getUserActivityStatus(recent, now).chipClass, 'mat-chip-success');

    assert.equal(getUserActivityStatus(stale, now).isActive, false);
    assert.equal(getUserActivityStatus(stale, now).chipClass, 'mat-chip-muted');

    assert.equal(getUserActivityStatus(null, now).isActive, false);
  });

  it('maps payment statuses to proper labels and classes', () => {
    assert.deepEqual(getPaymentStatusMeta('SUCCESS'), {
      label: '● ជោគជ័យ',
      chipClass: 'mat-chip-success',
    });
    assert.deepEqual(getPaymentStatusMeta('FAILED'), {
      label: '✕ បរាជ័យ',
      chipClass: 'mat-chip-danger',
    });
    assert.deepEqual(getPaymentStatusMeta('PENDING'), {
      label: '⏳ PENDING',
      chipClass: 'mat-chip-amber',
    });
  });

  it('formats amounts safely including null/undefined', () => {
    assert.equal(formatAmount(5), '5.00');
    assert.equal(formatAmount(1.5), '1.50');
    assert.equal(formatAmount(null), '0.00');
    assert.equal(formatAmount(undefined), '0.00');
    assert.equal(formatAmount('bad'), '0.00');
  });

  it('builds pagination query strings cleanly', () => {
    assert.equal(
      buildPaginationQuery({ page: 2, limit: 20, search: ' nika ', status: 'ALL' }),
      'page=2&limit=20&search=nika'
    );
    assert.equal(
      buildPaginationQuery({ page: 1, limit: 10, search: '', status: 'success' }),
      'page=1&limit=10&status=SUCCESS'
    );
  });

  it('returns only relevant endpoints per active tab', () => {
    assert.deepEqual(getEndpointsForTab('dashboard'), [
      'stats',
      'users',
      'payments',
      'channels',
      'thumbnails',
    ]);
    assert.deepEqual(getEndpointsForTab('users'), ['stats', 'users']);
    assert.deepEqual(getEndpointsForTab('payments'), ['stats', 'payments']);
    // មុខងារ Broadcast ត្រូវបានដកចេញ — tab មិនស្គាល់ត្រូវធ្លាក់មកត្រឹម stats
    assert.deepEqual(getEndpointsForTab('ads-logs'), ['stats']);
    assert.deepEqual(getEndpointsForTab('channels'), ['stats', 'channels']);
    assert.deepEqual(getEndpointsForTab('videos'), ['stats', 'thumbnails']);
  });

  it('validates add/edit user inputs', () => {
    assert.equal(validateUserInput({ telegramId: '', name: 'Sokha', isEdit: false }).valid, false);
    assert.equal(validateUserInput({ telegramId: '123', name: '', isEdit: false }).valid, false);
    assert.equal(validateUserInput({ telegramId: '123', name: 'Sokha', isEdit: false }).valid, true);
    assert.equal(validateUserInput({ telegramId: '', name: 'Sokha', isEdit: true }).valid, true);
  });
});

describe('thumbnail form helpers', () => {
  it('validates thumbnail title and http/https URL', () => {
    assert.equal(validateThumbnailInput({ videoTitle: '', videoThumbnail: 'https://a.com/1.jpg' }).valid, false);
    assert.equal(validateThumbnailInput({ videoTitle: 'Title', videoThumbnail: '' }).valid, false);
    assert.equal(validateThumbnailInput({ videoTitle: 'Title', videoThumbnail: 'ftp://a.com/1.jpg' }).valid, false);
    assert.equal(validateThumbnailInput({ videoTitle: 'Title', videoThumbnail: 'not-a-url' }).valid, false);
    assert.deepEqual(
      validateThumbnailInput({ videoTitle: ' Demo ', videoThumbnail: 'https://example.com/thumb.jpg' }),
      { valid: true, error: null }
    );
    assert.deepEqual(
      validateThumbnailInput({ videoTitle: ' Upload ', videoThumbnail: 'data:image/png;base64,AAAA' }),
      { valid: true, error: null }
    );
    const fiveMbBase64 = `data:image/jpeg;base64,${'A'.repeat(5 * 1024 * 1024)}`;
    assert.deepEqual(validateThumbnailInput({ videoTitle: '5MB', videoThumbnail: fiveMbBase64 }), {
      valid: true,
      error: null,
    });
    const overTenMbBase64 = `data:image/jpeg;base64,${'A'.repeat(14 * 1024 * 1024 + 1)}`;
    assert.equal(validateThumbnailInput({ videoTitle: 'Over', videoThumbnail: overTenMbBase64 }).valid, false);
  });

  it('builds normalized thumbnail payload', () => {
    assert.deepEqual(
      buildThumbnailPayload({
        videoTitle: '  My Video  ',
        videoThumbnail: '  https://example.com/thumb.jpg  ',
        description: '  Desc  ',
        postTargets: { bot: true, free: true, vip: false, backup: true },
      }),
      {
        videoTitle: 'My Video',
        videoThumbnail: 'https://example.com/thumb.jpg',
        description: 'Desc',
        status: 'ONGOING',
        sendAs: 'DOCUMENT',
        postTargets: { bot: false, free: true, vip: false, backup: true },
      }
    );
    assert.equal(getVideoStatusMeta('COMPLETE').label, '✅ Complete');
    assert.equal(getVideoStatusMeta('ONGOING').label, '⏳ Ongoing');
  });
});

describe('DB status color and apiFetch resilience', () => {
  it('maps databaseStatus to green, red, or amber color', () => {
    assert.equal(getDbStatusColor('Connected'), '#10b981');
    assert.equal(getDbStatusColor('Disconnected'), '#ef4444');
    assert.equal(getDbStatusColor('Connecting...'), '#f59e0b');
  });

  it('parseSafeJson returns null on non-JSON HTML response', async () => {
    const htmlResponse = new Response('<!DOCTYPE html><html></html>', { status: 500 });
    assert.equal(await parseSafeJson(htmlResponse), null);

    const jsonResponse = new Response(JSON.stringify({ success: true }), { status: 200 });
    assert.deepEqual(await parseSafeJson(jsonResponse), { success: true });
  });

  it('apiFetch retries transient 500 on GET and succeeds', async () => {
    let calls = 0;
    const mockFetch = async () => {
      calls += 1;
      if (calls < 3) {
        return new Response('Proxy error', { status: 500 });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    };

    const res = await apiFetch('/api/stats', {}, { retries: 2, delayMs: 1, fetchImpl: mockFetch });
    assert.equal(calls, 3);
    assert.equal(res.status, 200);
  });

  it('apiFetch does not retry on 401 or POST requests', async () => {
    let getCalls = 0;
    let unauthorizedTriggered = false;
    const res401 = await apiFetch(
      '/api/stats',
      {},
      {
        retries: 2,
        delayMs: 1,
        onUnauthorized: () => {
          unauthorizedTriggered = true;
        },
        fetchImpl: async () => {
          getCalls += 1;
          return new Response('Unauthorized', { status: 401 });
        },
      }
    );
    assert.equal(getCalls, 1);
    assert.equal(res401.status, 401);
    assert.equal(unauthorizedTriggered, true);

    let postCalls = 0;
    const resPost = await apiFetch(
      '/api/broadcast/send',
      { method: 'POST' },
      {
        delayMs: 1,
        fetchImpl: async () => {
          postCalls += 1;
          return new Response('Error', { status: 500 });
        },
      }
    );
    assert.equal(postCalls, 1);
    assert.equal(resPost.status, 500);
  });

  it('formatApiError explains proxy/backend failures when response has no JSON', () => {
    const proxyErr = new Response('', { status: 502 });
    const msg = formatApiError(proxyErr, null);
    assert.ok(msg.includes('HTTP 502'));
    assert.equal(formatApiError(new Response('', { status: 400 }), { error: 'Bad' }), 'Bad');
  });
});

describe('Dashboard VIP conversion rate', () => {
  it('computes VIP conversion rate safely', () => {
    assert.equal(calcVipRate(0, 0), '0.0');
    assert.equal(calcVipRate(1, 2), '50.0');
    assert.equal(calcVipRate(5, 3), '100.0');
  });
});
