'use strict';

/**
 * Value lists for billing, HR and treatment plans. They must match the CHECK
 * constraints in migrations/010_billing_admin.sql.
 */

const PAYMENT_MODES = Object.freeze(['UPI', 'Cash']);
const VISIT_TYPES = Object.freeze(['new', 'old', 'treatment', 'other']);
const PAYMENT_SOURCES = Object.freeze(['reception', 'admin']);
const CHARGE_STATUSES = Object.freeze(['Pending', 'Paid', 'Cancelled']);
const PRINT_DOCUMENT_TYPES = Object.freeze([
  { id: 'prescription', label: 'Prescription', description: 'Rx pad with clinic header' },
  { id: 'treatment_plan', label: 'Treatment plan', description: 'Goals, sessions, exercises' },
  { id: 'discharge_summary', label: 'Discharge summary', description: 'Outcome and advice' },
  { id: 'invoice', label: 'Invoice', description: 'Fees and payments' },
  { id: 'payslip', label: 'Payslip', description: 'Employee payslip' },
]);
const PRINT_DOCUMENT_TYPE_IDS = Object.freeze(PRINT_DOCUMENT_TYPES.map((t) => t.id));
const EMPLOYEE_CATEGORIES = Object.freeze(['Employee', 'Intern', 'Temp']);
const EMPLOYEE_STATUSES = Object.freeze(['Active', 'Inactive']);
const PLAN_STATUSES = Object.freeze(['active', 'completed', 'cancelled']);
const AUDIT_TYPES = Object.freeze(['patient', 'payment', 'refund', 'cash', 'income', 'employee', 'settings', 'print', 'charge']);

module.exports = {
  PAYMENT_MODES,
  VISIT_TYPES,
  PAYMENT_SOURCES,
  CHARGE_STATUSES,
  PRINT_DOCUMENT_TYPES,
  PRINT_DOCUMENT_TYPE_IDS,
  EMPLOYEE_CATEGORIES,
  EMPLOYEE_STATUSES,
  PLAN_STATUSES,
  AUDIT_TYPES,
};
