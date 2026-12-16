'use strict';

const expenseService = require('../services/expense.service');
const { sendSuccess } = require('../utils/response.util');

async function listExpenses(req, res) {
  const data = await expenseService.listExpenses(req.query);
  return sendSuccess(res, { message: 'Expenses fetched successfully', data });
}

async function createExpense(req, res) {
  const data = await expenseService.createExpense(req.user.user_id, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Expense created successfully', data });
}

async function getExpense(req, res) {
  const data = await expenseService.getExpense(req.params.expenseId);
  return sendSuccess(res, { message: 'Expense fetched successfully', data });
}

async function updateExpense(req, res) {
  const data = await expenseService.updateExpense(req.params.expenseId, req.body);
  return sendSuccess(res, { message: 'Expense updated successfully', data });
}

async function deleteExpense(req, res) {
  await expenseService.deleteExpense(req.params.expenseId);
  return sendSuccess(res, { message: 'Expense deleted successfully' });
}

module.exports = { listExpenses, createExpense, getExpense, updateExpense, deleteExpense };
