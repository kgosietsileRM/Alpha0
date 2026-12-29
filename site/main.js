import {
  FALLBACK_CATALOG,
  money,
  orderTotal,
  planById,
  priceFor,
  savingPercent,
} from './pricing.js';

const site = window.ALPHA0_SITE ?? {};
const state = {
  billing: 'annual',
  seats: 3,
  catalog: null,
  order: { planId: 'studio', billing: 'annual', seats: 1 },
};

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

/* Old links and bookmarks used the single-page hashes. Keep them working by
   forwarding to the real page before anything else renders. */
const legacyRoutes = {
  '#pricing': 'pricing.html#plans',
  '#licensing': 'licensing.html',
  '#faq': 'faq.html',
  '#features': 'features.html',
  '#workspaces': 'features.html#workspaces',
  '#platforms': 'platforms.html',
  '#students': 'pricing.html#students',
};
const onHomePage = location.pathname === '/' || /\/index\.html$/.test(location.pathname);
if (onHomePage && legacyRoutes[location.hash]) {
  try {
    const target = new URL(legacyRoutes[location.hash], location.href);
    target.search = location.search;
    location.replace(target);
  } catch {
    /* file:// and sandboxed frames may refuse navigation */
  }
}

/* ------------------------------------------------------------------ */
/* Catalog                                                           */
/* ------------------------------------------------------------------ */

async function loadCatalog() {
  try {
    const response = await fetch(site.catalogUrl ?? './catalog.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error(String(response.status));
    const catalog = await response.json();
    if (!Array.isArray(catalog.plans)) throw new Error('No plans');
    state.catalog = catalog;
    applyCatalog();
  } catch {
    // Static prices in the markup already match the catalog, so a missing or
    // blocked JSON copy only costs live recalculation, not the page.
    state.catalog = FALLBACK_CATALOG;
  }
}

function planSource(id) {
  return planById(state.catalog, id);
}

function applyCatalog() {
  const catalog = state.catalog;
  if (!catalog) return;
  for (const plan of catalog.plans) {
    const own = $('[data-own="' + plan.id + '"]');
    if (own && plan.prices.perpetual) own.textContent = money(plan.prices.perpetual);
  }
  const savings = catalog.plans
    .map((plan) => savingPercent(plan))
    .filter((value) => Number.isFinite(value) && value > 0);
  const badge = $('[data-saving]');
  if (badge && savings.length) badge.textContent = `save up to ${Math.max(...savings)}%`;
  renderPrices();
}

function renderPrices() {
  if (!state.catalog) return;
  for (const plan of ['personal', 'studio', 'team']) {
    const price = priceFor(state.catalog, plan, state.billing, state.seats);
    if (!price) continue;
    const amount = $('[data-amount="' + plan + '"]');
    const period = $('[data-period="' + plan + '"]');
    const note = $('[data-note="' + plan + '"]');
    if (amount) amount.textContent = money(price.amount);
    if (period) period.textContent = price.period;
    if (note) note.textContent = price.note;
  }
  const buyButtons = $$('[data-buy]:not([data-mode="perpetual"])');
  for (const button of buyButtons) button.dataset.mode = state.billing;
}

/* ------------------------------------------------------------------ */
/* Billing toggle & seats                                              */
/* ------------------------------------------------------------------ */

for (const button of $$('[data-billing]')) {
  button.addEventListener('click', () => {
    state.billing = button.dataset.billing;
    for (const other of $$('[data-billing]')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
    renderPrices();
  });
}

$('[data-seat-picker]')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-seats]');
  if (!button) return;
  state.seats = Math.min(60, Math.max(3, state.seats + Number(button.dataset.seats)));
  const output = $('[data-seats]');
  if (output) output.textContent = String(state.seats);
  renderPrices();
});

/* ------------------------------------------------------------------ */
/* Order dialog                                                        */
/* ------------------------------------------------------------------ */

const buyDialog = $('#buy-dialog');
const buyForm = $('[data-buy-form]');
let lastFocused = null;

