import { create } from 'zustand';
import { readLocal, storeLocal } from '@/studio/settings';
import {
  LicenseApiError,
  activateLicense,
  deactivateDevice,
  defaultApiBase,
  friendlyLicenseError,
  normaliseApiBase,
  validateLicense,
} from './api';
import { getDeviceIdentity } from './device';
import { isLicenseKeyShaped, normaliseLicenseKey } from './keys';
import { evaluate, type ServerProblem } from './status';
import { verifyLicenseToken } from './token';
import type {
  ActivationResponse,
  DeviceIdentity,
  Evaluation,
  FeatureId,
  LicenseClaims,
  LicenseDevice,
  LicenseSummary,
  PlanId,
  TokenProblem,
} from './types';

const LICENSE_KEY = 'alpha0.license.v1';
const TRIAL_KEY = 'alpha0.license.trial.v1';
const API_KEY = 'alpha0.license.api.v1';
const CHECK_INTERVAL = 20 * 60 * 60 * 1000;

interface StoredLicense {
  email?: string;
  key?: string;
  token?: string | null;
  lastOnlineAt?: number | null;
  devices?: LicenseDevice[];
}

interface LicenseState {
  ready: boolean;
  busy: boolean;
  device: DeviceIdentity | null;
  email: string;
  key: string;
  token: string | null;
  claims: LicenseClaims | null;
  tokenProblem: TokenProblem;
  serverProblem: ServerProblem;
  license: LicenseSummary | null;
  devices: LicenseDevice[];
  trialStartedAt: number | null;
  lastOnlineAt: number | null;
  lastAttemptAt: number | null;
  apiBase: string;
  error: string | null;
  status: Evaluation['status'];
  evaluation: Evaluation;
  entitlements: FeatureId[];
  init: () => Promise<void>;
  activate: (input: { email: string; key: string; deviceName: string }) => Promise<boolean>;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  deactivateSelf: () => Promise<boolean>;
  removeDevice: (deviceId: string) => Promise<boolean>;
  signOut: () => void;
  setApiBase: (value: string) => boolean;
  recompute: () => void;
}

const emptyEvaluation = evaluate({
  claims: null,
  tokenProblem: null,
  serverProblem: null,
  deviceId: null,
  trialStartedAt: null,
  lastOnlineAt: null,
});

let initialising: Promise<void> | null = null;
let clockStarted = false;

