import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.mjs';

export const ADMIN = 'test-admin-token';
export const WEBHOOK_SECRET = 'whsec_test';

export async function startServer(overrides = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'alpha0-license-'));
  const app = createApp({
    dbFile: null,
    outboxFile: join(directory, 'outbox.jsonl'),
    adminToken: ADMIN,
    webhookSecret: WEBHOOK_SECRET,
    checkoutUrl: 'https://checkout.example/order/{orderId}',
    ...overrides,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const base = `http://127.0.0.1:${port}`;

  async function call(method, path, body, headers = {}) {
    const response = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      json: text ? JSON.parse(text) : null,
    };
  }

  async function callRaw(method, path, text, headers = {}) {
    const response = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: text,
    });
    return {
      status: response.status,
      headers: response.headers,
      json: JSON.parse((await response.text()) || 'null'),
    };
  }

  return {
    ...app,
    base,
    call,
    callRaw,
    signingKey: app.config.signingKey,
    close: () => new Promise((resolve) => app.server.close(resolve)),
  };
}

export async function issueLicense(call, { email = 'ada@example.com', planId = 'personal', mode = 'perpetual', seats, expiresAt } = {}) {
  const response = await call(
    'POST',
    '/v1/admin/licenses',
    { email, planId, mode, ...(seats ? { seats } : {}), ...(expiresAt ? { expiresAt } : {}) },
    { 'x-admin-token': ADMIN }
  );
  return { status: response.status, ...response.json };
}

export function device(id, name = `Device ${id.slice(0, 4)}`, platform = 'macOS') {
  return { id, name, platform, os: '14.2', fingerprint: 'sha256:test' };
}

export const DEVICE_A = 'a'.repeat(32);
export const DEVICE_B = 'b'.repeat(32);
export const DEVICE_C = 'c'.repeat(32);
