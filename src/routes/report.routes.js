'use strict';

const { Router } = require('express');
const controller = require('../controllers/billing.controller');
const schemas = require('../validators/billing.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const router = Router();

// Reports are Admin-only.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN));

router.get('/income', validateRequest({ query: schemas.incomeReportQuery }), controller.getIncomeReport);
router.post('/income', validateRequest({ body: schemas.addIncome }), controller.addIncome);

module.exports = router;
