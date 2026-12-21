'use strict';

const { Router } = require('express');
const controller = require('../controllers/medicine.controller');
const schemas = require('../validators/medicine.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const { ADMIN, DOCTOR, RECEPTIONIST } = ROLES;
const params = { params: schemas.medicineIdParams };
const router = Router();

// The catalogue is used for prescribing and billing: Admin, Doctor and Receptionist read it,
// only Admin changes it (names and prices).
router.use(authenticateToken);

router.get(
  '/',
  authorizeActiveRole(ADMIN, DOCTOR, RECEPTIONIST),
  validateRequest({ query: schemas.listMedicinesQuery }),
  controller.listMedicines
);
router.post('/', authorizeActiveRole(ADMIN), validateRequest({ body: schemas.createMedicine }), controller.createMedicine);
router.get('/:medicineId', authorizeActiveRole(ADMIN, DOCTOR, RECEPTIONIST), validateRequest(params), controller.getMedicine);
router.put(
  '/:medicineId',
  authorizeActiveRole(ADMIN),
  validateRequest({ ...params, body: schemas.updateMedicine }),
  controller.updateMedicine
);
router.patch(
  '/:medicineId/status',
  authorizeActiveRole(ADMIN),
  validateRequest({ ...params, body: schemas.updateMedicineStatus }),
  controller.setMedicineStatus
);

module.exports = router;
