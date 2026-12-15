'use strict';

const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { sendError } = require('../utils/response.util');

function createLimiter({ windowMs, limit, message, keyGenerator, skipSuccessfulRequests = false }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests,
    keyGenerator,
    handler: (req, res, next, options) =>
      sendError(res, { statusCode: options.statusCode, message, errors: [] }),
  });
}

const ipKey = (req) => ipKeyGenerator(req.ip);
const ipAndEmailKey = (req) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return `${ipKeyGenerator(req.ip)}|${email}`;
};

/** Brute force on one account from one IP: 10 failed logins / 15 min. */
const loginLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: ipAndEmailKey,
  message: 'Too many failed login attempts. Please try again in 15 minutes.',
});

/** Credential stuffing across many accounts from one IP: 50 failed logins / 15 min. */
const loginIpLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  skipSuccessfulRequests: true,
  keyGenerator: ipKey,
  message: 'Too many login attempts from this network. Please try again later.',
});

const registerLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  keyGenerator: ipKey,
  message: 'Too many registration attempts. Please try again in an hour.',
});

const passwordResetLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  keyGenerator: ipAndEmailKey,
  message: 'Too many password reset requests. Please try again in 15 minutes.',
});

const refreshLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  keyGenerator: ipKey,
  message: 'Too many token refresh requests. Please try again later.',
});

module.exports = { loginLimiter, loginIpLimiter, registerLimiter, passwordResetLimiter, refreshLimiter };
  