'use strict';

const treatmentPlanService = require('../services/treatment-plan.service');
const { resolveActor } = require('../services/actor.service');
const { sendSuccess } = require('../utils/response.util');

async function listPlans(req, res) {
  const data = await treatmentPlanService.listPlans(await resolveActor(req.user), req.query);
  return sendSuccess(res, { message: 'Treatment plans fetched successfully', data });
}

async function getPlan(req, res) {
  const data = await treatmentPlanService.getPlan(await resolveActor(req.user), req.params.planId);
  return sendSuccess(res, { message: 'Treatment plan fetched successfully', data });
}

async function createPlan(req, res) {
  const data = await treatmentPlanService.createPlan(await resolveActor(req.user), req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Treatment plan created successfully', data });
}

async function updatePlan(req, res) {
  const data = await treatmentPlanService.updatePlan(await resolveActor(req.user), req.params.planId, req.body);
  return sendSuccess(res, { message: 'Treatment plan updated successfully', data });
}

async function recordProgress(req, res) {
  const data = await treatmentPlanService.recordProgress(await resolveActor(req.user), req.params.planId, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Session recorded successfully', data });
}

module.exports = { listPlans, getPlan, createPlan, updatePlan, recordProgress };
