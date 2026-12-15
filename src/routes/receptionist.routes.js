'use strict';

const { Router } = require('express');
const controller = require('../controllers/receptionist.controller');
const schemas = require('../validators/receptionist.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const params = { params: schemas.receptionistIdParams };
const router = Router();

// Receptionist management is Admin-only.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN));

router.post('/', validateRequest({ body: schemas.createReceptionist }), controller.createReceptionist);
router.get('/', validateRequest({ query: schemas.listReceptionistsQuery }), controller.listReceptionists);
router.get('/:receptionistId', validateRequest(params), controller.getReceptionist);
router.put(
  '/:receptionistId',
  validateRequest({ ...params, body: schemas.updateReceptionist }),
  controller.updateReceptionist
);
router.patch(
  '/:receptionistId/status',
  validateRequest({ ...params, body: schemas.updateReceptionistStatus }),
  controller.setReceptionistStatus
);

module.exports = router;
