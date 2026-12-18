'use strict';

const { Router } = require('express');
const controller = require('../controllers/nurse.controller');
const schemas = require('../validators/nurse.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const params = { params: schemas.nurseIdParams };
const router = Router();

// Nurse management is Admin-only.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN));

router.post('/', validateRequest({ body: schemas.createNurse }), controller.createNurse);
router.get('/', validateRequest({ query: schemas.listNursesQuery }), controller.listNurses);
router.get('/:nurseId', validateRequest(params), controller.getNurse);
router.put(
  '/:nurseId',
  validateRequest({ ...params, body: schemas.updateNurse }),
  controller.updateNurse
);
router.patch(
  '/:nurseId/status',
  validateRequest({ ...params, body: schemas.updateNurseStatus }),
  controller.setNurseStatus
);

module.exports = router;
