import { readFileSync } from 'node:fs';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CURRENCY,
  FEATURES,
  PLANS,
  POLICY,
  SUBSCRIPTION_ONLY,
  TRIAL_DAYS,
  TRIAL_MONTHS,
  annualSavingPercent,
  deviceLimitFor,
  displayPrice,
  entitlementsFor,
  planById,
  profileLimitFor,
} from '@/licensing/plans';
import {
  keyChecksum,
  normaliseLicenseKey,
  isLicenseKeyShaped,
  KEY_ALPHABET,
  LICENSE_PUBLIC_KEYS,
} from '@/licensing/keys';
import { verifyLicenseToken } from '@/licensing/token';
import { evaluate, statusChip } from '@/licensing/status';
import type { LicenseClaims } from '@/licensing/types';

const catalog = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../pricing/catalog.json', import.meta.url)), 'utf8')
) as {
  currency: string;
  trial: { days: number; planId: string; planIds: string[] };
  policy: Record<string, unknown>;
  features: { id: string; name: string; description: string; subscriptionOnly?: boolean }[];
  plans: {
    id: string;
    name: string;
    tagline: string;
    audience: string;
    seats: number;
    devices: number;
    devicesPerSeat?: number;
    profileLimit: number;
    billing: string[];
    prices: Record<string, number>;
    entitlements: string[];
    highlights: string[];
  }[];
};

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 28, 12);

function claims(overrides: Partial<LicenseClaims> = {}): LicenseClaims {
  return {
    v: 1,
    iss: 'alpha0-license',
    aud: 'alpha0-app',
    sub: 'lic_test',
    email: 'ada@example.com',
    plan: 'studio',
    mode: 'annual',
    seats: 1,
    deviceLimit: 4,
    deviceId: 'device-1',
    entitlements: ['core', 'export', 'marketplaceInstall', 'developerAuthoring', 'collabHosted'],
    updatesUntil: null,
    renewsAt: Math.floor((NOW + 90 * DAY) / 1000),
    keyHint: 'A0-…-ABCD',
    iat: Math.floor(NOW / 1000),
    exp: Math.floor((NOW + 7 * DAY) / 1000),
    ...overrides,
  };
}

describe('pricing catalog parity', () => {
  it('mirrors every plan, price and entitlement from pricing/catalog.json', () => {
    expect(PLANS.map((plan) => plan.id)).toEqual(catalog.plans.map((plan) => plan.id));
    for (const source of catalog.plans) {
      const plan = planById(source.id)!;
      expect(plan, source.id).toBeTruthy();
      expect(plan.name).toBe(source.name);
      expect(plan.tagline).toBe(source.tagline);
      expect(plan.audience).toBe(source.audience);
      expect(plan.seats).toBe(source.seats);
      expect(plan.devices).toBe(source.devices);
      expect(plan.devicesPerSeat).toBe(source.devicesPerSeat);
      expect(plan.profileLimit).toBe(source.profileLimit);
      expect(plan.billing).toEqual(source.billing);
      expect(plan.prices).toEqual(source.prices);
      expect(plan.entitlements).toEqual(source.entitlements);
      expect(plan.highlights).toEqual(source.highlights);
    }
    expect(CURRENCY).toBe(catalog.currency);
    expect(TRIAL_DAYS).toBe(catalog.trial.days);
    expect(TRIAL_MONTHS * 30).toBe(TRIAL_DAYS);
    expect(catalog.trial.planIds).toEqual(['personal', 'studio']);
    expect(POLICY.graceDays).toBe(catalog.policy.graceDays);
    expect(POLICY.offlineDays).toBe(catalog.policy.offlineDays);
    expect(POLICY.refundDays).toBe(catalog.policy.refundDays);
    expect(POLICY.includedUpdatesMonths).toBe(catalog.policy.includedUpdatesMonths);
    expect(POLICY.majorUpgradeDiscountPercent).toBe(catalog.policy.majorUpgradeDiscountPercent);
    expect(POLICY.educationDiscountPercent).toBe(catalog.policy.educationDiscountPercent);
    expect(POLICY.minTeamSeats).toBe(catalog.policy.minTeamSeats);
    expect(FEATURES.map((feature) => feature.id)).toEqual(catalog.features.map((feature) => feature.id));
    expect(FEATURES.map((feature) => feature.name)).toEqual(catalog.features.map((feature) => feature.name));
    expect([...SUBSCRIPTION_ONLY].sort()).toEqual(
      catalog.features
        .filter((feature) => feature.subscriptionOnly)
        .map((feature) => feature.id)
        .sort()
    );
  });

  it('prices annual plans below twelve monthly payments', () => {
    for (const plan of PLANS) {
      if (!plan.prices.monthly && !plan.prices.monthlyPerSeat) continue;
      const saving = annualSavingPercent(plan);
      expect(saving, plan.id).toBeGreaterThan(10);
      expect(saving).toBeLessThan(40);
    }
    expect(annualSavingPercent(planById('personal')!)).toBe(35);
  });

  it('computes per-seat totals only on the server-equivalent helper', () => {
    const team = planById('team')!;
    expect(displayPrice(team, 'annual', 3)).toBe(324);
    expect(displayPrice(team, 'monthly', 3)).toBe(33);
    expect(displayPrice(planById('studio')!, 'perpetual')).toBe(179);
  });

  it('drops subscription-only features from perpetual licenses', () => {
    const studio = planById('studio')!;
    expect(entitlementsFor(studio, 'perpetual')).not.toContain('collabHosted');
    expect(entitlementsFor(studio, 'annual')).toContain('collabHosted');
    expect(deviceLimitFor('team', 3)).toBe(12);
    expect(deviceLimitFor('personal', 1)).toBe(2);
    expect(profileLimitFor('personal', false)).toBe(1);
    expect(profileLimitFor(null, true)).toBe(8);
  });
});

