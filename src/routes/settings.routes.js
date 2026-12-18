'use strict';

const { Router } = require('express');
const controller = require('../controllers/billing.controller');
const schemas = require('../validators/billing.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const router = Router();

router.use(authenticateToken);

// Every staff role prints with the template; only Admin changes it.
router.get(
  '/print-template',
  authorizeActiveRole(ROLES.ADMIN, ROLES.RECEPTIONIST, ROLES.DOCTOR, ROLES.NURSE),
  controller.getPrintTemplate
);
router.put(
  '/print-template',
  authorizeActiveRole(ROLES.ADMIN),
  validateRequest({ body: schemas.updatePrintTemplate }),
  controller.updatePrintTemplate
);

module.exports = router;
