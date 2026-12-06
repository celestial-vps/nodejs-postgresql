import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD_SECONDS = 30;

export function encodeBase32(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(secret) {
  const normalized = secret.replace(/=+$/, '').toUpperCase();
  if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) {
    throw new TypeError('Invalid base32 TOTP secret');
  }
  let bits = 0;
  let value = 0;
  const output = [];
  for (const character of normalized) {
    value = (value << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

export function generateTotpSecret() {
  return encodeBase32(randomBytes(20));
}

export function generateTotpCode(secret, epochSeconds, digits = 6) {
  const counter = Math.floor(epochSeconds / PERIOD_SECONDS);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', decodeBase32(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = ((digest[offset] & 127) << 24) |
    ((digest[offset + 1] & 255) << 16) |
    ((digest[offset + 2] & 255) << 8) |
    (digest[offset + 3] & 255);
  return String(binary % (10 ** digits)).padStart(digits, '0');
}

export function verifyTotpCode(secret, code, epochSeconds = Date.now() / 1000, lastAcceptedCounter = -1) {
  if (!/^\d{6}$/.test(String(code))) return null;
  const currentCounter = Math.floor(epochSeconds / PERIOD_SECONDS);
  const supplied = Buffer.from(String(code));
  for (const counter of [currentCounter, currentCounter - 1, currentCounter + 1]) {
    if (counter <= lastAcceptedCounter) continue;
    const expected = Buffer.from(generateTotpCode(secret, counter * PERIOD_SECONDS));
    if (timingSafeEqual(expected, supplied)) return counter;
  }
  return null;
}

export function createTotpUri(secret, accountName, issuer = 'Kasir POS') {
  const label = `${issuer}:${accountName}`;
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: String(PERIOD_SECONDS)
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`;
}
