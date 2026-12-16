'use strict';

const { Router } = require('express');
const controller = require('../controllers/asset.controller');
const schemas = require('../validators/asset.validator');
const { validateRequest } = require('../middlewares/validation.middleware');
const { authenticateToken } = require('../middlewares/auth.middleware');
const { authorizeActiveRole } = require('../middlewares/role.middleware');
const { ROLES } = require('../config/roles');

const params = { params: schemas.assetIdParams };
const router = Router();

// Asset management is Admin-only. There is no DELETE: assets are retired
// through the status endpoint so their repairs and expenses stay intact.
router.use(authenticateToken, authorizeActiveRole(ROLES.ADMIN));

router.get('/', validateRequest({ query: schemas.listAssetsQuery }), controller.listAssets);
router.post('/', validateRequest({ body: schemas.createAsset }), controller.createAsset);
router.get('/:assetId', validateRequest(params), controller.getAsset);
router.put('/:assetId', validateRequest({ ...params, body: schemas.updateAsset }), controller.updateAsset);
router.patch(
  '/:assetId/status',
  validateRequest({ ...params, body: schemas.updateAssetStatus }),
  controller.setAssetStatus
);
router.post(
  '/:assetId/maintenance-done',
  validateRequest({ ...params, body: schemas.maintenanceDone }),
  controller.markMaintenanceDone
);
router.post('/:assetId/repairs', validateRequest({ ...params, body: schemas.createRepair }), controller.logRepair);

module.exports = router;
