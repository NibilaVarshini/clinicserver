'use strict';

/**
 * Value lists for billing, HR and treatment plans. They must match the CHECK
 * constraints in migrations/010_billing_admin.sql and 011_payment_items.sql.
 */

const PAYMENT_MODES = Object.freeze(['UPI', 'Cash']);
const VISIT_TYPES = Object.freeze(['new', 'old', 'treatment', 'other']);
/** Bill line kinds; GST is charged on every kind except medicine. */
const PAYMENT_ITEM_TYPES = Object.freeze(['consultation', 'registration', 'treatment', 'medicine', 'other']);
const NO_GST_ITEM_TYPES = Object.freeze(['medicine']);
const MAX_PAYMENT_ITEMS = 50;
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
  PAYMENT_ITEM_TYPES,
  NO_GST_ITEM_TYPES,
  MAX_PAYMENT_ITEMS,
  PAYMENT_SOURCES,
  CHARGE_STATUSES,
  PRINT_DOCUMENT_TYPES,
  PRINT_DOCUMENT_TYPE_IDS,
  EMPLOYEE_CATEGORIES,
  EMPLOYEE_STATUSES,
  PLAN_STATUSES,
  AUDIT_TYPES,
};
