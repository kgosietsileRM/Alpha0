/* Alpha0 server: static site + JSON API. Node >= 22.5, zero dependencies. */
import { createServer } from 'node:http';
import { readFile, stat, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, extname, normalize } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import {
  openDatabase,
  queries,
  hashPassword,
  verifyPassword,
  safeEqual,
  PALETTE,
  SESSION_TTL_MS,
} from './db.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT, 'site');
const DATA = join(SITE, 'data');
const DB_PATH = process.env.A0_DB ?? join(ROOT, 'server', 'data', 'alpha0.db');
const PORT = Number(process.env.A0_PORT ?? 8787);
const HOST = process.env.A0_HOST ?? '0.0.0.0';
const COOKIE = 'a0_sid';
const VERSION = '2.1.0';
const BOOTED = Date.now();
const TRUST_PROXY = process.env.A0_TRUST_PROXY === '1';
const tokenHash = (token) => createHash('sha256').update(String(token)).digest('hex');

/* Catalogue slugs are whitelists so library/vote/reply routes can only
   reference real packages and threads. */
const readJson = async (path, fallback) => {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
};
const [packages, threads] = await Promise.all([
  readJson(join(DATA, 'packages.json'), []),
  readJson(join(DATA, 'threads.json'), []),
]);
const packageSlugs = new Set(packages.map((pkg) => pkg.slug));
const threadSlugs = new Set(threads.map((thread) => thread.slug));

if (!existsSync(dirname(DB_PATH))) await mkdir(dirname(DB_PATH), { recursive: true });
const db = openDatabase(DB_PATH);
const q = queries(db);

/* ---- helpers ------------------------------------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const json = (res, status, payload, extra = {}, req = null) => {
  const body = JSON.stringify(payload);
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extra,
  };
  if (req && isSecure(req)) headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  res.writeHead(status, headers);
  res.end(body);
};

const readBody = (req, limit = 250_000) =>
  new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolveBody({});
      try { resolveBody(JSON.parse(raw)); } catch { reject(Object.assign(new Error('Bad JSON body'), { status: 400 })); }
    });
    req.on('error', reject);
  });

const cookies = (req) => {
  const out = {};
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
};

const isSecure = (req) =>
  req.socket.encrypted ||
  (TRUST_PROXY && String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https');

const sessionCookie = (req, token, maxAge) => {
  const secure = isSecure(req) || process.env.A0_FORCE_SECURE_COOKIES === '1';
  /* Embedded previews (agent harnesses, docs frames) host the site in a
     cross-site iframe. SameSite=None keeps the session there and Partitioned
     (CHIPS) keeps it working even while browsers block third-party cookies.
     Browsers that ignore Partitioned simply get the None+Secure behavior.
     Plain-HTTP local use falls back to Lax. */
  const sameSite = secure ? 'None' : 'Lax';
  let cookie = `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${maxAge}`;
  if (secure) cookie += '; Secure';
  if (secure) cookie += '; Partitioned';
  return cookie;
};

const audit = (uid, kind, detail = '') => q.auditAdd.run(uid, kind, detail, Date.now());

/* Recovery kits: a 16-char Crockford-base32 code shown once at signup and
   again only when regenerated. Stored scrypt-hashed like a password, so a
   database leak never reveals a usable code. */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const recoveryCode = () => {
  const bytes = randomBytes(16);
  let raw = '';
  for (const byte of bytes) raw += CODE_ALPHABET[byte % 32];
  return raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8, 12) + '-' + raw.slice(12, 16);
};
const normalizeCode = (value) =>
  String(value ?? '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^0-9A-Z]/g, '');
const setRecovery = async (id) => {
  const code = recoveryCode();
  const { salt, hash } = await hashPassword(normalizeCode(code));
  q.updateRecovery.run(hash, salt, id);
  return code;
};
const fingerprint = (req) => String(req.headers['user-agent'] ?? '').slice(0, 160) || 'Unknown device';


const currentSession = (token) => {
  if (!token) return null;
  const session = q.sessionByToken.get(tokenHash(token));
  if (!session || session.expires_at <= Date.now()) return null;
  const user = q.userById.get(session.uid);
  if (!user) return null;
  /* Sliding window: touch at most once an hour. */
  if (Date.now() - session.last_seen > 3_600_000) {
    q.touchSession.run(Date.now(), session.token_hash);
    db.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(Date.now() + SESSION_TTL_MS, session.token_hash);
  }
  return { session, user };
};

const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  handle: user.handle,
  email: user.email,
  color: user.color,
  avatar: user.avatar,
  bio: user.bio,
  joined: user.joined,
  tier: user.tier,
});

