import http from 'node:http';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HttpError,
  addMonths,
  amountFor,
  catalog,
  deviceLimitFor,
  entitlementsFor,
  normaliseEmail,
  periodEnd,
  planById,
  seatsFor,
} from './catalog.mjs';
import {
  generateLicenseKey,
  isLicenseKeyShaped,
  keyHint,
  loadSigningKey,
  normaliseLicenseKey,
} from './keys.mjs';
import { issueToken } from './tokens.mjs';
import { LicenseStore, newId } from './store.mjs';

const policy = catalog.policy;
const VERSION = '0.1.0';

const DEFAULTS = {
  host: '0.0.0.0',
  port: 8787,
  maxBodyBytes: 64 * 1024,
  rateLimit: 180,
  rateWindowMs: 60_000,
};

export function loadConfig(overrides = {}) {
  const env = overrides.env ?? process.env;
  const config = {
    ...DEFAULTS,
    host: env.A0_HOST ?? DEFAULTS.host,
    port: Number(env.A0_PORT ?? env.PORT ?? DEFAULTS.port),
    dbFile: env.A0_LICENSE_DB ?? new URL('../.data/licenses.json', import.meta.url),
    outboxFile: env.A0_OUTBOX ?? new URL('../.data/outbox.jsonl', import.meta.url),
    adminToken: env.A0_ADMIN_TOKEN ?? '',
    webhookSecret: env.A0_WEBHOOK_SECRET ?? '',
    checkoutUrl: env.A0_CHECKOUT_URL ?? '',
    allowedOrigins: (env.A0_ALLOWED_ORIGINS ?? '*')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    now: () => Date.now(),
    signingKey: overrides.signingKey ?? loadSigningKey(env),
    ...overrides,
  };
  config.issuer = 'alpha0-license';
  config.audience = 'alpha0-app';
  return config;
}

export function createApp(overrides = {}) {
  const config = loadConfig(overrides);
  const store = overrides.store ?? new LicenseStore(config.dbFile);
  const limiter = createRateLimiter(config.rateLimit, config.rateWindowMs);
  const server = http.createServer((request, response) => {
    void handle(request, response, config, store, limiter).catch((error) => {
      const status = error instanceof HttpError ? error.status : 500;
      if (status >= 500) console.error('[license]', error);
      if (response.headersSent) {
        response.destroy();
        return;
      }
      sendJson(response, status, {
        error: {
          code: error instanceof HttpError ? error.code : 'server_error',
          message:
            error instanceof HttpError ? error.message : 'The license service hit an unexpected error.',
          ...(error instanceof HttpError && error.details ? { details: error.details } : {}),
        },
      });
    });
  });
  server.on('close', () => limiter.clear());
  return { server, config, store };
}

