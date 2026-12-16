'use strict';

const { Router } = require('express');
const controller = require('../controllers/expense.controller');
const schemas = require('../validators/expense.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const params = { params: schemas.expenseIdParams };
const router = Router();

// Expense management is Admin-only.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN));

router.get('/', validateRequest({ query: schemas.listExpensesQuery }), controller.listExpenses);
router.post('/', validateRequest({ body: schemas.createExpense }), controller.createExpense);
router.get('/:expenseId', validateRequest(params), controller.getExpense);
router.put('/:expenseId', validateRequest({ ...params, body: schemas.updateExpense }), controller.updateExpense);
router.delete('/:expenseId', validateRequest(params), controller.deleteExpense);

module.exports = router;