const slugify = (value) =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'member';

const cleanHandle = (name, email) => {
  let handle = slugify(name);
  let counter = 2;
  const seed = [...email].reduce((acc, char) => acc + char.charCodeAt(0), 0);
  while (q.userByHandle.get(handle)) handle = `${slugify(name)}-${counter++}`;
  return { handle, color: PALETTE[seed % PALETTE.length] };
};

/* ---- rate limiting ------------------------------------------------------- */
const buckets = new Map();
const AUTH_LIMIT = Number(process.env.A0_AUTH_LIMIT ?? 20);
const rateLimit = (key, limit, windowMs) => {
  const now = Date.now();
  const bucket = buckets.get(key) ?? { n: 0, reset: now + windowMs };
  if (bucket.reset <= now) { bucket.n = 0; bucket.reset = now + windowMs; }
  bucket.n += 1;
  buckets.set(key, bucket);
  if (bucket.n > limit) {
    const retry = Math.ceil((bucket.reset - now) / 1000);
    return { ok: false, retry };
  }
  return { ok: true };
};

/* Periodically drop expired rate-limit buckets and sessions. */
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (bucket.reset <= now) buckets.delete(key);
  q.deleteExpiredSessions.run(now);
}, 300_000).unref();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
const LOCK_LIMIT = 5;
const LOCK_WINDOW = 10 * 60_000;
const LOCKOUT = 5 * 60_000;

const lockoutFor = (email) => {
  const record = q.loginAttempts.get(email);
  if (record && record.locked_until > Date.now()) {
    return Math.max(1, Math.ceil((record.locked_until - Date.now()) / 60_000));
  }
  return 0;
};

const recordLoginFail = (email) => {
  const record = q.loginAttempts.get(email);
  const now = Date.now();
  const fresh = record && now - record.first <= LOCK_WINDOW ? record : { n: 0, first: now };
  fresh.n += 1;
  const locked = fresh.n >= LOCK_LIMIT;
  q.loginPut.run(email, fresh.n, fresh.first, locked ? now + LOCKOUT : 0);
  if (locked) audit(null, 'sign-in locked', email);
  return fresh;
};

const originAllowed = (req) => {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin tools and curl without Origin
  try {
    const host = req.headers['x-forwarded-host'] ?? req.headers.host;
    return new URL(origin).host === host;
  } catch {
    return false;
  }
};

