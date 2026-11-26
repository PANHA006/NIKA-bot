import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateKhqrCardBuffer } from '../src/services/khqrCardGenerator.js';

const SAMPLE_1X1_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('KHQR Card Generator', () => {
  it('renders a valid PNG buffer', () => {
    const buffer = generateKhqrCardBuffer({
      qrBase64: SAMPLE_1X1_PNG_BASE64,
      merchantName: 'NIKA VIP',
      amount: 1.0,
      billNumber: 'INV-TEST-001',
    });

    assert.ok(Buffer.isBuffer(buffer));
    assert.ok(buffer.length > 1000);
    // PNG magic bytes: 89 50 4E 47
    assert.deepEqual(buffer.subarray(0, 4), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });
});
