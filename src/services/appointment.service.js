'use strict';

const db = require('../config/db');
const env = require('../config/env');
const AppError = require('../utils/app-error');
const { ROLES } = require('../config/roles');
const {
  STATUS,
  CHANGEABLE_STATUSES,
  STAFF_CANCELLABLE_STATUSES,
  CLINICAL_STATUSES,
  SAME_DAY_STATUSES,
  TRANSITIONS,
  checkTransition,
  nextStatusesFor,
} = require('../config/appointment-status');
const { isStaff } = require('./actor.service');
const vitalsService = require('./vitals.service');
const doctorService = require('./doctor.service');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');
const {
  clinicNow,
  toMinutes,
  fromMinutes,
  weekday,
  daysBetween,
  minutesUntil,
  overlaps,
} = require('../utils/date-time.util');

/** Statuses that no longer count as a visit (a patient's own overlap check ignores them). */
const NON_BLOCKING_SQL = `('${STATUS.CANCELLED}', 'Rescheduled')`;
const MAX_DURATION_MINUTES = 240;
const MAX_CALENDAR_DAYS = 62;
const MAX_UNPAGED_ROWS = 2000;

// ---------------------------------------------------------------------------
// Shared query and mapping
// ---------------------------------------------------------------------------

const APPOINTMENT_FROM = `
  FROM appointments a
  JOIN patient_profiles pp ON pp.patient_id = a.patient_id
  JOIN users pu ON pu.user_id = pp.user_id
  JOIN doctor_profiles dp ON dp.doctor_id = a.doctor_id
  JOIN users du ON du.user_id = dp.user_id`;

const APPOINTMENT_COLUMNS = `
  a.appointment_id, a.appointment_date, a.start_time, a.end_time,
  a.appointment_reason, a.appointment_type, a.status, a.queue_number,
  a.patient_id, pp.patient_code, pu.full_name AS patient_name, pu.phone AS patient_phone,
  a.doctor_id, du.full_name AS doctor_name, dp.specialization AS doctor_specialization,
  a.booked_by, a.cancellation_reason, a.cancelled_at, a.created_at, a.updated_at`;

