import type { BillingMode, FeatureId, PlanId } from './types';

export interface PlanFeature {
  id: FeatureId;
  name: string;
  description: string;
  subscriptionOnly?: boolean;
}

export interface Plan {
  id: PlanId;
  name: string;
  tagline: string;
  audience: string;
  seats: number;
  devices?: number;
  devicesPerSeat?: number;
  profileLimit: number;
  billing: BillingMode[];
  prices: {
    perpetual?: number;
    annual?: number;
    monthly?: number;
    annualPerSeat?: number;
    monthlyPerSeat?: number;
  };
  entitlements: FeatureId[];
  highlights: string[];
}

/**
 * Mirrors /pricing/catalog.json. `tests/unit/licensing.test.ts` fails if this
 * drifts from the catalog, so prices only ever need editing in one place.
 */
export const CURRENCY = 'USD';
// Three months, available to both Personal and Studio buyers. The trial grants
// the Studio superset so it covers every Personal tool as well.
export const TRIAL_DAYS = 90;
export const TRIAL_MONTHS = 3;
export const POLICY = {
  graceDays: 30,
  offlineDays: 14,
  refundDays: 14,
  includedUpdatesMonths: 12,
  majorUpgradeDiscountPercent: 40,
  educationDiscountPercent: 50,
  studentFreeMonths: 24,
  studentTermMonths: 12,
  studentDevices: 2,
  studentProfileLimit: 2,
  minTeamSeats: 3,
  platforms: ['macOS', 'iOS', 'Android', 'Windows', 'Linux'],
} as const;

export const FEATURES: PlanFeature[] = [
  {
    id: 'core',
    name: 'Edit, save and organise',
    description: 'Open, edit and save .a0 projects, templates and assets on this device.',
  },
  {
    id: 'export',
    name: 'Every export format',
    description: 'PNG, JPEG, PNG sequence ZIP with WAV, GIF, WAV, exposure-sheet CSV and project formats.',
  },
  {
    id: 'marketplaceInstall',
    name: 'Install plugins and node packs',
    description: 'Review and install local .a0x panels, creative packages and .and node definitions.',
  },
  {
    id: 'developerAuthoring',
    name: 'Developer authoring',
    description: 'Build panel and creative graphs, expose plugin controls and package .a0x plugins.',
  },
  {
    id: 'collaboration',
    name: 'Local collaboration',
    description: 'Multiple local profiles, shared templates and clean hand-off on a shared machine.',
  },
  {
    id: 'collabHosted',
    name: 'Hosted review',
    description:
      'Review links, comments and version history for people who are not at your desk. Rolling out with Studio subscriptions.',
    subscriptionOnly: true,
  },
  {
    id: 'prioritySupport',
    name: 'Priority support',
    description: 'Email support with a one-business-day target response.',
  },
  {
    id: 'adminConsole',
    name: 'Team admin',
    description:
      'Central billing, seat management, pooled device slots and a shared plugin library. Rolling out with Studio Team.',
  },
];

export const PLANS: Plan[] = [
  {
    id: 'personal',
    name: 'Personal',
    tagline: 'One creator. Every platform.',
    audience: 'Solo artists, hobbyists and independent creators',
    seats: 1,
    devices: 2,
    profileLimit: 1,
    billing: ['perpetual', 'annual', 'monthly'],
    prices: { perpetual: 69, annual: 35, monthly: 4.5 },
    entitlements: ['core', 'export', 'marketplaceInstall'],
    highlights: [
      'All five platforms with one license',
      '2 activated devices at a time',
      'Every export format, no watermark',
      'Perpetual option includes 12 months of updates',
      'Commercial work allowed',
    ],
  },
  {
    id: 'studio',
    name: 'Studio',
    tagline: 'The full toolkit for people who ship.',
    audience: 'Freelancers, small studios and plugin authors',
    seats: 1,
    devices: 4,
    profileLimit: 8,
    billing: ['perpetual', 'annual', 'monthly'],
    prices: { perpetual: 179, annual: 109, monthly: 12.9 },
    entitlements: [
      'core',
      'export',
      'marketplaceInstall',
      'developerAuthoring',
      'collaboration',
      'prioritySupport',
      'collabHosted',
    ],
    highlights: [
      'Everything in Personal',
      'Developer graph authoring and plugin packaging',
      'Up to 8 local profiles for shared machines',
      '4 activated devices at a time',
      'Hosted review and comments with a subscription (rolling out)',
      'Priority support',
    ],
  },
  {
    id: 'team',
    name: 'Studio Team',
    tagline: 'One license pool for the whole room.',
    audience: 'Studios and production teams of three or more',
    seats: 3,
    devicesPerSeat: 4,
    profileLimit: 24,
    billing: ['annual', 'monthly'],
    prices: { annualPerSeat: 9, monthlyPerSeat: 11 },
    entitlements: [
      'core',
      'export',
      'marketplaceInstall',
      'developerAuthoring',
      'collaboration',
      'prioritySupport',
      'collabHosted',
      'adminConsole',
    ],
    highlights: [
      'Everything in Studio, per seat',
      'Minimum 3 seats, billed per seat',
      'Central billing and seat management (rolling out)',
      '4 device slots per seat, pooled',
      'Shared plugin and template library (rolling out)',
      'Priority support',
    ],
  },
];