describe('license key format', () => {
  const body = Array.from(
    { length: 16 },
    (_, index) => KEY_ALPHABET[(index * 7 + 3) % KEY_ALPHABET.length]
  ).join('');
  const head = `PERS-${body.match(/.{4}/g)!.join('-')}`;
  const key = `A0-${head}-${keyChecksum(head)}`;

  it('accepts a correctly checksummed key', () => {
    expect(isLicenseKeyShaped(key)).toBe(true);
  });

  it('rejects a mistyped key before any network call', () => {
    const tampered = key.slice(0, -1) + (key.at(-1) === '0' ? '1' : '0');
    expect(isLicenseKeyShaped(tampered)).toBe(false);
  });

  it('normalises lower case, spaces and missing hyphens', () => {
    expect(normaliseLicenseKey(key.toLowerCase().replaceAll('-', ' '))).toBe(key);
    expect(normaliseLicenseKey(key.replaceAll('-', ''))).toBe(key);
  });
});

describe('offline token verification', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  LICENSE_PUBLIC_KEYS.test = { ...publicKey.export({ format: 'jwk' }), kty: 'EC', crv: 'P-256' };

  function sign(payload: Partial<LicenseClaims>, kid = 'test'): string {
    const header = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'A0-LICENSE', kid })).toString(
      'base64url'
    );
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const input = `${header}.${body}`;
    const signature = createSign('sha256')
      .update(input)
      .sign({ key: privateKey, dsaEncoding: 'ieee-p1363' })
      .toString('base64url');
    return `${input}.${signature}`;
  }

  it('accepts a genuine token bound to this device', async () => {
    const result = await verifyLicenseToken(sign(claims()), 'device-1', NOW);
    expect(result.status).toBe('valid');
    expect(result.claims?.plan).toBe('studio');
  });

  it('rejects a payload edited after signing', async () => {
    const token = sign(claims());
    const [header, payload, signature] = token.split('.');
    const edited = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    edited.plan = 'team';
    const forged = `${header}.${Buffer.from(JSON.stringify(edited)).toString('base64url')}.${signature}`;
    const result = await verifyLicenseToken(forged, 'device-1', NOW);
    expect(result.status).toBe('invalid');
  });

  it('rejects a token copied to another device', async () => {
    const result = await verifyLicenseToken(sign(claims()), 'different-device', NOW);
    expect(result.status).toBe('device_mismatch');
  });

  it('rejects an expired token', async () => {
    const result = await verifyLicenseToken(sign(claims()), 'device-1', NOW + 30 * DAY);
    expect(result.status).toBe('expired');
    expect(result.claims?.email).toBe('ada@example.com');
  });

  it('rejects an unknown signing key', async () => {
    const result = await verifyLicenseToken(sign(claims(), 'not-ours'), 'device-1', NOW);
    expect(result.status).toBe('invalid');
    expect(result.reason).toMatch(/signing key/i);
  });

  it('rejects a token from the wrong issuer', async () => {
    const result = await verifyLicenseToken(sign(claims({ iss: 'evil' })), 'device-1', NOW);
    expect(result.status).toBe('invalid');
  });
});

