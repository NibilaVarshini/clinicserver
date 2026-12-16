'use strict';

const { ref, responseRef, bearer, success, jsonBody, errorResponse, pagination, params, authResponses } = require('../helpers');
const { EXPENSE_CATEGORIES, PAYMENT_MODES, REPAIR_EXPENSE_EDITABLE } = require('../../config/asset-expense');

const exampleExpense = {
  expense_id: 1,
  title: 'Electricity — December',
  category: 'Electricity',
  amount: 18400,
  is_recurring: true,
  expense_date: '2026-12-05',
  payment_mode: 'UPI',
  asset_id: null,
  has_bill: false,
  note: 'Monthly bill',
  created_at: '2026-12-05T08:00:00.000Z',
  updated_at: '2026-12-05T08:00:00.000Z',
};

const title = { type: 'string', minLength: 2, maxLength: 150, example: 'Electricity — December' };
const category = { type: 'string', enum: [...EXPENSE_CATEGORIES] };
const amount = {
  type: 'number',
  minimum: 0,
  exclusiveMinimum: true,
  maximum: 9999999999.99,
  description: 'Greater than 0, at most 2 decimals',
  example: 18400,
};
const paymentMode = { type: 'string', enum: [...PAYMENT_MODES] };
const expenseDate = { type: 'string', format: 'date', description: 'Not in the future', example: '2026-12-05' };
const assetId = { type: 'integer', minimum: 1, nullable: true, description: 'Must be an existing asset' };
const hasBill = { type: 'boolean', description: 'A paper bill exists (no upload yet)' };
const note = { type: 'string', maxLength: 1000, nullable: true };

const schemas = {
  Expense: {
    type: 'object',
    properties: {
      expense_id: { type: 'integer' },
      title,
      category,
      amount,
      is_recurring: { type: 'boolean' },
      expense_date: expenseDate,
      payment_mode: paymentMode,
      asset_id: { type: 'integer', nullable: true },
      has_bill: hasBill,
      note,
      created_at: { type: 'string', format: 'date-time' },
      updated_at: { type: 'string', format: 'date-time' },
    },
    example: exampleExpense,
  },
  ExpenseDetails: {
    allOf: [
      ref('Expense'),
      {
        type: 'object',
        properties: {
          asset: {
            type: 'object',
            nullable: true,
            properties: { asset_id: { type: 'integer' }, name: { type: 'string' } },
          },
        },
      },
    ],
  },
  ExpenseList: {
    type: 'object',
    properties: {
      expenses: { type: 'array', items: ref('Expense') },
      stats: {
        type: 'object',
        description: 'Over all expenses, whatever the page or filters',
        properties: {
          total: { type: 'integer', description: 'Number of expenses' },
          month_total: { type: 'number', description: 'Sum of amount in the current clinic month' },
          recurring: { type: 'integer', description: 'Number of recurring expenses' },
          one_time: { type: 'integer', description: 'Number of one-time expenses' },
        },
      },
      pagination,
    },
  },
  CreateExpenseRequest: {
    type: 'object',
    required: ['title', 'category', 'amount'],
    properties: {
      title,
      category,
      amount,
      expense_date: { ...expenseDate, description: 'Default: today. Not in the future.' },
      payment_mode: { ...paymentMode, default: 'UPI' },
      is_recurring: { type: 'boolean', default: false },
      has_bill: { ...hasBill, default: false },
      asset_id: assetId,
      note,
    },
  },
  UpdateExpenseRequest: {
    type: 'object',
    minProperties: 1,
    description: 'Partial update. null clears asset_id or note.',
    properties: {
      title,
      category,
      amount,
      expense_date: expenseDate,
      payment_mode: paymentMode,
      is_recurring: { type: 'boolean' },
      has_bill: hasBill,
      asset_id: assetId,
      note,
    },
  },
};

const expenseIdParam = params.path('expenseId');
const editableOnRepair = REPAIR_EXPENSE_EDITABLE.join(', ');

const paths = {
  '/expenses': {
    get: {
      tags: ['Expenses'],
      summary: 'List expenses',
      description: 'Admin only, newest first. `stats` covers all expenses, not just the current page or filters.',
      operationId: 'listExpenses',
      security: bearer,
      parameters: [
        params.page,
        params.limit,
        params.date('from_date', 'Expense date on or after'),
        params.date('to_date', 'Expense date on or before'),
        { name: 'category', in: 'query', schema: category },
        { name: 'payment_mode', in: 'query', schema: paymentMode },
        { name: 'is_recurring', in: 'query', schema: { type: 'boolean' } },
        { name: 'asset_id', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'search', in: 'query', description: 'Title or note', schema: { type: 'string' } },
      ],
      responses: { 200: success('Expenses', ref('ExpenseList')), ...authResponses, 422: responseRef('ValidationError') },
    },
    post: {
      tags: ['Expenses'],
      summary: 'Add an expense',
      description: 'An unknown asset_id is a 422 on that field.',
      operationId: 'createExpense',
      security: bearer,
      requestBody: jsonBody('CreateExpenseRequest', {
        title: 'Electricity — December',
        category: 'Electricity',
        amount: 18400,
        is_recurring: true,
        payment_mode: 'UPI',
        note: 'Monthly bill',
      }),
      responses: { 201: success('Created', ref('Expense')), ...authResponses, 422: responseRef('ValidationError') },
    },
  },
  '/expenses/{expenseId}': {
    parameters: [expenseIdParam],
    get: {
      tags: ['Expenses'],
      summary: 'Expense details with its asset',
      operationId: 'getExpense',
      security: bearer,
      responses: {
        200: success('Expense', ref('ExpenseDetails')),
        ...authResponses,
        404: responseRef('NotFound'),
        422: responseRef('ValidationError'),
      },
    },
    put: {
      tags: ['Expenses'],
      summary: 'Update an expense',
      description:
        `Partial update. On an expense created from a repair, send only ${editableOnRepair}: any other field ` +
        'is a 409, even with an unchanged value.',
      operationId: 'updateExpense',
      security: bearer,
      requestBody: jsonBody('UpdateExpenseRequest', { payment_mode: 'Cash', has_bill: true }),
      responses: {
        200: success('Updated', ref('Expense')),
        ...authResponses,
        404: responseRef('NotFound'),
        409: errorResponse('A field that is fixed by the repair log was sent', {
          success: false,
          message: `This expense was created from an asset repair; only ${editableOnRepair} can be changed`,
          errors: [{ field: 'amount', message: 'amount cannot be changed on a repair expense' }],
        }),
        422: responseRef('ValidationError'),
      },
    },
    delete: {
      tags: ['Expenses'],
      summary: 'Delete an expense',
      operationId: 'deleteExpense',
      security: bearer,
      responses: {
        200: success('Deleted'),
        ...authResponses,
        404: responseRef('NotFound'),
        409: errorResponse('The expense was created from an asset repair', {
          success: false,
          message: 'This expense was created from an asset repair and cannot be deleted',
          errors: [],
        }),
        422: responseRef('ValidationError'),
      },
    },
  },
};

module.exports = { schemas, paths };
