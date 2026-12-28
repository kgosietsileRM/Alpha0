import { readFileSync } from 'node:fs';

/**
 * The catalogue is the product's single source of truth. Prices live in
 * /pricing/catalog.json next to the plan rules so that the website, the app and
 * this service can never drift apart silently.
 */
const catalogueUrl = new URL('../../../pricing/catalog.json', import.meta.url);
export const catalog = JSON.parse(readFileSync(catalogueUrl, 'utf8'));

if (!Array.isArray(catalog.plans) || catalog.plans.length === 0) {
  throw new Error('pricing/catalog.json must contain at least one plan');
}

export const plans = new Map(catalog.plans.map((plan) => [plan.id, plan]));
export const features = new Map(catalog.features.map((feature) => [feature.id, feature]));
export const subscriptionOnly = new Set(
  catalog.features.filter((feature) => feature.subscriptionOnly).map((feature) => feature.id)
);
export const billingModes = ['perpetual', 'annual', 'monthly'];

export function planById(planId) {
  const plan = plans.get(String(planId ?? ''));
  if (!plan) throw new HttpError(400, 'unknown_plan', `Unknown plan "${planId}".`);
  return plan;
}

export function normaliseEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'invalid_email', 'Enter the email address the license was bought with.');
  }
  return email;
}

export function entitlementsFor(planId, mode) {
  const plan = planById(planId);
  return plan.entitlements.filter((id) => mode !== 'perpetual' || !subscriptionOnly.has(id));
}

export function seatsFor(planId, seats) {
  const plan = planById(planId);
  const value = Number(seats ?? plan.seats);
  if (!Number.isInteger(value) || value < 1 || value > 500) {
    throw new HttpError(400, 'invalid_seats', 'Seat counts must be whole numbers.');
  }
  if (plan.id !== 'team') {
    if (value !== 1) {
      throw new HttpError(400, 'invalid_seats', `${plan.name} is licensed to one person. Choose Studio Team for multiple seats.`);
    }
    return 1;
  }
  const minimum = catalog.policy.minTeamSeats;
  if (value < minimum) {
    throw new HttpError(400, 'invalid_seats', `Studio Team needs at least ${minimum} seats.`);
  }
  return value;
}

export function deviceLimitFor(planId, seats) {
  const plan = planById(planId);
  if (plan.devicesPerSeat) return plan.devicesPerSeat * seats;
  return plan.devices;
}

/** Amount in major currency units (e.g. 35 USD), computed only on the server. */
export function amountFor(planId, billing, seats = 1) {
  const plan = planById(planId);
  if (!plan.billing.includes(billing)) {
    throw new HttpError(400, 'unsupported_billing', `${plan.name} is not sold ${billing === 'perpetual' ? 'as a one-off purchase' : billing}.`);
  }
  const count = seatsFor(planId, seats);
  if (billing === 'perpetual') return round(plan.prices.perpetual);
  if (billing === 'annual') {
    // Per-seat prices are quoted per month; a yearly invoice covers 12 of them.
    if (plan.prices.annualPerSeat) return round(plan.prices.annualPerSeat * 12 * count);
    return round(plan.prices.annual);
  }
  if (plan.prices.monthlyPerSeat) return round(plan.prices.monthlyPerSeat * count);
  return round(plan.prices.monthly);
}

export function periodEnd(from, billing) {
  const date = new Date(from);
  if (billing === 'annual') date.setUTCFullYear(date.getUTCFullYear() + 1);
  else if (billing === 'monthly') date.setUTCMonth(date.getUTCMonth() + 1);
  else return null;
  return date;
}

export function addMonths(from, months) {
  const date = new Date(from);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date;
}

export function round(value) {
  return Math.round(value * 100) / 100;
}

export class HttpError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
