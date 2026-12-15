'use strict';

const Joi = require('joi');

/** Joi keys for ?page=&limit= (spread into a query schema). */
const paginationQuery = {
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
};

function toOffset(page, limit) {
  return (page - 1) * limit;
}

/** Pagination block returned as data.pagination by list endpoints. */
function buildPagination(page, limit, total) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

module.exports = { paginationQuery, toOffset, buildPagination };
