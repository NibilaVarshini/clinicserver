'use strict';

const AppError = require('../utils/app-error');

const JOI_OPTIONS = { abortEarly: false, stripUnknown: true, convert: true };

/**
 * Validates req.body / req.params / req.query against Joi schemas and
 * replaces them with the sanitised values.
 *
 * @param {{ body?: import('joi').Schema, params?: import('joi').Schema, query?: import('joi').Schema }} schemas
 */
function validateRequest(schemas) {
  return (req, res, next) => {
    const errors = [];

    for (const key of ['params', 'query', 'body']) {
      const schema = schemas[key];
      if (!schema) continue;

      const { value, error } = schema.validate(req[key] ?? {}, JOI_OPTIONS);
      if (error) {
        for (const detail of error.details) {
          errors.push({
            field: detail.path.join('.') || key,
            message: detail.message.replace(/"/g, ''),
            location: key,
          });
        }
      } else {
        // Express 5 exposes req.query as a getter, so redefine instead of assigning.
        Object.defineProperty(req, key, { value, writable: true, configurable: true, enumerable: true });
      }
    }

    if (errors.length) return next(AppError.validation(errors));
    return next();
  };
}

module.exports = { validateRequest };
