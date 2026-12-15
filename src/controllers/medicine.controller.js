'use strict';

const medicineService = require('../services/medicine.service');
const { resolveActor } = require('../services/actor.service');
const { sendSuccess } = require('../utils/response.util');

async function listMedicines(req, res) {
  const actor = await resolveActor(req.user);
  const data = await medicineService.listMedicines(actor, req.query);
  return sendSuccess(res, { message: 'Medicines fetched successfully', data });
}

async function getMedicine(req, res) {
  const actor = await resolveActor(req.user);
  const data = await medicineService.getMedicine(actor, req.params.medicineId);
  return sendSuccess(res, { message: 'Medicine fetched successfully', data });
}

async function createMedicine(req, res) {
  const actor = await resolveActor(req.user);
  const data = await medicineService.createMedicine(actor, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Medicine created successfully', data });
}

async function updateMedicine(req, res) {
  const actor = await resolveActor(req.user);
  const data = await medicineService.updateMedicine(actor, req.params.medicineId, req.body);
  return sendSuccess(res, { message: 'Medicine updated successfully', data });
}

async function setMedicineStatus(req, res) {
  const actor = await resolveActor(req.user);
  const data = await medicineService.setMedicineStatus(actor, req.params.medicineId, req.body);
  return sendSuccess(res, {
    message: data.is_active ? 'Medicine activated successfully' : 'Medicine deactivated successfully',
    data,
  });
}

module.exports = { listMedicines, getMedicine, createMedicine, updateMedicine, setMedicineStatus };
