'use strict';

const { STATUS: APPOINTMENT_STATUS } = require('./appointment-status');

/** Values allowed by the consultations_status_check constraint. */
const CONSULTATION_STATUS = Object.freeze({
  DRAFT: 'Draft',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
});

/** Statuses a client may set on create / update. Completed is set only by PATCH /:id/complete. */
const EDITABLE_CONSULTATION_STATUSES = Object.freeze([CONSULTATION_STATUS.DRAFT, CONSULTATION_STATUS.IN_PROGRESS]);

/**
 * Appointment statuses that can have a consultation recorded. Completed allows
 * late documentation of a visit already closed through the status endpoint.
 */
const CONSULTABLE_APPOINTMENT_STATUSES = Object.freeze([
  APPOINTMENT_STATUS.CHECKED_IN,
  APPOINTMENT_STATUS.IN_CONSULTATION,
  APPOINTMENT_STATUS.COMPLETED,
]);

/** A prescription may be written once the consultation is under way (not a Draft). */
const PRESCRIBABLE_CONSULTATION_STATUSES = Object.freeze([
  CONSULTATION_STATUS.IN_PROGRESS,
  CONSULTATION_STATUS.COMPLETED,
]);

module.exports = {
  CONSULTATION_STATUS,
  ALL_CONSULTATION_STATUSES: Object.freeze(Object.values(CONSULTATION_STATUS)),
  EDITABLE_CONSULTATION_STATUSES,
  CONSULTABLE_APPOINTMENT_STATUSES,
  PRESCRIBABLE_CONSULTATION_STATUSES,
};
