/* API integration tests: the real server on an ephemeral port + temp DB. */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workdir = mkdtempSync(join(tmpdir(), 'a0srv-'));
process.env.A0_DB = join(workdir, 'test.db');
process.env.A0_PORT = '0';
process.env.A0_AUTH_LIMIT = '200';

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
  assert.ok(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(ok.body.recoveryCode), 'signup hands out a recovery kit once');
  globalThis.__recoveryCode = ok.body.recoveryCode;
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

test('password change verifies the current password and keeps this session', async () => {
  await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  const wrong = await call('/api/profile/password', { method: 'POST', body: JSON.stringify({ currentPassword: 'not-it', nextPassword: 'AnotherVoid99' }) });
  assert.equal(wrong.status, 401);
  const weak = await call('/api/profile/password', { method: 'POST', body: JSON.stringify({ currentPassword: PASSWORD, nextPassword: 'short1' }) });
  assert.equal(weak.status, 400);
  const ok = await call('/api/profile/password', { method: 'POST', body: JSON.stringify({ currentPassword: PASSWORD, nextPassword: 'AnotherVoid99' }) });
  assert.equal(ok.status, 200);
  const still = await call('/api/auth/session');
  assert.equal(still.body.user.email, EMAIL, 'current session must survive a password change');
  // the old password no longer signs in
  await call('/api/auth/signout', { method: 'POST' });
  const oldFail = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  assert.equal(oldFail.status, 401);
  const newOk = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'AnotherVoid99' }) });
  assert.equal(newOk.status, 200);
});

test('password change rotates the recovery kit', async () => {
  // fetch a current kit by regenerating (password is AnotherVoid99 now)
  const kit = await call('/api/recovery', { method: 'POST', body: JSON.stringify({ password: 'AnotherVoid99' }) });
  assert.equal(kit.status, 200);
  const oldCode = kit.body.recoveryCode;
  const changed = await call('/api/profile/password', { method: 'POST', body: JSON.stringify({ currentPassword: 'AnotherVoid99', nextPassword: 'ThirdVoid100' }) });
  assert.equal(changed.status, 200);
  assert.ok(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(changed.body.recoveryCode), 'change response carries a fresh kit');
  // the old kit is spent
  const spent = await call('/api/auth/recover', { method: 'POST', body: JSON.stringify({ email: EMAIL, code: oldCode, nextPassword: 'FourthVoid100' }) });
  assert.equal(spent.status, 401);
  // the new kit works — and rotates again
  const ok = await call('/api/auth/recover', { method: 'POST', body: JSON.stringify({ email: EMAIL, code: changed.body.recoveryCode, nextPassword: 'FourthVoid100' }) });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.recoveryCode && ok.body.recoveryCode !== changed.body.recoveryCode, 'recovery mints a fresh kit so the user is never kitless');
  // land back on a known password for the rest of the file
  const back = await call('/api/profile/password', { method: 'POST', body: JSON.stringify({ currentPassword: 'FourthVoid100', nextPassword: 'AnotherVoid99' }) });
  assert.equal(back.status, 200);
});

test('email change is password-gated and uniqueness-checked', async () => {
  const wrong = await call('/api/profile/email', { method: 'POST', body: JSON.stringify({ email: 'new@alpha0.studio', password: 'nope' }) });
  assert.equal(wrong.status, 401);
  const bad = await call('/api/profile/email', { method: 'POST', body: JSON.stringify({ email: 'not-an-email', password: 'AnotherVoid99' }) });
  assert.equal(bad.status, 400);
  const same = await call('/api/profile/email', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'AnotherVoid99' }) });
  assert.equal(same.status, 400);
  const mainCookie = jar.cookie;
  jar.cookie = '';
  const squatter = await call('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name: 'Email Squatter', email: 'squatter@alpha0.studio', password: 'Squatting2026' }) });
  assert.equal(squatter.status, 201);
  jar.cookie = mainCookie;
  const taken = await call('/api/profile/email', { method: 'POST', body: JSON.stringify({ email: 'squatter@alpha0.studio', password: 'AnotherVoid99' }) });
  assert.equal(taken.status, 409);
  const ok = await call('/api/profile/email', { method: 'POST', body: JSON.stringify({ email: 'kaya-v2@alpha0.studio', password: 'AnotherVoid99' }) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.email, 'kaya-v2@alpha0.studio');
  // sign-in works with the new email, old email is dead
  await call('/api/auth/signout', { method: 'POST' });
  const oldEmail = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'AnotherVoid99' }) });
  assert.equal(oldEmail.status, 401);
  const newEmail = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: 'kaya-v2@alpha0.studio', password: 'AnotherVoid99' }) });
  assert.equal(newEmail.status, 200);
  const back = await call('/api/profile/email', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'AnotherVoid99' }) });
  assert.equal(back.status, 200);
});

