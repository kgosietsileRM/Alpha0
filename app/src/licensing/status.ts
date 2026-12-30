import { POLICY, TRIAL_DAYS, deviceLimitFor, planById, profileLimitFor, trialEntitlements } from './plans';
import type { Evaluation, FeatureId, LicenseClaims, LicenseStatus, TokenProblem } from './types';

export type ServerProblem = 'revoked' | 'expired' | 'not_found' | null;

export interface EvaluationInput {
  claims: LicenseClaims | null;
  tokenProblem: TokenProblem;
  serverProblem: ServerProblem;
  deviceId: string | null;
  trialStartedAt: number | null;
  lastOnlineAt: number | null;
  now?: number;
}

const DAY = 86_400_000;
const CORE: FeatureId[] = ['core'];

/** Days are rounded up so “1 day left” means the license still works today. */
const daysUntil = (timestamp: number, now: number) => Math.max(0, Math.ceil((timestamp - now) / DAY));

export function evaluate(input: EvaluationInput): Evaluation {
  const now = input.now ?? Date.now();
  const base: Evaluation = {
    status: 'unlicensed',
    detail: 'No license is active on this device.',
    entitlements: CORE,
    plan: null,
    mode: null,
    program: null,
    daysLeft: null,
    expiresAt: null,
    updatesUntil: null,
    deviceLimit: 1,
    profileLimit: 1,
  };

  if (input.claims) {
    const claims = input.claims;
    const plan = planById(claims.plan);
    const deviceLimit = claims.deviceLimit || deviceLimitFor(claims.plan, claims.seats ?? 1);
    const profileLimit = profileLimitFor(claims.plan, false);
    const owned: Evaluation = {
      ...base,
      plan: claims.plan,
      mode: claims.mode,
      program: claims.program === 'student' ? 'student' : null,
      entitlements: [...new Set<FeatureId>(['core', ...claims.entitlements])],
      deviceLimit,
      profileLimit: claims.profileLimit ?? profileLimit,
      updatesUntil: claims.updatesUntil ? claims.updatesUntil * 1000 : null,
      expiresAt: claims.renewsAt ? claims.renewsAt * 1000 : claims.exp * 1000,
    };

    if (input.serverProblem === 'revoked') {
      return {
        ...owned,
        status: 'revoked',
        entitlements: CORE,
        detail: 'This license was revoked. Contact support if that is unexpected.',
      };
    }
    if (input.serverProblem === 'expired') {
      return {
        ...owned,
        status: 'expired',
        entitlements: CORE,
        detail: 'The subscription ended. Renew it to keep exporting.',
      };
    }
    if (input.tokenProblem === 'invalid' || input.tokenProblem === 'device_mismatch') {
      return {
        ...owned,
        status: 'invalid',
        entitlements: CORE,
        detail:
          input.tokenProblem === 'device_mismatch'
            ? 'This license is bound to a different device. Deactivate it there or activate here.'
            : 'The stored license could not be verified. Activate this device again.',
      };
    }
    if (input.tokenProblem === 'unsupported') {
      // No WebCrypto (portable file:// builds): trust only a very recent
      // online check rather than accepting unsigned claims forever.
      if (input.lastOnlineAt && now - input.lastOnlineAt < DAY) {
        return {
          ...owned,
          status: 'active',
          detail: 'Active · verified online recently (offline signatures unavailable in this build).',
          daysLeft: null,
        };
      }
      return {
        ...owned,
        status: 'expired',
        entitlements: CORE,
        detail: 'Reconnect to the license server to confirm this license.',
      };
    }
    if (input.tokenProblem === 'expired') {
      const offlineLeft = input.lastOnlineAt
        ? daysUntil(input.lastOnlineAt + POLICY.offlineDays * DAY, now)
        : 0;
      if (offlineLeft > 0) {
        return {
          ...owned,
          status: 'grace',
          detail: `Offline grace · ${offlineLeft} day${offlineLeft === 1 ? '' : 's'} left. Reconnect to refresh.`,
          daysLeft: offlineLeft,
        };
      }
      return {
        ...owned,
        status: 'expired',
        entitlements: CORE,
        detail: 'The offline grace period ended. Reconnect or renew to keep exporting.',
      };
    }

    if (claims.renewsAt && claims.renewsAt * 1000 <= now) {
      const graceEnd = Math.max(claims.exp * 1000, claims.renewsAt * 1000 + POLICY.graceDays * DAY);
      const graceDays = daysUntil(graceEnd, now);
      return {
        ...owned,
        status: 'grace',
        detail:
          owned.program === 'student'
            ? `Student term ended ${shortDate(new Date(claims.renewsAt * 1000))} · re-apply to keep Studio.`
            : `Renewal due · license remains usable for ${graceDays} more day${graceDays === 1 ? '' : 's'}.`,
        daysLeft: graceDays,
        expiresAt: graceEnd,
      };
    }

    const perpetual = claims.mode === 'perpetual';
    const renewal = claims.renewsAt ? new Date(claims.renewsAt * 1000) : null;
    const updates = claims.updatesUntil ? new Date(claims.updatesUntil * 1000) : null;
    if (owned.program === 'student') {
      return {
        ...owned,
        status: 'active',
        detail: `Student Studio term${renewal ? ` · ends ${shortDate(renewal)}` : ''}`,
        daysLeft: renewal ? daysUntil(renewal.getTime(), now) : null,
      };
    }
    return {
      ...owned,
      status: 'active',
      detail: perpetual
        ? `Owned${updates ? ` · updates until ${shortDate(updates)}` : ''}`
        : `${plan?.name ?? 'Studio'} · ${claims.mode === 'monthly' ? 'Monthly' : 'Annual'}${renewal ? ` · renews ${shortDate(renewal)}` : ''}`,
      daysLeft: renewal ? daysUntil(renewal.getTime(), now) : null,
    };
  }

  if (input.trialStartedAt) {
    const ends = input.trialStartedAt + TRIAL_DAYS * DAY;
    const left = daysUntil(ends, now);
    if (left > 0) {
      const plan = planById('studio')!;
      return {
        ...base,
        status: 'trial',
        detail: `${left} day${left === 1 ? '' : 's'} left in your Personal & Studio trial`,
        entitlements: trialEntitlements(),
        plan: 'studio',
        mode: 'annual',
        daysLeft: left,
        expiresAt: ends,
        deviceLimit: deviceLimitFor('studio', 1),
        profileLimit: plan.profileLimit,
      };
    }
  }

  return base;
}

