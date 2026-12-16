'use strict';

/**
 * Allowed values of the asset and expense modules. They match the mobile
 * app's dropdowns and the CHECK constraints in
 * migrations/005_assets_expenses.sql: change them together.
 */
const ASSET_CATEGORIES = Object.freeze(['Fans', 'Beds', 'AC', 'Inverter', 'Tables', 'Chairs', 'Machines']);

const ASSET_STATUS = Object.freeze({
  ACTIVE: 'Active',
  NEEDS_REPAIR: 'Needs repair',
  UNDER_MAINTENANCE: 'Under maintenance',
  RETIRED: 'Retired',
});
const ALL_ASSET_STATUSES = Object.freeze(Object.values(ASSET_STATUS));

/** Category of the expense created from an asset repair. */
const REPAIR_EXPENSE_CATEGORY = 'Maintenance';
const EXPENSE_CATEGORIES = Object.freeze([
  'Electricity',
  REPAIR_EXPENSE_CATEGORY,
  'Food',
  'Stationery',
  'Purchases',
  'Infrastructure',
  'Equipment',
]);

const PAYMENT_MODES = Object.freeze(['UPI', 'Cash']);

/** Fields that may change on an expense created from a repair; the rest mirrors the repair log. */
const REPAIR_EXPENSE_EDITABLE = Object.freeze(['payment_mode', 'has_bill', 'note']);

/** An asset is "due soon" when its next maintenance is today or at most this many days away. */
const MAINTENANCE_DUE_DAYS = 7;

module.exports = {
  ASSET_CATEGORIES,
  ASSET_STATUS,
  ALL_ASSET_STATUSES,
  REPAIR_EXPENSE_CATEGORY,
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  REPAIR_EXPENSE_EDITABLE,
  MAINTENANCE_DUE_DAYS,
};