async function handle(request, response, config, store, limiter) {
  const started = Date.now();
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
  const origin = request.headers.origin;
  applyCors(response, origin, config);
  if (request.method === 'OPTIONS') {
    response.writeHead(204).end();
    return;
  }

  const ip = clientIp(request);
  if (!limiter(ip)) throw new HttpError(429, 'rate_limited', 'Too many requests. Try again in a minute.');

  const raw = await readRaw(request, config.maxBodyBytes);
  const body = raw ? parseJson(raw) : {};
  const match = (pattern) => pattern.exec(url.pathname);
  const context = { request, response, config, store, url, body, raw, ip };

  try {
    if (request.method === 'GET' && (url.pathname === '/health' || url.pathname === '/v1/health')) {
      sendJson(response, 200, {
        ok: true,
        service: 'alpha0-license',
        version: VERSION,
        catalogue: catalog.catalogVersion,
        currency: catalog.currency,
        plans: catalog.plans.map((plan) => plan.id),
        studentFreeMonths: policy.studentFreeMonths,
        keyId: config.signingKey.kid,
        now: new Date(config.now()).toISOString(),
      });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/') {
      sendJson(response, 200, {
        service: 'alpha0-license',
        version: VERSION,
        endpoints: [
          'POST /v1/activate',
          'POST /v1/validate',
          'POST /v1/deactivate',
          'GET  /v1/license',
          'POST /v1/orders',
          'POST /v1/webhooks/payments',
          'GET  /v1/admin/licenses',
          'POST /v1/admin/licenses',
        ],
      });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/v1/public-key') {
      sendJson(response, 200, { keys: [config.signingKey.publicJwk] });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/v1/activate') {
      requireObject(body);
      const device = deviceFromBody(body.device);
      const { license } = resolveLicense(store, body.key, body.email);
      assertUsable(license, config);
      const limit = limitFor(license);
      let record = license.devices.find((item) => item.id === device.id);
      if (!record) {
        if (license.devices.length >= limit) {
          throw new HttpError(
            409,
            'device_limit',
            `This license is already active on ${limit} device${limit === 1 ? '' : 's'}. Deactivate a device first.`,
            { limit, devices: license.devices.map(publicDevice) }
          );
        }
        record = {
          id: device.id,
          name: device.name,
          platform: device.platform,
          os: device.os,
          activatedAt: new Date(config.now()).toISOString(),
          lastSeenAt: new Date(config.now()).toISOString(),
        };
        license.devices.push(record);
      } else {
        record.name = device.name || record.name;
        record.platform = device.platform || record.platform;
        record.os = device.os || record.os;
        record.lastSeenAt = new Date(config.now()).toISOString();
      }
      license.updatedAt = new Date(config.now()).toISOString();
      store.putLicense(license);
      const token = issueToken(claimsFor(license, record, config), config.signingKey);
      sendJson(response, 200, {
        token,
        claims: decodeClaims(token),
        license: publicLicense(license, device.id),
        devices: license.devices.map(publicDevice),
      });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/v1/validate') {
      requireObject(body);
      const { license } = resolveLicense(store, body.key, body.email);
      assertUsable(license, config);
      const deviceId = String(body.deviceId ?? '');
      const record = license.devices.find((item) => item.id === deviceId);
      if (!record) {
        throw new HttpError(409, 'device_not_activated', 'This device is not activated for the license.');
      }
      record.lastSeenAt = new Date(config.now()).toISOString();
      license.updatedAt = record.lastSeenAt;
      store.putLicense(license);
      const token = issueToken(claimsFor(license, record, config), config.signingKey);
      sendJson(response, 200, {
        token,
        claims: decodeClaims(token),
        license: publicLicense(license, deviceId),
        devices: license.devices.map(publicDevice),
      });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/v1/deactivate') {
      requireObject(body);
      const { license } = resolveLicense(store, body.key, body.email);
      const deviceId = String(body.deviceId ?? body.device?.id ?? '');
      const before = license.devices.length;
      license.devices = license.devices.filter((item) => item.id !== deviceId);
      if (license.devices.length !== before) {
        license.updatedAt = new Date(config.now()).toISOString();
        store.putLicense(license);
      }
      sendJson(response, 200, { ok: true, devices: license.devices.map(publicDevice) });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/v1/license') {
      const { license } = resolveLicense(store, url.searchParams.get('key'), url.searchParams.get('email'));
      sendJson(response, 200, {
        license: publicLicense(license, url.searchParams.get('deviceId')),
        devices: license.devices.map(publicDevice),
      });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/v1/orders') {
      requireObject(body);
      const email = normaliseEmail(body.email);
      const plan = planById(body.planId);
      const billing = String(body.billing ?? 'annual');
      if (!plan.billing.includes(billing)) {
        throw new HttpError(400, 'unsupported_billing', `${plan.name} is not sold with that billing period.`);
      }
      const seats = seatsFor(plan.id, body.seats ?? (plan.id === 'team' ? policy.minTeamSeats : 1));
      const order = {
        id: newId('ord'),
        email,
        planId: plan.id,
        billing,
        seats,
        amount: amountFor(plan.id, billing, seats),
        currency: catalog.currency,
        status: 'pending',
        createdAt: new Date(config.now()).toISOString(),
        providerRef: null,
        licenseId: null,
      };
      store.putOrder(order);
      sendJson(response, 201, { order, checkoutUrl: checkoutUrlFor(config, order) });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/v1/webhooks/payments') {
      verifyWebhookSignature(raw, request.headers['x-alpha0-signature'], config);
      requireObject(body);
      const eventId = String(body.id ?? '');
      if (!eventId) throw new HttpError(400, 'missing_event_id', 'Webhook events need an id.');
      const previous = store.event(eventId);
      if (previous) {
        sendJson(response, 200, { ok: true, duplicate: true, ...previous });
        return;
      }
      const result = applyPaymentEvent(body, config, store);
      // Never keep the plaintext key in the idempotency log; it is returned once
      // to the caller and written to the outbox (which stands in for email).
      const { key: _key, ...persisted } = result;
      store.putEvent(eventId, persisted);
      sendJson(response, 200, { ok: true, ...result });
      return;
    }

    const adminLicenseMatch = match(/^\/v1\/admin\/licenses\/([A-Za-z0-9_-]+)\/(revoke|reinstate|renew)$/);
    if (request.method === 'POST' && adminLicenseMatch) {
      requireAdmin(request, config);
      const license = store.license(adminLicenseMatch[1]);
      if (!license) throw new HttpError(404, 'license_not_found', 'No license with that id.');
      const action = adminLicenseMatch[2];
      if (action === 'revoke') license.status = 'revoked';
      if (action === 'reinstate') license.status = 'active';
      if (action === 'renew') {
        if (license.program === 'student' && body.until) {
          throw new HttpError(400, 'invalid_date', 'Student terms are extended in 12-month blocks.');
        }
        extendSubscription(store, license, body.until, config);
      }
      license.updatedAt = new Date(config.now()).toISOString();
      store.putLicense(license);
      sendJson(response, 200, { license: publicLicense(license) });
      return;
    }

    if (request.method === 'GET' && url.pathname === '/v1/admin/licenses') {
      requireAdmin(request, config);
      const email = url.searchParams.get('email');
      const list = email
        ? store.licensesForEmail(normaliseEmail(email))
        : Object.values(store.data.licenses);
      sendJson(response, 200, {
        licenses: list.map((license) => ({
          ...publicLicense(license),
          keyHint: license.keyHint,
          institution: license.institution ?? null,
        })),
      });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/v1/admin/licenses') {
      requireAdmin(request, config);
      requireObject(body);
      const email = normaliseEmail(body.email);
      const program = body.program == null ? null : String(body.program);
      if (program && program !== 'student') {
        throw new HttpError(400, 'unknown_program', 'The only supported program is "student".');
      }
      if (program === 'student') {
        const { license, key } = issueLicense(store, config, {
          email,
          program: 'student',
          planId: body.planId ?? 'studio',
          termMonths: body.termMonths,
          institution: body.institution,
          orderRef: body.orderRef ?? null,
        });
        sendJson(response, 201, { key, license: publicLicense(license) });
        return;
      }
      const plan = planById(body.planId);
      const mode = String(body.mode ?? 'perpetual');
      if (!plan.billing.includes(mode)) {
        throw new HttpError(400, 'unsupported_billing', `${plan.name} cannot be issued as ${mode}.`);
      }
      const seats = seatsFor(plan.id, body.seats ?? (plan.id === 'team' ? policy.minTeamSeats : 1));
      const { license, key } = issueLicense(store, config, {
        email,
        planId: plan.id,
        mode,
        seats,
        orderRef: body.orderRef ?? null,
        expiresAt: body.expiresAt ?? null,
      });
      sendJson(response, 201, { key, license: publicLicense(license) });
      return;
    }

    throw new HttpError(404, 'not_found', 'No such endpoint.');
  } finally {
    if (config.logRequests) {
      console.log(
        JSON.stringify({
          at: new Date().toISOString(),
          method: request.method,
          path: url.pathname,
          status: response.statusCode,
          ms: Date.now() - started,
        })
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* Licenses                                                            */
/* ------------------------------------------------------------------ */

function resolveLicense(store, keyInput, emailInput) {
  const key = normaliseLicenseKey(keyInput);
  if (!key) throw new HttpError(400, 'missing_key', 'Enter your license key.');
  if (!isLicenseKeyShaped(key)) {
    throw new HttpError(400, 'invalid_key', 'That license key is not valid. Check for typos or paste it again.');
  }
  const email = normaliseEmail(emailInput);
  const license = store.licenseByKeyHash(hashKey(key));
  if (!license) throw new HttpError(404, 'license_not_found', 'No license matches that key.');
  if (license.email !== email) {
    throw new HttpError(403, 'email_mismatch', 'That key belongs to a different email address.');
  }
  return { license, key, email };
}

function assertUsable(license, config) {
  if (license.status === 'revoked' || license.status === 'refunded') {
    throw new HttpError(403, 'license_inactive', 'This license is no longer active. Contact support if that is unexpected.');
  }
  if (license.mode !== 'perpetual' && license.expiresAt) {
    const graceEnd = Date.parse(license.expiresAt) + policy.graceDays * 86_400_000;
    if (config.now() > graceEnd) {
      throw new HttpError(
        402,
        'subscription_expired',
        `This subscription ended on ${new Date(license.expiresAt).toISOString().slice(0, 10)}. Renew it to keep exporting.`
      );
    }
  }
}

function limitFor(license) {
  return license.deviceLimit ?? deviceLimitFor(license.planId, license.seats);
}

function entitlementsForLicense(license) {
  const owned = entitlementsFor(license.planId, license.mode);
  if (license.program !== 'student') return owned;
  const excluded = new Set(policy.studentExcludedEntitlements ?? []);
  return owned.filter((id) => !excluded.has(id));
}

function claimsFor(license, device, config) {
  const now = Math.floor(config.now() / 1000);
  const lifetimeDays = license.mode === 'perpetual' ? policy.perpetualTokenDays : policy.tokenLifetimeDays;
  let exp = now + lifetimeDays * 86_400;
  let renewsAt = null;
  if (license.expiresAt) {
    const end = Math.floor(Date.parse(license.expiresAt) / 1000);
    renewsAt = end;
    exp = Math.min(exp, end + policy.graceDays * 86_400);
  }
  exp = Math.max(exp, now + 3600);
  return {
    v: 1,
    iss: config.issuer,
    aud: config.audience,
    sub: license.id,
    email: license.email,
    plan: license.planId,
    mode: license.mode,
    seats: license.seats,
    deviceLimit: limitFor(license),
    deviceId: device.id,
    deviceName: device.name,
    entitlements: entitlementsForLicense(license),
    program: license.program ?? null,
    profileLimit:
      license.program === 'student' ? policy.studentProfileLimit : undefined,
    updatesUntil: license.updatesUntil ? Math.floor(Date.parse(license.updatesUntil) / 1000) : null,
    renewsAt,
    keyHint: license.keyHint,
    iat: now,
    exp,
  };
}

function decodeClaims(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export function issueLicense(
  store,
  config,
  { email, planId, mode, seats, orderRef = null, expiresAt = null, program = null, termMonths = null, institution = null }
) {
  const nowIso = new Date(config.now()).toISOString();
  const student = program === 'student';
  let plan;
  let term = null;
  let studentMonths = 0;

  if (student) {
    if (planId && planId !== 'studio') {
      throw new HttpError(400, 'unknown_plan', 'Student terms are Studio only.');
    }
    plan = planById('studio');
    const maximum = policy.studentFreeMonths;
    term = Number(termMonths ?? policy.studentTermMonths);
    if (!Number.isInteger(term) || term < 1 || term > policy.studentTermMonths) {
      throw new HttpError(400, 'invalid_term', `Student terms are 1–${policy.studentTermMonths} months.`);
    }
    studentMonths = store
      .licensesForEmail(email)
      .filter((entry) => entry.program === 'student')
      .reduce((total, entry) => total + (entry.studentMonths ?? 0), 0);
    if (studentMonths + term > maximum) {
      throw new HttpError(
        409,
        'student_limit_reached',
        `This email has used the ${maximum}-month student allowance. Apply the education discount instead.`
      );
    }
    mode = 'annual';
    seats = 1;
    expiresAt = addMonths(nowIso, term).toISOString();
  } else {
    plan = planById(planId);
  }

  const key = generateLicenseKey(plan.id);
  const license = {
    id: newId('lic'),
    keyHash: hashKey(key),
    keyHint: keyHint(key),
    email,
    planId: plan.id,
    mode,
    seats,
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
    updatesUntil:
      !student && mode === 'perpetual'
        ? addMonths(nowIso, policy.includedUpdatesMonths).toISOString()
        : null,
    expiresAt:
      mode === 'perpetual' ? null : (expiresAt ?? periodEnd(nowIso, mode)?.toISOString() ?? null),
    renewing: !student && mode !== 'perpetual',
    orderRef,
    program: student ? 'student' : null,
    institution: student ? String(institution ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) || null : null,
    studentMonths: student ? term : 0,
    deviceLimit: student ? policy.studentDevices : null,
    devices: [],
  };
  store.putLicense(license);
  store.customer(email);
  return { license, key };
}

export function extendSubscription(store, license, until, config) {
  if (license.program === 'student' && until) {
    throw new HttpError(400, 'invalid_date', 'Student terms are extended in 12-month blocks.');
  }
  const base = Date.parse(license.expiresAt ?? new Date(config.now()).toISOString());
  const from = Math.max(base, config.now());
  let end;
  if (license.program === 'student' && !until) {
    // Cap the allowance across every student key on this email, not just this one.
    const otherMonths = store
      .licensesForEmail(license.email)
      .filter((entry) => entry.program === 'student' && entry.id !== license.id)
      .reduce((total, entry) => total + (entry.studentMonths ?? 0), 0);
    const remaining = policy.studentFreeMonths - otherMonths - (license.studentMonths ?? 0);
    if (remaining <= 0) {
      throw new HttpError(
        409,
        'student_limit_reached',
        `This email has used the ${policy.studentFreeMonths}-month student allowance.`
      );
    }
    const term = Math.min(policy.studentTermMonths, remaining);
    end = addMonths(new Date(from).toISOString(), term);
    license.studentMonths = (license.studentMonths ?? 0) + term;
    license.renewing = false;
  } else {
    end = until ? new Date(until) : periodEnd(new Date(from).toISOString(), license.mode);
    if (end && license.program !== 'student') license.renewing = true;
  }
  if (!end || Number.isNaN(end.getTime())) {
    throw new HttpError(400, 'invalid_date', 'Provide a valid ISO date for the renewal.');
  }
  license.expiresAt = end.toISOString();
  license.status = 'active';
}

function publicLicense(license, currentDeviceId = null) {
  return {
    id: license.id,
    planId: license.planId,
    planName: planById(license.planId).name,
    mode: license.mode,
    seats: license.seats,
    status: license.status,
    email: license.email,
    keyHint: license.keyHint,
    updatesUntil: license.updatesUntil,
    expiresAt: license.expiresAt,
    renewing: license.renewing,
    createdAt: license.createdAt,
    deviceLimit: limitFor(license),
    entitlements: entitlementsForLicense(license),
    program: license.program ?? null,
    studentMonths: license.program === 'student' ? (license.studentMonths ?? 0) : undefined,
    currentDeviceId,
    devices: license.devices.map(publicDevice),
  };
}

function publicDevice(device) {
  return {
    id: device.id,
    name: device.name,
    platform: device.platform,
    os: device.os,
    activatedAt: device.activatedAt,
    lastSeenAt: device.lastSeenAt,
  };
}

/* ------------------------------------------------------------------ */
/* Payments                                                            */
/* ------------------------------------------------------------------ */

function applyPaymentEvent(event, config, store) {
  const data = event.data && typeof event.data === 'object' ? event.data : {};
  switch (String(event.type)) {
    case 'order.paid': {
      const email = normaliseEmail(data.email);
      const plan = planById(data.planId);
      const mode = String(data.mode ?? 'perpetual');
      if (!plan.billing.includes(mode)) {
        throw new HttpError(400, 'unsupported_billing', `${plan.name} cannot be sold as ${mode}.`);
      }
      const seats = seatsFor(plan.id, data.seats ?? (plan.id === 'team' ? policy.minTeamSeats : 1));
      const order = data.orderId ? store.data.orders[data.orderId] : null;
      if (order?.licenseId) {
        return { licenseId: order.licenseId, resent: false };
      }
      const { license, key } = issueLicense(store, config, {
        email,
        planId: plan.id,
        mode,
        seats,
        orderRef: data.orderId ?? null,
      });
      if (order) {
        order.status = 'paid';
        order.licenseId = license.id;
        order.providerRef = data.providerRef ?? null;
        order.paidAt = new Date(config.now()).toISOString();
        store.putOrder(order);
      }
      writeOutbox(config, { to: email, template: 'license-issued', planId: plan.id, mode, seats, licenseKey: key });
      return { licenseId: license.id, key, email };
    }
    case 'subscription.renewed': {
      const license = licenseFromEvent(data, store);
      extendSubscription(store, license, data.until, config);
      license.updatedAt = new Date(config.now()).toISOString();
      store.putLicense(license);
      return { licenseId: license.id, expiresAt: license.expiresAt };
    }
    case 'subscription.cancelled': {
      const license = licenseFromEvent(data, store);
      license.renewing = false;
      license.updatedAt = new Date(config.now()).toISOString();
      store.putLicense(license);
      return { licenseId: license.id, renewing: false, expiresAt: license.expiresAt };
    }
    case 'license.refunded': {
      const license = licenseFromEvent(data, store);
      license.status = 'refunded';
      license.updatedAt = new Date(config.now()).toISOString();
      store.putLicense(license);
      return { licenseId: license.id, status: 'refunded' };
    }
    default:
      throw new HttpError(400, 'unknown_event', `Unsupported payment event "${event.type}".`);
  }
}

function licenseFromEvent(data, store) {
  if (data.licenseId) {
    const license = store.license(String(data.licenseId));
    if (!license) throw new HttpError(404, 'license_not_found', 'Unknown license in webhook payload.');
    return license;
  }
  if (data.key) {
    const license = store.licenseByKeyHash(hashKey(normaliseLicenseKey(data.key)));
    if (!license) throw new HttpError(404, 'license_not_found', 'Unknown license key in webhook payload.');
    return license;
  }
  throw new HttpError(400, 'missing_license', 'The webhook needs a licenseId or key.');
}

export function signWebhookPayload(secret, rawBody, timestamp = Math.floor(Date.now() / 1000)) {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

function verifyWebhookSignature(raw, header, config) {
  if (!config.webhookSecret) {
    throw new HttpError(503, 'webhook_disabled', 'Set A0_WEBHOOK_SECRET to accept payment webhooks.');
  }
  if (!header || typeof header !== 'string') {
    throw new HttpError(401, 'invalid_signature', 'Missing webhook signature.');
  }
  const parts = Object.fromEntries(
    header.split(',').map((part) => {
      const [key, value] = part.split('=');
      return [key?.trim(), value?.trim()];
    })
  );
  const timestamp = Number(parts.t);
  if (!Number.isFinite(timestamp) || Math.abs(config.now() / 1000 - timestamp) > 300) {
    throw new HttpError(401, 'invalid_signature', 'Webhook timestamp is outside the allowed window.');
  }
  const expected = createHmac('sha256', config.webhookSecret)
    .update(`${parts.t}.${raw}`)
    .digest('hex');
  const given = parts.v1 ?? '';
  if (given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
    throw new HttpError(401, 'invalid_signature', 'Webhook signature does not match.');
  }
}

function checkoutUrlFor(config, order) {
  if (!config.checkoutUrl) return null;
  if (config.checkoutUrl.includes('{orderId}')) {
    return config.checkoutUrl
      .replaceAll('{orderId}', encodeURIComponent(order.id))
      .replaceAll('{amount}', String(order.amount))
      .replaceAll('{currency}', encodeURIComponent(order.currency));
  }
  const separator = config.checkoutUrl.includes('?') ? '&' : '?';
  return `${config.checkoutUrl}${separator}order=${encodeURIComponent(order.id)}`;
}

function writeOutbox(config, message) {
  try {
    const path = config.outboxFile instanceof URL ? fileURLToPath(config.outboxFile) : config.outboxFile;
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify({ at: new Date(config.now()).toISOString(), ...message })}\n`);
  } catch (error) {
    console.error('[license] could not write outbox', error);
  }
}

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                        */
/* ------------------------------------------------------------------ */

async function readRaw(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'payload_too_large', 'Request body is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'invalid_json', 'Request body must be valid JSON.');
  }
}

function requireObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'invalid_body', 'Expected a JSON object.');
  }
}

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  response.end(payload);
}

function applyCors(response, origin, config) {
  const wildcard = config.allowedOrigins.includes('*');
  if (origin && (wildcard || config.allowedOrigins.includes(origin))) {
    response.setHeader('access-control-allow-origin', wildcard ? '*' : origin);
    if (!wildcard) response.setHeader('vary', 'origin');
  }
  response.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  response.setHeader('access-control-allow-headers', 'content-type, x-admin-token, x-alpha0-signature');
  response.setHeader('access-control-max-age', '600');
}

function requireAdmin(request, config) {
  if (!config.adminToken) {
    throw new HttpError(503, 'admin_disabled', 'Set A0_ADMIN_TOKEN to use the admin API.');
  }
  const provided = request.headers['x-admin-token'];
  if (typeof provided !== 'string' || !safeEqual(provided, config.adminToken)) {
    throw new HttpError(401, 'unauthorized', 'Admin token is missing or wrong.');
  }
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

function deviceFromBody(value) {
  if (!value || typeof value !== 'object') {
    throw new HttpError(400, 'invalid_device', 'The app must send a device descriptor.');
  }
  const id = String(value.id ?? '').toLowerCase();
  if (!/^[a-f0-9]{16,64}$/.test(id)) {
    throw new HttpError(400, 'invalid_device', 'Device ids are 16–64 hexadecimal characters.');
  }
  return {
    id,
    name: text(value.name, 64) || 'Unnamed device',
    platform: text(value.platform, 32) || 'unknown',
    os: text(value.os, 64) || '',
  };
}

function text(value, limit) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, limit);
}

function hashKey(key) {
  return createHash('sha256').update(normaliseLicenseKey(key)).digest('hex');
}

function clientIp(request) {
  const forwarded = request.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded) return forwarded.split(',')[0].trim();
  return request.socket.remoteAddress ?? 'unknown';
}

function createRateLimiter(limit, windowMs) {
  const buckets = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) if (bucket.reset <= now) buckets.delete(key);
  }, windowMs).unref();
  const check = (key) => {
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.reset <= now) {
      buckets.set(key, { count: 1, reset: now + windowMs });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= limit;
  };
  check.clear = () => {
    clearInterval(timer);
    buckets.clear();
  };
  return check;
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const { server, config } = createApp({ logRequests: process.env.A0_LOG_REQUESTS === '1' });
  server.listen(config.port, config.host, () => {
    console.log(`Alpha0 license service listening on http://${config.host}:${config.port}`);
    console.log(`Signing key: ${config.signingKey.kid}`);
    if (!config.adminToken) console.log('Admin API disabled (set A0_ADMIN_TOKEN).');
    if (!config.webhookSecret) console.log('Payment webhooks disabled (set A0_WEBHOOK_SECRET).');
    if (config.signingKey.kid === 'dev-1') {
      console.warn('Using the development signing key. Do not use it for real sales.');
    }
  });
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
