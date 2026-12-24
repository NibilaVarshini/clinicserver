'use strict';

/**
 * Seeds fixed test staff accounts (2 doctors, 1 receptionist, 1 admin) with a
 * known password and no forced change at first login. Safe to run again: an
 * account whose email already exists is skipped.
 *
 * Usage:
 *   npm run seed-test-staff
 *
 * The accounts go into whatever database DATABASE_URL points to. Doctors need
 * weekly availability (set by an admin) before they appear in booking slots.
 */

const db = require('../config/db');
const { ROLES } = require('../config/roles');
const { hashPassword } = require('../utils/password.util');
const { clinicNow } = require('../utils/date-time.util');
const userService = require('../services/user.service');

/* eslint-disable no-console */

const PASSWORD = 'Test@1234';

const ACCOUNTS = [
  {
    role: ROLES.DOCTOR,
    full_name: 'Aaquil',
    email: 'aaquil@mailinator.com',
    doctor: { registration_number: 'TEST-REG-AAQUIL' },
  },
  {
    role: ROLES.DOCTOR,
    full_name: 'Suhana',
    email: 'suhana@mailinator.com',
    doctor: { registration_number: 'TEST-REG-SUHANA' },
  },
  { role: ROLES.RECEPTIONIST, full_name: 'Zanira', email: 'zanira@mailinator.com' },
  { role: ROLES.ADMIN, full_name: 'Admin1', email: 'admin1@mailinator.com' },
];

const DOCTOR_DEFAULTS = {
  specialization: 'Physiotherapy',
  qualification: 'BPT',
  experience_years: 5,
  consultation_fee: 500,
};

async function createAccount(account, passwordHash) {
  return db.withTransaction(async (client) => {
    const existing = await client.query('SELECT user_id FROM users WHERE LOWER(email) = LOWER($1)', [account.email]);
    if (existing.rows.length) return null;

    const user = await userService.insertUser(client, {
      full_name: account.full_name,
      email: account.email,
      phone: null,
      password_hash: passwordHash,
      must_change_password: false,
    });
    await userService.assignRole(client, user.user_id, account.role);

    if (account.role === ROLES.DOCTOR) {
      const d = { ...DOCTOR_DEFAULTS, ...account.doctor };
      await client.query(
        `INSERT INTO doctor_profiles
           (user_id, specialization, qualification, experience_years, registration_number, consultation_fee)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [user.user_id, d.specialization, d.qualification, d.experience_years, d.registration_number, d.consultation_fee]
      );
    } else if (account.role === ROLES.RECEPTIONIST) {
      await client.query('INSERT INTO receptionist_profiles (user_id, joined_on) VALUES ($1, $2)', [
        user.user_id,
        clinicNow().date,
      ]);
    }
    return user;
  });
}

async function main() {
  const passwordHash = await hashPassword(PASSWORD);
  for (const account of ACCOUNTS) {
    const user = await createAccount(account, passwordHash);
    if (user) {
      console.log(`✔ ${account.role.padEnd(12)} ${user.full_name} <${user.email}> (user_id ${user.user_id})`);
    } else {
      console.log(`- ${account.role.padEnd(12)} ${account.email} already exists, skipped`);
    }
  }
  console.log(`\nPassword for new accounts: ${PASSWORD}`);
}

main()
  .catch((err) => {
    console.error(`\n✖ ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => db.close());
