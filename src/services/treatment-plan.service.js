'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const { conditionBuilder } = require('../utils/query-builder.util');
const { clinicNow } = require('../utils/date-time.util');

const PLAN_COLUMNS = `
  tp.plan_id, tp.patient_id, pp.patient_code, pu.full_name AS patient_name,
  tp.doctor_id, du.full_name AS doctor_name,
  tp.title, tp.start_date, tp.total_sessions, tp.completed_sessions, tp.frequency, tp.status,
  tp.exercises, tp.progress, tp.notes, tp.created_at, tp.updated_at`;
const PLAN_FROM = `
  FROM treatment_plans tp
  JOIN patient_profiles pp ON pp.patient_id = tp.patient_id
  JOIN users pu ON pu.user_id = pp.user_id
  LEFT JOIN doctor_profiles dp ON dp.doctor_id = tp.doctor_id
  LEFT JOIN users du ON du.user_id = dp.user_id`;

const blankToNull = (v) => (v === '' ? null : v);
const cleanExercises = (list = []) =>
  list.map((e) => ({ name: e.name, reps: blankToNull(e.reps) ?? null, instructions: blankToNull(e.instructions) ?? null }));

/** A patient only ever sees their own plans. */
function assertCanSee(actor, plan) {
  if (actor.role === ROLES.PATIENT && String(plan.patient_id) !== String(actor.patientId)) {
    throw AppError.notFound('Treatment plan not found');
  }
}

async function listPlans(actor, { patient_id, doctor_id, status }) {
  const q = conditionBuilder();
  if (actor.role === ROLES.PATIENT) q.add('tp.patient_id = ?', actor.patientId);
  else if (patient_id) q.add('tp.patient_id = ?', patient_id);
  if (doctor_id) q.add('tp.doctor_id = ?', doctor_id);
  if (status) q.add('tp.status = ?', status);
  const { rows } = await db.query(
    `SELECT ${PLAN_COLUMNS} ${PLAN_FROM} ${q.where()}
      ORDER BY (tp.status = 'active') DESC, tp.start_date DESC, tp.plan_id DESC`,
    q.params
  );
  return { treatment_plans: rows };
}

async function findPlan(planId, client = db, lock = false) {
  const { rows } = await client.query(
    `SELECT ${PLAN_COLUMNS} ${PLAN_FROM} WHERE tp.plan_id = $1 ${lock ? 'FOR UPDATE OF tp' : ''}`,
    [planId]
  );
  if (!rows[0]) throw AppError.notFound('Treatment plan not found');
  return rows[0];
}

async function getPlan(actor, planId) {
  const plan = await findPlan(planId);
  assertCanSee(actor, plan);
  return plan;
}

async function assertExists(client, table, column, value, message) {
  const { rows } = await client.query(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [value]);
  if (!rows[0]) throw AppError.badRequest(message);
}

async function createPlan(actor, data) {
  const doctorId = actor.role === ROLES.DOCTOR ? actor.doctorId : data.doctor_id || null;
  return db.withTransaction(async (client) => {
    await assertExists(client, 'patient_profiles', 'patient_id', data.patient_id, 'Patient not found');
    if (doctorId) await assertExists(client, 'doctor_profiles', 'doctor_id', doctorId, 'Doctor not found');
    const { rows } = await client.query(
      `INSERT INTO treatment_plans
         (patient_id, doctor_id, title, start_date, total_sessions, frequency, exercises, notes, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
       RETURNING plan_id`,
      [
        data.patient_id,
        doctorId,
        data.title,
        data.start_date || clinicNow().date,
        data.total_sessions,
        blankToNull(data.frequency) ?? null,
        JSON.stringify(cleanExercises(data.exercises)),
        blankToNull(data.notes) ?? null,
        actor.userId,
      ]
    );
    return findPlan(rows[0].plan_id, client);
  });
}

async function updatePlan(actor, planId, data) {
  return db.withTransaction(async (client) => {
    const current = await findPlan(planId, client, true);
    const total = data.total_sessions ?? current.total_sessions;
    const completed = data.completed_sessions ?? current.completed_sessions;
    if (completed > total) throw AppError.badRequest('Completed sessions cannot be more than total sessions');
    if (data.doctor_id) await assertExists(client, 'doctor_profiles', 'doctor_id', data.doctor_id, 'Doctor not found');

    const sets = [];
    const values = [];
    const set = (col, value, cast = '') => {
      values.push(value);
      sets.push(`${col} = $${values.length}${cast}`);
    };
    ['doctor_id', 'title', 'start_date', 'total_sessions', 'completed_sessions', 'status'].forEach((col) => {
      if (data[col] !== undefined) set(col, data[col]);
    });
    if (data.frequency !== undefined) set('frequency', blankToNull(data.frequency));
    if (data.notes !== undefined) set('notes', blankToNull(data.notes));
    if (data.exercises !== undefined) set('exercises', JSON.stringify(cleanExercises(data.exercises)), '::jsonb');
    set('updated_at', new Date());
    values.push(planId);
    await client.query(`UPDATE treatment_plans SET ${sets.join(', ')} WHERE plan_id = $${values.length}`, values);
    return findPlan(planId, client);
  });
}

/** Logs one session: appends it to progress and counts it; the last session completes the plan. */
async function recordProgress(actor, planId, { date, note, pain_score }) {
  return db.withTransaction(async (client) => {
    const plan = await findPlan(planId, client, true);
    if (plan.status !== 'active') throw AppError.conflict('Only an active plan can record sessions');
    if (plan.completed_sessions >= plan.total_sessions) throw AppError.conflict('All sessions of this plan are already done');
    const completed = plan.completed_sessions + 1;
    const { rows: recorder } = await client.query('SELECT full_name FROM users WHERE user_id = $1', [actor.userId]);
    const entry = {
      session: completed,
      date: date || clinicNow().date,
      note: blankToNull(note) ?? null,
      pain_score: pain_score ?? null,
      recorded_by: actor.userId,
      recorded_by_name: recorder[0]?.full_name || null,
      recorded_by_role: actor.role,
    };
    await client.query(
      `UPDATE treatment_plans
          SET progress = progress || $1::jsonb, completed_sessions = $2, status = $3, updated_at = NOW()
        WHERE plan_id = $4`,
      [JSON.stringify([entry]), completed, completed >= plan.total_sessions ? 'completed' : 'active', planId]
    );
    return findPlan(planId, client);
  });
}

module.exports = { listPlans, getPlan, createPlan, updatePlan, recordProgress };
