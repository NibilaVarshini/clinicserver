'use strict';

const db = require('../config/db');
const AppError = require('../utils/app-error');
const userService = require('./user.service');
const auditService = require('./audit.service');
const { toOffset, buildPagination } = require('../utils/pagination.util');
const { conditionBuilder } = require('../utils/query-builder.util');
const { clinicNow } = require('../utils/date-time.util');

const EMPLOYEE_COLUMNS = `
  employee_id, full_name, date_of_birth, gender, contact, category, role_label, salary, stipend,
  shift, joined_on, status, created_at, updated_at`;

const blankToNull = (v) => (v === '' ? null : v);
const money = (v) => (v === null || v === undefined ? null : Number(v));
const toEmployee = (row) => ({ ...row, salary: money(row.salary), stipend: money(row.stipend) });

/** An intern is paid a stipend, everyone else a salary: the other one is cleared. */
function payFields(category, { salary, stipend }) {
  return category === 'Intern'
    ? { salary: null, stipend: stipend ?? salary ?? null }
    : { salary: salary ?? stipend ?? null, stipend: null };
}

async function getStats() {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE category = 'Employee')::int AS employee,
            COUNT(*) FILTER (WHERE category = 'Intern')::int AS intern,
            COUNT(*) FILTER (WHERE category = 'Temp')::int AS temp,
            COUNT(*) FILTER (WHERE status = 'Active')::int AS active
       FROM employees`
  );
  return rows[0];
}

async function listEmployees({ page, limit, search, category, status }) {
  const q = conditionBuilder();
  if (search) {
    const term = `%${userService.escapeLike(search)}%`;
    q.add('(full_name ILIKE ? OR contact ILIKE ? OR role_label ILIKE ?)', term, term, term);
  }
  if (category) q.add('category = ?', category);
  if (status) q.add('status = ?', status);
  const countResult = await db.query(`SELECT COUNT(*)::int AS total FROM employees ${q.where()}`, q.params);
  const { rows } = await db.query(
    `SELECT ${EMPLOYEE_COLUMNS} FROM employees ${q.where()}
      ORDER BY (status = 'Active') DESC, full_name
      LIMIT $${q.params.length + 1} OFFSET $${q.params.length + 2}`,
    [...q.params, limit, toOffset(page, limit)]
  );
  return {
    employees: rows.map(toEmployee),
    stats: await getStats(),
    pagination: buildPagination(page, limit, countResult.rows[0].total),
  };
}

async function getEmployee(employeeId, client = db) {
  const { rows } = await client.query(`SELECT ${EMPLOYEE_COLUMNS} FROM employees WHERE employee_id = $1`, [employeeId]);
  if (!rows[0]) throw AppError.notFound('Employee not found');
  return toEmployee(rows[0]);
}

async function createEmployee(userId, data) {
  const category = data.category || 'Employee';
  const pay = payFields(category, data);
  return db.withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO employees
         (full_name, date_of_birth, gender, contact, category, role_label, salary, stipend, shift, joined_on, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING employee_id`,
      [
        data.full_name,
        data.date_of_birth || null,
        data.gender || null,
        blankToNull(data.contact) ?? null,
        category,
        blankToNull(data.role_label) ?? null,
        pay.salary,
        pay.stipend,
        blankToNull(data.shift) ?? null,
        data.joined_on || clinicNow().date,
        userId,
      ]
    );
    const id = rows[0].employee_id;
    await auditService.log(
      { type: 'employee', label: `Added ${category.toLowerCase()} ${data.full_name}`, entityType: 'employee', entityId: id, userId },
      client
    );
    return getEmployee(id, client);
  });
}

const UPDATABLE = ['full_name', 'date_of_birth', 'gender', 'contact', 'category', 'role_label', 'shift', 'joined_on', 'status'];

async function updateEmployee(userId, employeeId, data) {
  return db.withTransaction(async (client) => {
    const current = await getEmployee(employeeId, client);
    const category = data.category || current.category;
    const sets = [];
    const values = [];
    const set = (col, value) => {
      values.push(value);
      sets.push(`${col} = $${values.length}`);
    };
    UPDATABLE.forEach((col) => {
      if (data[col] !== undefined) set(col, blankToNull(data[col]));
    });
    if (data.salary !== undefined || data.stipend !== undefined || data.category !== undefined) {
      const pay = payFields(category, {
        salary: data.salary !== undefined ? data.salary : current.salary,
        stipend: data.stipend !== undefined ? data.stipend : current.stipend,
      });
      set('salary', pay.salary);
      set('stipend', pay.stipend);
    }
    set('updated_at', new Date());
    values.push(employeeId);
    await client.query(`UPDATE employees SET ${sets.join(', ')} WHERE employee_id = $${values.length}`, values);
    await auditService.log(
      { type: 'employee', label: `Updated employee ${data.full_name || current.full_name}`, entityType: 'employee', entityId: employeeId, userId },
      client
    );
    return getEmployee(employeeId, client);
  });
}

module.exports = { listEmployees, getEmployee, createEmployee, updateEmployee };
