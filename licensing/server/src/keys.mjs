import { createPrivateKey, createPublicKey, randomInt, sign, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Crockford-style alphabet: no I, L, O or U, so keys survive being read aloud. */
export const KEY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const PLAN_CODES = { personal: 'PERS', studio: 'STDO', team: 'TEAM' };
const KEY_PATTERN = /^A0-(PERS|STDO|TEAM)-[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}-[0-9A-HJKMNP-TV-Z]$/;

/** Accept keys typed with spaces, lower case or missing hyphens. */
export function normaliseLicenseKey(input) {
  const compact = String(input ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const match = /^A0(PERS|STDO|TEAM)([0-9A-Z]{17})$/.exec(compact);
  if (!match) return String(input ?? '').trim().toUpperCase();
  const [, code, body] = match;
  const groups = body.slice(0, 16).match(/.{4}/g) ?? [];
  return `A0-${code}-${groups.join('-')}-${body.slice(16)}`;
}

export function keyChecksum(planCodeOrKey) {
  const text = String(planCodeOrKey)
    .toUpperCase()
    .replace(/^A0-/, '')
    .replace(/-/g, '');
  let sum = 7;
  for (const character of text) {
    const value = KEY_ALPHABET.indexOf(character);
    if (value < 0) continue;
    sum = (sum * 33 + value) % 32;
  }
  return KEY_ALPHABET[sum];
}

export function isLicenseKeyShaped(key) {
  if (!KEY_PATTERN.test(key)) return false;
  const head = key.slice(0, key.length - 1);
  return keyChecksum(head) === key.at(-1);
}

export function generateLicenseKey(planId) {
  const code = PLAN_CODES[planId];
  if (!code) throw new Error(`No key prefix for plan ${planId}`);
  let body = '';
  for (let index = 0; index < 16; index += 1) body += KEY_ALPHABET[randomInt(KEY_ALPHABET.length)];
  const groups = body.match(/.{4}/g).join('-');
  const head = `${code}-${groups}`;
  return `A0-${head}-${keyChecksum(head)}`;
}

export function keyHint(key) {
  return `A0-…-${String(key).slice(-4)}`;
}

/**
 * Development key pair, committed on purpose so the reference service can be
 * run from a clean checkout. `loadSigningKey` refuses to use it in production
 * unless ALLOW_DEV_KEYS=1 is set explicitly.
 */
export function loadSigningKey(env = process.env) {
  if (env.A0_LICENSE_PRIVATE_KEY) {
    const jwk = JSON.parse(env.A0_LICENSE_PRIVATE_KEY);
    return materialise(jwk, env.A0_LICENSE_KID ?? jwk.kid ?? 'env-1');
  }
  if (env.A0_LICENSE_KEY_FILE) {
    const jwk = JSON.parse(readFileSync(env.A0_LICENSE_KEY_FILE, 'utf8'));
    return materialise(jwk, env.A0_LICENSE_KID ?? jwk.kid ?? 'file-1');
  }
  if (env.NODE_ENV === 'production' && env.A0_ALLOW_DEV_KEYS !== '1') {
    throw new Error(
      'Refusing to sign production licenses with the development key. Set A0_LICENSE_PRIVATE_KEY or A0_LICENSE_KEY_FILE.'
    );
  }
  const jwk = JSON.parse(readFileSync(new URL('../keys/dev-private.jwk.json', import.meta.url), 'utf8'));
  return materialise(jwk, jwk.kid ?? 'dev-1');
}

function materialise(jwk, kid) {
  const privateKey = createPrivateKey({ key: jwk, format: 'jwk' });
  const publicKey = createPublicKey(privateKey);
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'ES256' };
  return { kid, privateKey, publicKey, publicJwk };
}

export function signCompact(input, privateKey) {
  return sign('sha256', Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' });
}

export function verifyCompact(input, signature, publicKey) {
  try {
    return verify('sha256', Buffer.from(input), { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature);
  } catch {
    return false;
  }
}
