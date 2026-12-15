'use strict';

const { ROLES } = require('./roles');

/** Status values exactly as allowed by the appointments_status_check constraint. */
const STATUS = Object.freeze({
  BOOKED: 'Booked',
  CONFIRMED: 'Confirmed',
  CHECKED_IN: 'Checked In',
  IN_CONSULTATION: 'In Consultation',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  NO_SHOW: 'No Show',
});

/** Statuses the API lets clients set ('Rescheduled' exists in the DB but is not used: rescheduling keeps the row). */
const ALL_STATUSES = Object.freeze(Object.values(STATUS));

/** Appointments in these statuses may still be rescheduled or cancelled by the patient. */
const CHANGEABLE_STATUSES = Object.freeze([STATUS.BOOKED, STATUS.CONFIRMED]);

/** Staff may additionally cancel a checked-in patient who leaves before the consultation. */
const STAFF_CANCELLABLE_STATUSES = Object.freeze([STATUS.BOOKED, STATUS.CONFIRMED, STATUS.CHECKED_IN]);

const { ADMIN, DOCTOR, RECEPTIONIST } = ROLES;

/**
 * Normal workflow: from -> to -> roles allowed to make that move.
 * Admin may make any of these, and (as an override, with remarks) any other move.
 */
const TRANSITIONS = Object.freeze({
  [STATUS.BOOKED]: {
    [STATUS.CONFIRMED]: [ADMIN, RECEPTIONIST, DOCTOR],
    [STATUS.CANCELLED]: [ADMIN, RECEPTIONIST],
    [STATUS.NO_SHOW]: [ADMIN, RECEPTIONIST, DOCTOR],
  },
  [STATUS.CONFIRMED]: {
    [STATUS.CHECKED_IN]: [ADMIN, RECEPTIONIST],
    [STATUS.CANCELLED]: [ADMIN, RECEPTIONIST],
    [STATUS.NO_SHOW]: [ADMIN, RECEPTIONIST, DOCTOR],
  },
  [STATUS.CHECKED_IN]: {
    [STATUS.IN_CONSULTATION]: [ADMIN, DOCTOR],
  },
  [STATUS.IN_CONSULTATION]: {
    [STATUS.COMPLETED]: [ADMIN, DOCTOR],
  },
});

/** Clinical statuses a receptionist may never set, even through other paths. */
const CLINICAL_STATUSES = Object.freeze([STATUS.IN_CONSULTATION, STATUS.COMPLETED]);

/** Statuses that only make sense once the appointment day has arrived. */
const SAME_DAY_STATUSES = Object.freeze([STATUS.CHECKED_IN, STATUS.IN_CONSULTATION, STATUS.COMPLETED]);

/**
 * Decides whether `role` may move an appointment from `from` to `to`.
 * @returns {{ allowed: boolean, override: boolean }}
 *   override = true when only Admin's override power permits the move.
 */
function checkTransition(role, from, to) {
  if (from === to) return { allowed: false, override: false };
  const allowedRoles = TRANSITIONS[from]?.[to];
  if (allowedRoles?.includes(role)) return { allowed: true, override: false };
  if (role === ADMIN) return { allowed: true, override: true };
  return { allowed: false, override: false };
}

/** Statuses the given role could move to from `from` (for error messages). */
function nextStatusesFor(role, from) {
  return Object.entries(TRANSITIONS[from] || {})
    .filter(([, roles]) => roles.includes(role))
    .map(([to]) => to);
}

module.exports = {
  STATUS,
  ALL_STATUSES,
  CHANGEABLE_STATUSES,
  STAFF_CANCELLABLE_STATUSES,
  CLINICAL_STATUSES,
  SAME_DAY_STATUSES,
  TRANSITIONS,
  checkTransition,
  nextStatusesFor,
};
