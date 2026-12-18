'use strict';

/** Role names exactly as stored in roles.role_name. */
const ROLES = Object.freeze({
  ADMIN: 'Admin',
  DOCTOR: 'Doctor',
  RECEPTIONIST: 'Receptionist',
  NURSE: 'Nurse',
  PATIENT: 'Patient',
});

const ALL_ROLES = Object.freeze(Object.values(ROLES));

/** Used to choose the default active role when a user has several. */
const ROLE_PRIORITY = Object.freeze([
  ROLES.ADMIN,
  ROLES.DOCTOR,
  ROLES.RECEPTIONIST,
  ROLES.NURSE,
  ROLES.PATIENT,
]);

/**
 * Returns `requested` when the user holds it, otherwise the highest-priority
 * role they hold. Returns null when `requested` is given but not assigned.
 */
function resolveActiveRole(roles, requested) {
  if (requested) return roles.includes(requested) ? requested : null;
  return ROLE_PRIORITY.find((r) => roles.includes(r)) || roles[0] || null;
}

module.exports = { ROLES, ALL_ROLES, ROLE_PRIORITY, resolveActiveRole };