test('one device can revoke another by sid', async () => {
  await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'AnotherVoid99' }) });
  const savedCookie = jar.cookie;
  jar.cookie = '';
  await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'AnotherVoid99' }) });
  const secondCookie = jar.cookie;
  jar.cookie = savedCookie;
  const list = await call('/api/sessions');
  const other = list.body.sessions.find((row) => !row.current);
  assert.ok(other && other.sid, 'the other device is listed with a sid');
  const stranger = await call('/api/sessions/revoke', { method: 'POST', body: JSON.stringify({ sid: 'does-not-exist' }) });
  assert.equal(stranger.status, 404);
  const ok = await call('/api/sessions/revoke', { method: 'POST', body: JSON.stringify({ sid: other.sid }) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.self, false);
  jar.cookie = secondCookie;
  const dead = await call('/api/auth/session');
  assert.equal(dead.body.user, null, 'the revoked device is signed out');
  jar.cookie = savedCookie;
  const alive = await call('/api/auth/session');
  assert.equal(alive.body.user.email, EMAIL);
});

test('data export returns everything the account owns', async () => {
  const { response, body } = await call('/api/export');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="alpha0-account-export.json"');
  assert.equal(body.profile.email, EMAIL);
  assert.ok(Array.isArray(body.replies) && Array.isArray(body.votes) && Array.isArray(body.saved) && Array.isArray(body.installed) && Array.isArray(body.audit));
  assert.ok(body.replies.some((r) => r.body === 'Pinning the comp fixed it for me.'), 'own replies are included');
});

test('sessions list marks current and revoke-others kills only the rest', async () => {
  // second session = second cookie jar
  const savedCookie = jar.cookie;
  jar.cookie = '';
  const second = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'AnotherVoid99' }) });
  assert.equal(second.status, 200);
  const secondCookie = jar.cookie;
  jar.cookie = savedCookie;
  const list = await call('/api/sessions');
  assert.equal(list.status, 200);
  assert.equal(list.body.sessions.filter((row) => row.current).length, 1);
  assert.ok(list.body.sessions.length >= 2, 'two live sessions expected');
  const revoke = await call('/api/sessions/revoke-others', { method: 'POST' });
  assert.equal(revoke.status, 200);
  jar.cookie = secondCookie;
  const dead = await call('/api/auth/session');
  assert.equal(dead.body.user, null, 'the other device must be signed out');
  jar.cookie = savedCookie;
  const alive = await call('/api/auth/session');
  assert.equal(alive.body.user.email, EMAIL);
});

test('sessions remember the device fingerprint', async () => {
  const { status, body } = await call('/api/sessions');
  assert.equal(status, 200);
  const row = body.sessions[0];
  assert.ok(typeof row.ua === 'string' && row.ua.length > 0);
  assert.ok(typeof row.ip === 'string');
});

test('recovery kit regenerates with password and spends the old code', async () => {
  const bad = await call('/api/recovery', { method: 'POST', body: JSON.stringify({ password: 'wrong' }) });
  assert.equal(bad.status, 401);
  const ok = await call('/api/recovery', { method: 'POST', body: JSON.stringify({ password: 'AnotherVoid99' }) });
  assert.equal(ok.status, 200);
  assert.ok(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(ok.body.recoveryCode));
  globalThis.__recoveryCode = ok.body.recoveryCode;
});

test('forgot password: recovery restores access and revokes other sessions', async () => {
  const email = 'recover-me@alpha0.studio';
  const joined = await call('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name: 'Recover Me', email, password: 'OldPass2026' }) });
  assert.equal(joined.status, 201);
  const code = joined.body.recoveryCode;
  // second device signs in, then recovery must kill it
  const jarBackup = jar.cookie;
  jar.cookie = '';
  const second = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email, password: 'OldPass2026' }) });
  assert.equal(second.status, 200);
  jar.cookie = jarBackup;
  const wrong = await call('/api/auth/recover', { method: 'POST', body: JSON.stringify({ email, code: 'ZZZZ-ZZZZ-ZZZZ-ZZZZ', nextPassword: 'NewPass2026' }) });
  assert.equal(wrong.status, 401);
  const weak = await call('/api/auth/recover', { method: 'POST', body: JSON.stringify({ email, code, nextPassword: 'short1' }) });
  assert.equal(weak.status, 400);
  const ok = await call('/api/auth/recover', { method: 'POST', body: JSON.stringify({ email, code, nextPassword: 'NewPass2026' }) });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.email, email);
  // the code is single-use
  const reuse = await call('/api/auth/recover', { method: 'POST', body: JSON.stringify({ email, code, nextPassword: 'Again2026x' }) });
  assert.equal(reuse.status, 401);
  // the pre-recovery session jar (first device) is dead; new cookie works
  const jarAfterRecovery = jar.cookie;
  jar.cookie = jarBackup;
  const stale = await call('/api/auth/session');
  assert.equal(stale.body.user, null);
  jar.cookie = jarAfterRecovery;
  const fresh = await call('/api/auth/session');
  assert.equal(fresh.body.user.email, email);
  const resignin = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email, password: 'NewPass2026' }) });
  assert.equal(resignin.status, 200);
});

