/** Shared license vocabulary. The catalog in /pricing/catalog.json is the
 * source of truth; plans.ts mirrors it and a unit test keeps the two aligned. */
export type PlanId = 'personal' | 'studio' | 'team';
export type BillingMode = 'perpetual' | 'annual' | 'monthly';
export type FeatureId =
  | 'core'
  | 'export'
  | 'marketplaceInstall'
  | 'developerAuthoring'
  | 'collaboration'
  | 'collabHosted'
  | 'prioritySupport'
  | 'adminConsole';

export type LicenseStatus = 'trial' | 'active' | 'grace' | 'expired' | 'revoked' | 'invalid' | 'unlicensed';

export type TokenProblem = 'invalid' | 'expired' | 'unsupported' | 'device_mismatch' | null;

export interface LicenseClaims {
  v: number;
  iss: string;
  aud: string;
  sub: string;
  email: string;
  plan: PlanId;
  mode: BillingMode;
  seats: number;
  deviceLimit: number;
  deviceId: string;
  deviceName?: string;
  entitlements: FeatureId[];
  program?: 'student' | null;
  profileLimit?: number;
  updatesUntil: number | null;
  renewsAt: number | null;
  keyHint: string;
  iat: number;
  exp: number;
}

export interface LicenseDevice {
  id: string;
  name: string;
  platform: string;
  os?: string;
  activatedAt: string;
  lastSeenAt: string;
}

export interface LicenseSummary {
  id: string;
  planId: PlanId;
  planName: string;
  mode: BillingMode;
  seats: number;
  status: string;
  email: string;
  keyHint: string;
  updatesUntil: string | null;
  expiresAt: string | null;
  renewing: boolean;
  createdAt: string;
  deviceLimit: number;
  entitlements: FeatureId[];
  program?: 'student' | null;
  studentMonths?: number;
  currentDeviceId?: string | null;
  devices: LicenseDevice[];
}

export interface ActivationResponse {
  token: string;
  claims: LicenseClaims;
  license: LicenseSummary;
  devices: LicenseDevice[];
}

export interface DeviceIdentity {
  /** Stable, privacy-preserving device id (hex). This is what the server binds. */
  id: string;
  installId: string;
  name: string;
  platform: 'macOS' | 'Windows' | 'Linux' | 'iOS' | 'Android' | 'Web';
  os: string;
  arch?: string;
  fingerprint: string;
  /** Local-only hints. Never sent raw; the server only ever sees id + name. */
  signals: { machineId: string | null; macCount: number; userAgent: string };
}

export interface Evaluation {
  status: LicenseStatus;
  detail: string;
  entitlements: FeatureId[];
  plan: PlanId | null;
  mode: BillingMode | null;
  program: 'student' | null;
  daysLeft: number | null;
  expiresAt: number | null;
  updatesUntil: number | null;
  deviceLimit: number;
  profileLimit: number;
}

export interface TrialRecord {
  startedAt: number;
}