function openDialog(dialog) {
  if (!dialog) return;
  lastFocused = document.activeElement;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
  if (lastFocused instanceof HTMLElement) lastFocused.focus({ preventScroll: true });
}

function openOrder(planId, billing) {
  const source = planSource(planId);
  if (!source) return;
  // Pricing dialogs only exist on pricing.html. Shared chrome scripts still
  // load on every page, so a stray ?plan= deep link must not throw there.
  if (!buyDialog || !$('[data-summary-plan]') || !$('[data-summary-devices]')) return;
  const mode = billing === 'perpetual' ? 'perpetual' : state.billing;
  const seats = planId === 'team' ? state.seats : 1;
  const total = orderTotal(state.catalog, planId, mode, seats);
  state.order = { planId, billing: mode, seats };

  const name = source.name;
  $('[data-summary-plan]').textContent = name + (planId === 'team' ? ` · ${seats} seats` : '');
  $('[data-summary-billing]').textContent =
    mode === 'perpetual'
      ? 'One-off purchase'
      : mode === 'annual'
        ? 'Annual subscription'
        : 'Monthly subscription';
  $('[data-summary-total]').textContent = total ?? '—';
  const devices =
    planId === 'team' ? '4 per seat (pooled)' : planId === 'studio' ? '4 devices' : '2 devices';
  $('[data-summary-devices]').textContent = devices;

  const includes = $('[data-summary-includes]');
  if (includes) {
    includes.textContent =
      mode === 'perpetual'
        ? `Includes 12 months of updates and keeps working forever. Hosted review is not included. 40% off future major versions.`
        : `All updates while active${planId === 'personal' ? '' : ', Developer tools'}${planId === 'team' ? ', team admin' : ''}. Cancel any time. 14-day money-back guarantee.`;
  }
  const title = $('#buy-title');
  if (title) title.textContent = site.releaseStage === 'live' ? 'Complete your purchase' : `Reserve ${name}`;
  const status = $('[data-dialog-status]');
  if (status) status.textContent = '';
  openDialog(buyDialog);
}

for (const button of $$('[data-buy]')) {
  button.addEventListener('click', () => {
    const planId = button.dataset.buy;
    const billing = button.dataset.mode ?? state.billing;
    openOrder(planId, billing);
  });
}

buyForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  if (site.releaseStage === 'live' && site.storeUrl) {
    const url = new URL(site.storeUrl);
    url.searchParams.set('plan', state.order.planId);
    url.searchParams.set('billing', state.order.billing);
    if (state.order.planId === 'team') url.searchParams.set('seats', String(state.order.seats));
    window.location.href = url.toString();
    return;
  }
  const email = buyForm.querySelector('input[name="email"]');
  if (!email?.checkValidity()) {
    email?.reportValidity();
    return;
  }
  const plan = planSource(state.order.planId);
  const summary = $('[data-summary-total]')?.textContent ?? '';
  const subject = `Reserve Alpha0 ${plan?.name ?? ''} · ${state.order.billing}`;
  const body = [
    `Hello Alpha0,`,
    ``,
    `Please reserve launch pricing for:`,
    `Plan: ${plan?.name ?? state.order.planId}`,
    `Billing: ${state.order.billing}`,
    state.order.planId === 'team' ? `Seats: ${state.order.seats}` : null,
    `Price: ${summary}`,
    ``,
    `I understand no payment is taken now and I will receive a checkout link at launch.`,
    ``,
    `Thanks,`,
  ]
    .filter((line) => line !== null)
    .join('\n');
  const mailto = `mailto:${site.salesEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const status = $('[data-dialog-status]');
  if (status) {
    status.textContent = `Opening your email app — send the message to reserve ${plan?.name ?? 'this plan'}. If nothing happens, write to ${site.salesEmail}.`;
  }
  window.location.href = mailto;
});

/* ------------------------------------------------------------------ */
/* Get Alpha0 + downloads                                              */
/* ------------------------------------------------------------------ */

const getDialog = $('#get-dialog');

function openGet() {
  if (typeof getDialog?.showModal !== 'function') {
    window.location.hash = '#platforms';
    return;
  }
  openDialog(getDialog);
}

for (const button of $$('[data-get]')) button.addEventListener('click', openGet);

function notifyFor(platform) {
  const subject = `Alpha0 for ${platform}`;
  const body = [
    'Hello Alpha0,',
    '',
    `Please let me know when Alpha0 is available for ${platform}.`,
    '',
    'Thanks,',
  ].join('\n');
  window.location.href = `mailto:${site.salesEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

for (const button of $$('[data-download]')) {
  button.addEventListener('click', () => {
    const platform = button.dataset.download;
    const url = site.downloads?.[platform];
    if (site.releaseStage === 'live' && url) {
      window.open(url, '_blank', 'noopener');
      return;
    }
    // Before launch, send people to the download dialog rather than silently
    // opening their mail client from a button labelled "Download".
    openGet();
  });
}

for (const button of $$('[data-notify]')) {
  button.addEventListener('click', () => notifyFor(button.dataset.notify));
}

// Relabel the platform cards once real downloads exist.
if (site.releaseStage === 'live') {
  for (const button of $$('[data-download]')) {
    const platform = button.dataset.download;
    const label = button.querySelector('span');
    if (label) label.textContent = `Download for ${platform}`;
  }
}

/* ------------------------------------------------------------------ */
/* Dialogs: close links + backdrop                                     */
/* ------------------------------------------------------------------ */

for (const dialog of $$('dialog')) {
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeDialog(dialog);
  });
}

