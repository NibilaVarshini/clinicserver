'use strict';

const crypto = require('crypto');
const db = require('../config/db');
const env = require('../config/env');
const { signAccessToken, signRefreshToken } = require('../utils/jwt.util');
const { sha256 } = require('../utils/crypto.util');

/**
 * Issues an access token and a refresh token, and stores the refresh
 * token's SHA-256 hash. Pass the transaction client when called inside one.
 *
 * @returns {Promise<{tokens: object, refreshTokenId: number}>}
 */
async function issueTokens(user, activeRole, meta = {}, client = db) {
  const jti = crypto.randomUUID();
  const accessToken = signAccessToken({
    user_id: user.user_id,
    email: user.email,
    full_name: user.full_name,
    phone: user.phone,
    profile_image: user.profile_image,
    is_active: user.is_active,
    must_change_password: user.must_change_password,
    roles: user.roles,
    active_role: activeRole,
  });
  const refreshToken = signRefreshToken({ user_id: user.user_id, active_role: activeRole, jti });

  const { rows } = await client.query(
    `INSERT INTO refresh_tokens (user_id, jti, token_hash, expires_at, user_agent, ip_address)
     VALUES ($1, $2, $3, NOW() + make_interval(secs => $4), $5, $6)
     RETURNING refresh_token_id`,
    [
      user.user_id,
      jti,
      sha256(refreshToken),
      env.jwt.refreshExpiresInSec,
      meta.userAgent ? String(meta.userAgent).slice(0, 500) : null,
      meta.ip ? String(meta.ip).slice(0, 64) : null,
    ]
  );

  return {
    refreshTokenId: rows[0].refresh_token_id,
    tokens: {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: 'Bearer',
      expires_in: env.jwt.accessExpiresInSec,
      refresh_expires_in: env.jwt.refreshExpiresInSec,
    },
  };
}

/** Locks and returns the stored row for a raw refresh token (or null). */
async function findByRawTokenForUpdate(rawToken, client) {
  const { rows } = await client.query(
    `SELECT refresh_token_id, user_id, expires_at, revoked_at, replaced_by,
            (expires_at <= NOW()) AS is_expired
       FROM refresh_tokens
      WHERE token_hash = $1
      FOR UPDATE`,
    [sha256(rawToken)]
  );
  return rows[0] || null;
}

async function markRotated(refreshTokenId, replacedById, client) {
  await client.query(
    `UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by = $2
      WHERE refresh_token_id = $1`,
    [refreshTokenId, replacedById]
  );
}

async function revokeById(refreshTokenId, client = db) {
  await client.query(
    'UPDATE refresh_tokens SET revoked_at = NOW() WHERE refresh_token_id = $1 AND revoked_at IS NULL',
    [refreshTokenId]
  );
}

/** Revokes a raw refresh token only if it belongs to userId. Returns true if a row changed. */
async function revokeRawTokenForUser(rawToken, userId, client = db) {
  const { rowCount } = await client.query(
    `UPDATE refresh_tokens SET revoked_at = NOW()
      WHERE token_hash = $1 AND user_id = $2 AND revoked_at IS NULL`,
    [sha256(rawToken), userId]
  );
  return rowCount > 0;
}

async function revokeAllForUser(userId, client = db) {
  const { rowCount } = await client.query(
    'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
    [userId]
  );
  return rowCount;
}

module.exports = {
  issueTokens,
  findByRawTokenForUpdate,
  markRotated,
  revokeById,
  revokeRawTokenForUser,
  revokeAllForUser,
};
