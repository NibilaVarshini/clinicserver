'use strict';

const env = require('../config/env');

/**
 * Date/time helpers for appointment scheduling. All values are "wall clock"
 * values in the clinic's timezone (CLINIC_TIMEZONE): dates are 'YYYY-MM-DD'
 * strings and times are 'HH:MM' strings, exactly as stored in the DATE and
 * TIME columns. Nothing here depends on the server's own timezone.
 */

const DAY_NAMES = Object.freeze(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);

const clinicFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: env.appointments.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Current date and time at the clinic: { date: 'YYYY-MM-DD', time: 'HH:MM', minutes }. */
function clinicNow(at = new Date()) {
  const parts = Object.fromEntries(clinicFormatter.formatToParts(at).map((p) => [p.type, p.value]));
  const time = `${parts.hour}:${parts.minute}`;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time, minutes: toMinutes(time) };
}

/** 'HH:MM' or 'HH:MM:SS' -> minutes since midnight. */
function toMinutes(time) {
  const [h, m] = String(time).split(':').map(Number);
  return h * 60 + m;
}

/** Minutes since midnight -> 'HH:MM'. */
function fromMinutes(total) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Day of week for a 'YYYY-MM-DD' date: 0 = Sunday ... 6 = Saturday (matches doctor_availability). */
function weekday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** 'YYYY-MM-DD' + n days -> 'YYYY-MM-DD'. */
function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both 'YYYY-MM-DD'). */
function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

/**
 * Minutes from now (clinic time) until `date` + `time`. Negative when in the past.
 * Works across days without converting to real instants, which is exact as long
 * as no DST change falls in between (none in Asia/Kolkata).
 */
function minutesUntil(date, time, now = clinicNow()) {
  return daysBetween(now.date, date) * 1440 + toMinutes(time) - now.minutes;
}

/** Half-open interval overlap test on minute values. */
function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

module.exports = {
  DAY_NAMES,
  clinicNow,
  toMinutes,
  fromMinutes,
  weekday,
  addDays,
  daysBetween,
  minutesUntil,
  overlaps,
};
