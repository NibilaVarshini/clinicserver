'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const userService = require('./user.service');
const auditService = require('./audit.service');
const { MAINTENANCE_DUE_DAYS, ASSET_STATUS } = require('../config/asset-expense');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');
const { clinicNow, addDays } = require('../utils/date-time.util');

const num = (v) => Number(v || 0);

/** First day of the current clinic month and of the next one. */
function clinicMonthRange() {
  const start = `${clinicNow().date.slice(0, 7)}-01`;
  return [start, `${addDays(start, 31).slice(0, 7)}-01`];
}

/** "ACL rehab — 5/12 sessions" for the patient's newest active plan. */
const PLAN_LABEL = `
  (SELECT tp.title || ' — ' || tp.completed_sessions || '/' || tp.total_sessions || ' sessions'
     FROM treatment_plans tp
    WHERE tp.patient_id = p.patient_id AND tp.status = 'active'
    ORDER BY tp.start_date DESC, tp.plan_id DESC LIMIT 1)`;

const DUES = `
  (SELECT COALESCE(SUM(ch.amount), 0) FROM patient_charges ch
    WHERE ch.patient_id = p.patient_id AND ch.status = 'Pending')`;

/** Latest visit: a completed appointment, or any non-cancelled one on or before today (placeholder $n). */
const lastVisit = (n) => `
  (SELECT MAX(a.appointment_date) FROM appointments a
    WHERE a.patient_id = p.patient_id
      AND (a.status = 'Completed' OR (a.appointment_date <= $${n} AND a.status NOT IN ('Cancelled', 'Rescheduled'))))`;

async function getDashboard() {
  const today = clinicNow().date;
  const [month, nextMonth] = clinicMonthRange();
  const { rows } = await db.query(
    `SELECT
       (SELECT COUNT(*)::int FROM appointments
         WHERE appointment_date = $1 AND status NOT IN ('Cancelled', 'Rescheduled')) AS today_appointments,
       (SELECT COALESCE(SUM(total), 0) FROM payments WHERE collected_on = $1 AND mode = 'UPI') AS today_collection_upi,
       (SELECT COALESCE(SUM(total), 0) FROM payments WHERE collected_on = $1 AND mode = 'Cash') AS today_collection_cash,
       (SELECT COALESCE(SUM(amount), 0) FROM patient_charges WHERE status = 'Pending') AS dues_pending_total,
       (SELECT COUNT(*)::int FROM patient_charges WHERE status = 'Pending') AS dues_pending_count,
       (SELECT COUNT(*)::int FROM assets
         WHERE next_maintenance_date BETWEEN $1 AND $2 AND status <> $5) AS maintenance_due_this_week,
       (SELECT COUNT(*)::int FROM assets WHERE status <> $5) AS asset_count,
       (SELECT COUNT(*)::int FROM employees WHERE status = 'Active') AS employee_count,
       (SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE expense_date >= $3 AND expense_date < $4) AS month_expenses`,
    [today, addDays(today, MAINTENANCE_DUE_DAYS), month, nextMonth, ASSET_STATUS.RETIRED]
  );
  const r = rows[0];
  return {
    date: today,
    today_appointments: r.today_appointments,
    today_collection_upi: num(r.today_collection_upi),
    today_collection_cash: num(r.today_collection_cash),
    dues_pending_total: num(r.dues_pending_total),
    dues_pending_count: r.dues_pending_count,
    maintenance_due_this_week: r.maintenance_due_this_week,
    asset_count: r.asset_count,
    employee_count: r.employee_count,
    month_expenses: num(r.month_expenses),
    recent_access_logs: await auditService.list({ limit: 5 }),
  };
}

async function listAccessLogs({ limit, type }) {
  return { logs: await auditService.list({ limit, type }) };
}

