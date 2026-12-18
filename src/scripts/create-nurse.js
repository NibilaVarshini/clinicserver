'use strict';

/**
 * Creates a nurse account from the command line with a chosen password, the
 * same way create-admin.js creates the first administrator. The nurse keeps
 * this password (no forced change at first login). Admins normally use
 * POST /api/v1/admin/nurses, which generates a temporary password instead.
 *
 * Usage (interactive – prompts for anything missing, password is hidden):
 *   npm run create-nurse
 *
 * Usage (non-interactive):
 *   npm run create-nurse -- --name "Nurse One" --email nurse1@clinic.com --phone 9876543210
 *   (password from the NURSE_PASSWORD env var or the hidden prompt)
 *
 * Env alternatives: NURSE_FULL_NAME, NURSE_EMAIL, NURSE_PHONE, NURSE_PASSWORD
 * Optional: --shift "Morning (8 AM – 2 PM)"  (joined_on is today's clinic date)
 */

const readline = require('readline');
const db = require('../config/db');
const { ROLES } = require('../config/roles');
const { Joi, email, phone, fullName, password } = require('../validators/common.validator');
const { hashPassword } = require('../utils/password.util');
const { clinicNow } = require('../utils/date-time.util');
const userService = require('../services/user.service');

/* eslint-disable no-console */

const FLAGS = ['--name', '--email', '--phone', '--shift'];

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!FLAGS.includes(arg)) throw new Error(`Unknown argument "${arg}". Use ${FLAGS.join(', ')}.`);
    if (argv[i + 1] === undefined) throw new Error(`Missing value for ${arg}.`);
    args[arg.slice(2)] = argv[i + 1];
    i += 1;
  }
  return args;
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      // Echo nothing while the password is typed.
      rl._writeToOutput = (str) => {
        if (str.startsWith(question)) rl.output.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

async function collectInput(args) {
  const interactive = process.stdin.isTTY;
  const input = {
    full_name: args.name || process.env.NURSE_FULL_NAME,
    email: args.email || process.env.NURSE_EMAIL,
    phone: args.phone || process.env.NURSE_PHONE,
    shift: args.shift,
    password: process.env.NURSE_PASSWORD,
  };

  if (!interactive && (!input.full_name || !input.email || !input.password)) {
    throw new Error('Missing values. Provide --name, --email and NURSE_PASSWORD, or run in an interactive terminal.');
  }

  if (!input.full_name) input.full_name = await ask('Full name: ');
  if (!input.email) input.email = await ask('Email: ');
  if (input.phone === undefined && interactive) input.phone = await ask('Phone (optional): ');
  if (!input.password) {
    input.password = await ask('Password: ', { hidden: true });
    const confirm = await ask('Confirm password: ', { hidden: true });
    if (input.password !== confirm) throw new Error('Passwords do not match.');
  }
  if (!input.phone) input.phone = undefined;
  return input;
}

const schema = Joi.object({
  full_name: fullName.required(),
  email: email.required(),
  phone: phone.optional(),
  password: password.required(),
  shift: Joi.string().trim().max(100).allow(''),
});

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const raw = await collectInput(args);
  const { value, error } = schema.validate(raw, { abortEarly: false, stripUnknown: true });
  if (error) {
    throw new Error(`Invalid input:\n${error.details.map((d) => `  - ${d.message.replace(/"/g, '')}`).join('\n')}`);
  }

  const passwordHash = await hashPassword(value.password);

  const { user, nurseId } = await db.withTransaction(async (client) => {
    const { rows } = await client.query(
      'SELECT user_id FROM users WHERE LOWER(email) = LOWER($1) OR ($2::varchar IS NOT NULL AND phone = $2)',
      [value.email, value.phone || null]
    );
    if (rows.length) throw new Error('A user with this email or phone already exists.');

    const created = await userService.insertUser(client, {
      full_name: value.full_name,
      email: value.email,
      phone: value.phone || null,
      password_hash: passwordHash,
    });
    // Fails with 'Role "Nurse" is not configured. Run "npm run migrate".' before migration 009.
    await userService.assignRole(client, created.user_id, ROLES.NURSE);
    const profile = await client.query(
      `INSERT INTO nurse_profiles (user_id, shift, joined_on)
       VALUES ($1, $2, $3)
       RETURNING nurse_id`,
      [created.user_id, value.shift || null, clinicNow().date]
    );
    return { user: created, nurseId: profile.rows[0].nurse_id };
  });

  console.log(`\n✔ Nurse created: ${user.full_name} <${user.email}> (nurse_id ${nurseId}, user_id ${user.user_id})`);
  console.log('  Log in with POST /api/v1/auth/login.');
}

main()
  .catch((err) => {
    console.error(`\n✖ ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => db.close());
