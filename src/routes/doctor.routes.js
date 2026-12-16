'use strict';

const { Router } = require('express');
const controller = require('../controllers/doctor.controller');
const schemas = require('../validators/doctor.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const params = { params: schemas.doctorIdParams };
const adminOnly = authorizeActiveRole(ROLES.ADMIN);
const router = Router();

// Every doctor route needs a valid token; reads are open to all four roles,
// account management is Admin-only.
router.use(authenticateToken);

router.get('/', validateRequest({ query: schemas.listDoctorsQuery }), controller.listDoctors);
router.post('/', adminOnly, validateRequest({ body: schemas.createDoctor }), controller.createDoctor);
// Before /:doctorId so "manage" is not taken for an ID.
router.get('/manage', adminOnly, validateRequest({ query: schemas.listDoctorsAdminQuery }), controller.listDoctorsAdmin);
router.get('/:doctorId', validateRequest(params), controller.getDoctor);
router.put(
  '/:doctorId',
  adminOnly,
  validateRequest({ ...params, body: schemas.updateDoctor }),
  controller.updateDoctor
);
router.patch(
  '/:doctorId/status',
  adminOnly,
  validateRequest({ ...params, body: schemas.updateDoctorStatus }),
  controller.setDoctorStatus
);
router.get(
  '/:doctorId/availability',
  validateRequest({ params: schemas.doctorIdParams }),
  controller.getAvailability
);
router.put(
  '/:doctorId/availability',
  // Admins edit any doctor; a doctor only their own (checked in the controller).
  authorizeActiveRole(ROLES.ADMIN, ROLES.DOCTOR),
  validateRequest({ params: schemas.doctorIdParams, body: schemas.replaceAvailability }),
  controller.replaceAvailability
);
router.get(
  '/:doctorId/available-slots',
  validateRequest({ params: schemas.doctorIdParams, query: schemas.availableSlotsQuery }),
  controller.getAvailableSlots
);

module.exports = router;