for (const button of $$('.dialog-close')) {
  button.addEventListener('click', () => closeDialog(button.closest('dialog')));
}

for (const link of $$('[data-close-dialog]')) {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    const dialog = link.closest('dialog');
    const href = link.getAttribute('href');
    closeDialog(dialog);
    if (href) window.location.hash = href;
  });
}

/* ------------------------------------------------------------------ */
/* Platform detection                                                  */
/* ------------------------------------------------------------------ */

function detectPlatform() {
  const ua = navigator.userAgent;
  const platform = navigator.userAgentData?.platform ?? navigator.platform ?? '';
  if (/android/i.test(ua)) return 'Android';
  if (/iphone|ipad|ipod/i.test(ua) || (/mac/i.test(platform) && navigator.maxTouchPoints > 1)) return 'iOS';
  if (/win/i.test(platform) || /windows/i.test(ua)) return 'Windows';
  if (/mac/i.test(platform) || /mac os/i.test(ua)) return 'macOS';
  if (/linux/i.test(platform) || /linux/i.test(ua)) return 'Linux';
  return null;
}

const detected = detectPlatform();
if (detected) {
  for (const card of $$('[data-platform]')) {
    const match = card.dataset.platform === detected;
    card.classList.toggle('is-detected', match);
    const tag = card.querySelector('[data-detected]');
    if (tag) tag.hidden = !match;
  }
  const downloadList = $('[data-download-list]');
  if (downloadList) {
    const item = [...downloadList.children].find((row) =>
      row.textContent?.toLowerCase().includes(detected.toLowerCase().split(' ')[0])
    );
    item?.classList.add('is-detected');
  }
}

/* ------------------------------------------------------------------ */
/* Chrome: nav, header, reveal, year                                   */
/* ------------------------------------------------------------------ */

const navToggle = $('[data-nav-toggle]');
navToggle?.addEventListener('click', () => {
  const header = $('[data-header]');
  const open = !header.classList.contains('nav-open');
  header.classList.toggle('nav-open', open);
  document.body.classList.toggle('nav-open', open);
  navToggle.setAttribute('aria-expanded', String(open));
});
for (const link of $$('.nav a')) {
  link.addEventListener('click', () => {
    $('[data-header]')?.classList.remove('nav-open');
    document.body.classList.remove('nav-open');
    navToggle?.setAttribute('aria-expanded', 'false');
  });
}

