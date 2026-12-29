/* API integration tests: the real server on an ephemeral port + temp DB. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workdir = mkdtempSync(join(tmpdir(), 'a0srv-'));
process.env.A0_DB = join(workdir, 'test.db');
process.env.A0_PORT = '0';

const { server, db } = await import('../index.js');
const { PALETTE } = await import('../db.js');
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

/* Minimal cookie jar so signed-in flows share the session. */
const jar = { cookie: '' };
const call = async (path, options = {}) => {
  const response = await fetch(base + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Origin: new URL(base).origin,
      ...(jar.cookie ? { Cookie: jar.cookie } : {}),
      ...(options.headers ?? {}),
    },
  });
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) jar.cookie = setCookie.split(';')[0];
  const body = await response.json().catch(() => null);
  return { status: response.status, body, response };
};

after(() => {
  server.close();
  rmSync(workdir, { recursive: true, force: true });
});

const EMAIL = 'kaya@alpha0.studio';
const PASSWORD = 'TrustIsAFlaw2026';

test('health reports the catalogue', async () => {
  const { status, body } = await call('/api/health');
  assert.equal(status, 200);
  assert.equal(body.server, 'alpha0');
  assert.equal(body.packages, 14);
  assert.equal(body.threads, 12);
});

test('signup validates, creates a user and sets a session', async () => {
  const bad = await call('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name: 'K', email: EMAIL, password: PASSWORD }) });
  assert.equal(bad.status, 400);
  const weak = await call('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name: 'Kaya Voss', email: EMAIL, password: 'passwordonly' }) });
  assert.equal(weak.status, 400);
  const ok = await call('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name: 'Kaya Voss', email: EMAIL, password: PASSWORD }) });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.handle, 'kaya-voss');
  assert.ok(ok.body.user.id.startsWith('u_'));
  assert.ok(PALETTE.includes(ok.body.user.color));
  const again = await call('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name: 'Kaya Voss', email: EMAIL, password: PASSWORD }) });
  assert.equal(again.status, 409);
});

test('the session endpoint sees the signed-in user', async () => {
  const { status, body } = await call('/api/auth/session');
  assert.equal(status, 200);
  assert.equal(body.user.email, EMAIL);
});

test('profile updates persist and validate', async () => {
  const bad = await call('/api/profile', { method: 'PATCH', body: JSON.stringify({ color: '#ff8052' }) });
  assert.equal(bad.status, 400);
  const ok = await call('/api/profile', { method: 'PATCH', body: JSON.stringify({ bio: 'Cutting the void.', color: '#3eb9a6' }) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.bio, 'Cutting the void.');
  assert.equal(ok.body.user.color, '#3eb9a6');
});

test('library save/install round-trips per user', async () => {
  const on = await call('/api/library/saved/storyboard-kit', { method: 'PUT' });
  assert.equal(on.status, 200);
  const unknown = await call('/api/library/saved/not-a-package', { method: 'PUT' });
  assert.equal(unknown.status, 404);
  await call('/api/library/installs/storyboard-kit', { method: 'PUT' });
  const lib = await call('/api/library');
  assert.deepEqual(lib.body.saved.map((row) => row.slug), ['storyboard-kit']);
  assert.equal(lib.body.installs.length, 1);
  const off = await call('/api/library/saved/storyboard-kit', { method: 'DELETE' });
  assert.equal(off.status, 200);
  const lib2 = await call('/api/library');
  assert.deepEqual(lib2.body.saved, []);
});

test('replies post to a thread and read back', async () => {
  const savedCookie = jar.cookie;
  jar.cookie = '';
  const guest = await call('/api/threads/timeline-holds-drift/replies', { method: 'POST', body: JSON.stringify({ body: 'anonymous' }) });
  jar.cookie = savedCookie;
  assert.equal(guest.status, 401);
  const ok = await call('/api/threads/timeline-holds-drift/replies', {
    method: 'POST',
    body: JSON.stringify({ body: 'Pinning the comp fixed it for me.', replyTo: 'mira' }),
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.reply.replyTo, 'mira');
  const unknown = await call('/api/threads/nope/replies', { method: 'GET' });
  assert.equal(unknown.status, 404);
  const list = await call('/api/threads/timeline-holds-drift/replies');
  assert.equal(list.body.replies.length, 1);
  assert.equal(list.body.replies[0].body, 'Pinning the comp fixed it for me.');
});

test('votes toggle and count per user', async () => {
  const on = await call('/api/threads/colour-picker-ipad/votes', { method: 'POST', body: JSON.stringify({ post: '2' }) });
  assert.equal(on.status, 200);
  assert.equal(on.body.on, true);
  const counts = await call('/api/threads/colour-picker-ipad/votes');
  assert.equal(counts.body.counts['2'], 1);
  assert.ok(counts.body.mine['2']);
  const off = await call('/api/threads/colour-picker-ipad/votes', { method: 'POST', body: JSON.stringify({ post: '2' }) });
  assert.equal(off.body.on, false);
});

test('failed sign-ins count down and then lock the email', async () => {
  await call('/api/auth/signout', { method: 'POST' });
  for (let i = 0; i < 5; i += 1) {
    const attempt = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'wrong-pass' }) });
    assert.equal(attempt.status, 401);
    if (i < 4) assert.match(attempt.body.error, /attempt(s)? left/);
    else assert.match(attempt.body.error, /locked/);
  }
  const locked = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  assert.equal(locked.status, 429);
  assert.match(locked.body.error, /locked/);
});

test('audit trail records the story', async () => {
  db.prepare('DELETE FROM login_attempts').run();
  await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  const { status, body } = await call('/api/audit');
  assert.equal(status, 200);
  const kinds = body.audit.map((row) => row.kind);
  assert.ok(kinds.includes('profile created'));
  assert.ok(kinds.includes('failed sign-in'));
  assert.ok(kinds.includes('sign-in locked'));
  assert.ok(kinds.includes('signed out'));
});

test('cross-origin POSTs from a different origin are refused', async () => {
  const response = await fetch(`${base}/api/auth/signin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  assert.equal(response.status, 403);
});

test('sign in works again once the lock is cleared', async () => {
  db.prepare('DELETE FROM login_attempts').run();
  const ok = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  assert.equal(ok.status, 200);
  const session = await call('/api/auth/session');
  assert.equal(session.body.user.email, EMAIL);
});
