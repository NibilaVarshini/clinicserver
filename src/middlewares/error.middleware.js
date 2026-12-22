'use strict';

const env = require('../config/env');
const AppError = require('../utils/app-error');
const { sendError } = require('../utils/response.util');

/** Maps PostgreSQL unique-constraint names to API field names. */
const UNIQUE_CONSTRAINT_FIELDS = {
  users_email_key: 'email',
  users_phone_key: 'phone',
  doctor_profiles_registration_number_key: 'registration_number',
  doctor_profiles_user_id_key: 'user_id',
  patient_profiles_patient_code_key: 'patient_code',
  patient_profiles_user_id_key: 'user_id',
  user_roles_user_id_role_id_key: 'role',
  consultations_appointment_id_key: 'appointment_id',
  payments_bill_no_key: 'bill_no',
  payments_charge_id_key: 'charge_id',
  payment_items_payment_line_key: 'line_no',
};

function notFound(req, res, next) {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

function translatePgError(err) {
  switch (err.code) {
    case '23505': {
      const field = UNIQUE_CONSTRAINT_FIELDS[err.constraint] || 'unknown';
      return AppError.conflict('Duplicate record', [{ field, message: `${field} already exists` }]);
    }
    case '23503':
      return AppError.badRequest('Referenced record does not exist');
    case '23502':
      return AppError.badRequest(`Missing required value${err.column ? ` for ${err.column}` : ''}`);
    case '22P02':
    case '22007':
    case '22008':
      return AppError.badRequest('Invalid value format');
    case '23P01':
      // Exclusion constraint violation. appointments_no_overlap was dropped in
      // migration 012 (same-time bookings); kept as a fallback for any other.
      return AppError.conflict('The selected appointment slot is no longer available', [
        { field: 'start_time', message: 'This doctor already has an appointment at this time' },
      ]);
    case '23514':
      return AppError.badRequest('Value violates a database rule');
    case '22001':
      return AppError.validation([{ field: err.column || 'unknown', message: 'Value is too long' }]);
    default:
      return null;
  }
}

function errorHandler(err, req, res, next) {
  // A streamed response (document download) failed after the bytes started:
  // no envelope can be sent any more, so let Express close the connection.
  if (res.headersSent) {
    // eslint-disable-next-line no-console
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} (after headers were sent)`, err);
    return next(err);
  }

  let error = err;

  if (!(error instanceof AppError)) {
    if (err.type === 'entity.parse.failed') {
      error = AppError.badRequest('Malformed JSON in request body');
    } else if (err.type === 'entity.too.large') {
      error = new AppError('Request body is too large', 413);
    } else if (err.name === 'MulterError') {
      // Upload routes (multipart/form-data). See middlewares/upload.middleware.js.
      error =
        err.code === 'LIMIT_FILE_SIZE'
          ? new AppError('File is too large (max 4 MB)', 413)
          : AppError.badRequest(
              err.code === 'LIMIT_UNEXPECTED_FILE' ? 'Send exactly one file, in the "file" field' : err.message
            );
    } else if (err.code === 'EMAXCONNSESSION' || /max clients reached/i.test(err.message || '')) {
      // Supabase pooler connection limit (session mode). Retryable, not a server bug.
      error = new AppError('Database is busy, please retry in a moment', 503);
    } else if (typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code)) {
      error = translatePgError(err);
    } else {
      error = null;
    }
  }

  if (!error) {
    // eslint-disable-next-line no-console
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
    return sendError(res, {
      statusCode: 500,
      message: 'Internal server error',
      stack: env.isDevelopment ? err.stack : undefined,
    });
  }

  if (error.statusCode >= 500) {
    // eslint-disable-next-line no-console
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
  }

  return sendError(res, {
    statusCode: error.statusCode,
    message: error.message,
    errors: error.errors,
    stack: env.isDevelopment && error.statusCode >= 500 ? err.stack : undefined,
  });
}

module.exports = { notFound, errorHandler };
