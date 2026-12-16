'use strict';

const assetService = require('../services/asset.service');
const { sendSuccess } = require('../utils/response.util');

async function listAssets(req, res) {
  const data = await assetService.listAssets(req.query);
  return sendSuccess(res, { message: 'Assets fetched successfully', data });
}

async function createAsset(req, res) {
  const data = await assetService.createAsset(req.user.user_id, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Asset created successfully', data });
}

async function getAsset(req, res) {
  const data = await assetService.getAssetDetails(req.params.assetId);
  return sendSuccess(res, { message: 'Asset fetched successfully', data });
}

async function updateAsset(req, res) {
  const data = await assetService.updateAsset(req.params.assetId, req.body);
  return sendSuccess(res, { message: 'Asset updated successfully', data });
}

async function setAssetStatus(req, res) {
  const data = await assetService.updateAsset(req.params.assetId, { status: req.body.status });
  return sendSuccess(res, { message: 'Asset status updated successfully', data });
}

async function markMaintenanceDone(req, res) {
  const data = await assetService.markMaintenanceDone(req.params.assetId, req.body);
  return sendSuccess(res, { message: 'Maintenance recorded successfully', data });
}

async function logRepair(req, res) {
  const data = await assetService.logRepair(req.user.user_id, req.params.assetId, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Repair logged successfully', data });
}

module.exports = {
  listAssets,
  createAsset,
  getAsset,
  updateAsset,
  setAssetStatus,
  markMaintenanceDone,
  logRepair,
};
