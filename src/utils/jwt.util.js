'use strict';

const jwt = require('jsonwebtoken');
const env = require('../config/env');

const ALGORITHM = 'HS256';

const TOKEN_TYPES = Object.freeze({ ACCESS: 'access', REFRESH: 'refresh' });

/**
 * Signs an access token carrying the user's account details (a snapshot for
 * the client). Claims are listed explicitly so password_hash or profile /
 * medical data can never leak in. The server still re-reads status and roles
 * from the database on every request; these claims are not trusted for that.
 * `iat` (issued_at) and `exp` (expiration) are added by jsonwebtoken.
 */
function signAccessToken({
  user_id,
  email,
  full_name,
  phone,
  profile_image,
  is_active,
  must_change_password,
  roles,
  active_role,
}) {
  return jwt.sign(
    {
      user_id,
      email,
      full_name,
      phone,
      profile_image: profile_image ?? null,
      is_active,
      must_change_password,
      roles,
      active_role,
      token_type: TOKEN_TYPES.ACCESS,
    },
    env.jwt.accessSecret,
    {
      algorithm: ALGORITHM,
      expiresIn: env.jwt.accessExpiresInSec,
      issuer: env.jwt.issuer,
      audience: env.jwt.audience,
      subject: String(user_id),
    }
  );
}

/**
 * Signs a refresh token. `jti` makes every token unique so its hash can be
 * stored and revoked individually.
 */
function signRefreshToken({ user_id, active_role, jti }) {
  return jwt.sign({ user_id, active_role, token_type: TOKEN_TYPES.REFRESH }, env.jwt.refreshSecret, {
    algorithm: ALGORITHM,
    expiresIn: env.jwt.refreshExpiresInSec,
    issuer: env.jwt.issuer,
    audience: env.jwt.audience,
    subject: String(user_id),
    jwtid: jti,
  });
}

function verifyWith(token, secret, expectedType) {
  const payload = jwt.verify(token, secret, {
    algorithms: [ALGORITHM],
    issuer: env.jwt.issuer,
    audience: env.jwt.audience,
  });
  if (payload.token_type !== expectedType) {
    const err = new jwt.JsonWebTokenError('invalid token type');
    throw err;
  }
  return payload;
}

/** Throws TokenExpiredError / JsonWebTokenError on failure. */
function verifyAccessToken(token) {
  return verifyWith(token, env.jwt.accessSecret, TOKEN_TYPES.ACCESS);
}

/** Throws TokenExpiredError / JsonWebTokenError on failure. */
function verifyRefreshToken(token) {
  return verifyWith(token, env.jwt.refreshSecret, TOKEN_TYPES.REFRESH);
}

module.exports = {
  TOKEN_TYPES,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  TokenExpiredError: jwt.TokenExpiredError,
  JsonWebTokenError: jwt.JsonWebTokenError,
};
