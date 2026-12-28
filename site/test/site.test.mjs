import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { FALLBACK_CATALOG, money, orderTotal, priceFor, savingPercent } from '../pricing.js';

const root = new URL('../', import.meta.url);
const repo = new URL('../../', import.meta.url);

const read = (url) => readFile(url, 'utf8');
const json = async (url) => JSON.parse(await read(url));

const catalog = await json(new URL('catalog.json', root));
const html = await read(new URL('index.html', root));
const legal = await read(new URL('legal.html', root));
const config = await read(new URL('site.config.js', root));

test('the deployed catalog is the authoritative copy', async () => {
  const source = await json(new URL('pricing/catalog.json', repo));
  assert.deepEqual(catalog, source);
  assert.equal(catalog.currency, 'USD');
  assert.equal(catalog.plans.length, 3);
});

test('the student offer matches the catalog policy', () => {
  const months = catalog.policy.studentFreeMonths;
  assert.equal(months, 24);
  assert.ok(html.includes(`id="students"`));
  assert.match(html, /Two years of Studio\. No charge\./);
  assert.match(html, new RegExp(`${months} months free`));
  assert.match(html, /two 12-month Studio terms/);
  assert.match(html, /education@alpha0\.studio/);
  assert.doesNotMatch(html, /Verified students, teachers and non-profits get 50% off/);
  assert.match(legal, /free Studio license for up to 24 months/);
  assert.doesNotMatch(legal, /students, teachers and registered non-profit organisations receive 50%/);
});

test('the trial is three months for Personal and Studio', () => {
  assert.equal(catalog.trial.days, 90);
  assert.deepEqual(catalog.trial.planIds, ['personal', 'studio']);
  assert.match(html, /3-month trial for Personal &amp; Studio/);
  assert.match(html, /How long is the trial\?/);
  assert.doesNotMatch(html, /14-day Studio trial/);
});

test('fallback prices match the catalog', () => {
  for (const fallback of FALLBACK_CATALOG.plans) {
    const plan = catalog.plans.find((entry) => entry.id === fallback.id);
    assert.ok(plan, `missing ${fallback.id}`);
    assert.equal(plan.name, fallback.name);
    assert.deepEqual(plan.prices, fallback.prices);
  }
  assert.equal(FALLBACK_CATALOG.plans.length, catalog.plans.length);
});

test('per-seat annual prices are quoted per month', () => {
  const annual = priceFor(catalog, 'team', 'annual', 3);
  assert.equal(annual.amount, 9);
  assert.equal(annual.total, 324);
  assert.equal(annual.period, '/ seat / month');
  assert.match(annual.note, /\$324 billed yearly for 3 seats/);

  const monthly = priceFor(catalog, 'team', 'monthly', 5);
  assert.equal(monthly.amount, 11);
  assert.equal(monthly.total, 55);
  assert.match(monthly.note, /\$55 per month for 5 seats/);
});

test('flat plans keep their advertised cadence', () => {
  const studio = priceFor(catalog, 'studio', 'annual', 1);
  assert.equal(studio.amount, 109);
  assert.equal(studio.total, 109);
  assert.equal(studio.period, '/ year');
  assert.match(studio.note, /about \$9\.08\/month/);

  const personal = priceFor(catalog, 'personal', 'monthly', 1);
  assert.equal(personal.amount, 4.5);
  assert.equal(personal.total, 4.5);
  assert.equal(personal.period, '/ month');
  assert.equal(orderTotal(catalog, 'personal', 'monthly'), '$4.50 / month');
});

test('order totals cover every plan and cadence', () => {
  assert.equal(orderTotal(catalog, 'personal', 'annual'), '$35 / year');
  assert.equal(orderTotal(catalog, 'studio', 'annual'), '$109 / year');
  assert.equal(orderTotal(catalog, 'studio', 'perpetual'), '$179 once');
  assert.equal(orderTotal(catalog, 'personal', 'perpetual'), '$69 once');
  assert.equal(orderTotal(catalog, 'team', 'annual', 3), '$324 / year');
  assert.equal(orderTotal(catalog, 'team', 'annual', 4), '$432 / year');
  // Studio Team is subscription-only.
  assert.equal(orderTotal(catalog, 'team', 'perpetual', 3), null);
});

test('savings are honest', () => {
  assert.equal(savingPercent(catalog.plans.find((plan) => plan.id === 'personal')), 35);
  assert.equal(savingPercent(catalog.plans.find((plan) => plan.id === 'studio')), 30);
  assert.equal(savingPercent(catalog.plans.find((plan) => plan.id === 'team')), 18);
  assert.equal(money(4.5), '$4.50');
  assert.equal(money(9), '$9');
  assert.equal(money(324), '$324');
});

test('every pricing hook in the markup points at a real plan', () => {
  const ids = new Set(catalog.plans.map((plan) => plan.id));
  for (const [, id] of html.matchAll(/data-amount="([^"]+)"/g)) assert.ok(ids.has(id), `amount ${id}`);
  for (const [, id] of html.matchAll(/data-own="([^"]+)"/g)) assert.ok(ids.has(id), `own ${id}`);
  for (const [, id] of html.matchAll(/data-buy="([^"]+)"/g)) assert.ok(ids.has(id), `buy ${id}`);
  const buyModes = new Set([...html.matchAll(/data-buy="[^"]+" data-mode="([^"]+)"/g)].map((match) => match[1]));
  assert.deepEqual([...buyModes].sort(), ['annual', 'perpetual']);
});

test('the site markets every platform and the one-key promise', () => {
  for (const platform of ['macOS', 'Windows', 'Linux', 'iOS', 'Android']) {
    assert.match(html, new RegExp(`data-platform="${platform}"`));
    assert.match(html, new RegExp(`data-download="${platform}"`));
  }
  assert.match(html, /One license · five platforms/);
  assert.match(html, /All five platforms, one key/);
  assert.match(html, /device fingerprint/);
  assert.match(html, /MAC address/);
  assert.match(html, /License &amp; plans/);
});

test('deploy config lists every download slot exactly once', () => {
  for (const platform of ['macOS', 'Windows', 'Linux', 'iOS', 'Android']) {
    assert.match(config, new RegExp(`\\b${platform}:`));
  }
  assert.match(config, /releaseStage: 'prelaunch'/);
  assert.match(config, /catalogUrl: '\.\/catalog\.json'/);
});

test('the static site never calls a local service', async () => {
  const scripts = await Promise.all(['main.js', 'pricing.js'].map((file) => read(new URL(file, root))));
  for (const source of [html, config, ...scripts]) {
    assert.doesNotMatch(source, /https?:\/\/(localhost|127\.0\.0\.1)/);
  }
});

test('legal page covers license, sale terms and privacy', async () => {
  const legal = await read(new URL('legal.html', root));
  for (const anchor of ['license', 'terms', 'privacy', 'contact']) {
    assert.match(legal, new RegExp(`id="${anchor}"`));
  }
  assert.match(legal, /device identifier/);
  assert.match(legal, /do not collect/);
  assert.match(legal, /14 days/);
});
