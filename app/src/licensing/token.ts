import { LICENSE_PUBLIC_KEYS } from './keys';
import { PLANS } from './plans';
import type { BillingMode, FeatureId, LicenseClaims, PlanId } from './types';

export type VerifyStatus = 'valid' | 'expired' | 'device_mismatch' | 'invalid' | 'unsupported';

export interface VerifyResult {
  status: VerifyStatus;
  reason?: string;
  claims?: LicenseClaims;
}

const PLAN_IDS = new Set<string>(PLANS.map((plan) => plan.id));
const MODES = new Set<string>(['perpetual', 'annual', 'monthly']);
const FEATURE_IDS = new Set<string>([
  'core',
  'export',
  'marketplaceInstall',
  'developerAuthoring',
  'collaboration',
  'collabHosted',
  'prioritySupport',
  'adminConsole',
]);

function decodePart(part: string): unknown {
  const padded = part.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function bytes(part: string): Uint8Array<ArrayBuffer> {
  const padded = part.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
  return out;
}

/**
 * Checks a license token completely offline: ES256 signature against a bundled
 * public key, then schema, audience and device binding. Returning `unsupported`
 * (no WebCrypto, e.g. a file:// portable build) lets the store fall back to a
 * recent online check instead of trusting unverified claims.
 */
export async function verifyLicenseToken(
  token: string | null | undefined,
  deviceId?: string,
  now = Date.now()
): Promise<VerifyResult> {
  if (!token) return { status: 'invalid', reason: 'No license token stored.' };
  const parts = token.split('.');
  if (parts.length !== 3) return { status: 'invalid', reason: 'Malformed license token.' };

  let header: { alg?: string; kid?: string };
  let claims: Partial<LicenseClaims>;
  try {
    header = decodePart(parts[0]) as { alg?: string; kid?: string };
    claims = decodePart(parts[1]) as Partial<LicenseClaims>;
  } catch {
    return { status: 'invalid', reason: 'License token could not be decoded.' };
  }
  const typed = claims as LicenseClaims;
  if (header.alg !== 'ES256') return { status: 'invalid', reason: 'Unsupported token algorithm.', claims: typed };
  const jwk = header.kid ? LICENSE_PUBLIC_KEYS[header.kid] : undefined;
  if (!jwk) return { status: 'invalid', reason: `Unknown signing key ${header.kid ?? '(none)'}.`, claims: typed };

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return { status: 'unsupported', reason: 'This build cannot verify licenses offline.', claims: typed };

  let valid = false;
  try {
    const key = await subtle.importKey(
      'jwk',
      { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    valid = await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      bytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
  } catch {
    return { status: 'invalid', reason: 'License signature could not be checked.' };
  }
  if (!valid) return { status: 'invalid', reason: 'License signature does not match.', claims: typed };

  if (!isClaims(typed)) return { status: 'invalid', reason: 'License token is missing fields.', claims: typed };
  if (deviceId && typed.deviceId !== deviceId) {
    return {
      status: 'device_mismatch',
      reason: 'This license was activated on a different device.',
      claims: typed,
    };
  }
  if (typed.exp * 1000 <= now) {
    return { status: 'expired', reason: 'License token has expired; reconnect to refresh it.', claims: typed };
  }
  return { status: 'valid', claims: typed };
}

function isClaims(value: Partial<LicenseClaims>): value is LicenseClaims {
  if (!value || typeof value !== 'object') return false;
  if (value.v !== 1) return false;
  if (value.iss !== 'alpha0-license' || value.aud !== 'alpha0-app') return false;
  if (typeof value.sub !== 'string' || !value.sub) return false;
  if (typeof value.email !== 'string' || !value.email.includes('@')) return false;
  if (typeof value.plan !== 'string' || !PLAN_IDS.has(value.plan as PlanId)) return false;
  if (typeof value.mode !== 'string' || !MODES.has(value.mode as BillingMode)) return false;
  if (typeof value.deviceId !== 'string' || !value.deviceId) return false;
  if (!Number.isFinite(value.exp) || !Number.isFinite(value.iat)) return false;
  if (!Number.isFinite(value.seats) || !Number.isFinite(value.deviceLimit)) return false;
  if (!Array.isArray(value.entitlements)) return false;
  if (!value.entitlements.every((id) => FEATURE_IDS.has(id as FeatureId))) return false;
  if (value.updatesUntil !== null && !Number.isFinite(value.updatesUntil)) return false;
  if (value.renewsAt !== null && !Number.isFinite(value.renewsAt)) return false;
  return true;
}
