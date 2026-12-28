import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signWebhookPayload } from '../src/server.mjs';
import { verifyTokenWithJwk } from '../src/tokens.mjs';
import { isLicenseKeyShaped, normaliseLicenseKey } from '../src/keys.mjs';
import {
  ADMIN,
  DEVICE_A,
  DEVICE_B,
  DEVICE_C,
  WEBHOOK_SECRET,
  device,
  issueLicense,
  startServer,
} from './helpers.mjs';

const email = 'ada@example.com';

test('health reports the catalogue and signing key', async () => {
  const server = await startServer();
  try {
    const response = await server.call('GET', '/v1/health');
    assert.equal(response.status, 200);
    assert.equal(response.json.ok, true);
    assert.deepEqual(response.json.plans, ['personal', 'studio', 'team']);
    assert.equal(response.json.currency, 'USD');
    assert.equal(response.json.keyId, server.signingKey.kid);
  } finally {
    await server.close();
  }
});

test('the public key endpoint publishes the verification key', async () => {
  const server = await startServer();
  try {
    const response = await server.call('GET', '/v1/public-key');
    assert.equal(response.status, 200);
    assert.equal(response.json.keys[0].x, server.signingKey.publicJwk.x);
    assert.equal(response.json.keys[0].y, server.signingKey.publicJwk.y);
  } finally {
    await server.close();
  }
});

test('admin API is disabled until a token is configured', async () => {
  const server = await startServer({ adminToken: '' });
  try {
    const response = await issueLicense((...args) => server.call(...args));
    assert.equal(response.status, 503);
    assert.equal(response.error.code, 'admin_disabled');
  } finally {
    await server.close();
  }
});

test('admin API rejects the wrong token', async () => {
  const server = await startServer();
  try {
    const response = await server.call(
      'POST',
      '/v1/admin/licenses',
      { email, planId: 'personal', mode: 'perpetual' },
      { 'x-admin-token': 'nope' }
    );
    assert.equal(response.status, 401);
  } finally {
    await server.close();
  }
});

async function issueStudent(server, overrides = {}) {
  return server.call(
    'POST',
    '/v1/admin/licenses',
    {
      email: 'student@example.edu',
      program: 'student',
      termMonths: 12,
      institution: 'Example University',
      ...overrides,
    },
    { 'x-admin-token': ADMIN }
  );
}

test('verified students get a 12-month Studio term with a two-device limit', async () => {
  const server = await startServer();
  try {
    const issued = await issueStudent(server);
    assert.equal(issued.status, 201, JSON.stringify(issued.json));
    assert.match(issued.json.key, /^A0-STDO-/);
    assert.equal(issued.json.license.program, 'student');
    assert.equal(issued.json.license.planId, 'studio');
    assert.equal(issued.json.license.mode, 'annual');
    assert.equal(issued.json.license.deviceLimit, 2);
    assert.equal(issued.json.license.renewing, false);
    const termDays = (Date.parse(issued.json.license.expiresAt) - Date.now()) / 86_400_000;
    assert.ok(termDays > 350 && termDays < 380, `unexpected term length ${termDays}`);

    const activate = (deviceId) =>
      server.call('POST', '/v1/activate', {
        key: issued.json.key,
        email: 'student@example.edu',
        device: device(deviceId),
      });
    const first = await activate(DEVICE_A);
    assert.equal(first.status, 200);
    assert.equal(first.json.claims.program, 'student');
    assert.equal(first.json.claims.deviceLimit, 2);
    assert.equal(first.json.claims.profileLimit, 2);
    assert.ok(first.json.claims.entitlements.includes('developerAuthoring'));
    assert.ok(!first.json.claims.entitlements.includes('collabHosted'));
    assert.ok(!first.json.claims.entitlements.includes('prioritySupport'));

    assert.equal((await activate(DEVICE_B)).status, 200);
    const third = await activate(DEVICE_C);
    assert.equal(third.status, 409);
    assert.equal(third.json.error.code, 'device_limit');

    const withDate = await server.call(
      'POST',
      `/v1/admin/licenses/${issued.json.license.id}/renew`,
      { until: '2028-01-01' },
      { 'x-admin-token': ADMIN }
    );
    assert.equal(withDate.status, 400);
    assert.equal(withDate.json.error.code, 'invalid_date');

    // One extra block brings the license to the 24-month cap; another is refused.
    const renewed = await server.call(
      'POST',
      `/v1/admin/licenses/${issued.json.license.id}/renew`,
      {},
      { 'x-admin-token': ADMIN }
    );
    assert.equal(renewed.status, 200);
    assert.equal(renewed.json.license.studentMonths, 24);
    const again = await server.call(
      'POST',
      `/v1/admin/licenses/${issued.json.license.id}/renew`,
      {},
      { 'x-admin-token': ADMIN }
    );
    assert.equal(again.status, 409);
    assert.equal(again.json.error.code, 'student_limit_reached');
  } finally {
    await server.close();
  }
});

