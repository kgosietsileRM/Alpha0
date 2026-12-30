/* Alpha0 server: zero-dependency HTTP server + SQLite database.
   Serves the generated site from ../site and a JSON API under /api.
   Auth: scrypt password hashing, DB-backed sessions, HttpOnly cookies. */
import { DatabaseSync } from 'node:sqlite';
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scryptCb);
const KEYLEN = 64;
const SCRYPT = { N: 16384, r: 8, p: 1 };

export const PALETTE = ['#62d7c2', '#9be9da', '#3eb9a6', '#a9eee2', '#7fe3cf', '#c5c7cf'];
const SESSION_TTL = 30 * 86_400_000;

export function openDatabase(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      handle TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      color TEXT NOT NULL,
      avatar TEXT,
      bio TEXT NOT NULL DEFAULT '',
      joined TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'Founding member'
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sid TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      last_seen INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      ua TEXT,
      ip TEXT
    );
    CREATE TABLE IF NOT EXISTS replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL,
      uid TEXT,
      name TEXT NOT NULL,
      body TEXT NOT NULL,
      reply_to TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS votes (
      slug TEXT NOT NULL,
      post TEXT NOT NULL,
      uid TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (slug, post, uid)
    );
    CREATE TABLE IF NOT EXISTS saved (
      uid TEXT NOT NULL,
      slug TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (uid, slug)
    );
    CREATE TABLE IF NOT EXISTS installs (
      uid TEXT NOT NULL,
      slug TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (uid, slug)
    );
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uid TEXT,
      kind TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS login_attempts (
      email TEXT PRIMARY KEY,
      n INTEGER NOT NULL DEFAULT 0,
      first INTEGER NOT NULL,
      locked_until INTEGER NOT NULL DEFAULT 0
    );
  `);
  /* Migrations: ALTER-based so live data (and sessions) survive upgrades.
     users gain recovery-kit columns; sessions gain device fingerprints. */
  const columns = db.prepare('PRAGMA table_info(sessions)').all().map((column) => column.name);
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
  if (!userColumns.includes('recovery_hash')) db.exec('ALTER TABLE users ADD COLUMN recovery_hash TEXT');
  if (!userColumns.includes('recovery_salt')) db.exec('ALTER TABLE users ADD COLUMN recovery_salt TEXT');
  if (!columns.includes('ua')) db.exec('ALTER TABLE sessions ADD COLUMN ua TEXT');
  if (!columns.includes('ip')) db.exec('ALTER TABLE sessions ADD COLUMN ip TEXT');
  if (!columns.includes('sid')) {
    if (columns.includes('token_hash')) {
      /* SQLite cannot ADD COLUMN UNIQUE; rebuild the table in place. */
      db.exec(`CREATE TABLE sessions_new (
        token_hash TEXT PRIMARY KEY,
        uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sid TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        ua TEXT,
        ip TEXT
      )`);
      db.exec(`INSERT INTO sessions_new (token_hash, uid, sid, created_at, last_seen, expires_at, ua, ip)
               SELECT token_hash, uid, lower(hex(randomblob(8))), created_at, last_seen, expires_at, ua, ip FROM sessions`);
      db.exec('DROP TABLE sessions');
      db.exec('ALTER TABLE sessions_new RENAME TO sessions');
    } else {
      db.exec('DROP TABLE IF EXISTS sessions');
      db.exec(`CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        sid TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        ua TEXT,
        ip TEXT
      )`);
    }
  }
  return db;
}

/* ---- passwords ---------------------------------------------------------- */
export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = (await scryptAsync(password, salt, KEYLEN, SCRYPT)).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, salt, hash) {
  return new Promise((resolve) => {
    scrypt(password, salt, KEYLEN, SCRYPT, (error, derived) => {
      if (error) return resolve(false);
      const stored = Buffer.from(hash, 'hex');
      resolve(stored.length === derived.length && timingSafeEqual(stored, derived));
    });
  });
}

export const safeEqual = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
};

/* ---- queries ------------------------------------------------------------ */
export const queries = (db) => {
  const run = db.prepare.bind(db);
  return {
    userByEmail: run('SELECT * FROM users WHERE email = ?'),
    userById: run('SELECT * FROM users WHERE id = ?'),
    userByHandle: run('SELECT handle FROM users WHERE handle = ?'),
    insertUser: run(
      'INSERT INTO users (id, name, handle, email, hash, salt, color, avatar, bio, joined, tier) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)'
    ),
    updateUser: run('UPDATE users SET name = ?, bio = ?, color = ?, avatar = ? WHERE id = ?'),
    deleteUser: run('DELETE FROM users WHERE id = ?'),
    sessionByToken: run('SELECT * FROM sessions WHERE token_hash = ?'),
    insertSession: run('INSERT INTO sessions (token_hash, uid, sid, created_at, last_seen, expires_at, ua, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    touchSession: run('UPDATE sessions SET last_seen = ? WHERE token_hash = ?'),
    deleteSession: run('DELETE FROM sessions WHERE token_hash = ?'),
    sessionBySid: run('SELECT token_hash FROM sessions WHERE sid = ?'),
    deleteExpiredSessions: run('DELETE FROM sessions WHERE expires_at <= ?'),
    sessionsForUser: run('SELECT sid, created_at, last_seen, expires_at, ua, ip FROM sessions WHERE uid = ? ORDER BY last_seen DESC'),
    deleteOtherSessions: run('DELETE FROM sessions WHERE uid = ? AND token_hash != ?'),
    updateUserPassword: run('UPDATE users SET hash = ?, salt = ? WHERE id = ?'),
    updateRecovery: run('UPDATE users SET recovery_hash = ?, recovery_salt = ? WHERE id = ?'),
    updateUserEmail: run('UPDATE users SET email = ? WHERE id = ?'),
    repliesForUser: run('SELECT slug, body, created_at FROM replies WHERE uid = ? ORDER BY created_at DESC'),
    votesForUser: run('SELECT slug, post, created_at FROM votes WHERE uid = ?'),
    auditForUser: run('SELECT kind, detail, at FROM audit WHERE uid = ? ORDER BY id DESC LIMIT 200'),
    clearRecovery: run('UPDATE users SET recovery_hash = NULL, recovery_salt = NULL WHERE id = ?'),
    anonymizeReplies: run("UPDATE replies SET name = 'Deleted member', uid = NULL WHERE uid = ?"),
    deleteVotesFor: run('DELETE FROM votes WHERE uid = ?'),
    savedClear: run('DELETE FROM saved WHERE uid = ?'),
    installsClear: run('DELETE FROM installs WHERE uid = ?'),
    repliesFor: run('SELECT id, slug, uid, name, body, reply_to, created_at FROM replies WHERE slug = ? ORDER BY created_at ASC'),
    insertReply: run('INSERT INTO replies (slug, uid, name, body, reply_to, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    replyCount: run('SELECT COUNT(*) AS n FROM replies WHERE slug = ?'),
    voteExists: run('SELECT 1 AS one FROM votes WHERE slug = ? AND post = ? AND uid = ?'),
    insertVote: run('INSERT OR IGNORE INTO votes (slug, post, uid, created_at) VALUES (?, ?, ?, ?)'),
    deleteVote: run('DELETE FROM votes WHERE slug = ? AND post = ? AND uid = ?'),
    voteCounts: run('SELECT slug, post, COUNT(*) AS n FROM votes GROUP BY slug, post'),
    savedFor: run('SELECT slug, at FROM saved WHERE uid = ? ORDER BY at DESC'),
    installsFor: run('SELECT slug, at FROM installs WHERE uid = ? ORDER BY at DESC'),
    savedHas: run('SELECT 1 AS one FROM saved WHERE uid = ? AND slug = ?'),
    savedPut: run('INSERT OR REPLACE INTO saved (uid, slug, at) VALUES (?, ?, ?)'),
    savedDel: run('DELETE FROM saved WHERE uid = ? AND slug = ?'),
    installPut: run('INSERT OR REPLACE INTO installs (uid, slug, at) VALUES (?, ?, ?)'),
    installDel: run('DELETE FROM installs WHERE uid = ? AND slug = ?'),
    auditAdd: run('INSERT INTO audit (uid, kind, detail, at) VALUES (?, ?, ?, ?)'),
    auditFor: run('SELECT kind, detail, at FROM audit WHERE uid = ? OR uid IS NULL ORDER BY id DESC LIMIT 20'),
    replyCountForUser: run('SELECT COUNT(*) AS n FROM replies WHERE uid = ?'),
    loginAttempts: run('SELECT * FROM login_attempts WHERE email = ?'),
    loginPut: run('INSERT OR REPLACE INTO login_attempts (email, n, first, locked_until) VALUES (?, ?, ?, ?)'),
    loginDelete: run('DELETE FROM login_attempts WHERE email = ?'),
  };
};

export const SESSION_TTL_MS = SESSION_TTL;
