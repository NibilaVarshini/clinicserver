'use strict';

const { Joi, id, fullName, phone, gender, dateOfBirth, pastOrToday, money } = require('./common.validator');
const { paginationQuery } = require('../utils/pagination.util');
const { EMPLOYEE_CATEGORIES, EMPLOYEE_STATUSES } = require('../config/billing');

const employeeIdParams = Joi.object({ employeeId: id.required() });

const category = Joi.string().valid(...EMPLOYEE_CATEGORIES);
const status = Joi.string().valid(...EMPLOYEE_STATUSES);
const pay = money.min(0).allow(null);

const optionalFields = {
  date_of_birth: dateOfBirth.allow(null),
  gender: gender.allow(null),
  contact: phone.allow('', null),
  role_label: Joi.string().trim().max(100).allow('', null),
  salary: pay.description('Monthly salary (Employee / Temp)'),
  stipend: pay.description('Monthly stipend (Intern)'),
  shift: Joi.string().trim().max(50).allow('', null),
};

const listEmployeesQuery = Joi.object({
  ...paginationQuery,
  search: Joi.string().trim().max(100).allow('').description('Name, contact or role'),
  category,
  status,
});

const createEmployee = Joi.object({
  full_name: fullName.required(),
  category: category.default('Employee'),
  joined_on: pastOrToday.description("Defaults to today's clinic date"),
  ...optionalFields,
});

const updateEmployee = Joi.object({
  full_name: fullName,
  category,
  status,
  joined_on: pastOrToday.allow(null),
  ...optionalFields,
})
  .min(1)
  .messages({ 'object.min': 'Send at least one field to update' });

module.exports = { employeeIdParams, listEmployeesQuery, createEmployee, updateEmployee };