export function shortDate(date: Date): string {
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

const STATUS_LABELS: Record<LicenseStatus, string> = {
  trial: 'Trial',
  active: 'Active',
  grace: 'Grace',
  expired: 'Expired',
  revoked: 'Revoked',
  invalid: 'Unverified',
  unlicensed: 'Not activated',
};

export function statusLabel(status: LicenseStatus): string {
  return STATUS_LABELS[status];
}

export function statusChip(evaluation: Evaluation): string {
  if (evaluation.status === 'trial')
    return `Trial · ${evaluation.daysLeft ?? 0} day${evaluation.daysLeft === 1 ? '' : 's'} left`;
  if ((evaluation.status === 'active' || evaluation.status === 'grace') && evaluation.program === 'student') {
    return `Student · ${evaluation.daysLeft ?? 0} day${evaluation.daysLeft === 1 ? '' : 's'} left`;
  }
  if (evaluation.status === 'active' && evaluation.plan) {
    return evaluation.mode === 'perpetual'
      ? `${planById(evaluation.plan)?.name ?? 'Alpha0'} · Owned`
      : `${planById(evaluation.plan)?.name ?? 'Alpha0'} · Active`;
  }
  if (evaluation.status === 'grace') return `Grace · ${evaluation.daysLeft ?? 0} days left`;
  return statusLabel(evaluation.status);
}

export function isWorkingStatus(status: LicenseStatus): boolean {
  return status === 'trial' || status === 'active' || status === 'grace';
}
