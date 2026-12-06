import crypto from 'node:crypto';

export function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input)
    ? input
    : input instanceof Uint8Array
      ? Buffer.from(input.buffer, input.byteOffset, input.byteLength)
      : Buffer.from(String(input), 'utf8');
  return buf.toString('base64url');
}

export function base64UrlDecode(input) {
  if (typeof input !== 'string' || input.length === 0) {
    throw new TypeError('Invalid base64url input');
  }
  return Buffer.from(input, 'base64url');
}

export function randomId(prefix = '', bytes = 16) {
  const token = crypto.randomBytes(bytes).toString('base64url');
  return prefix ? `${prefix}${token}` : token;
}

export function sha256Buffer(input) {
  return crypto.createHash('sha256').update(input).digest();
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hasLeadingZeroBits(digestBuffer, difficultyBits) {
  if (!Number.isInteger(difficultyBits) || difficultyBits < 0 || difficultyBits > 32) {
    throw new RangeError('difficultyBits must be an integer between 0 and 32');
  }
  if (!digestBuffer || digestBuffer.length < 4) return false;
  if (difficultyBits === 0) return true;

  const fullZeroBytes = Math.floor(difficultyBits / 8);
  const remainingBits = difficultyBits % 8;

  for (let i = 0; i < fullZeroBytes; i++) {
    if (digestBuffer[i] !== 0) return false;
  }

  if (remainingBits > 0) {
    const mask = (0xff << (8 - remainingBits)) & 0xff;
    if ((digestBuffer[fullZeroBytes] & mask) !== 0) return false;
  }

  return true;
}

export function hmacSign(payloadStr, secret) {
  return crypto.createHmac('sha256', secret).update(payloadStr).digest('base64url');
}

export function hmacVerify(payloadStr, signatureB64Url, secret) {
  if (typeof signatureB64Url !== 'string' || !signatureB64Url || !secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(payloadStr).digest();
  let provided;
  try {
    provided = Buffer.from(signatureB64Url, 'base64url');
  } catch {
    return false;
  }
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(expected, provided);
}

export function deriveAesKey(secret) {
  return crypto.createHash('sha256').update('voucha-aes-v1:').update(secret).digest();
}

// AES-256-GCM seal
export function sealJson(dataObj, secret) {
  const key = deriveAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(dataObj), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${encrypted.toString('base64url')}.${authTag.toString('base64url')}`;
}

export function unsealJson(tokenStr, secret) {
  if (typeof tokenStr !== 'string' || !secret) return null;
  const parts = tokenStr.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const key = deriveAesKey(secret);
    const iv = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');
    const authTag = Buffer.from(parts[3], 'base64url');
    if (iv.length !== 12 || authTag.length !== 16) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return JSON.parse(decrypted.toString('utf8'));
  } catch {
    return null;
  }
}
