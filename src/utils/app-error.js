'use strict';

/**
 * Operational error with an HTTP status. Thrown by services and translated
 * into the standard error response by the error middleware.
 */
class AppError extends Error {
  /**
   * @param {string} message
   * @param {number} [statusCode=500]
   * @param {Array<{field?: string, message: string}>} [errors=[]]
   */
  constructor(message, statusCode = 500, errors = []) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
  }

  static badRequest(message = 'Invalid request', errors) {
    return new AppError(message, 400, errors);
  }

  static unauthorized(message = 'Unauthorized') {
    return new AppError(message, 401);
  }

  static forbidden(message = 'Forbidden') {
    return new AppError(message, 403);
  }

  static notFound(message = 'Resource not found') {
    return new AppError(message, 404);
  }

  static conflict(message = 'Duplicate record', errors) {
    return new AppError(message, 409, errors);
  }

  static validation(errors, message = 'Validation failed') {
    return new AppError(message, 422, errors);
  }
}

module.exports = AppError;
