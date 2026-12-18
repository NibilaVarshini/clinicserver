'use strict';

const { Router } = require('express');
const controller = require('../controllers/auth.controller');
const schemas = require('../validators/auth.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { requireBlobStorage, uploadSingleFile, requireFile } = require('../middlewares/upload.middleware');
const {
  loginLimiter,
  loginIpLimiter,
  registerLimiter,
  passwordResetLimiter,
  refreshLimiter,
} = require('../middlewares/rate-limit.middleware');

const router = Router();

// Public
router.post('/register', registerLimiter, validateRequest({ body: schemas.register }), controller.register);
router.post('/login', loginIpLimiter, loginLimiter, validateRequest({ body: schemas.login }), controller.login);
router.post('/refresh-token', refreshLimiter, validateRequest({ body: schemas.refreshToken }), controller.refreshToken);
router.post(
  '/forgot-password',
  passwordResetLimiter,
  validateRequest({ body: schemas.forgotPassword }),
  controller.forgotPassword
);
router.post('/verify-otp', passwordResetLimiter, validateRequest({ body: schemas.verifyOtp }), controller.verifyOtp);
router.post(
  '/reset-password',
  passwordResetLimiter,
  validateRequest({ body: schemas.resetPassword }),
  controller.resetPassword
);

// Authenticated
router.post('/logout', authenticateToken, validateRequest({ body: schemas.logout }), controller.logout);
router.get('/me', authenticateToken, controller.me);
router.put('/me', authenticateToken, validateRequest({ body: schemas.updateMe }), controller.updateMe);
// Any authenticated user. multer runs after authentication, so anonymous callers never get a file buffered.
router.post('/me/photo', authenticateToken, requireBlobStorage, uploadSingleFile, requireFile, controller.uploadMyPhoto);
router.delete('/me/photo', authenticateToken, requireBlobStorage, controller.deleteMyPhoto);
router.post(
  '/change-password',
  authenticateToken,
  validateRequest({ body: schemas.changePassword }),
  controller.changePassword
);

module.exports = router;