async function getOverviewStats() {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE u.is_active)::int AS active,
            COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM treatment_plans tp
                                            WHERE tp.patient_id = p.patient_id AND tp.status = 'active'))::int AS active_treatments,
            COUNT(*) FILTER (WHERE ${DUES} > 0)::int AS with_dues,
            (SELECT COALESCE(SUM(amount), 0) FROM patient_charges WHERE status = 'Pending') AS dues_total
       FROM patient_profiles p JOIN users u ON u.user_id = p.user_id`
  );
  return { ...rows[0], dues_total: num(rows[0].dues_total) };
}

async function getPatientsOverview({ page, limit, search }) {
  const q = conditionBuilder();
  if (search) {
    const term = `%${userService.escapeLike(search)}%`;
    q.add('(u.full_name ILIKE ? OR p.patient_code ILIKE ? OR u.phone ILIKE ?)', term, term, term);
  }
  const from = 'FROM patient_profiles p JOIN users u ON u.user_id = p.user_id';
  const countResult = await db.query(`SELECT COUNT(*)::int AS total ${from} ${q.where()}`, q.params);

  const n = q.params.length;
  const { rows } = await db.query(
    `SELECT p.patient_id, p.patient_code, u.full_name, u.phone, u.is_active,
            ${lastVisit(n + 1)} AS last_visit, ${PLAN_LABEL} AS active_treatment, ${DUES} AS dues
       ${from} ${q.where()}
      ORDER BY last_visit DESC NULLS LAST, u.full_name
      LIMIT $${n + 2} OFFSET $${n + 3}`,
    [...q.params, clinicNow().date, limit, toOffset(page, limit)]
  );
  return {
    patients: rows.map((r) => ({ ...r, dues: num(r.dues) })),
    stats: await getOverviewStats(),
    pagination: buildPagination(page, limit, countResult.rows[0].total),
  };
}

async function getPatientRecord(patientId, actingUserId) {
  const today = clinicNow().date;
  const { rows } = await db.query(
    `SELECT p.patient_id, p.patient_code, u.full_name, u.email, u.phone, u.is_active,
            p.date_of_birth, p.gender, p.blood_group, p.address,
            p.emergency_contact_name, p.emergency_contact_phone, p.created_at AS registered_at,
            ${lastVisit(1)} AS last_visit, ${PLAN_LABEL} AS active_treatment, ${DUES} AS dues,
            (SELECT du.full_name FROM appointments a
               JOIN doctor_profiles dp ON dp.doctor_id = a.doctor_id
               JOIN users du ON du.user_id = dp.user_id
              WHERE a.patient_id = p.patient_id
              ORDER BY a.appointment_date DESC, a.start_time DESC LIMIT 1) AS assigned_doctor
       FROM patient_profiles p JOIN users u ON u.user_id = p.user_id
      WHERE p.patient_id = $2`,
    [today, patientId]
  );
  const patient = rows[0];
  if (!patient) throw AppError.notFound('Patient not found');

  const [appointments, prescriptions, charges] = await Promise.all([
    db.query(
      `SELECT a.appointment_id, a.appointment_date, a.start_time, a.end_time, a.status, a.appointment_reason,
              du.full_name AS doctor_name
         FROM appointments a
         JOIN doctor_profiles dp ON dp.doctor_id = a.doctor_id
         JOIN users du ON du.user_id = dp.user_id
        WHERE a.patient_id = $1
        ORDER BY a.appointment_date DESC, a.start_time DESC LIMIT 10`,
      [patientId]
    ),
    db.query(
      `SELECT pr.prescription_id, pr.prescribed_date, pr.version, du.full_name AS doctor_name,
              (SELECT string_agg(i.medicine_name, ', ' ORDER BY i.prescription_item_id)
                 FROM prescription_items i WHERE i.prescription_id = pr.prescription_id) AS summary
         FROM prescriptions pr
         JOIN doctor_profiles dp ON dp.doctor_id = pr.doctor_id
         JOIN users du ON du.user_id = dp.user_id
        WHERE pr.patient_id = $1
        ORDER BY pr.prescribed_date DESC, pr.prescription_id DESC LIMIT 10`,
      [patientId]
    ),
    db.query(
      `SELECT charge_id, treatment, amount, status, created_at, paid_at
         FROM patient_charges WHERE patient_id = $1
        ORDER BY created_at DESC LIMIT 20`,
      [patientId]
    ),
  ]);

  await auditService.log({
    type: 'patient',
    label: `Opened patient ${patient.full_name}`,
    entityType: 'patient',
    entityId: patient.patient_id,
    userId: actingUserId,
  });

  return {
    ...patient,
    dues: num(patient.dues),
    recent_appointments: appointments.rows,
    prescriptions: prescriptions.rows,
    charges: charges.rows.map((c) => ({ ...c, amount: num(c.amount) })),
  };
}

module.exports = { getDashboard, listAccessLogs, getPatientsOverview, getPatientRecord };
