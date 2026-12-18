'use strict';

const { Router } = require('express');
const controller = require('../controllers/billing.controller');
const schemas = require('../validators/billing.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const router = Router();

// Daily cash closing is Admin-only.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN));

router.get('/', validateRequest({ query: schemas.listClosingsQuery }), controller.listClosings);
router.get('/today', controller.getTodayClosing);
router.post('/', validateRequest({ body: schemas.closeCash }), controller.closeCash);

module.exports = router;
