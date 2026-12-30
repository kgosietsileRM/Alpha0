import { describe, expect, it } from 'vitest';
import { licenseAttention } from '@/app/attention';
import type { Evaluation } from '@/licensing/types';

const ev = (patch: Partial<Evaluation>): Evaluation => ({
  status: 'active',
  detail: '',
  entitlements: [],
  plan: 'studio',
  mode: 'annual',
  program: null,
  daysLeft: null,
  expiresAt: null,
  updatesUntil: null,
  deviceLimit: 1,
  profileLimit: 1,
  ...patch,
});

describe('licenseAttention', () => {
  it('needs no badge while the license is active', () => {
    expect(licenseAttention(ev({ status: 'active' }))).toBeNull();
  });
  it('warns during trial with the days left as pill text', () => {
    const a = licenseAttention(ev({ status: 'trial', daysLeft: 12 }));
    expect(a?.tone).toBe('warn');
    expect(a?.pill).toBe('12d');
    expect(a?.label).toContain('Trial');
  });
  it('warns during offline/subscription grace', () => {
    const a = licenseAttention(ev({ status: 'grace', daysLeft: 3 }));
    expect(a?.tone).toBe('warn');
    expect(a?.pill).toBe('3d');
  });
  it('alerts on broken license states', () => {
    for (const status of ['expired', 'revoked', 'invalid', 'unlicensed'] as const) {
      const a = licenseAttention(ev({ status }));
      expect(a?.tone).toBe('alert');
      expect(a?.pill).toBeUndefined();
    }
  });
});
