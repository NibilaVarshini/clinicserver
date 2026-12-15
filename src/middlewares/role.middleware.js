'use strict';

const AppError = require('../utils/app-error');

/**
 * Allows the request only when the authenticated user is assigned at least
 * one of `allowedRoles`. Must run after authenticateToken.
 *
 * @example router.post('/doctors', authenticateToken, authorizeRoles('Admin'), handler)
 */
function authorizeRoles(...allowedRoles) {
  const allowed = allowedRoles.flat();
  return (req, res, next) => {
    if (!req.user) return next(AppError.unauthorized());
    const permitted = req.user.roles.some((role) => allowed.includes(role));
    if (!permitted) return next(AppError.forbidden('You do not have permission to perform this action'));
    return next();
  };
}

/**
 * Allows the request only when the user's ACTIVE role (chosen at login) is one
 * of `allowedRoles`. Used by the patient / appointment modules, where the role
 * also decides which records the user sees: a user who is both Doctor and
 * Patient acts in one capacity at a time.
 */
function authorizeActiveRole(...allowedRoles) {
  const allowed = allowedRoles.flat();
  return (req, res, next) => {
    if (!req.user) return next(AppError.unauthorized());
    if (!allowed.includes(req.user.active_role)) {
      return next(AppError.forbidden('You do not have permission to perform this action'));
    }
    return next();
  };
}

module.exports = { authorizeRoles, authorizeActiveRole };