export const useLicense = create<LicenseState>((set, get) => ({
  ready: false,
  busy: false,
  device: null,
  email: '',
  key: '',
  token: null,
  claims: null,
  tokenProblem: null,
  serverProblem: null,
  license: null,
  devices: [],
  trialStartedAt: null,
  lastOnlineAt: null,
  lastAttemptAt: null,
  apiBase: defaultApiBase(),
  error: null,
  status: emptyEvaluation.status,
  evaluation: emptyEvaluation,
  entitlements: emptyEvaluation.entitlements,

  init: async () => {
    if (get().ready) return;
    initialising ??= (async () => {
      const stored = (readLocal(LICENSE_KEY) ?? {}) as StoredLicense;
      const trial = readLocal(TRIAL_KEY) as { startedAt?: number } | null;
      let apiBase = defaultApiBase();
      try {
        const savedBase = (readLocal(API_KEY) as { base?: string } | null)?.base;
        if (savedBase) apiBase = normaliseApiBase(savedBase);
      } catch {
        /* keep the default */
      }
      const device = await getDeviceIdentity();
      let trialStartedAt = typeof trial?.startedAt === 'number' ? trial.startedAt : null;
      if (trialStartedAt === null) {
        trialStartedAt = Date.now();
        storeLocal(TRIAL_KEY, { startedAt: trialStartedAt });
      }
      set({
        device,
        apiBase,
        email: typeof stored.email === 'string' ? stored.email : '',
        key: typeof stored.key === 'string' ? stored.key : '',
        token: typeof stored.token === 'string' ? stored.token : null,
        lastOnlineAt: typeof stored.lastOnlineAt === 'number' ? stored.lastOnlineAt : null,
        devices: Array.isArray(stored.devices) ? stored.devices : [],
        trialStartedAt,
        ready: true,
      });

      const verified = await verifyLicenseToken(get().token, device.id);
      set({
        claims: verified.claims ?? null,
        tokenProblem: verified.status === 'valid' ? null : verified.status,
      });
      get().recompute();

      if (get().token && Date.now() - (get().lastOnlineAt ?? 0) > CHECK_INTERVAL) {
        void get().refresh({ silent: true });
      }
      startClock(get);
    })();
    return initialising;
  },

  activate: async ({ email, key, deviceName }) => {
    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      set({ error: 'Enter the email address the license was bought with.' });
      return false;
    }
    const cleanKey = normaliseLicenseKey(key);
    if (!isLicenseKeyShaped(cleanKey)) {
      set({ error: 'That license key is not valid. Check for typos or paste the whole key.' });
      return false;
    }
    const device = get().device ?? (await getDeviceIdentity());
    set({ busy: true, error: null, device });
    try {
      const response = await activateLicense(
        {
          email: cleanEmail.toLowerCase(),
          key: cleanKey,
          device,
          deviceName: deviceName.trim() || device.name,
        },
        get().apiBase
      );
      await adopt(set, get, response, { email: cleanEmail.toLowerCase(), key: cleanKey });
      return true;
    } catch (error) {
      set({ error: friendlyLicenseError(error) });
      return false;
    } finally {
      set({ busy: false });
    }
  },

  refresh: async (options = {}) => {
    const { key, email, device, busy, apiBase } = get();
    if (busy || !key || !email || !device) return;
    set({ busy: true, ...(options.silent ? {} : { error: null }) });
    try {
      const response = await validateLicense({ key, email, deviceId: device.id }, apiBase);
      await adopt(set, get, response, { email, key });
    } catch (error) {
      set({ lastAttemptAt: Date.now() });
      if (error instanceof LicenseApiError) {
        if (error.code === 'license_inactive') {
          set({ serverProblem: 'revoked', error: 'This license is no longer active.' });
        } else if (error.code === 'subscription_expired') {
          set({ serverProblem: 'expired', error: 'The subscription has ended. Renew it to keep exporting.' });
        } else if (error.code === 'license_not_found' || error.code === 'email_mismatch') {
          set({ serverProblem: 'not_found', error: error.message });
        } else if (!options.silent && error.code !== 'network') {
          set({ error: friendlyLicenseError(error) });
        }
        // Network failures are expected offline: the signed token keeps working
        // until its offline grace window runs out.
      } else if (!options.silent) {
        set({ error: friendlyLicenseError(error) });
      }
      get().recompute();
    } finally {
      set({ busy: false });
    }
  },

  deactivateSelf: async () => {
    const { key, email, device } = get();
    if (!key || !email || !device) return false;
    set({ busy: true, error: null });
    try {
      const response = await deactivateDevice({ key, email, deviceId: device.id }, get().apiBase);
      set({
        token: null,
        claims: null,
        tokenProblem: null,
        serverProblem: null,
        license: null,
        devices: response.devices ?? [],
      });
      persist(get());
      get().recompute();
      return true;
    } catch (error) {
      set({ error: friendlyLicenseError(error) });
      return false;
    } finally {
      set({ busy: false });
    }
  },

  removeDevice: async (deviceId) => {
    const { key, email, device } = get();
    if (!key || !email) return false;
    set({ busy: true, error: null });
    try {
      const response = await deactivateDevice({ key, email, deviceId }, get().apiBase);
      const removedSelf = device?.id === deviceId;
      set({
        devices: response.devices ?? [],
        ...(removedSelf
          ? {
              token: null,
              claims: null,
              tokenProblem: null,
              serverProblem: null,
              license: null,
            }
          : {}),
      });
      persist(get());
      get().recompute();
      return true;
    } catch (error) {
      set({ error: friendlyLicenseError(error) });
      return false;
    } finally {
      set({ busy: false });
    }
  },

  signOut: () => {
    set({
      email: '',
      key: '',
      token: null,
      claims: null,
      tokenProblem: null,
      serverProblem: null,
      license: null,
      devices: [],
      lastOnlineAt: null,
      error: null,
    });
    persist(get());
    get().recompute();
  },

  setApiBase: (value) => {
    try {
      const base = normaliseApiBase(value);
      set({ apiBase: base, error: null });
      storeLocal(API_KEY, { base });
      return true;
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'That address is not valid.' });
      return false;
    }
  },

  recompute: () => {
    const state = get();
    const evaluation = evaluate({
      claims: state.claims,
      tokenProblem: state.tokenProblem,
      serverProblem: state.serverProblem,
      deviceId: state.device?.id ?? null,
      trialStartedAt: state.trialStartedAt,
      lastOnlineAt: state.lastOnlineAt,
    });
    set({ evaluation, status: evaluation.status, entitlements: evaluation.entitlements });
  },
}));

async function adopt(
  set: (partial: Partial<LicenseState>) => void,
  get: () => LicenseState,
  response: ActivationResponse,
  credentials: { email: string; key: string }
) {
  const verified = await verifyLicenseToken(response.token, get().device?.id);
  set({
    email: credentials.email,
    key: credentials.key,
    token: response.token,
    claims: verified.claims ?? response.claims,
    tokenProblem: verified.status === 'valid' ? null : verified.status,
    license: response.license,
    devices: response.devices ?? response.license.devices ?? [],
    lastOnlineAt: Date.now(),
    lastAttemptAt: Date.now(),
    serverProblem: null,
    error:
      verified.status === 'valid' || verified.status === 'unsupported'
        ? null
        : `The license was accepted online but this build could not verify its signature (${verified.reason ?? verified.status}).`,
  });
  persist(get());
  get().recompute();
}

function persist(state: LicenseState) {
  storeLocal(LICENSE_KEY, {
    email: state.email,
    key: state.key,
    token: state.token,
    lastOnlineAt: state.lastOnlineAt,
    devices: state.devices,
  } satisfies StoredLicense);
}

function startClock(get: () => LicenseState) {
  if (clockStarted || typeof window === 'undefined') return;
  clockStarted = true;
  window.setInterval(() => {
    const state = get();
    state.recompute();
    if (state.token && Date.now() - (state.lastOnlineAt ?? 0) > CHECK_INTERVAL && navigator.onLine) {
      void state.refresh({ silent: true });
    }
  }, 5 * 60_000);
  window.addEventListener('online', () => {
    if (get().token) void get().refresh({ silent: true });
  });
}

export function initLicense(): Promise<void> {
  return useLicense.getState().init();
}

export const can = (feature: FeatureId): boolean =>
  useLicense.getState().entitlements.includes(feature);

export const currentProfileLimit = (): number => useLicense.getState().evaluation.profileLimit;

export const currentPlan = (): PlanId | null => useLicense.getState().evaluation.plan;

export const useFeature = (feature: FeatureId): boolean =>
  useLicense((state) => state.entitlements.includes(feature));

export const useLicenseStatus = () => useLicense((state) => state.status);
export const useEvaluation = () => useLicense((state) => state.evaluation);