/** Features that only make sense while a subscription is active. */
export const SUBSCRIPTION_ONLY = new Set<FeatureId>(
  FEATURES.filter((feature) => feature.subscriptionOnly).map((feature) => feature.id)
);

export function planById(id: PlanId | string | null | undefined): Plan | null {
  return PLANS.find((plan) => plan.id === id) ?? null;
}

export function planName(id: PlanId | string | null | undefined): string {
  return planById(id)?.name ?? 'Alpha0';
}

export function entitlementsFor(plan: Plan, mode: BillingMode): FeatureId[] {
  return plan.entitlements.filter((id) => mode !== 'perpetual' || !SUBSCRIPTION_ONLY.has(id));
}

export function trialEntitlements(): FeatureId[] {
  // Studio is the superset of Personal, so this also covers Personal-only tools.
  const studio = planById('studio')!;
  return studio.entitlements.filter((id) => id !== 'adminConsole');
}

export function profileLimitFor(planId: PlanId | null, trial: boolean): number {
  if (trial) return planById('studio')!.profileLimit;
  const plan = planById(planId);
  return plan ? plan.profileLimit : 1;
}

export function deviceLimitFor(planId: PlanId, seats: number): number {
  const plan = planById(planId);
  if (!plan) return 1;
  if (plan.devicesPerSeat) return plan.devicesPerSeat * Math.max(1, seats);
  return plan.devices ?? 1;
}

/** Price per month for the annual plan, e.g. 35 → 2.92. */
export function monthlyEquivalent(plan: Plan, billing: 'annual' | 'monthly'): number {
  if (billing === 'monthly') return plan.prices.monthly ?? plan.prices.monthlyPerSeat ?? 0;
  // Per-seat annual prices are already quoted per month.
  if (plan.prices.annualPerSeat) return plan.prices.annualPerSeat;
  return (plan.prices.annual ?? 0) / 12;
}

export function annualSavingPercent(plan: Plan): number {
  const monthly = plan.prices.monthly ?? plan.prices.monthlyPerSeat;
  const annual = plan.prices.annual ?? plan.prices.annualPerSeat;
  if (!monthly || !annual) return 0;
  // Per-seat prices are monthly rates for both modes; flat annual prices are totals.
  const monthlyYear = monthly * 12;
  const annualYear = plan.prices.annualPerSeat ? annual * 12 : annual;
  return Math.round(((monthlyYear - annualYear) / monthlyYear) * 100);
}

export function money(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: CURRENCY,
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/** Amounts are computed server-side at checkout; this is only for display. */
export function displayPrice(plan: Plan, billing: BillingMode, seats = plan.seats): number {
  if (billing === 'perpetual') return plan.prices.perpetual ?? 0;
  if (billing === 'annual') {
    if (plan.prices.annualPerSeat) return plan.prices.annualPerSeat * 12 * seats;
    return plan.prices.annual ?? 0;
  }
  if (plan.prices.monthlyPerSeat) return plan.prices.monthlyPerSeat * seats;
  return plan.prices.monthly ?? 0;
}