describe('license status evaluation', () => {
  const base = { serverProblem: null, deviceId: 'device-1' } as const;

  it('counts down an active trial and then falls back to read-only', () => {
    const trial = evaluate({
      ...base,
      claims: null,
      tokenProblem: null,
      trialStartedAt: NOW - 5 * DAY,
      lastOnlineAt: null,
      now: NOW,
    });
    expect(trial.status).toBe('trial');
    expect(trial.daysLeft).toBe(85);
    expect(trial.entitlements).toContain('developerAuthoring');
    expect(trial.detail).toMatch(/Personal & Studio/);

    const over = evaluate({
      ...base,
      claims: null,
      tokenProblem: null,
      trialStartedAt: NOW - 100 * DAY,
      lastOnlineAt: null,
      now: NOW,
    });
    expect(over.status).toBe('unlicensed');
    expect(over.entitlements).toEqual(['core']);
  });

  it('keeps core editing but drops export when unlicensed', () => {
    const state = evaluate({
      ...base,
      claims: null,
      tokenProblem: null,
      trialStartedAt: null,
      lastOnlineAt: null,
      now: NOW,
    });
    expect(state.status).toBe('unlicensed');
    expect(state.entitlements).not.toContain('export');
    expect(state.entitlements).toContain('core');
  });

  it('reports an active subscription with a renewal date', () => {
    const state = evaluate({
      ...base,
      claims: claims(),
      tokenProblem: null,
      trialStartedAt: null,
      lastOnlineAt: NOW,
      now: NOW,
    });
    expect(state.status).toBe('active');
    expect(state.detail).toMatch(/renews/i);
    expect(state.entitlements).toContain('collabHosted');
  });

  it('labels a verified student term and applies its narrower limits', () => {
    const state = evaluate({
      ...base,
      claims: claims({
        program: 'student',
        deviceLimit: 2,
        profileLimit: 2,
        entitlements: ['core', 'export', 'marketplaceInstall', 'developerAuthoring'],
      }),
      tokenProblem: null,
      trialStartedAt: null,
      lastOnlineAt: NOW,
      now: NOW,
    });
    expect(state.status).toBe('active');
    expect(state.program).toBe('student');
    expect(state.deviceLimit).toBe(2);
    expect(state.profileLimit).toBe(2);
    expect(state.detail).toMatch(/Student Studio/);
    expect(statusChip(state)).toMatch(/^Student · \d+ days left$/);
  });

  it('asks a student to re-apply when the term lapses', () => {
    const state = evaluate({
      ...base,
      claims: claims({
        program: 'student',
        renewsAt: Math.floor((NOW - 2 * DAY) / 1000),
        exp: Math.floor((NOW + 20 * DAY) / 1000),
      }),
      tokenProblem: null,
      trialStartedAt: null,
      lastOnlineAt: NOW,
      now: NOW,
    });
    expect(state.status).toBe('grace');
    expect(state.detail).toMatch(/re-apply/i);
    expect(statusChip(state)).toMatch(/^Student · \d+ days left$/);
  });

  it('treats a lapsed renewal inside the token lifetime as grace', () => {
    const state = evaluate({
      ...base,
      claims: claims({
        renewsAt: Math.floor((NOW - 3 * DAY) / 1000),
        exp: Math.floor((NOW + 20 * DAY) / 1000),
      }),
      tokenProblem: null,
      trialStartedAt: null,
      lastOnlineAt: NOW,
      now: NOW,
    });
    expect(state.status).toBe('grace');
    expect(state.entitlements).toContain('export');
  });

  it('allows offline grace after the token expires, but not forever', () => {
    const recent = evaluate({
      ...base,
      claims: claims(),
      tokenProblem: 'expired',
      trialStartedAt: null,
      lastOnlineAt: NOW - 2 * DAY,
      now: NOW,
    });
    expect(recent.status).toBe('grace');
    expect(recent.daysLeft).toBe(12);

    const stale = evaluate({
      ...base,
      claims: claims(),
      tokenProblem: 'expired',
      trialStartedAt: null,
      lastOnlineAt: NOW - 40 * DAY,
      now: NOW,
    });
    expect(stale.status).toBe('expired');
    expect(stale.entitlements).toEqual(['core']);
  });

  it('refuses a token that belongs to another device', () => {
    const state = evaluate({
      ...base,
      claims: claims(),
      tokenProblem: 'device_mismatch',
      trialStartedAt: null,
      lastOnlineAt: NOW,
      now: NOW,
    });
    expect(state.status).toBe('invalid');
    expect(state.entitlements).toEqual(['core']);
  });

  it('honours a server-side revocation', () => {
    const state = evaluate({
      ...base,
      claims: claims(),
      tokenProblem: null,
      serverProblem: 'revoked',
      trialStartedAt: null,
      lastOnlineAt: NOW,
      now: NOW,
    });
    expect(state.status).toBe('revoked');
    expect(state.entitlements).toEqual(['core']);
  });

  it('marks a perpetual license as owned without a renewal date', () => {
    const state = evaluate({
      ...base,
      claims: claims({ mode: 'perpetual', renewsAt: null, exp: Math.floor((NOW + 400 * DAY) / 1000) }),
      tokenProblem: null,
      trialStartedAt: null,
      lastOnlineAt: NOW,
      now: NOW,
    });
    expect(state.status).toBe('active');
    expect(state.detail).toMatch(/owned/i);
    expect(state.mode).toBe('perpetual');
  });
});