/* ---- API ------------------------------------------------------------------ */
async function handleApi(req, res, pathname, url) {
  const ip = TRUST_PROXY
    ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || '?'
    : req.socket.remoteAddress || '?';
  const general = rateLimit(`all:${ip}`, 240, 60_000);
  if (!general.ok) return json(res, 429, { error: 'Slow down a little.', retry: general.retry });
  const method = req.method ?? 'GET';
  if (method !== 'GET' && !originAllowed(req)) return json(res, 403, { error: 'Cross-origin request refused.' });

  const token = cookies(req)[COOKIE];
  const auth = currentSession(token);
  const me = auth?.user ?? null;

  const needAuth = () => {
    if (!auth) json(res, 401, { error: 'Sign in first.' });
    return Boolean(auth);
  };

  /* --- health --- */
  if (pathname === '/api/health' && method === 'GET') {
    return json(res, 200, {
      ok: true,
      server: 'alpha0',
      version: VERSION,
      uptime: Math.round((Date.now() - BOOTED) / 1000),
      palette: PALETTE,
      threads: threadSlugs.size,
      packages: packageSlugs.size,
    });
  }

  /* --- auth --- */
  if (pathname === '/api/auth/signup' && method === 'POST') {
    if (!rateLimit(`auth:${ip}`, AUTH_LIMIT, 300_000).ok) return json(res, 429, { error: 'Too many attempts. Wait a few minutes.' });
    const body = await readBody(req);
    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    if (name.length < 2 || name.length > 40) return json(res, 400, { error: 'Tell us your name — two characters at least.' });
    if (!EMAIL_RE.test(email) || email.length > 120) return json(res, 400, { error: 'That email does not look right.' });
    if (!PASSWORD_RE.test(password)) return json(res, 400, { error: 'Passwords need eight characters or more, with at least one letter and one number.' });
    if (q.userByEmail.get(email)) return json(res, 409, { error: 'An account with that email already exists on this server.' });
    const { handle, color } = cleanHandle(name, email);
    const { salt, hash } = await hashPassword(password);
    const id = `u_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`;
    q.insertUser.run(id, name, handle, email, hash, salt, color, '', new Date().toISOString(), 'Founding member');
    const recoveryCode_ = await setRecovery(id);
    const token = randomBytes(32).toString('base64url');
    const sid = randomBytes(8).toString('hex');
    q.insertSession.run(tokenHash(token), id, sid, Date.now(), Date.now(), Date.now() + SESSION_TTL_MS, fingerprint(req), ip);
    q.loginDelete.run(email);
    audit(id, 'profile created', email);
    return json(res, 201, { user: publicUser(q.userById.get(id)), recoveryCode: recoveryCode_ }, { 'Set-Cookie': sessionCookie(req, token, 2_592_000) });
  }

  if (pathname === '/api/auth/signin' && method === 'POST') {
    if (!rateLimit(`auth:${ip}`, AUTH_LIMIT, 300_000).ok) return json(res, 429, { error: 'Too many attempts. Wait a few minutes.' });
    const body = await readBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    const locked = lockoutFor(email);
    if (locked) return json(res, 429, { error: `Too many failed attempts. Sign-in for that email is locked for ${locked} more minute${locked === 1 ? '' : 's'}.` });
    const user = q.userByEmail.get(email);
    const ok = user && (await verifyPassword(password, user.salt, user.hash));
    if (!ok) {
      if (user) {
        const fresh = recordLoginFail(email);
        audit(user.id, 'failed sign-in', email);
        const left = Math.max(0, LOCK_LIMIT - fresh.n);
        return json(res, 401, {
          error: fresh.n >= LOCK_LIMIT
            ? 'Too many failed attempts. Sign-in is locked for 5 minutes.'
            : `Wrong password. ${left} attempt${left === 1 ? '' : 's'} left before a 5-minute lock.`,
        });
      }
      return json(res, 401, { error: 'No account with that email on this server.' });
    }
    q.loginDelete.run(email);
    const token = randomBytes(32).toString('base64url');
    q.insertSession.run(tokenHash(token), user.id, randomBytes(8).toString('hex'), Date.now(), Date.now(), Date.now() + SESSION_TTL_MS, fingerprint(req), ip);
    audit(user.id, 'signed in', email);
    return json(res, 200, { user: publicUser(user) }, { 'Set-Cookie': sessionCookie(req, token, 2_592_000) });
  }

  if (pathname === '/api/auth/signout' && method === 'POST') {
    if (auth) {
      q.deleteSession.run(tokenHash(token));
      audit(me.id, 'signed out', me.email);
    }
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  /* --- forgot password: recover with the saved recovery-kit code --- */
  if (pathname === '/api/auth/recover' && method === 'POST') {
    if (!rateLimit(`auth:${ip}`, AUTH_LIMIT, 300_000).ok) return json(res, 429, { error: 'Too many attempts. Wait a few minutes.' });
    const body = await readBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    const code = normalizeCode(body.code);
    const nextPassword = String(body.nextPassword ?? '');
    const locked = lockoutFor(email);
    if (locked) return json(res, 429, { error: `Too many failed attempts. Recovery for that email is locked for ${locked} more minute${locked === 1 ? '' : 's'}.` });
    const user = q.userByEmail.get(email);
    const ok = user && user.recovery_hash && (await verifyPassword(code, user.recovery_salt, user.recovery_hash));
    if (!ok) {
      if (user) {
        const fresh = recordLoginFail(email);
        audit(user.id, 'failed recovery', email);
        if (fresh.n >= LOCK_LIMIT) return json(res, 401, { error: 'Too many failed attempts. Recovery is locked for 5 minutes.' });
      }
      return json(res, 401, { error: 'Email or recovery code is not right.' });
    }
    if (!PASSWORD_RE.test(nextPassword)) return json(res, 400, { error: 'New passwords need eight characters or more, with at least one letter and one number.' });
    const { salt, hash } = await hashPassword(nextPassword);
    q.updateUserPassword.run(hash, salt, user.id);
    /* A used kit is a spent kit: force a fresh regeneration next time. */
    q.clearRecovery.run(user.id);
    q.loginDelete.run(email);
    /* Every existing device loses access; this one signs in fresh. */
    q.deleteOtherSessions.run(user.id, '');
    const nextKit = await setRecovery(user.id);
    const token = randomBytes(32).toString('base64url');
    q.insertSession.run(tokenHash(token), user.id, randomBytes(8).toString('hex'), Date.now(), Date.now(), Date.now() + SESSION_TTL_MS, fingerprint(req), ip);
    audit(user.id, 'password recovered');
    return json(res, 200, { user: publicUser(q.userById.get(user.id)), recoveryCode: nextKit }, { 'Set-Cookie': sessionCookie(req, token, 2_592_000) });
  }

  /* --- recovery kit: mint a fresh code (shown once) --- */
  if (pathname === '/api/recovery' && method === 'POST') {
    if (!needAuth()) return;
    const body = await readBody(req);
    if (!(await verifyPassword(String(body.password ?? ''), me.salt, me.hash))) {
      return json(res, 401, { error: 'Password is not right. Regenerating a recovery kit needs your password.' });
    }
    const code = await setRecovery(me.id);
    audit(me.id, 'recovery kit regenerated');
    return json(res, 200, { recoveryCode: code });
  }

  if (pathname === '/api/auth/session' && method === 'GET') {
    return json(res, 200, { user: me ? publicUser(me) : null });
  }

  /* --- profile --- */
  if (pathname === '/api/profile' && method === 'PATCH') {
    if (!needAuth()) return;
    const body = await readBody(req);
    const name = body.name === undefined ? me.name : String(body.name ?? '').trim();
    const bio = body.bio === undefined ? me.bio : String(body.bio ?? '').trim();
    const color = body.color === undefined ? me.color : String(body.color ?? '');
    const avatar = body.avatar === undefined ? me.avatar : body.avatar;
    if (name.length < 2 || name.length > 40) return json(res, 400, { error: 'Name needs two to forty characters.' });
    if (bio.length > 280) return json(res, 400, { error: 'Bios cap at 280 characters.' });
    if (!PALETTE.includes(color)) return json(res, 400, { error: 'Pick an accent from the palette.' });
    if (avatar !== null && !(typeof avatar === 'string' && /^data:image\/(jpeg|png);base64,/.test(avatar) && avatar.length < 200_000)) {
      return json(res, 400, { error: 'Avatars must be small JPEG or PNG data URLs.' });
    }
    q.updateUser.run(name, bio, color, avatar, me.id);
    audit(me.id, 'profile updated');
    return json(res, 200, { user: publicUser(q.userById.get(me.id)) });
  }

  /* --- email change: password-confirmed, uniqueness-checked --- */
  if (pathname === '/api/profile/email' && method === 'POST') {
    if (!needAuth()) return;
    const body = await readBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!(await verifyPassword(String(body.password ?? ''), me.salt, me.hash))) {
      return json(res, 401, { error: 'Password is not right. Changing your email needs your password.' });
    }
    if (!EMAIL_RE.test(email) || email.length > 120) return json(res, 400, { error: 'That email does not look right.' });
    if (email === me.email) return json(res, 400, { error: 'That is already your email.' });
    if (q.userByEmail.get(email)) return json(res, 409, { error: 'An account with that email already exists on this server.' });
    q.updateUserEmail.run(email, me.id);
    audit(me.id, 'email changed', email);
    return json(res, 200, { user: publicUser(q.userById.get(me.id)) });
  }

  /* --- data export: everything this account owns, one JSON file --- */
  if (pathname === '/api/export' && method === 'GET') {
    if (!needAuth()) return;
    const payload = {
      exported: new Date().toISOString(),
      profile: {
        name: me.name,
        handle: me.handle,
        email: me.email,
        bio: me.bio,
        color: me.color,
        joined: me.joined,
        tier: me.tier,
      },
      replies: q.repliesForUser.all(me.id),
      votes: q.votesForUser.all(me.id),
      saved: q.savedFor.all(me.id),
      installed: q.installsFor.all(me.id),
      audit: q.auditForUser.all(me.id),
    };
    return json(res, 200, payload, {
      'Content-Disposition': 'attachment; filename="alpha0-account-export.json"',
    });
  }

  if (pathname === '/api/profile/password' && method === 'POST') {
    if (!needAuth()) return;
    const body = await readBody(req);
    const currentPassword = String(body.currentPassword ?? '');
    const nextPassword = String(body.nextPassword ?? '');
    if (!(await verifyPassword(currentPassword, me.salt, me.hash))) {
      return json(res, 401, { error: 'Current password is not right.' });
    }
    if (!PASSWORD_RE.test(nextPassword)) {
      return json(res, 400, { error: 'New passwords need eight characters or more, with at least one letter and one number.' });
    }
    if (await verifyPassword(nextPassword, me.salt, me.hash)) {
      return json(res, 400, { error: 'That is already your password.' });
    }
    const { salt, hash } = await hashPassword(nextPassword);
    q.updateUserPassword.run(hash, salt, me.id);
    /* Keep this device signed in; every other session dies. The old kit
       dies with it: a fresh one ships in this response. */
    q.deleteOtherSessions.run(me.id, tokenHash(token));
    const nextKit = await setRecovery(me.id);
    audit(me.id, 'password changed');
    return json(res, 200, { ok: true, recoveryCode: nextKit });
  }

  /* --- device sessions: list + revoke others --- */
  if (pathname === '/api/sessions' && method === 'GET') {
    if (!needAuth()) return;
    const sessions = q.sessionsForUser.all(me.id).map((row) => ({
      current: row.sid === auth.session.sid,
      sid: row.sid,
      created: row.created_at,
      lastSeen: row.last_seen,
      expires: row.expires_at,
      ua: row.ua ?? 'Unknown device',
      ip: row.ip ?? '',
    }));
    return json(res, 200, { sessions });
  }

  /* --- device sessions: revoke one specific device --- */
  if (pathname === '/api/sessions/revoke' && method === 'POST') {
    if (!needAuth()) return;
    const body = await readBody(req);
    const sid = String(body.sid ?? '');
    const target = sid ? q.sessionBySid.get(sid) : null;
    if (!target) return json(res, 404, { error: 'That session is already gone.' });
    const isMine = db.prepare('SELECT 1 AS one FROM sessions WHERE sid = ? AND uid = ?').get(sid, me.id);
    if (!isMine) return json(res, 403, { error: 'That session belongs to another account.' });
    q.deleteSession.run(target.token_hash);
    audit(me.id, 'session revoked', sid);
    const clear = target.token_hash === tokenHash(token)
      ? { 'Set-Cookie': sessionCookie(req, '', 0) }
      : {};
    return json(res, 200, { ok: true, self: Boolean(clear['Set-Cookie']) }, clear);
  }

  if (pathname === '/api/sessions/revoke-others' && method === 'POST') {
    if (!needAuth()) return;
    q.deleteOtherSessions.run(me.id, tokenHash(token));
    audit(me.id, 'sessions revoked');
    return json(res, 200, { ok: true });
  }

  if (pathname === '/api/account' && method === 'DELETE') {
    if (!needAuth()) return;
    const body = await readBody(req);
    if (!(await verifyPassword(String(body.password ?? ''), me.salt, me.hash))) {
      return json(res, 401, { error: 'Password is not right. Deleting an account needs your password.' });
    }
    /* Forum posts stay but stop pointing at a person; votes and the
       library die with the account; sessions cascade. */
    q.anonymizeReplies.run(me.id);
    q.deleteVotesFor.run(me.id);
    q.savedClear.run(me.id);
    q.installsClear.run(me.id);
    q.deleteUser.run(me.id);
    audit(null, 'account deleted', me.email);
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  /* --- library: saved + installs + votes for the session user --- */
  if (pathname === '/api/library' && method === 'GET') {
    if (!needAuth()) return;
    const votes = {};
    for (const row of db.prepare('SELECT slug, post, created_at FROM votes WHERE uid = ?').all(me.id)) {
      votes[`${row.slug}#${row.post}`] = row.created_at;
    }
    return json(res, 200, {
      saved: q.savedFor.all(me.id),
      installs: q.installsFor.all(me.id),
      votes,
    });
  }

  {
    const library = pathname.match(/^\/api\/library\/(saved|installs)\/([a-z0-9-]+)$/);
    if (library && (method === 'PUT' || method === 'DELETE')) {
      if (!needAuth()) return;
      const [, kind, slug] = library;
      if (!packageSlugs.has(slug)) return json(res, 404, { error: 'Unknown package.' });
      const table = kind === 'saved' ? 'saved' : 'installs';
      if (method === 'PUT') {
        db.prepare(`INSERT OR REPLACE INTO ${table} (uid, slug, at) VALUES (?, ?, ?)`).run(me.id, slug, Date.now());
        audit(me.id, kind === 'saved' ? 'package saved' : 'package installed', slug);
        return json(res, 200, { ok: true, on: true });
      }
      db.prepare(`DELETE FROM ${table} WHERE uid = ? AND slug = ?`).run(me.id, slug);
      return json(res, 200, { ok: true, on: false });
    }
  }

  /* --- threads: replies + votes --- */
  {
    const threadMatch = pathname.match(/^\/api\/threads\/([a-z0-9-]+)\/(replies|votes)$/);
    if (threadMatch) {
      const [, slug, kind] = threadMatch;
      if (!threadSlugs.has(slug)) return json(res, 404, { error: 'Unknown thread.' });

      if (kind === 'replies' && method === 'GET') {
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 50)));
        const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
        const total = q.replyCount.get(slug).n;
        const rows = db
          .prepare('SELECT id, slug, uid, name, body, reply_to, created_at FROM replies WHERE slug = ? ORDER BY created_at ASC LIMIT ? OFFSET ?')
          .all(slug, limit, offset);
        return json(res, 200, {
          total,
          replies: rows.map((row) => ({
            id: row.id,
            name: row.name,
            body: row.body,
            replyTo: row.reply_to,
            at: row.created_at,
            color: row.uid ? q.userById.get(row.uid)?.color ?? null : null,
            mine: me ? row.uid === me.id : false,
          })),
        });
      }

      if (kind === 'replies' && method === 'POST') {
        if (!needAuth()) return;
        const body = await readBody(req, 20_000);
        const text = String(body.body ?? '').trim();
        if (!text || text.length > 2000) return json(res, 400, { error: 'Replies need 1 to 2000 characters.' });
        const replyTo = body.replyTo ? String(body.replyTo).slice(0, 40) : null;
        const result = q.insertReply.run(slug, me.id, me.name, text, replyTo, Date.now());
        audit(me.id, 'reply posted', slug);
        return json(res, 201, {
          reply: {
            id: Number(result.lastInsertRowid),
            name: me.name,
            body: text,
            replyTo,
            at: Date.now(),
            color: me.color,
            mine: true,
          },
        });
      }

      if (kind === 'votes' && method === 'GET') {
        const counts = {};
        for (const row of db.prepare('SELECT post, COUNT(*) AS n FROM votes WHERE slug = ? GROUP BY post').all(slug)) {
          counts[row.post] = row.n;
        }
        const mine = {};
        if (me) {
          for (const row of db.prepare('SELECT post, created_at FROM votes WHERE slug = ? AND uid = ?').all(slug, me.id)) {
            mine[row.post] = row.created_at;
          }
        }
        return json(res, 200, { counts, mine });
      }

      if (kind === 'votes' && method === 'POST') {
        if (!needAuth()) return;
        const body = await readBody(req, 2000);
        const post = String(body.post ?? '').slice(0, 60);
        if (!post) return json(res, 400, { error: 'Which post?' });
        if (q.voteExists.get(slug, post, me.id)) {
          q.deleteVote.run(slug, post, me.id);
          return json(res, 200, { on: false });
        }
        q.insertVote.run(slug, post, me.id, Date.now());
        return json(res, 200, { on: true });
      }
    }
  }

  /* --- audit trail --- */
  if (pathname === '/api/audit' && method === 'GET') {
    const rows = q.auditFor.all(me?.id ?? null).map((row) => ({ kind: row.kind, detail: row.detail, at: row.at }));
    return json(res, 200, { audit: rows });
  }

  return json(res, 404, { error: 'No such API route.' });
}

