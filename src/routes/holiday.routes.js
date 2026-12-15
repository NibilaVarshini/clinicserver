'use strict';

const { Router } = require('express');
const controller = require('../controllers/doctor.controller');
const schemas = require('../validators/doctor.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const router = Router();

router.use(authenticateToken);

router.get('/', validateRequest({ query: schemas.listHolidaysQuery }), controller.listHolidays);
router.post(
  '/',
  authorizeActiveRole(ROLES.ADMIN),
  validateRequest({ body: schemas.createHoliday }),
  controller.createHoliday
);
router.delete(
  '/:holidayId',
  authorizeActiveRole(ROLES.ADMIN),
  validateRequest({ params: schemas.holidayIdParams }),
  controller.deleteHoliday
);

module.exports = router;
