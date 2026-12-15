'use strict';

/**
 * Sends the standard success envelope: { success, message, data }.
 */
function sendSuccess(res, { statusCode = 200, message = 'Operation successful', data = {}, meta } = {}) {
  const body = { success: true, message, data };
  if (meta) body.meta = meta;
  return res.status(statusCode).json(body);
}

/**
 * Sends the standard error envelope: { success: false, message, errors }.
 */
function sendError(res, { statusCode = 500, message = 'Internal server error', errors = [], stack } = {}) {
  const body = { success: false, message, errors };
  if (stack) body.stack = stack;
  return res.status(statusCode).json(body);
}

module.exports = { sendSuccess, sendError };
