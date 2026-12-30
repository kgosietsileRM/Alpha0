/**
 * Pricing maths shared by the page and its tests.
 *
 * The authoritative data lives in ../pricing/catalog.json (copied to
 * ./catalog.json for deployment). The fallback below keeps the page's pricing
 * interactive if fetch() is blocked or the JSON copy is missing, and is
 * checked for parity by test/site.test.mjs.
 */
export const FALLBACK_CATALOG = {
  plans: [
    {
      id: 'personal',
      name: 'Personal',
      prices: { perpetual: 69, annual: 35, monthly: 4.5 },
    },
    {
      id: 'studio',
      name: 'Studio',
      prices: { perpetual: 179, annual: 109, monthly: 12.9 },
    },
    {
      id: 'team',
      name: 'Studio Team',
      prices: { annualPerSeat: 9, monthlyPerSeat: 11 },
    },
  ],
};

export function money(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function planById(catalog, planId) {
  return catalog?.plans?.find((plan) => plan.id === planId) ?? null;
}

export function savingPercent(plan) {
  const monthly = plan.prices.monthly ?? plan.prices.monthlyPerSeat;
  const annual = plan.prices.annual ?? plan.prices.annualPerSeat;
  if (!monthly || !annual) return 0;
  const annualYear = plan.prices.annualPerSeat ? annual * 12 : annual;
  return Math.round(((monthly * 12 - annualYear) / (monthly * 12)) * 100);
}

/**
 * Per-seat prices are quoted *per month* on both billing periods; flat prices
 * are the amount actually charged for that period. Multiplying per-seat annual
 * prices by 12 is the pitfall this function exists to contain.
 */
export function priceFor(catalog, planId, billing, seats = 1) {
  const plan = planById(catalog, planId);
  if (!plan) return null;
  const isTeam = Boolean(plan.prices.annualPerSeat ?? plan.prices.monthlyPerSeat);
  const annualUnit = plan.prices.annualPerSeat ?? plan.prices.annual;
  const monthlyUnit = plan.prices.monthlyPerSeat ?? plan.prices.monthly;
  const count = Math.max(1, Math.round(seats));

  if (billing === 'annual') {
    return {
      amount: annualUnit,
      period: isTeam ? '/ seat / month' : '/ year',
      total: isTeam ? annualUnit * 12 * count : annualUnit,
      note: isTeam
        ? `${money(annualUnit * 12 * count)} billed yearly for ${count} seat${count === 1 ? '' : 's'}`
        : `Billed yearly · about ${money(annualUnit / 12)}/month`,
    };
  }
  return {
    amount: monthlyUnit,
    period: isTeam ? '/ seat / month' : '/ month',
    total: isTeam ? monthlyUnit * count : monthlyUnit,
    note: isTeam
      ? `${money(monthlyUnit * count)} per month for ${count} seat${count === 1 ? '' : 's'}`
      : 'Billed monthly · cancel any time',
  };
}

/** The amount shown in the order summary, including its cadence. */
export function orderTotal(catalog, planId, billing, seats = 1) {
  const plan = planById(catalog, planId);
  if (!plan) return null;
  if (billing === 'perpetual') {
    return plan.prices.perpetual ? `${money(plan.prices.perpetual)} once` : null;
  }
  const price = priceFor(catalog, planId, billing, seats);
  return `${money(price.total)}${billing === 'annual' ? ' / year' : ' / month'}`;
}
