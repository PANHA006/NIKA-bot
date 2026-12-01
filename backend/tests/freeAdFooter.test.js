import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { appendFreeAdFooter, getFreeAdFooterHtml } from '../src/utils/freeAdFooter.js';

describe('F20 — Free-user sponsored footer ads', () => {
  const envKeys = ['FREE_AD_FOOTER_ENABLED', 'FREE_AD_FOOTER_TEXT', 'FREE_AD_FOOTER_URL'];
  const originalEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));

  afterEach(() => {
    for (const k of envKeys) {
      if (originalEnv[k] === undefined) delete process.env[k];
      else process.env[k] = originalEnv[k];
    }
  });

  it('appends sponsored footer for free users and omits it for VIP users', () => {
    delete process.env.FREE_AD_FOOTER_ENABLED;
    delete process.env.FREE_AD_FOOTER_TEXT;
    delete process.env.FREE_AD_FOOTER_URL;

    const freeMsg = appendFreeAdFooter('🎬 <b>Demo</b>', { isVip: false });
    const vipMsg = appendFreeAdFooter('🎬 <b>Demo</b>', { isVip: true });

    assert.match(freeMsg, /<blockquote>📢 /);
    assert.equal(vipMsg, '🎬 <b>Demo</b>');
  });

  it('supports custom text and optional URL with HTML escaping', () => {
    process.env.FREE_AD_FOOTER_TEXT = 'Sponsored <Promo> & Deals';
    process.env.FREE_AD_FOOTER_URL = 'https://t.me/example_channel';

    const footer = getFreeAdFooterHtml();
    assert.match(footer, /Sponsored &lt;Promo&gt; &amp; Deals/);
    assert.match(footer, /<a href="https:\/\/t\.me\/example_channel">មើលបន្ថែម<\/a>/);
  });

  it('returns null when FREE_AD_FOOTER_ENABLED=false', () => {
    process.env.FREE_AD_FOOTER_ENABLED = 'false';
    assert.equal(getFreeAdFooterHtml(), null);
    assert.equal(appendFreeAdFooter('Hello', { isVip: false }), 'Hello');
  });
});
