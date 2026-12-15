'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const env = require('../config/env');

/** Uppercase, lowercase, digit and special character; 8–64 chars. */
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,64}$/;
const PASSWORD_RULE_MESSAGE =
  'Password must be 8-64 characters and include an uppercase letter, a lowercase letter, a number and a special character';

// Precomputed hash used to keep login timing constant for unknown emails.
let dummyHashPromise;

function hashPassword(plain) {
  return bcrypt.hash(plain, env.bcryptSaltRounds);
}

function comparePassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

/**
 * Burns the same bcrypt cost as a real comparison so that response time
 * does not reveal whether an email is registered.
 */
async function compareWithDummy(plain) {
  if (!dummyHashPromise) {
    dummyHashPromise = bcrypt.hash(crypto.randomBytes(16).toString('hex'), env.bcryptSaltRounds);
  }
  await bcrypt.compare(plain, await dummyHashPromise);
  return false;
}

/**
 * Generates a cryptographically random temporary password that satisfies
 * PASSWORD_REGEX (one char from each class, the rest from the full set).
 */
function generateTemporaryPassword(length = 12) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const special = '@#$%&*!?';
  const all = upper + lower + digits + special;
  const pick = (set) => set[crypto.randomInt(set.length)];

  const chars = [pick(upper), pick(lower), pick(digits), pick(special)];
  while (chars.length < length) chars.push(pick(all));

  // Fisher–Yates shuffle with a CSPRNG.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

module.exports = {
  PASSWORD_REGEX,
  PASSWORD_RULE_MESSAGE,
  hashPassword,
  comparePassword,
  compareWithDummy,
  generateTemporaryPassword,
};