const header = $('[data-header]');
const onScroll = () => header?.classList.toggle('is-scrolled', window.scrollY > 12);
onScroll();
addEventListener('scroll', onScroll, { passive: true });

const closeNav = () => {
  if (!header?.classList.contains('nav-open')) return;
  header.classList.remove('nav-open');
  document.body.classList.remove('nav-open');
  navToggle?.setAttribute('aria-expanded', 'false');
};
addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !/search\.html$/.test(window.location.pathname)) {
    event.preventDefault();
    window.location.href = 'search.html';
    return;
  }
  if (event.key !== 'Escape' || !header?.classList.contains('nav-open')) return;
  closeNav();
  navToggle?.focus();
});
document.addEventListener('click', (event) => {
  if (!header?.classList.contains('nav-open') || header.contains(event.target)) return;
  closeNav();
});
for (const link of $$('[data-header] a')) link.addEventListener('click', closeNav);
addEventListener('resize', () => {
  if (window.innerWidth > 960) closeNav();
}, { passive: true });

// Keep the section nav honest: highlight whichever section owns the viewport.
const navLinks = $$('.nav a[href^="#"]');
const navSections = navLinks
  .map((link) => document.querySelector(link.getAttribute('href')))
  .filter(Boolean);
if (navSections.length && 'IntersectionObserver' in window) {
  const spy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        for (const link of navLinks) {
          if (link.getAttribute('href') === `#${entry.target.id}`) link.setAttribute('aria-current', 'true');
          else link.removeAttribute('aria-current');
        }
      }
    },
    { rootMargin: '-28% 0px -58% 0px', threshold: 0 }
  );
  for (const section of navSections) spy.observe(section);
}

const reducedMotion =
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
if (!reducedMotion && 'IntersectionObserver' in window) {
  const targets = $$('.section-head, .card, .feature-row, .plan-card, .platform-card, .mini-card, .steps li, .own-panel, .license-explain, [data-reveal]');
  for (const target of targets) target.classList.add('reveal');
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('in');
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 }
  );
  for (const target of targets) observer.observe(target);
}

for (const element of $$('[data-year]')) element.textContent = String(new Date().getFullYear());
for (const element of $$('[data-version]')) element.textContent = site.version ?? '0.1.0';
const releaseChip = $('[data-release-chip]');
if (releaseChip) releaseChip.textContent = site.releaseStage === 'live' ? `v${site.version}` : 'Preview';
const downloadNote = $('[data-download-note]');
if (downloadNote && site.releaseStage === 'live') {
  downloadNote.textContent =
    'Download the latest signed build. One license covers every platform; activate up to your plan’s device limit.';
}
const getLede = $('[data-get-lede]');
if (getLede) {
  getLede.textContent =
    site.releaseStage === 'live'
      ? 'Download Alpha0 for your platform. One license covers all five.'
      : 'Signed installers are being prepared for all five platforms. Ask to be notified and we will email you the day they ship.';
}

// When a real checkout exists, the dialog stops being a reservation.
if (site.releaseStage === 'live' && site.storeUrl) {
  const reserve = $('[data-reserve]');
  const label = reserve?.lastChild;
  if (label && label.nodeType === Node.TEXT_NODE) label.textContent = ' Continue to checkout';
  const emailField = buyDialog?.querySelector('.dialog-field');
  if (emailField) emailField.style.display = 'none';
  const fine = buyDialog?.querySelector('.dialog-fine');
  if (fine) {
    fine.textContent =
      'Secure checkout through our merchant of record. Prices in USD; taxes are shown before payment. 14-day money-back guarantee.';
  }
}

/* ------------------------------------------------------------------ */
/* Store deep links: /?plan=studio&billing=annual&seats=3               */
/* ------------------------------------------------------------------ */

