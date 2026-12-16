'use strict';

const { Joi, id, isoDate, pastOrToday, money } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const { EXPENSE_CATEGORIES, PAYMENT_MODES } = require('../config/asset-expense');

/** from_date / to_date query pair: from <= to. */
const dateRange = (schema) =>
  schema.custom((value, helpers) =>
    value.from_date && value.to_date && value.from_date > value.to_date
      ? helpers.message('from_date must be on or before to_date')
      : value
  );

const expenseIdParams = Joi.object({ expenseId: id.required() });

const title = Joi.string().trim().min(2).max(150);
const category = Joi.string().valid(...EXPENSE_CATEGORIES);
const amount = money.greater(0);
const paymentMode = Joi.string().valid(...PAYMENT_MODES);

/** Optional fields without a static default. */
const optionalFields = {
  expense_date: pastOrToday.description("Defaults to today's clinic date on create"),
  asset_id: id.allow(null),
  note: Joi.string().trim().max(1000).allow('', null),
};

const listExpensesQuery = dateRange(
  Joi.object({
    ...paginationQuery,
    from_date: isoDate.description('Expense date on or after'),
    to_date: isoDate.description('Expense date on or before'),
    category,
    payment_mode: paymentMode,
    is_recurring: Joi.boolean(),
    asset_id: id,
    search: Joi.string().trim().max(100).allow('').description('Title or note'),
  })
);

const createExpense = Joi.object({
  title: title.required(),
  category: category.required(),
  amount: amount.required(),
  payment_mode: paymentMode.default('UPI'),
  is_recurring: Joi.boolean().default(false),
  has_bill: Joi.boolean().default(false),
  ...optionalFields,
});

const updateExpense = Joi.object({
  title,
  category,
  amount,
  payment_mode: paymentMode,
  is_recurring: Joi.boolean(),
  has_bill: Joi.boolean(),
  ...optionalFields,
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

module.exports = { expenseIdParams, listExpensesQuery, createExpense, updateExpense };