test('student allowance is capped across separate license keys', async () => {
  const server = await startServer();
  try {
    assert.equal((await issueStudent(server)).status, 201);
    assert.equal((await issueStudent(server)).status, 201);
    const over = await issueStudent(server, { termMonths: 1 });
    assert.equal(over.status, 409);
    assert.equal(over.json.error.code, 'student_limit_reached');
    const unknown = await issueStudent(server, { program: 'teacher' });
    assert.equal(unknown.status, 400);
    assert.equal(unknown.json.error.code, 'unknown_program');
    const team = await issueStudent(server, { planId: 'team' });
    assert.equal(team.status, 400);
    assert.equal(team.json.error.code, 'unknown_plan');
  } finally {
    await server.close();
  }
});

test('renewing one student key cannot borrow another key past the 24-month cap', async () => {
  const server = await startServer();
  try {
    const first = await issueStudent(server, { termMonths: 6 });
    const second = await issueStudent(server, { termMonths: 6 });
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);

    const renew = (id) =>
      server.call('POST', `/v1/admin/licenses/${id}/renew`, {}, { 'x-admin-token': ADMIN });

    const toppedUp = await renew(first.json.license.id);
    assert.equal(toppedUp.status, 200);
    assert.equal(toppedUp.json.license.studentMonths, 18);
    assert.equal((await renew(second.json.license.id)).status, 409);
    assert.equal((await renew(first.json.license.id)).json.error.code, 'student_limit_reached');
  } finally {
    await server.close();
  }
});

test('issued keys are well formed and activation returns a verifiable token', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call);
    assert.equal(issued.status, 201);
    assert.ok(isLicenseKeyShaped(issued.key), `unexpected key format ${issued.key}`);
    assert.equal(issued.license.planId, 'personal');
    assert.equal(issued.license.mode, 'perpetual');

    const activation = await server.call('POST', '/v1/activate', {
      key: issued.key,
      email,
      device: device(DEVICE_A, 'Ada’s MacBook Pro'),
    });
    assert.equal(activation.status, 200);
    assert.ok(activation.json.token);
    const verified = verifyTokenWithJwk(activation.json.token, server.signingKey.publicJwk);
    assert.equal(verified.valid, true, verified.reason);
    assert.equal(verified.claims.email, email);
    assert.equal(verified.claims.plan, 'personal');
    assert.equal(verified.claims.mode, 'perpetual');
    assert.equal(verified.claims.deviceId, DEVICE_A);
    assert.ok(verified.claims.entitlements.includes('export'));
    assert.ok(!verified.claims.entitlements.includes('collabHosted'));
    assert.ok(verified.claims.iss === 'alpha0-license' && verified.claims.aud === 'alpha0-app');
  } finally {
    await server.close();
  }
});

test('a tampered token fails signature verification', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call);
    const activation = await server.call('POST', '/v1/activate', {
      key: issued.key,
      email,
      device: device(DEVICE_A),
    });
    const [header, payload, signature] = activation.json.token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    claims.plan = 'team';
    const forged = `${header}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.${signature}`;
    const verified = verifyTokenWithJwk(forged, server.signingKey.publicJwk);
    assert.equal(verified.valid, false);
    assert.equal(verified.reason, 'bad_signature');
  } finally {
    await server.close();
  }
});

test('activation rejects a mismatched email', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call);
    const response = await server.call('POST', '/v1/activate', {
      key: issued.key,
      email: 'someone.else@example.com',
      device: device(DEVICE_A),
    });
    assert.equal(response.status, 403);
    assert.equal(response.json.error.code, 'email_mismatch');
  } finally {
    await server.close();
  }
});

test('activation rejects keys with a bad checksum and accepts sloppy typing', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call);
    const replacement = issued.key.at(-1) === '0' ? '1' : '0';
    const tampered = await server.call('POST', '/v1/activate', {
      key: issued.key.slice(0, -1) + replacement,
      email,
      device: device(DEVICE_A),
    });
    assert.equal(tampered.status, 400);
    assert.equal(tampered.json.error.code, 'invalid_key');

    const sloppy = `${issued.key.toLowerCase().replaceAll('-', ' ')}   `;
    assert.equal(normaliseLicenseKey(sloppy), issued.key);
    const accepted = await server.call('POST', '/v1/activate', {
      key: sloppy,
      email,
      device: device(DEVICE_A),
    });
    assert.equal(accepted.status, 200);
  } finally {
    await server.close();
  }
});