function applyDeepLink() {
  const params = new URLSearchParams(window.location.search);
  const planId = params.get('plan');
  if (!planId || !planSource(planId)) return;
  // The app's "Choose a plan" hand-off still points at the site root. The order
  // dialog now lives on pricing.html, so forward the whole query there rather
  // than silently dropping a valid store link.
  if (!buyDialog || !$('[data-summary-plan]')) {
    if (location.pathname.endsWith('/pricing.html') || location.pathname.endsWith('pricing.html')) return;
    try {
      const target = new URL('pricing.html', location.href);
      target.search = params.toString();
      target.hash = location.hash;
      location.replace(target);
    } catch {
      /* file:// and sandboxed frames may refuse navigation */
    }
    return;
  }
  const requested = params.get('billing');
  const billing = requested === 'monthly' ? 'monthly' : requested === 'perpetual' ? 'perpetual' : 'annual';
  const seats = Number(params.get('seats'));
  if (planId === 'team' && Number.isFinite(seats)) {
    state.seats = Math.min(60, Math.max(3, Math.round(seats)));
    const output = $('[data-seats]');
    if (output) output.textContent = String(state.seats);
  }
  if (billing !== 'perpetual') {
    state.billing = billing;
    for (const button of $$('[data-billing]')) {
      button.setAttribute('aria-pressed', String(button.dataset.billing === billing));
    }
  }
  renderPrices();
  const source = planSource(planId);
  const mode = billing === 'perpetual' && source?.prices?.perpetual ? 'perpetual' : billing === 'perpetual' ? 'annual' : billing;
  openOrder(planId, mode);
  // Keep the URL clean so a refresh does not reopen the dialog.
  for (const key of ['plan', 'billing', 'seats']) params.delete(key);
  try {
    const query = params.toString();
    history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
  } catch {
    /* file:// and sandboxed frames may refuse history updates */
  }
}


/* ------------------------------------------------------------------ */
/* Cinematic motion: progress, parallax, tilt                          */
/* ------------------------------------------------------------------ */

function initCinematic() {
  const reduce =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const progress = $('[data-progress]');
  const tiltTargets = $$('[data-tilt]');
  const parallaxTargets = $$('[data-parallax]');
  let queued = false;

  const paint = () => {
    queued = false;
    if (progress) {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const value = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      progress.style.width = `${(value * 100).toFixed(2)}%`;
    }
    if (reduce) return;
    const middle = window.innerHeight / 2;
    for (const element of parallaxTargets) {
      const box = element.getBoundingClientRect();
      const depth = Number(element.dataset.parallax) || 0;
      const offset = box.top + box.height / 2 - middle;
      element.style.setProperty('--py', `${(-offset * depth).toFixed(2)}px`);
    }
  };

  const requestPaint = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(paint);
  };

  addEventListener('scroll', requestPaint, { passive: true });
  addEventListener('resize', requestPaint, { passive: true });
  paint();

  if (reduce) return;

  for (const target of tiltTargets) {
    const zone = target.closest('.hero-stage2') ?? target;
    zone.addEventListener(
      'pointermove',
      (event) => {
        const box = target.getBoundingClientRect();
        const x = Math.min(1, Math.max(-1, (event.clientX - box.left - box.width / 2) / (box.width / 2)));
        const y = Math.min(1, Math.max(-1, (event.clientY - box.top - box.height / 2) / (box.height / 2)));
        target.style.setProperty('--ry', (-5 + x * 8).toFixed(2));
        target.style.setProperty('--rx', (2.5 - y * 6).toFixed(2));
      },
      { passive: true }
    );
    zone.addEventListener(
      'pointerleave',
      () => {
        target.style.removeProperty('--ry');
        target.style.removeProperty('--rx');
      },
      { passive: true }
    );
  }
}

initCinematic();

/* ------------------------------------------------------------------ */
/* Offline cache (preview service worker)                              */
/* ------------------------------------------------------------------ */

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* Registration is a progressive enhancement; the site works without it. */
    });
  });
}

/* ------------------------------------------------------------------ */
/* Init                                                                */
/* ------------------------------------------------------------------ */

state.catalog = FALLBACK_CATALOG;
applyCatalog();
loadCatalog();
applyDeepLink();
