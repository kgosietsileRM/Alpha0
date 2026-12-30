import { createPublicKey } from 'node:crypto';
import { signCompact, verifyCompact } from './keys.mjs';
import { HttpError } from './catalog.mjs';

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const decode = (value) => JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));

/**
 * Compact JWS with ES256 (P-256 + SHA-256, raw r||s signatures). The payload is
 * readable by anyone; the signature is what the desktop and mobile apps check
 * offline with a public key compiled into the build.
 */
export function issueToken(claims, signingKey) {
  const header = { alg: 'ES256', typ: 'A0-LICENSE', kid: signingKey.kid };
  const input = `${encode(header)}.${encode(claims)}`;
  const signature = signCompact(input, signingKey.privateKey).toString('base64url');
  return `${input}.${signature}`;
}

export function decodeToken(token) {
  const parts = String(token ?? '').split('.');
  if (parts.length !== 3) throw new HttpError(400, 'invalid_token', 'License token is malformed.');
  try {
    return { header: decode(parts[0]), claims: decode(parts[1]), signature: parts[2], input: `${parts[0]}.${parts[1]}` };
  } catch {
    throw new HttpError(400, 'invalid_token', 'License token could not be decoded.');
  }
}

export function verifyToken(token, publicKey) {
  const { header, claims, signature, input } = decodeToken(token);
  if (header.alg !== 'ES256') return { valid: false, reason: 'unsupported_algorithm' };
  const valid = verifyCompact(input, Buffer.from(signature, 'base64url'), publicKey);
  if (!valid) return { valid: false, reason: 'bad_signature' };
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < Date.now()) {
    return { valid: false, reason: 'expired', claims };
  }
  return { valid: true, claims };
}

export function verifyTokenWithJwk(token, jwk) {
  return verifyToken(token, createPublicKey({ key: jwk, format: 'jwk' }));
}
