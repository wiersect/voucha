import assert from 'node:assert/strict';
import test from 'node:test';
import {
  base64UrlDecode,
  base64UrlEncode,
  hasLeadingZeroBits,
  hmacSign,
  hmacVerify,
  sealJson,
  unsealJson,
} from '../core/index.mjs';

test('base64UrlEncode and base64UrlDecode roundtrip UTF-8 and binary data', () => {
  const original = 'voucha:hybrid-captcha+100%/✓';
  const encoded = base64UrlEncode(original);
  assert.equal(encoded.includes('+'), false);
  assert.equal(encoded.includes('/'), false);
  assert.equal(encoded.includes('='), false);
  assert.equal(base64UrlDecode(encoded).toString('utf8'), original);
});

test('hasLeadingZeroBits checks exact bit boundaries on synthetic digest buffers', () => {
  const twentyZeros = Buffer.from([0x00, 0x00, 0x0f, 0xff, 0xaa, 0xbb]);
  assert.equal(hasLeadingZeroBits(twentyZeros, 0), true);
  assert.equal(hasLeadingZeroBits(twentyZeros, 8), true);
  assert.equal(hasLeadingZeroBits(twentyZeros, 15), true);
  assert.equal(hasLeadingZeroBits(twentyZeros, 16), true);
  assert.equal(hasLeadingZeroBits(twentyZeros, 20), true);
  assert.equal(hasLeadingZeroBits(twentyZeros, 21), false);

  const fifteenZeros = Buffer.from([0x00, 0x01, 0xff, 0xff]);
  assert.equal(hasLeadingZeroBits(fifteenZeros, 15), true);
  assert.equal(hasLeadingZeroBits(fifteenZeros, 16), false);

  assert.throws(() => hasLeadingZeroBits(twentyZeros, -1), RangeError);
  assert.throws(() => hasLeadingZeroBits(twentyZeros, 33), RangeError);
});

test('hmacSign and hmacVerify detect payload tampering and wrong secrets', () => {
  const secret = 'super-secret-key-32-bytes-minimum';
  const payload = 'vt_v1.eyJzdWIiOiJjaF8xMjMifQ';
  const sig = hmacSign(payload, secret);

  assert.equal(hmacVerify(payload, sig, secret), true);
  assert.equal(hmacVerify(payload + 'x', sig, secret), false);
  assert.equal(hmacVerify(payload, sig, 'different-secret'), false);
  assert.equal(hmacVerify(payload, sig.slice(0, -2), secret), false);
});

test('sealJson and unsealJson provide authenticated AES-256-GCM encryption', () => {
  const secret = 'aes-gcm-master-secret-key';
  const data = { challengeId: 'ch_abc', expectedSliderX: 142, requirePuzzle: true };
  const sealed = sealJson(data, secret);

  assert.equal(sealed.startsWith('v1.'), true);
  assert.equal(sealed.includes('142'), false);
  assert.deepEqual(unsealJson(sealed, secret), data);

  const parts = sealed.split('.');
  const flipped = parts[2][0] === 'A' ? 'B' + parts[2].slice(1) : 'A' + parts[2].slice(1);
  const tampered = `${parts[0]}.${parts[1]}.${flipped}.${parts[3]}`;
  assert.equal(unsealJson(tampered, secret), null);
  assert.equal(unsealJson(sealed, 'wrong-secret'), null);
  assert.equal(unsealJson('not-a-token', secret), null);
});
