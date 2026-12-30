#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extendSubscription, issueLicense, loadConfig } from './server.mjs';
import { LicenseStore } from './store.mjs';
import { amountFor, catalog, normaliseEmail, planById, seatsFor } from './catalog.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    email: { type: 'string', short: 'e' },
    plan: { type: 'string', short: 'p' },
    mode: { type: 'string', short: 'm' },
    seats: { type: 'string', short: 's' },
    program: { type: 'string' },
    months: { type: 'string' },
    institution: { type: 'string' },
    id: { type: 'string' },
    until: { type: 'string' },
    db: { type: 'string' },
  },
});

const command = positionals[0] ?? 'help';

if (command === 'keygen') {
  keygen();
} else {
  const config = loadConfig(values.db ? { dbFile: values.db } : {});
  const store = new LicenseStore(config.dbFile);
  try {
    if (command === 'issue') issue(store, config);
    else if (command === 'list') list(store);
    else if (command === 'revoke' || command === 'reinstate') setStatus(store, command);
    else if (command === 'renew') renew(store, config);
    else help(config);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

function issue(store, config) {
  const email = normaliseEmail(values.email);
  if (values.program) {
    if (values.program !== 'student') fail('The only supported program is "student".');
    const { license, key } = issueLicense(store, config, {
      email,
      program: 'student',
      termMonths: values.months ? Number(values.months) : undefined,
      institution: values.institution,
    });
    console.log(`Issued verified student Studio license for ${email}`);
    console.log(`  key:    ${key}`);
    console.log(`  id:     ${license.id}`);
    console.log(`  term:   ${license.studentMonths} months (ends ${license.expiresAt.slice(0, 10)})`);
    console.log(`  devices: ${license.deviceLimit}`);
    return;
  }
  const plan = planById(values.plan ?? 'personal');
  const mode = values.mode ?? 'perpetual';
  if (!plan.billing.includes(mode)) {
    fail(`${plan.name} is not sold as ${mode}. Choose one of: ${plan.billing.join(', ')}`);
  }
  const seats = seatsFor(plan.id, values.seats ? Number(values.seats) : plan.seats);
  const { license, key } = issueLicense(store, config, {
    email,
    planId: plan.id,
    mode,
    seats,
  });
  console.log(`Issued ${plan.name} ${mode} license for ${email}`);
  console.log(`  key:    ${key}`);
  console.log(`  id:     ${license.id}`);
  console.log(`  amount: ${catalog.currency} ${amountFor(plan.id, mode, seats).toFixed(2)}`);
}

function list(store) {
  const entries = values.email
    ? store.licensesForEmail(normaliseEmail(values.email))
    : Object.values(store.data.licenses);
  if (!entries.length) console.log('No licenses.');
  for (const license of entries) {
    console.log(
      `${license.id}  ${license.email}  ${planById(license.planId).name}/${license.mode}  ${license.status}  devices=${license.devices.length}  ends=${license.expiresAt?.slice(0, 10) ?? 'never'}${
        license.program === 'student'
          ? `  student=${license.studentMonths ?? 0}/${catalog.policy.studentFreeMonths}mo`
          : ''
      }`
    );
  }
}

function setStatus(store, action) {
  const license = requireLicense(store);
  license.status = action === 'revoke' ? 'revoked' : 'active';
  license.updatedAt = new Date().toISOString();
  store.putLicense(license);
  console.log(`${license.id} is now ${license.status}`);
}

function renew(store, config) {
  const license = requireLicense(store);
  if (license.program === 'student' && values.until) {
    fail('Student terms are extended in 12-month blocks; omit --until.');
  }
  const until = values.until ? new Date(values.until) : null;
  if (until && Number.isNaN(until.getTime())) fail('That renewal date is not valid.');
  extendSubscription(store, license, until ? until.toISOString() : null, config);
  license.updatedAt = new Date(config.now()).toISOString();
  store.putLicense(license);
  console.log(`${license.id} now ends ${license.expiresAt}`);
  if (license.program === 'student') {
    console.log(`  student allowance used: ${license.studentMonths} of ${catalog.policy.studentFreeMonths} months`);
  }
}

function keygen() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const target = fileURLToPath(new URL('../keys/production-private.jwk.json', import.meta.url));
  writeFileSync(target, `${JSON.stringify(privateKey.export({ format: 'jwk' }), null, 2)}\n`);
  console.log(`Wrote ${target} (git-ignored).`);
  console.log('Start the service with:');
  console.log(`  A0_LICENSE_KEY_FILE=${target} npm start`);
  console.log('Public JWK to embed in the app and publish at /v1/public-key:');
  console.log(JSON.stringify(publicKey.export({ format: 'jwk' }), null, 2));
}

function help(config) {
  console.log(`Alpha0 license CLI

  node src/cli.mjs issue --email you@example.com --plan personal|studio|team --mode perpetual|annual|monthly [--seats 3]
  node src/cli.mjs issue --email student@example.edu --program student [--months 12] [--institution "Example University"]
  node src/cli.mjs list [--email you@example.com]
  node src/cli.mjs revoke --id lic_xxx
  node src/cli.mjs reinstate --id lic_xxx
  node src/cli.mjs renew --id lic_xxx [--until 2027-12-31]
  node src/cli.mjs keygen

Student licenses renew in 12-month blocks (no --until) and are capped at
${catalog.policy.studentFreeMonths} free months per email.

Database: ${config.dbFile instanceof URL ? fileURLToPath(config.dbFile) : config.dbFile}`);
}

function requireLicense(store) {
  const license = store.license(values.id ?? '');
  if (!license) fail(`No license with id ${values.id}`);
  return license;
}

function hash(key) {
  return createHash('sha256').update(normaliseLicenseKey(key)).digest('hex');
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
