'use strict';

const { Router } = require('express');
const controller = require('../controllers/billing.controller');
const schemas = require('../validators/billing.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const router = Router();

// Refunds are Admin-only.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN));

router.get('/', validateRequest({ query: schemas.listRefundsQuery }), controller.listRefunds);
router.post('/', validateRequest({ body: schemas.createRefund }), controller.createRefund);

module.exports = router;
