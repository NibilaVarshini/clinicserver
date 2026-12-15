'use strict';

/**
 * Creates the initial administrator. There is intentionally no HTTP endpoint
 * for this.
 *
 * Usage (interactive – prompts for anything missing, password is hidden):
 *   npm run create-admin
 *
 * Usage (non-interactive):
 *   npm run create-admin -- --name "Clinic Admin" --email admin@clinic.com --phone 9876543210
 *   (password from the ADMIN_PASSWORD env var or the hidden prompt)
 *
 * Env alternatives: ADMIN_FULL_NAME, ADMIN_EMAIL, ADMIN_PHONE, ADMIN_PASSWORD
 * Flags: --force  allow creating another admin when one already exists
 */

const readline = require('readline');
const db = require('../config/db');
const { ROLES } = require('../config/roles');
const { Joi, email, phone, fullName, password } = require('../validators/common.validator');
const { hashPassword } = require('../utils/password.util');
const userService = require('../services/user.service');

/* eslint-disable no-console */

function parseArgs(argv) {
  const args = { force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') args.force = true;
    else if (['--name', '--email', '--phone'].includes(arg)) {
      args[arg.slice(2)] = argv[i + 1];
      i += 1;
    }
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
    full_name: args.name || process.env.ADMIN_FULL_NAME,
    email: args.email || process.env.ADMIN_EMAIL,
    phone: args.phone || process.env.ADMIN_PHONE,
    password: process.env.ADMIN_PASSWORD,
  };

  if (!interactive && (!input.full_name || !input.email || !input.password)) {
    throw new Error('Missing values. Provide --name, --email and ADMIN_PASSWORD, or run in an interactive terminal.');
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
});

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const { rows: existingAdmins } = await db.query(
    `SELECT COUNT(*)::int AS count
       FROM user_roles ur JOIN roles r ON r.role_id = ur.role_id
      WHERE r.role_name = $1`,
    [ROLES.ADMIN]
  );
  if (existingAdmins[0].count > 0 && !args.force) {
    throw new Error(
      'An administrator already exists. Use the admin APIs, or re-run with --force to create another admin.'
    );
  }

  const raw = await collectInput(args);
  const { value, error } = schema.validate(raw, { abortEarly: false, stripUnknown: true });
  if (error) {
    throw new Error(`Invalid input:\n${error.details.map((d) => `  - ${d.message.replace(/"/g, '')}`).join('\n')}`);
  }

  const passwordHash = await hashPassword(value.password);

  const user = await db.withTransaction(async (client) => {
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
    await userService.assignRole(client, created.user_id, ROLES.ADMIN);
    return created;
  });

  console.log(`\n✔ Admin created: ${user.full_name} <${user.email}> (user_id ${user.user_id})`);
  console.log('  Log in with POST /api/v1/auth/login.');
}

main()
  .catch((err) => {
    console.error(`\n✖ ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => db.close());
