'use strict';

const { Router } = require('express');
const controller = require('../controllers/billing.controller');
const schemas = require('../validators/billing.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const params = { params: schemas.chargeIdParams };
const router = Router();

// Payment requests (dues): raised by doctors, admins or the front desk; collected at the front desk.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN, ROLES.RECEPTIONIST, ROLES.DOCTOR));

router.get('/', validateRequest({ query: schemas.listChargesQuery }), controller.listCharges);
router.post('/', validateRequest({ body: schemas.createCharge }), controller.createCharge);
router.get('/:chargeId', validateRequest(params), controller.getCharge);
router.patch('/:chargeId/cancel', authorizeActiveRole(ROLES.ADMIN), validateRequest(params), controller.cancelCharge);

module.exports = router;
