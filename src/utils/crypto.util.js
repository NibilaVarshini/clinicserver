'use strict';

const crypto = require('crypto');

/** SHA-256 hex digest. Used for refresh tokens, OTPs and reset tokens. */
function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/** Constant-time comparison of two hex digests. */
function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

/** 6-digit numeric OTP from a CSPRNG (leading zeros preserved). */
function generateOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

/** URL-safe random token. */
function generateRandomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

module.exports = { sha256, safeEqualHex, generateOtp, generateRandomToken };