function toAppointment(row) {
  return {
    appointment_id: row.appointment_id,
    appointment_date: row.appointment_date,
    start_time: row.start_time,
    end_time: row.end_time,
    appointment_reason: row.appointment_reason,
    appointment_type: row.appointment_type,
    status: row.status,
    queue_number: row.queue_number ?? null,
    patient: {
      patient_id: row.patient_id,
      patient_code: row.patient_code,
      full_name: row.patient_name,
      phone: row.patient_phone,
    },
    doctor: {
      doctor_id: row.doctor_id,
      full_name: row.doctor_name,
      specialization: row.doctor_specialization,
    },
    booked_by: row.booked_by,
    cancellation_reason: row.cancellation_reason,
    cancelled_at: row.cancelled_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Staff and nurses see every appointment. A nurse is not staff (no booking,
 * cancelling or status changes) but works across all doctors' patients.
 */
const seesAllAppointments = (actor) => isStaff(actor) || actor.role === ROLES.NURSE;

/** Limits a query to the records the actor may see. Staff and nurses see everything. */
function applyScope(q, actor) {
  if (actor.role === ROLES.PATIENT) q.add('a.patient_id = ?', actor.patientId);
  else if (actor.role === ROLES.DOCTOR) q.add('a.doctor_id = ?', actor.doctorId);
  else if (!seesAllAppointments(actor)) q.add('FALSE');
}

function applyFilters(q, f, now) {
  if (f.patient_id) q.add('a.patient_id = ?', f.patient_id);
  if (f.doctor_id) q.add('a.doctor_id = ?', f.doctor_id);
  if (f.appointment_date) q.add('a.appointment_date = ?', f.appointment_date);
  if (f.from_date) q.add('a.appointment_date >= ?', f.from_date);
  if (f.to_date) q.add('a.appointment_date <= ?', f.to_date);
  if (f.status) q.add('a.status = ?', f.status);
  if (f.appointment_type) q.add('LOWER(a.appointment_type) = LOWER(?)', f.appointment_type);
  if (f.exclude_cancelled) q.add(`a.status <> '${STATUS.CANCELLED}'`);
  if (f.period === 'today') q.add('a.appointment_date = ?', now.date);
  if (f.period === 'upcoming') {
    q.add('(a.appointment_date > ? OR (a.appointment_date = ? AND a.end_time > ?))', now.date, now.date, now.time);
  }
  if (f.period === 'past') {
    q.add('(a.appointment_date < ? OR (a.appointment_date = ? AND a.end_time <= ?))', now.date, now.date, now.time);
  }
}

/**
 * Paginated, scoped appointment list.
 * @param {object} actor from resolveActor
 * @param {object} filters validated query values
 */
async function listAppointments(actor, filters) {
  const { page, limit } = filters;
  const now = clinicNow();
  const q = conditionBuilder();
  applyScope(q, actor);
  applyFilters(q, filters, now);

  const direction = (filters.sort || (filters.period === 'upcoming' ? 'asc' : 'desc')) === 'asc' ? 'ASC' : 'DESC';

  const countResult = await db.query(`SELECT COUNT(*)::int AS total ${APPOINTMENT_FROM} ${q.where()}`, q.params);
  const total = countResult.rows[0].total;

  const { rows } = await db.query(
    `SELECT ${APPOINTMENT_COLUMNS} ${APPOINTMENT_FROM} ${q.where()}
      ORDER BY a.appointment_date ${direction}, a.start_time ${direction}, a.appointment_id ${direction}
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );

  return { appointments: rows.map(toAppointment), pagination: buildPagination(page, limit, total) };
}

/** Unpaged scoped list (today / calendar), capped for safety. */
async function listAll(actor, filters) {
  const now = clinicNow();
  const q = conditionBuilder();
  applyScope(q, actor);
  applyFilters(q, filters, now);
  const { rows } = await db.query(
    `SELECT ${APPOINTMENT_COLUMNS} ${APPOINTMENT_FROM} ${q.where()}
      ORDER BY a.appointment_date, a.start_time, a.appointment_id
      LIMIT ${MAX_UNPAGED_ROWS}`,
    q.params
  );
  return { rows: rows.map(toAppointment), now };
}

async function listToday(actor, { status, doctor_id }) {
  const filters = { period: 'today', status };
  if (seesAllAppointments(actor) && doctor_id) filters.doctor_id = doctor_id;
  const { rows, now } = await listAll(actor, filters);

  const byStatus = {};
  for (const a of rows) byStatus[a.status] = (byStatus[a.status] || 0) + 1;

  return { date: now.date, appointments: rows, summary: { total: rows.length, by_status: byStatus } };
}

/**
 * GET /appointments/queue: today's queue of one doctor. A doctor always gets
 * their own; staff and nurses name the doctor. `waiting` (Checked In) is in
 * queue-number order, so waiting[0] is the next patient to see.
 */
async function getQueue(actor, { doctor_id: doctorIdParam }) {
  if (actor.role === ROLES.PATIENT) throw AppError.forbidden('You do not have permission to perform this action');
  const doctorId = actor.role === ROLES.DOCTOR ? actor.doctorId : doctorIdParam;
  if (!doctorId) {
    throw AppError.validation([{ field: 'doctor_id', message: 'doctor_id is required', location: 'query' }]);
  }
  const { rows, now } = await listAll(actor, { period: 'today', doctor_id: doctorId });
  const byQueue = (a, b) => (a.queue_number ?? Infinity) - (b.queue_number ?? Infinity) || a.appointment_id - b.appointment_id;
  return {
    date: now.date,
    doctor_id: doctorId,
    in_consultation: rows.filter((a) => a.status === STATUS.IN_CONSULTATION).sort(byQueue),
    waiting: rows.filter((a) => a.status === STATUS.CHECKED_IN).sort(byQueue),
  };
}

async function getCalendar(actor, { from_date, to_date, doctor_id, status, include_cancelled }) {
  if (daysBetween(from_date, to_date) + 1 > MAX_CALENDAR_DAYS) {
    throw AppError.badRequest(`The calendar range can be at most ${MAX_CALENDAR_DAYS} days`);
  }
  const filters = { from_date, to_date, status, exclude_cancelled: !include_cancelled && !status };
  if (seesAllAppointments(actor) && doctor_id) filters.doctor_id = doctor_id;
  const { rows } = await listAll(actor, filters);

  const calendar = {};
  for (const a of rows) (calendar[a.appointment_date] ||= []).push(a);

  return { from_date, to_date, total: rows.length, calendar };
}

/**
 * Loads one appointment within the actor's scope. Out-of-scope records are
 * reported as 404 so IDs cannot be probed.
 */
async function findScoped(client, actor, appointmentId, { forUpdate = false } = {}) {
  const q = conditionBuilder();
  q.add('a.appointment_id = ?', appointmentId);
  applyScope(q, actor);
  const { rows } = await client.query(
    `SELECT ${APPOINTMENT_COLUMNS} ${APPOINTMENT_FROM} ${q.where()}${forUpdate ? ' FOR UPDATE OF a' : ''}`,
    q.params
  );
  if (!rows[0]) throw AppError.notFound('Appointment not found');
  return rows[0];
}

async function getAppointmentDetails(actor, appointmentId, client = db) {
  const row = await findScoped(client, actor, appointmentId);

  const [extra, history, reschedules, consultation, vitals] = await Promise.all([
    client.query(
      `SELECT pu.email AS patient_email, pp.gender AS patient_gender, pp.date_of_birth AS patient_date_of_birth,
              dp.qualification, dp.experience_years, dp.consultation_fee, du.profile_image AS doctor_profile_image,
              bu.full_name AS booked_by_name
         ${APPOINTMENT_FROM}
         LEFT JOIN users bu ON bu.user_id = a.booked_by
        WHERE a.appointment_id = $1`,
      [appointmentId]
    ),
    client.query(
      `SELECT h.history_id, h.old_status, h.new_status, h.remarks, h.changed_at,
              h.changed_by, u.full_name AS changed_by_name
         FROM appointment_status_history h
         LEFT JOIN users u ON u.user_id = h.changed_by
        WHERE h.appointment_id = $1
        ORDER BY h.changed_at, h.history_id`,
      [appointmentId]
    ),
    client.query(
      `SELECT r.id, r.old_appointment_date, r.old_start_time, r.old_end_time,
              r.new_appointment_date, r.new_start_time, r.new_end_time,
              r.reason, r.changed_by, u.full_name AS changed_by_name, r.created_at
         FROM appointment_reschedule_history r
         LEFT JOIN users u ON u.user_id = r.changed_by
        WHERE r.appointment_id = $1
        ORDER BY r.created_at, r.id`,
      [appointmentId]
    ),
    client.query('SELECT consultation_id, status FROM consultations WHERE appointment_id = $1', [appointmentId]),
    vitalsService.appointmentVitals(client, appointmentId),
  ]);

  const x = extra.rows[0];
  const appointment = toAppointment(row);
  Object.assign(appointment.patient, {
    email: x.patient_email,
    gender: x.patient_gender,
    date_of_birth: x.patient_date_of_birth,
  });
  Object.assign(appointment.doctor, {
    qualification: x.qualification,
    experience_years: x.experience_years,
    consultation_fee: x.consultation_fee,
    profile_image: x.doctor_profile_image,
  });
  appointment.booked_by = row.booked_by ? { user_id: row.booked_by, full_name: x.booked_by_name } : null;
  appointment.status_history = history.rows;
  appointment.reschedule_history = reschedules.rows;
  // A patient only ever sees a completed consultation (same rule as GET /consultations).
  const c = consultation.rows[0];
  appointment.consultation =
    c && (actor.role !== ROLES.PATIENT || c.status === 'Completed')
      ? { consultation_id: c.consultation_id, status: c.status }
      : null;
  // Vitals follow the same rule: a patient sees them once the consultation is completed.
  appointment.vitals = actor.role !== ROLES.PATIENT || (c && c.status === 'Completed') ? vitals : null;
  return appointment;
}

/**
 * PUT /appointments/:id/vitals. The nurse records vitals after check-in and
 * before the doctor starts the consultation; one row per appointment, updated
 * with the fields sent. An Admin may also correct them while the appointment
 * is In Consultation: then the consultation's own vitals row is updated, so
 * the doctor sees the correction.
 */
async function recordVitals(actor, appointmentId, vitals) {
  await db.withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT appointment_id, patient_id, status FROM appointments WHERE appointment_id = $1 FOR UPDATE',
      [appointmentId]
    );
    const appointment = rows[0];
    if (!appointment) throw AppError.notFound('Appointment not found');

    const consultation = await client.query('SELECT consultation_id FROM consultations WHERE appointment_id = $1', [
      appointmentId,
    ]);
    const consultationId = consultation.rows[0] ? consultation.rows[0].consultation_id : null;

    const beforeConsultation = appointment.status === STATUS.CHECKED_IN && !consultationId;
    const adminDuringConsultation = actor.role === ROLES.ADMIN && appointment.status === STATUS.IN_CONSULTATION;
    if (!beforeConsultation && !adminDuringConsultation) {
      throw AppError.conflict('Vitals can only be recorded after check-in and before the consultation starts');
    }

    if (consultationId) {
      await vitalsService.saveVitals(client, consultationId, appointment.patient_id, vitals, {
        appointmentId: appointment.appointment_id,
        recordedBy: actor.userId,
      });
    } else {
      await vitalsService.saveAppointmentVitals(client, appointment, vitals, actor.userId);
    }
  });
  return vitalsService.appointmentVitals(db, appointmentId);
}

// ---------------------------------------------------------------------------
// Slot rules (shared by available-slots, booking and rescheduling)
// ---------------------------------------------------------------------------

function assertBookableDate(date, now) {
  const ahead = daysBetween(now.date, date);
  if (ahead < 0) throw AppError.badRequest('The appointment date cannot be in the past');
  if (ahead > env.appointments.maxDaysAhead) {
    throw AppError.badRequest(`Appointments can be booked at most ${env.appointments.maxDaysAhead} days ahead`);
  }
}

/** Available slots for a doctor on a date (display only; booking re-checks in a transaction). */
async function computeSlots(doctorId, date) {
  const now = clinicNow();
  assertBookableDate(date, now);
  const doctor = await doctorService.getActiveDoctor(doctorId);
  const slotMinutes = env.appointments.slotMinutes;

  const base = {
    doctor_id: doctor.doctor_id,
    doctor_name: doctor.full_name,
    date,
    day_of_week: weekday(date),
    slot_minutes: slotMinutes,
    timezone: env.appointments.timezone,
  };

  const holiday = await doctorService.getHoliday(db, date);
  if (holiday) {
    return { ...base, is_holiday: true, holiday_description: holiday.description, available_slots: [], slots: [] };
  }

  // Several patients may share a slot (the clinic sees them in check-in queue
  // order), so a slot is unavailable only once it has passed.
  const windows = await doctorService.getDayWindows(db, doctorId, weekday(date));
  const isToday = date === now.date;

  const slots = [];
  for (const [ws, we] of windows.available) {
    for (let start = ws; start + slotMinutes <= we; start += slotMinutes) {
      const end = start + slotMinutes;
      const blocked = windows.blocked.some(([bs, be]) => overlaps(start, end, bs, be));
      if (blocked) continue; // inside a break: not part of working hours
      const past = isToday && start <= now.minutes;
      slots.push({ start_time: fromMinutes(start), end_time: fromMinutes(end), available: !past });
    }
  }
  slots.sort((a, b) => a.start_time.localeCompare(b.start_time));

  return {
    ...base,
    is_holiday: false,
    available_slots: slots.filter((s) => s.available).map(({ start_time, end_time }) => ({ start_time, end_time })),
    slots,
  };
}

/** Normalises the requested time range and checks basic rules. Returns minutes. */
function resolveTimeRange(date, startTime, endTime, now) {
  const start = toMinutes(startTime);
  const end = endTime ? toMinutes(endTime) : start + env.appointments.slotMinutes;
  if (end <= start) {
    throw AppError.validation([{ field: 'end_time', message: 'end_time must be after start_time', location: 'body' }]);
  }
  if (end > 24 * 60) {
    throw AppError.validation([{ field: 'end_time', message: 'The appointment must end on the same day', location: 'body' }]);
  }
  if (end - start > MAX_DURATION_MINUTES) {
    throw AppError.validation([
      { field: 'end_time', message: `An appointment can last at most ${MAX_DURATION_MINUTES} minutes`, location: 'body' },
    ]);
  }
  assertBookableDate(date, now);
  if (minutesUntil(date, fromMinutes(start), now) <= 0) {
    throw AppError.badRequest('The appointment time has already passed');
  }
  return { start, end, startTime: fromMinutes(start), endTime: fromMinutes(end) };
}

/**
 * Gives a checked-in visit the next queue number of its doctor's day
 * (1, 2, 3 ...). Keeps an existing number. Runs inside the caller's
 * transaction; the advisory lock serialises check-ins for that doctor and
 * day, and uq_appointments_queue is the final guard.
 */
async function assignQueueNumber(client, appointmentId) {
  const { rows } = await client.query(
    'SELECT doctor_id, appointment_date, queue_number FROM appointments WHERE appointment_id = $1',
    [appointmentId]
  );
  const row = rows[0];
  if (!row || row.queue_number) return row?.queue_number ?? null;
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`queue:${row.doctor_id}:${row.appointment_date}`]);
  const updated = await client.query(
    `UPDATE appointments
        SET queue_number = (SELECT COALESCE(MAX(queue_number), 0) + 1 FROM appointments
                             WHERE doctor_id = $2 AND appointment_date = $3)
      WHERE appointment_id = $1
      RETURNING queue_number`,
    [appointmentId, row.doctor_id, row.appointment_date]
  );
  return updated.rows[0].queue_number;
}

/** A walk-in starts at the current clinic minute and lasts one slot. Returns minutes. */
function walkInTimeRange(now) {
  const start = now.minutes;
  const end = start + env.appointments.slotMinutes;
  if (end > 24 * 60) throw AppError.badRequest('It is too late in the day for a walk-in appointment');
  return { start, end, startTime: fromMinutes(start), endTime: fromMinutes(end) };
}

/**
 * Checks that the doctor works during [start, end) on `date` and that the
 * patient has no other appointment then. Several patients may book the same
 * doctor at the same time: they are seen in check-in queue order. Must run
 * inside the booking transaction.
 */
async function assertSlotFree(
  client,
  { doctorId, patientId, date, start, end, excludeId = null, unavailableMessage = 'The doctor is not available at the requested time' }
) {
  const holiday = await doctorService.getHoliday(client, date);
  if (holiday) {
    throw AppError.badRequest(
      `The clinic is closed on ${date}${holiday.description ? ` (${holiday.description})` : ''}`
    );
  }

  const windows = await doctorService.getDayWindows(client, doctorId, weekday(date));
  const inWindow = windows.available.some(([ws, we]) => start >= ws && end <= we);
  const inBreak = windows.blocked.some(([bs, be]) => overlaps(start, end, bs, be));
  if (!inWindow || inBreak) {
    throw AppError.badRequest(unavailableMessage, [
      { field: 'start_time', message: 'Outside the doctor\'s working hours for this day' },
    ]);
  }

  const startTime = fromMinutes(start);
  const endTime = fromMinutes(end);

  const patientClash = await client.query(
    `SELECT 1 FROM appointments
      WHERE patient_id = $1 AND appointment_date = $2
        AND status NOT IN ${NON_BLOCKING_SQL}
        AND start_time < $4 AND end_time > $3
        AND ($5::bigint IS NULL OR appointment_id <> $5)
      LIMIT 1`,
    [patientId, date, startTime, endTime, excludeId]
  );
  if (patientClash.rowCount) {
    throw AppError.conflict('The patient already has another appointment at this time', [
      { field: 'start_time', message: 'Overlaps another appointment of this patient' },
    ]);
  }
}

async function insertHistory(client, { appointmentId, oldStatus, newStatus, changedBy, remarks }) {
  await client.query(
    `INSERT INTO appointment_status_history (appointment_id, old_status, new_status, changed_by, remarks)
     VALUES ($1, $2, $3, $4, $5)`,
    [appointmentId, oldStatus, newStatus, changedBy, remarks || null]
  );
}

/** Patients may change an appointment only until the configured cut-off before it starts. */
function assertPatientCutoff(row, now, action) {
  const cutoffMinutes = env.appointments.patientChangeCutoffHours * 60;
  if (minutesUntil(row.appointment_date, row.start_time, now) < cutoffMinutes) {
    throw AppError.badRequest(
      `Appointments can only be ${action} up to ${env.appointments.patientChangeCutoffHours} hour(s) before they start. Please contact the clinic.`
    );
  }
}

// ---------------------------------------------------------------------------
// Booking
// ---------------------------------------------------------------------------

async function bookAppointment(actor, body) {
  // Patients always book for themselves: any patient_id in the body is ignored.
  const patientId = actor.role === ROLES.PATIENT ? actor.patientId : body.patient_id;
  if (!patientId) {
    throw AppError.validation([{ field: 'patient_id', message: 'patient_id is required', location: 'body' }]);
  }

  const now = clinicNow();
  const walkIn = body.walk_in === true;
  if (walkIn && actor.role === ROLES.PATIENT) {
    throw AppError.forbidden('Only staff can book a walk-in appointment');
  }
  const date = walkIn ? now.date : body.appointment_date;
  const { start, end, startTime, endTime } = walkIn
    ? walkInTimeRange(now)
    : resolveTimeRange(body.appointment_date, body.start_time, body.end_time, now);

  const appointmentId = await db.withTransaction(async (client) => {
    const patient = await client.query(
      `SELECT p.patient_id, u.is_active
         FROM patient_profiles p JOIN users u ON u.user_id = p.user_id
        WHERE p.patient_id = $1`,
      [patientId]
    );
    if (!patient.rows[0]) throw AppError.notFound('Patient not found');
    if (!patient.rows[0].is_active) throw AppError.badRequest('The patient account is inactive');

    await doctorService.getActiveDoctor(body.doctor_id, client);

    // Book now uses the current clinic time and skips slot, hours, and overlap checks.
    // Scheduled booking still has to land on a time the doctor can take.
    if (!walkIn) {
      await assertSlotFree(client, {
        doctorId: body.doctor_id,
        patientId,
        date,
        start,
        end,
      });
    }

    const { rows } = await client.query(
      `INSERT INTO appointments
         (patient_id, doctor_id, appointment_date, start_time, end_time,
          appointment_reason, appointment_type, status, booked_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING appointment_id`,
      [
        patientId,
        body.doctor_id,
        date,
        startTime,
        endTime,
        body.appointment_reason || null,
        walkIn ? 'Walk-in' : body.appointment_type || null,
        walkIn ? STATUS.CHECKED_IN : STATUS.BOOKED,
        actor.userId,
      ]
    );
    const id = rows[0].appointment_id;
    await insertHistory(client, {
      appointmentId: id,
      oldStatus: null,
      newStatus: STATUS.BOOKED,
      changedBy: actor.userId,
      remarks: walkIn ? 'Walk-in booked' : 'Appointment booked',
    });
    // A walk-in is at the desk: it is checked in straight away (same trail as a normal check-in).
    if (walkIn) {
      await insertHistory(client, {
        appointmentId: id,
        oldStatus: STATUS.BOOKED,
        newStatus: STATUS.CHECKED_IN,
        changedBy: actor.userId,
        remarks: 'Walk-in checked in',
      });
      await assignQueueNumber(client, id);
    }
    return id;
  });

  return getAppointmentDetails(actor, appointmentId);
}

// ---------------------------------------------------------------------------
// Reschedule
// ---------------------------------------------------------------------------

async function rescheduleAppointment(actor, appointmentId, body) {
  const now = clinicNow();
  const { start, end, startTime, endTime } = resolveTimeRange(body.appointment_date, body.start_time, body.end_time, now);

  await db.withTransaction(async (client) => {
    const row = await findScoped(client, actor, appointmentId, { forUpdate: true });

    if (!CHANGEABLE_STATUSES.includes(row.status)) {
      throw AppError.conflict(`A "${row.status}" appointment cannot be rescheduled`);
    }
    if (actor.role === ROLES.PATIENT) assertPatientCutoff(row, now, 'rescheduled');

    if (row.appointment_date === body.appointment_date && row.start_time === startTime && row.end_time === endTime) {
      throw AppError.badRequest('The new date and time are the same as the current ones');
    }

    await doctorService.getActiveDoctor(row.doctor_id, client);
    await assertSlotFree(client, {
      doctorId: row.doctor_id,
      patientId: row.patient_id,
      date: body.appointment_date,
      start,
      end,
      excludeId: row.appointment_id,
    });

    // A confirmed appointment moved to a new time needs confirming again.
    const newStatus = STATUS.BOOKED;
    await client.query(
      `UPDATE appointments
          SET appointment_date = $1, start_time = $2, end_time = $3, status = $4, updated_at = NOW()
        WHERE appointment_id = $5`,
      [body.appointment_date, startTime, endTime, newStatus, row.appointment_id]
    );

    await client.query(
      `INSERT INTO appointment_reschedule_history
         (appointment_id, old_appointment_date, old_start_time, old_end_time,
          new_appointment_date, new_start_time, new_end_time, reason, changed_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        row.appointment_id,
        row.appointment_date,
        row.start_time,
        row.end_time,
        body.appointment_date,
        startTime,
        endTime,
        body.reason || null,
        actor.userId,
      ]
    );

    const from = `${row.appointment_date} ${row.start_time}-${row.end_time}`;
    const to = `${body.appointment_date} ${startTime}-${endTime}`;
    await insertHistory(client, {
      appointmentId: row.appointment_id,
      oldStatus: row.status,
      newStatus,
      changedBy: actor.userId,
      remarks: `Rescheduled from ${from} to ${to}${body.reason ? `. Reason: ${body.reason}` : ''}`,
    });
  });

  return getAppointmentDetails(actor, appointmentId);
}

// ---------------------------------------------------------------------------
// Cancel and status changes
// ---------------------------------------------------------------------------

async function markCancelled(client, row, actor, reason) {
  await client.query(
    `UPDATE appointments
        SET status = $1, cancellation_reason = $2, cancelled_at = NOW(), cancelled_by = $3, updated_at = NOW()
      WHERE appointment_id = $4`,
    [STATUS.CANCELLED, reason || null, actor.userId, row.appointment_id]
  );
  await insertHistory(client, {
    appointmentId: row.appointment_id,
    oldStatus: row.status,
    newStatus: STATUS.CANCELLED,
    changedBy: actor.userId,
    remarks: reason,
  });
}

async function cancelAppointment(actor, appointmentId, { cancellation_reason }) {
  const now = clinicNow();

  await db.withTransaction(async (client) => {
    const row = await findScoped(client, actor, appointmentId, { forUpdate: true });

    if (row.status === STATUS.CANCELLED) throw AppError.conflict('The appointment is already cancelled');
    if (row.status === STATUS.COMPLETED) throw AppError.conflict('A completed appointment cannot be cancelled');

    const allowed = actor.role === ROLES.PATIENT ? CHANGEABLE_STATUSES : STAFF_CANCELLABLE_STATUSES;
    if (!allowed.includes(row.status)) {
      throw AppError.conflict(`A "${row.status}" appointment cannot be cancelled`);
    }
    if (actor.role === ROLES.PATIENT) assertPatientCutoff(row, now, 'cancelled');

    await markCancelled(client, row, actor, cancellation_reason);
  });

  return getAppointmentDetails(actor, appointmentId);
}

async function updateStatus(actor, appointmentId, { status: next, remarks }) {
  const now = clinicNow();

  await db.withTransaction(async (client) => {
    const row = await findScoped(client, actor, appointmentId, { forUpdate: true });
    const current = row.status;

    if (current === next) throw AppError.conflict(`The appointment is already "${current}"`);

    // Receptionists never record clinical progress (business rule 11).
    if (actor.role === ROLES.RECEPTIONIST && CLINICAL_STATUSES.includes(next)) {
      throw AppError.forbidden('Receptionists cannot set clinical consultation statuses');
    }

    const transition = checkTransition(actor.role, current, next);
    const { allowed } = transition;
    let { override } = transition;
    if (!allowed) {
      const someoneCan = Boolean(TRANSITIONS[current]?.[next]);
      if (someoneCan) throw AppError.forbidden(`Your role cannot change the status from "${current}" to "${next}"`);
      const options = nextStatusesFor(actor.role, current);
      throw AppError.badRequest(
        `Invalid status change from "${current}" to "${next}".` +
          (options.length ? ` Allowed: ${options.join(', ')}.` : ' No further changes are allowed.')
      );
    }
    // Timing rules. Admin may bypass them, which counts as an override.
    let timingProblem = null;
    if (SAME_DAY_STATUSES.includes(next) && daysBetween(now.date, row.appointment_date) > 0) {
      timingProblem = `"${next}" can only be set on or after the appointment date`;
    } else if (next === STATUS.NO_SHOW && minutesUntil(row.appointment_date, row.start_time, now) > 0) {
      timingProblem = '"No Show" can only be set after the appointment start time';
    }
    if (timingProblem) {
      if (actor.role !== ROLES.ADMIN) throw AppError.badRequest(timingProblem);
      override = true;
    }

    if (override && !remarks) {
      throw AppError.validation([
        { field: 'remarks', message: 'remarks are required for an administrative status override', location: 'body' },
      ]);
    }

    if (next === STATUS.CANCELLED) {
      await markCancelled(client, row, actor, remarks);
      return;
    }

    // Leaving "Cancelled" (admin override) simply reactivates the visit; the
    // doctor may share the time with others, as with any booking.
    await client.query(
      `UPDATE appointments
          SET status = $1, updated_at = NOW(),
              cancellation_reason = CASE WHEN $3 THEN NULL ELSE cancellation_reason END,
              cancelled_at        = CASE WHEN $3 THEN NULL ELSE cancelled_at END,
              cancelled_by        = CASE WHEN $3 THEN NULL ELSE cancelled_by END
        WHERE appointment_id = $2`,
      [next, row.appointment_id, current === STATUS.CANCELLED]
    );
    // Checked in: the patient joins the doctor's queue for the day.
    if (next === STATUS.CHECKED_IN) await assignQueueNumber(client, row.appointment_id);
    await insertHistory(client, {
      appointmentId: row.appointment_id,
      oldStatus: current,
      newStatus: next,
      changedBy: actor.userId,
      remarks: override ? `[Admin override] ${remarks}` : remarks,
    });
  });

  return getAppointmentDetails(actor, appointmentId);
}

module.exports = {
  listAppointments,
  listToday,
  getQueue,
  getCalendar,
  getAppointmentDetails,
  computeSlots,
  bookAppointment,
  rescheduleAppointment,
  cancelAppointment,
  updateStatus,
  recordVitals,
  insertHistory,
};