/* ---- static --------------------------------------------------------------- */
const serveStatic = async (req, res, pathname) => {
  const clean = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  let filePath = resolve(SITE, `.${clean === '/' ? '/index.html' : clean}`);
  if (!filePath.startsWith(SITE)) return json(res, 403, { error: 'Forbidden.' });
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = join(filePath, 'index.html');
  } catch {
    const notFound = join(SITE, '404.html');
    if (existsSync(notFound)) {
      const body = await readFile(notFound);
      res.writeHead(404, { 'Content-Type': MIME['.html'], 'X-Content-Type-Options': 'nosniff' });
      return res.end(body);
    }
    return json(res, 404, { error: 'Not found.' });
  }
  const raw = await readFile(filePath);
  const ext = extname(filePath).toLowerCase();
  const type = MIME[ext] ?? 'application/octet-stream';
  const headers = {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    /* The site is meant to run inside embedded preview frames, so framing
       is allowed for everyone via CSP (X-Frame-Options would hard-block
       every cross-origin host with no way to relax it). */
    'Content-Security-Policy': "frame-ancestors *",
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    ETag: `"${createHash('sha1').update(raw).digest('hex')}"`,
  };
  if (ext === '.html') headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()';
  if (isSecure(req)) headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  if (req.headers['if-none-match'] === headers.ETag) {
    res.writeHead(304, headers);
    return res.end();
  }
  const compressible = /^(text\/|application\/(json|xml|javascript|manifest))/.test(type) && raw.length > 1024;
  if (compressible && String(req.headers['accept-encoding'] ?? '').includes('gzip')) {
    headers['Content-Encoding'] = 'gzip';
    headers.Vary = 'Accept-Encoding';
    res.writeHead(200, headers);
    return res.end(gzipSync(raw));
  }
  headers['Content-Length'] = raw.length;
  res.writeHead(200, headers);
  res.end(raw);
};

