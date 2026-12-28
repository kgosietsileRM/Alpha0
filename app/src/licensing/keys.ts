/** License keys are printed as A0-PERS-XXXX-XXXX-XXXX-XXXX-C. The last
 * character is a checksum so typos fail before a network round trip. */
export const KEY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const KEY_PATTERN = /^A0-(PERS|STDO|TEAM)-[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){3}-[0-9A-HJKMNP-TV-Z]$/;

export function normaliseLicenseKey(input: string): string {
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

export function keyChecksum(planCodeOrKey: string): string {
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

export function isLicenseKeyShaped(key: string): boolean {
  if (!KEY_PATTERN.test(key)) return false;
  return keyChecksum(key.slice(0, -1)) === key.at(-1);
}

export function keyPreview(key: string | null): string {
  return key ? `A0-…-${key.slice(-4)}` : 'Not activated';
}

/**
 * Verification keys shipped with the app. Each key is public — only the
 * license service holds the private half. Rotate by adding a new `kid` here and
 * signing with the matching key server-side; old tokens keep verifying.
 *
 * `VITE_LICENSE_PUBLIC_KEY` can carry a JSON JWK at build time for private
 * deployments instead of committing the key.
 */
export const LICENSE_PUBLIC_KEYS: Record<string, JsonWebKey> = {
  'dev-1': {
    kty: 'EC',
    x: 'GBST4B6L6Q-QQElgbwdxWnqCU6aI8Ttawe7I7TIA8QM',
    y: '26SklAugOaNmos-Xb1qtDlCn63m4pUsP30EC-gFIT2U',
    crv: 'P-256',
  },
};

const envKey = import.meta.env?.VITE_LICENSE_PUBLIC_KEY as string | undefined;
if (envKey) {
  try {
    const jwk = JSON.parse(envKey) as JsonWebKey & { kid?: string };
    const kid = jwk.kid ?? 'env-1';
    LICENSE_PUBLIC_KEYS[kid] = jwk;
  } catch {
    console.warn('VITE_LICENSE_PUBLIC_KEY is not valid JSON; keeping the bundled key.');
  }
}