test('Personal licenses allow two devices and refuse a third', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call);
    const activate = (id) =>
      server.call('POST', '/v1/activate', { key: issued.key, email, device: device(id) });
    assert.equal((await activate(DEVICE_A)).status, 200);
    assert.equal((await activate(DEVICE_B)).status, 200);
    const third = await activate(DEVICE_C);
    assert.equal(third.status, 409);
    assert.equal(third.json.error.code, 'device_limit');
    assert.equal(third.json.error.details.limit, 2);

    const deactivated = await server.call('POST', '/v1/deactivate', {
      key: issued.key,
      email,
      deviceId: DEVICE_A,
    });
    assert.equal(deactivated.status, 200);
    assert.equal(deactivated.json.devices.length, 1);
    assert.equal((await activate(DEVICE_C)).status, 200);
  } finally {
    await server.close();
  }
});

test('Studio Team pool has four device slots per seat', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call, { planId: 'team', mode: 'annual', seats: 3 });
    assert.equal(issued.license.deviceLimit, 12);
  } finally {
    await server.close();
  }
});

test('validate refreshes the token and records the device as seen', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call);
    await server.call('POST', '/v1/activate', { key: issued.key, email, device: device(DEVICE_A) });
    const response = await server.call('POST', '/v1/validate', {
      key: issued.key,
      email,
      deviceId: DEVICE_A,
    });
    assert.equal(response.status, 200);
    assert.ok(response.json.token);
    assert.equal(response.json.license.devices[0].id, DEVICE_A);
    assert.ok(response.json.license.devices[0].lastSeenAt);
  } finally {
    await server.close();
  }
});

test('validate refuses a device that was never activated', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call);
    const response = await server.call('POST', '/v1/validate', {
      key: issued.key,
      email,
      deviceId: DEVICE_B,
    });
    assert.equal(response.status, 409);
    assert.equal(response.json.error.code, 'device_not_activated');
  } finally {
    await server.close();
  }
});

test('revoked licenses stop working immediately', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call);
    await server.call('POST', '/v1/activate', { key: issued.key, email, device: device(DEVICE_A) });
    const revoke = await server.call(
      'POST',
      `/v1/admin/licenses/${issued.license.id}/revoke`,
      {},
      { 'x-admin-token': ADMIN }
    );
    assert.equal(revoke.status, 200);
    const validate = await server.call('POST', '/v1/validate', {
      key: issued.key,
      email,
      deviceId: DEVICE_A,
    });
    assert.equal(validate.status, 403);
    assert.equal(validate.json.error.code, 'license_inactive');
  } finally {
    await server.close();
  }
});

test('an expired subscription still works inside the grace window, then stops', async () => {
  const server = await startServer();
  try {
    const recentlyExpired = new Date(Date.now() - 10 * 86_400_000).toISOString();
    const inGrace = await issueLicense(server.call, {
      planId: 'studio',
      mode: 'annual',
      expiresAt: recentlyExpired,
    });
    const activation = await server.call('POST', '/v1/activate', {
      key: inGrace.key,
      email,
      device: device(DEVICE_A),
    });
    assert.equal(activation.status, 200);
    assert.ok(activation.json.claims.exp * 1000 > Date.now());

    const longExpired = new Date(Date.now() - 200 * 86_400_000).toISOString();
    const expired = await issueLicense(server.call, {
      planId: 'personal',
      mode: 'annual',
      expiresAt: longExpired,
    });
    const denied = await server.call('POST', '/v1/activate', {
      key: expired.key,
      email,
      device: device(DEVICE_B),
    });
    assert.equal(denied.status, 402);
    assert.equal(denied.json.error.code, 'subscription_expired');
  } finally {
    await server.close();
  }
});

test('perpetual Studio keeps local features but not hosted review', async () => {
  const server = await startServer();
  try {
    const perpetual = await issueLicense(server.call, { planId: 'studio', mode: 'perpetual' });
    assert.ok(perpetual.license.entitlements.includes('developerAuthoring'));
    assert.ok(!perpetual.license.entitlements.includes('collabHosted'));

    const subscription = await issueLicense(server.call, { planId: 'studio', mode: 'annual' });
    assert.ok(subscription.license.entitlements.includes('collabHosted'));
  } finally {
    await server.close();
  }
});

test('orders use catalogue prices and reject impossible combinations', async () => {
  const server = await startServer();
  try {
    const personal = await server.call('POST', '/v1/orders', {
      email,
      planId: 'personal',
      billing: 'annual',
      seats: 1,
    });
    assert.equal(personal.status, 201);
    assert.equal(personal.json.order.amount, 35);
    assert.equal(personal.json.order.currency, 'USD');
    assert.match(personal.json.checkoutUrl, /^https:\/\/checkout\.example\/order\/ord_/);

    const team = await server.call('POST', '/v1/orders', {
      email,
      planId: 'team',
      billing: 'annual',
      seats: 3,
    });
    assert.equal(team.status, 201);
    assert.equal(team.json.order.amount, 324);

    const perpetualTeam = await server.call('POST', '/v1/orders', {
      email,
      planId: 'team',
      billing: 'perpetual',
      seats: 3,
    });
    assert.equal(perpetualTeam.status, 400);
    assert.equal(perpetualTeam.json.error.code, 'unsupported_billing');

    const tooFewSeats = await server.call('POST', '/v1/orders', {
      email,
      planId: 'team',
      billing: 'annual',
      seats: 1,
    });
    assert.equal(tooFewSeats.status, 400);
  } finally {
    await server.close();
  }
});

