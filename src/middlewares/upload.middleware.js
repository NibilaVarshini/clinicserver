'use strict';

const multer = require('multer');
const AppError = require('../utils/app-error');
const blobService = require('../services/blob.service');

/**
 * A Vercel function's request body is limited to 4.5 MB, so uploads are
 * capped at 4 MB. Files are kept in memory only long enough to check their
 * type and send them to Vercel Blob.
 */
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

const parseSingleFile = parser.single('file');

/**
 * multipart/form-data with one file in the `file` field. Mount only on upload
 * routes, after authenticateToken and the role check, so anonymous callers
 * never get a file buffered. MulterErrors (size, field name) are translated by
 * the error middleware; anything else thrown while parsing is a malformed body.
 */
function uploadSingleFile(req, res, next) {
  parseSingleFile(req, res, (err) => {
    if (!err || err.name === 'MulterError') return next(err);
    return next(AppError.badRequest('Malformed multipart/form-data body'));
  });
}

/** 503 before anything is buffered when Vercel Blob is not configured. */
function requireBlobStorage(req, res, next) {
  if (!blobService.isConfigured()) return next(new AppError('File storage is not configured', 503));
  return next();
}

/** 422 when the request had no `file` part. */
function requireFile(req, res, next) {
  if (!req.file || !req.file.buffer || !req.file.size) {
    return next(AppError.validation([{ field: 'file', message: 'file is required', location: 'body' }]));
  }
  return next();
}

module.exports = { MAX_UPLOAD_BYTES, uploadSingleFile, requireBlobStorage, requireFile };
