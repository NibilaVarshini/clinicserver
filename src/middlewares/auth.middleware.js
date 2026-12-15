'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { resolveActiveRole } = require('../config/roles');
const { verifyAccessToken, TokenExpiredError } = require('../utils/jwt.util');

/**
 * Reads the Bearer access token, verifies signature/expiry/type and attaches
 * the authenticated user to req.user.
 *
 * The user's status and roles are re-read from PostgreSQL (one indexed PK
 * lookup) so deactivation or role removal takes effect immediately instead
 * of after the access token expires.
 */
async function authenticateToken(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return next(AppError.unauthorized('Access token is missing. Use the header "Authorization: Bearer <token>".'));
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err) {
    return next(AppError.unauthorized(err instanceof TokenExpiredError ? 'Access token expired' : 'Invalid access token'));
  }

  const { rows } = await db.query(
    `SELECT u.user_id, u.email, u.full_name, u.is_active,
            COALESCE(array_agg(r.role_name ORDER BY r.role_name) FILTER (WHERE r.role_name IS NOT NULL), '{}') AS roles
       FROM users u
       LEFT JOIN user_roles ur ON ur.user_id = u.user_id
       LEFT JOIN roles r ON r.role_id = ur.role_id
      WHERE u.user_id = $1
      GROUP BY u.user_id`,
    [payload.user_id]
  );
  const user = rows[0];

  if (!user) return next(AppError.unauthorized('User no longer exists'));
  if (!user.is_active) return next(AppError.forbidden('Your account has been deactivated. Please contact the clinic.'));

  const activeRole = resolveActiveRole(user.roles, payload.active_role);
  if (!activeRole) return next(AppError.unauthorized('Your active role is no longer assigned. Please log in again.'));

  req.user = {
    user_id: user.user_id,
    email: user.email,
    full_name: user.full_name,
    roles: user.roles,
    active_role: activeRole,
  };
  return next();
}

module.exports = { authenticateToken };