test('payment webhooks issue exactly one license per order', async () => {
  const server = await startServer();
  try {
    const order = await server.call('POST', '/v1/orders', {
      email,
      planId: 'studio',
      billing: 'perpetual',
      seats: 1,
    });
    const event = {
      id: 'evt_1',
      type: 'order.paid',
      data: {
        orderId: order.json.order.id,
        email,
        planId: 'studio',
        mode: 'perpetual',
        seats: 1,
        providerRef: 'pi_123',
      },
    };
    const raw = JSON.stringify(event);
    const signature = signWebhookPayload(WEBHOOK_SECRET, raw);
    const first = await server.callRaw('POST', '/v1/webhooks/payments', raw, {
      'x-alpha0-signature': signature,
    });
    assert.equal(first.status, 200);
    assert.ok(isLicenseKeyShaped(first.json.key));
    assert.equal(first.json.email, email);

    const duplicate = await server.callRaw('POST', '/v1/webhooks/payments', raw, {
      'x-alpha0-signature': signature,
    });
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.json.duplicate, true);
    assert.equal(duplicate.json.key, undefined);
    assert.equal(duplicate.json.licenseId, first.json.licenseId);
  } finally {
    await server.close();
  }
});

test('payment webhooks reject a bad signature and unknown events', async () => {
  const server = await startServer();
  try {
    const event = { id: 'evt_bad', type: 'order.paid', data: {} };
    const raw = JSON.stringify(event);
    const bad = await server.callRaw('POST', '/v1/webhooks/payments', raw, {
      'x-alpha0-signature': 't=1,v1=deadbeef',
    });
    assert.equal(bad.status, 401);

    const good = await server.callRaw('POST', '/v1/webhooks/payments', raw, {
      'x-alpha0-signature': signWebhookPayload(WEBHOOK_SECRET, raw),
    });
    assert.equal(good.status, 400);
    assert.equal(good.json.error.code, 'invalid_email');
  } finally {
    await server.close();
  }
});

test('renewal and cancellation webhooks update the license', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call, { planId: 'studio', mode: 'annual' });
    const previousEnd = Date.parse(issued.license.expiresAt);
    const renewed = { id: 'evt_renew', type: 'subscription.renewed', data: { licenseId: issued.license.id } };
    const raw = JSON.stringify(renewed);
    const response = await server.callRaw('POST', '/v1/webhooks/payments', raw, {
      'x-alpha0-signature': signWebhookPayload(WEBHOOK_SECRET, raw),
    });
    assert.equal(response.status, 200);
    assert.ok(Date.parse(response.json.expiresAt) > previousEnd);

    const cancelled = {
      id: 'evt_cancel',
      type: 'subscription.cancelled',
      data: { licenseId: issued.license.id },
    };
    const cancelRaw = JSON.stringify(cancelled);
    const cancel = await server.callRaw('POST', '/v1/webhooks/payments', cancelRaw, {
      'x-alpha0-signature': signWebhookPayload(WEBHOOK_SECRET, cancelRaw),
    });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.json.renewing, false);
  } finally {
    await server.close();
  }
});

test('CORS preflight is answered for the marketing site', async () => {
  const server = await startServer();
  try {
    const response = await fetch(`${server.base}/v1/activate`, {
      method: 'OPTIONS',
      headers: { origin: 'https://alpha0.studio', 'access-control-request-method': 'POST' },
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.match(response.headers.get('access-control-allow-headers'), /x-alpha0-signature/);
  } finally {
    await server.close();
  }
});

test('the limiter refuses a flood of requests', async () => {
  const server = await startServer({ rateLimit: 3 });
  try {
    const statuses = [];
    for (let index = 0; index < 5; index += 1) {
      statuses.push((await server.call('GET', '/v1/health')).status);
    }
    assert.ok(statuses.includes(429));
  } finally {
    await server.close();
  }
});

test('device ids are validated so the service stores no free-form data', async () => {
  const server = await startServer();
  try {
    const issued = await issueLicense(server.call);
    const response = await server.call('POST', '/v1/activate', {
      key: issued.key,
      email,
      device: { id: '../../etc/passwd', name: 'x' },
    });
    assert.equal(response.status, 400);
    assert.equal(response.json.error.code, 'invalid_device');
  } finally {
    await server.close();
  }
});