/* ---- server ---------------------------------------------------------------- */
const server = createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url ?? '/', 'http://internal');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  try {
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      if (isSecure(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      await handleApi(req, res, pathname, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res, pathname);
    } else {
      json(res, 405, { error: 'Method not allowed.' });
    }
  } catch (error) {
    const status = error?.status ?? 500;
    if (status >= 500) console.error('API error:', error);
    if (!res.headersSent) json(res, status, { error: status === 500 ? 'Server error.' : error.message });
    else res.end();
  } finally {
    const line = { method: req.method, path: pathname, status: res.statusCode, ms: Date.now() - started };
    if (process.env.A0_LOG === 'json') console.log(JSON.stringify(line));
    else console.log(`${line.method} ${line.path} ${line.status} ${line.ms}ms`);
  }
});

server.headersTimeout = 10_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 5_000;

server.listen(PORT, HOST, () => {
  console.log(`Alpha0 server v${VERSION} on http://${HOST}:${PORT} — site: ${SITE} — db: ${DB_PATH}`);
});

/* Graceful shutdown: stop accepting, flush SQLite WAL, exit. */
let closing = false;
const shutdown = (signal) => {
  if (closing) return;
  closing = true;
  console.log(`${signal} received — closing server`);
  server.close(() => {
    try { db.close(); } catch { /* already closed */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { server, db };