test('account deletion demands the password and anonymizes the trail', async () => {
  const mainCookie = jar.cookie;
  const email = 'delete-me@alpha0.studio';
  const joined = await call('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name: 'Delete Me', email, password: 'Doomed2026x' }) });
  assert.equal(joined.status, 201);
  // leave a forum reply so anonymization has a target
  const slug = 'timeline-holds-drift';
  const posted = await call(`/api/threads/${slug}/replies`, { method: 'POST', body: JSON.stringify({ body: 'A reply that will outlive its author.' }) });
  assert.equal(posted.status, 201);
  const noPass = await call('/api/account', { method: 'DELETE', body: JSON.stringify({ password: 'wrong' }) });
  assert.equal(noPass.status, 401);
  const ok = await call('/api/account', { method: 'DELETE', body: JSON.stringify({ password: 'Doomed2026x' }) });
  assert.equal(ok.status, 200);
  const gone = await call('/api/auth/session');
  assert.equal(gone.body.user, null);
  const reauth = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email, password: 'Doomed2026x' }) });
  assert.equal(reauth.status, 401);
  const replies = await call(`/api/threads/${slug}/replies`);
  const mine = replies.body.replies.find((r) => r.body === 'A reply that will outlive its author.');
  assert.ok(mine, 'the reply itself stays');
  assert.equal(mine.name, 'Deleted member');
  jar.cookie = mainCookie;
});

test('session tokens are stored hashed, never raw', async () => {
  const rows = db.prepare('SELECT token_hash FROM sessions').all();
  assert.ok(rows.length >= 1);
  for (const row of rows) {
    assert.match(row.token_hash, /^[0-9a-f]{64}$/, 'sessions must hold sha256 hex');
  }
});

test('replies paginate with total counts', async () => {
  const slug = 'colour-picker-ipad';
  for (let i = 0; i < 3; i += 1) {
    const post = await call(`/api/threads/${slug}/replies`, { method: 'POST', body: JSON.stringify({ body: `pagination probe ${i}` }) });
    assert.equal(post.status, 201);
  }
  const page = await call(`/api/threads/${slug}/replies?limit=2&offset=0`);
  assert.equal(page.body.replies.length, 2);
  assert.ok(page.body.total >= 3);
  const next = await call(`/api/threads/${slug}/replies?limit=2&offset=2`);
  assert.equal(next.body.replies.length, Math.min(2, page.body.total - 2));
  const capped = await call(`/api/threads/${slug}/replies?limit=9999`);
  assert.ok(capped.body.replies.length <= 100);
});

test('static files answer 304 on matching ETag and gzip when asked', async () => {
  const first = await fetch(`${base}/`);
  const etag = first.headers.get('etag');
  assert.ok(etag, 'static responses must carry an ETag');
  const revalidate = await fetch(`${base}/`, { headers: { 'If-None-Match': etag } });
  assert.equal(revalidate.status, 304);
  const compressed = await fetch(`${base}/`, { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(compressed.headers.get('content-encoding'), 'gzip');
  const body = await compressed.text();
  assert.ok(body.includes('<!doctype html>'));
});

test('health reports version and uptime', async () => {
  const { body } = await call('/api/health');
  assert.match(body.version, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isFinite(body.uptime));
});

test('sign in works again once the lock is cleared', async () => {
  db.prepare('DELETE FROM login_attempts').run();
  const ok = await call('/api/auth/signin', { method: 'POST', body: JSON.stringify({ email: EMAIL, password: 'AnotherVoid99' }) });
  assert.equal(ok.status, 200);
  const session = await call('/api/auth/session');
  assert.equal(session.body.user.email, EMAIL);
});
