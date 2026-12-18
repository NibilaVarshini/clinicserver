'use strict';

const employeeService = require('../services/employee.service');
const { sendSuccess } = require('../utils/response.util');

async function listEmployees(req, res) {
  const data = await employeeService.listEmployees(req.query);
  return sendSuccess(res, { message: 'Employees fetched successfully', data });
}

async function createEmployee(req, res) {
  const data = await employeeService.createEmployee(req.user.user_id, req.body);
  return sendSuccess(res, { statusCode: 201, message: 'Employee created successfully', data });
}

async function getEmployee(req, res) {
  const data = await employeeService.getEmployee(req.params.employeeId);
  return sendSuccess(res, { message: 'Employee fetched successfully', data });
}

async function updateEmployee(req, res) {
  const data = await employeeService.updateEmployee(req.user.user_id, req.params.employeeId, req.body);
  return sendSuccess(res, { message: 'Employee updated successfully', data });
}

module.exports = { listEmployees, createEmployee, getEmployee, updateEmployee };
