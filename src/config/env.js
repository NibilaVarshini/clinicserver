'use strict';

const path = require('path');
const Joi = require('joi');

// ENV_FILE lets you point at another file (e.g. .env.staging); defaults to ./.env
require('dotenv').config({ path: process.env.ENV_FILE || path.resolve(__dirname, '../../.env'), quiet: true });

const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().port().default(5000),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required(),
  DB_SSL: Joi.boolean().truthy('true').falsy('false').default(false),
  DB_SSL_REJECT_UNAUTHORIZED: Joi.boolean().truthy('true').falsy('false').default(true),
  DB_SSL_CA: Joi.string().allow('').default(''),
  DB_CONNECT_TIMEOUT_MS: Joi.number().integer().min(1000).max(60000).default(10000),
  // Every serverless instance opens its own pool, so keep it small on Vercel.
  DB_POOL_MAX: Joi.number().integer().min(1).max(100).default(process.env.VERCEL ? 3 : 10),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_SECRET: Joi.string().min(32).required().invalid(Joi.ref('JWT_ACCESS_SECRET')).messages({
    'any.invalid': '"JWT_REFRESH_SECRET" must be different from "JWT_ACCESS_SECRET"',
  }),
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('7d'),
  JWT_ISSUER: Joi.string().default('physioclinic-api'),
  JWT_AUDIENCE: Joi.string().default('physioclinic-app'),

  BCRYPT_SALT_ROUNDS: Joi.number().integer().min(10).max(15).default(12),

  CORS_ORIGINS: Joi.string().allow('').default(''),
  // On Vercel (which sets VERCEL=1) every request arrives through its proxy; without
  // this, req.ip is the proxy's address and all users share one rate limit.
  TRUST_PROXY: Joi.alternatives()
    .try(Joi.number().integer().min(0), Joi.boolean(), Joi.string())
    .default(process.env.VERCEL ? 1 : false),
  FORCE_HTTPS: Joi.boolean().truthy('true').falsy('false').default(false),

  OTP_EXPIRES_MINUTES: Joi.number().integer().min(1).max(60).default(10),
  OTP_MAX_ATTEMPTS: Joi.number().integer().min(1).max(20).default(5),
  RESET_TOKEN_EXPIRES_MINUTES: Joi.number().integer().min(1).max(60).default(15),

  SMTP_HOST: Joi.string().allow('').default(''),
  SMTP_PORT: Joi.number().port().default(587),
  SMTP_SECURE: Joi.boolean().truthy('true').falsy('false').default(false),
  SMTP_USER: Joi.string().allow('').default(''),
  SMTP_PASS: Joi.string().allow('').default(''),
  SMTP_FROM: Joi.string().allow('').default('PhysioClinic <no-reply@physioclinic.local>'),

  // Appointment scheduling.
  CLINIC_TIMEZONE: Joi.string()
    .default('Asia/Kolkata')
    .custom((value, helpers) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return value;
      } catch {
        return helpers.message(`"CLINIC_TIMEZONE" must be an IANA timezone such as Asia/Kolkata`);
      }
    }),
  APPOINTMENT_SLOT_MINUTES: Joi.number().integer().min(5).max(240).default(30),
  PATIENT_CHANGE_CUTOFF_HOURS: Joi.number().min(0).max(168).default(2),
  BOOKING_MAX_DAYS_AHEAD: Joi.number().integer().min(1).max(730).default(90),

  // Swagger UI at /api-docs. Unset or blank = enabled outside production.
  SWAGGER_ENABLED: Joi.boolean().truthy('true').falsy('false').empty(''),

  // Vercel Blob (patient documents, profile photos). Optional: without it the
  // server still starts and the upload / download routes return 503.
  BLOB_READ_WRITE_TOKEN: Joi.string().trim().allow('').default(''),
}).unknown(true);

const { value, error } = schema.validate(process.env, { abortEarly: false, convert: true });

if (error) {
  const details = error.details.map((d) => `  - ${d.message}`).join('\n');
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${details}\nCopy .env.example to .env and fill in the values.`);
  process.exit(1);
}

/** Parses "15m", "7d", "3600" etc. into seconds (subset of the `ms` format used by jsonwebtoken). */
function durationToSeconds(input) {
  const match = /^(\d+)\s*(s|m|h|d|w)?$/i.exec(String(input).trim());
  if (!match) {
    // eslint-disable-next-line no-console
    console.error(`Invalid duration "${input}". Use a number followed by s, m, h, d or w (e.g. 15m, 7d).`);
    process.exit(1);
  }
  const amount = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  const factor = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 }[unit];
  return amount * factor;
}

function parseTrustProxy(raw) {
  if (raw === true || raw === 'true') return true;
  if (raw === false || raw === 'false' || raw === '' || raw === undefined) return false;
  if (/^\d+$/.test(String(raw))) return Number(raw);
  return raw; // e.g. "loopback", "10.0.0.0/8"
}

const env = Object.freeze({
  nodeEnv: value.NODE_ENV,
  isProduction: value.NODE_ENV === 'production',
  isDevelopment: value.NODE_ENV === 'development',
  port: value.PORT,

  db: {
    url: value.DATABASE_URL,
    ssl: value.DB_SSL,
    sslRejectUnauthorized: value.DB_SSL_REJECT_UNAUTHORIZED,
    sslCaPath: value.DB_SSL_CA,
    connectTimeoutMs: value.DB_CONNECT_TIMEOUT_MS,
    poolMax: value.DB_POOL_MAX,
  },

  jwt: {
    accessSecret: value.JWT_ACCESS_SECRET,
    refreshSecret: value.JWT_REFRESH_SECRET,
    accessExpiresInSec: durationToSeconds(value.JWT_ACCESS_EXPIRES_IN),
    refreshExpiresInSec: durationToSeconds(value.JWT_REFRESH_EXPIRES_IN),
    issuer: value.JWT_ISSUER,
    audience: value.JWT_AUDIENCE,
  },

  bcryptSaltRounds: value.BCRYPT_SALT_ROUNDS,

  corsOrigins: value.CORS_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  trustProxy: parseTrustProxy(value.TRUST_PROXY),
  forceHttps: value.FORCE_HTTPS,

  otp: {
    expiresMinutes: value.OTP_EXPIRES_MINUTES,
    maxAttempts: value.OTP_MAX_ATTEMPTS,
    resetTokenExpiresMinutes: value.RESET_TOKEN_EXPIRES_MINUTES,
  },

  smtp: {
    host: value.SMTP_HOST,
    port: value.SMTP_PORT,
    secure: value.SMTP_SECURE,
    user: value.SMTP_USER,
    pass: value.SMTP_PASS,
    from: value.SMTP_FROM,
    enabled: Boolean(value.SMTP_HOST),
  },

  appointments: {
    timezone: value.CLINIC_TIMEZONE,
    slotMinutes: value.APPOINTMENT_SLOT_MINUTES,
    patientChangeCutoffHours: value.PATIENT_CHANGE_CUTOFF_HOURS,
    maxDaysAhead: value.BOOKING_MAX_DAYS_AHEAD,
  },

  swaggerEnabled: value.SWAGGER_ENABLED ?? value.NODE_ENV !== 'production',

  blob: {
    token: value.BLOB_READ_WRITE_TOKEN,
    enabled: Boolean(value.BLOB_READ_WRITE_TOKEN),
  },
});

module.exports = env;
