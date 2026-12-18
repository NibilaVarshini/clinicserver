'use strict';

/**
 * Creates a receptionist account from the command line, exactly as
 * POST /api/v1/receptionists does: the server generates a temporary password
 * (printed once, and e-mailed when SMTP is configured) that must be changed
 * at first login.
 *
 * Usage:
 *   npm run create-receptionist -- --name "Clinic Receptionist" --email reception@clinic.com --phone 9000000001
 *
 * Optional: --shift "Morning (8 AM – 2 PM)"   --joined-on 2026-12-17 (default: today's clinic date)
 */

const db = require('../config/db');
const { createReceptionist: schema } = require('../validators/admin.validator');
const receptionistService = require('../services/receptionist.service');
const { TEMP_PASSWORD_NOTE } = require('../controllers/receptionist.controller');

/* eslint-disable no-console */

const FLAGS = { '--name': 'full_name', '--email': 'email', '--phone': 'phone', '--shift': 'shift', '--joined-on': 'joined_on' };

function parseArgs(argv) {
  const input = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = FLAGS[argv[i]];
    if (!key) throw new Error(`Unknown argument "${argv[i]}". Use ${Object.keys(FLAGS).join(', ')}.`);
    if (argv[i + 1] === undefined) throw new Error(`Missing value for ${argv[i]}.`);
    input[key] = argv[i + 1];
    i += 1;
  }
  return input;
}

async function main() {
  const raw = parseArgs(process.argv.slice(2));
  const { value, error } = schema.validate(raw, { abortEarly: false, stripUnknown: true });
  if (error) {
    throw new Error(`Invalid input:\n${error.details.map((d) => `  - ${d.message.replace(/"/g, '')}`).join('\n')}`);
  }

  let created;
  try {
    created = await receptionistService.createReceptionist(value);
  } catch (err) {
    // AppError from the service (e.g. 409 email/phone already registered).
    const details = (err.errors || []).map((e) => `\n  - ${e.message}`).join('');
    throw new Error(`${err.message}${details}`);
  }

  const { receptionist, temporaryPassword } = created;
  console.log(
    `\n✔ Receptionist created: ${receptionist.full_name} <${receptionist.email}> ` +
      `(receptionist_id ${receptionist.receptionist_id}, user_id ${receptionist.user_id})`
  );
  console.log(`  Temporary password: ${temporaryPassword}`);
  console.log(`  ${TEMP_PASSWORD_NOTE}`);
  console.log('  Log in with POST /api/v1/auth/login.');
}

main()
  .catch((err) => {
    console.error(`\n✖ ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => db.close());
