'use strict';

const { Router } = require('express');
const controller = require('../controllers/admin.controller');
const nurseController = require('../controllers/nurse.controller');
const schemas = require('../validators/admin.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeRoles } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const router = Router();

// Every admin route requires a valid token AND the Admin role.
router.use(authenticateToken, authorizeRoles(ROLES.ADMIN));

router.post('/doctors', validateRequest({ body: schemas.createDoctor }), controller.createDoctor);
router.post('/receptionists', validateRequest({ body: schemas.createReceptionist }), controller.createReceptionist);
// Returns { nurse, temporary_password, note }, the same shape as POST /nurses.
router.post('/nurses', validateRequest({ body: schemas.createNurse }), nurseController.createNurse);

router.get('/users', validateRequest({ query: schemas.listUsersQuery }), controller.listUsers);
router.get('/users/:userId', validateRequest({ params: schemas.userIdParams }), controller.getUser);
router.patch(
  '/users/:userId/status',
  validateRequest({ params: schemas.userIdParams, body: schemas.updateStatus }),
  controller.updateUserStatus
);

module.exports = router;
