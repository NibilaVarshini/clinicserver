'use strict';

/**
 * Building blocks shared by the OpenAPI spec files (openapi.js and paths/*.js).
 */

const { ALL_ROLES } = require('../config/roles');
const { PASSWORD_REGEX, PASSWORD_RULE_MESSAGE } = require('../utils/password.util');
const { GENDERS, BLOOD_GROUPS } = require('../validators/common.validator');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const responseRef = (name) => ({ $ref: `#/components/responses/${name}` });
const bearer = [{ bearerAuth: [] }];

/** Wraps a `data` schema in the standard success envelope. */
function success(description, dataSchema, { example, withMeta = false } = {}) {
  const properties = {
    success: { type: 'boolean', example: true },
    message: { type: 'string' },
    data: dataSchema || { type: 'object', example: {} },
  };
  const required = ['success', 'message', 'data'];
  if (withMeta) {
    properties.meta = ref('PaginationMeta');
    required.push('meta');
  }
  const media = { schema: { type: 'object', required, properties } };
  if (example) media.example = example;
  return { description, content: { 'application/json': media } };
}

function jsonBody(schemaName, example) {
  const media = { schema: ref(schemaName) };
  if (example) media.example = example;
  return { required: true, content: { 'application/json': media } };
}

function errorResponse(description, example) {
  return {
    description,
    content: { 'application/json': { schema: ref('ErrorEnvelope'), example } },
  };
}

// ---------------------------------------------------------------------------
// Reusable field definitions (mirror src/validators/common.validator.js)
// ---------------------------------------------------------------------------

const fields = {
  email: { type: 'string', format: 'email', maxLength: 150, example: 'jane.doe@example.com' },
  phone: {
    type: 'string',
    maxLength: 20,
    pattern: '^\\+?[0-9]{7,15}$',
    description: 'Digits with optional leading +, 7-15 digits. Spaces, dashes and brackets are stripped.',
    example: '+919876543210',
  },
  fullName: { type: 'string', minLength: 2, maxLength: 150, example: 'Jane Doe' },
  password: {
    type: 'string',
    format: 'password',
    minLength: 8,
    maxLength: 64,
    pattern: PASSWORD_REGEX.source,
    description: PASSWORD_RULE_MESSAGE,
    example: 'Str0ng@Pass',
  },
  otp: { type: 'string', pattern: '^\\d{6}$', description: '6-digit code', example: '482913' },
  refreshToken: { type: 'string', maxLength: 4096, example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' },
  role: { type: 'string', enum: [...ALL_ROLES] },
  timestamp: { type: 'string', format: 'date-time' },
};


/** Pagination block of the newer list endpoints: data.pagination. */
const pagination = {
  type: 'object',
  properties: {
    page: { type: 'integer', example: 1 },
    limit: { type: 'integer', example: 20 },
    total: { type: 'integer', example: 1 },
    totalPages: { type: 'integer', example: 1 },
  },
};

/** Common query parameters. */
const params = {
  page: { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
  limit: { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
  date: (name, description, required = false) => ({
    name,
    in: 'query',
    required,
    description,
    schema: { type: 'string', format: 'date', example: '2026-12-21' },
  }),
  path: (name) => ({ name, in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }),
};

const authResponses = { 401: responseRef('Unauthorized'), 403: responseRef('Forbidden') };

module.exports = {
  GENDERS,
  BLOOD_GROUPS,
  ref,
  responseRef,
  bearer,
  success,
  jsonBody,
  errorResponse,
  fields,
  pagination,
  params,
  authResponses,
};
