'use strict';

const { Router } = require('express');
const controller = require('../controllers/billing.controller');
const schemas = require('../validators/billing.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const params = { params: schemas.paymentIdParams };
const router = Router();

// Payments and bills: the front desk and admins.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN, ROLES.RECEPTIONIST));

router.get('/', validateRequest({ query: schemas.listPaymentsQuery }), controller.listPayments);
router.post('/', validateRequest({ body: schemas.createPayment }), controller.createPayment);
router.get('/:paymentId', validateRequest(params), controller.getPayment);
router.post('/:paymentId/prints', validateRequest({ ...params, body: schemas.addPrint }), controller.addPrint);

module.exports = router;
