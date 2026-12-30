/**
 * DOM smoke test for the marketing page without a browser.
 *
 * jsdom is an optional dev dependency: `npm install` inside site/. When it is
 * missing the test is skipped, so `node --test test/site.test.mjs` still works
 * with zero dependencies.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

let JSDOM = null;
try {
  ({ JSDOM } = await import('jsdom'));
} catch {
  // Optional.
}

const root = new URL('../', import.meta.url);
const read = (file) => readFile(new URL(file, root), 'utf8');

test(
  'pricing UI: toggles, seats, dialogs and close buttons',
  { skip: JSDOM ? false : 'jsdom not installed — run npm install in site/' },
  async () => {
    const html = (await read('pricing.html')).replace(/<script[\s\S]*?<\/script>/g, '');
    const dom = new JSDOM(html, {
      url: 'https://alpha0.test/',
      pretendToBeVisual: true,
      runScripts: 'outside-only',
    });
    const { window } = dom;
    const errors = [];
    window.addEventListener('error', (event) => errors.push(event.error ?? event.message));
    window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
    window.fetch = () => Promise.reject(new Error('offline test'));
    window.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    window.HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    window.HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };

    window.eval(await read('site.config.js'));
    const pricing = (await read('pricing.js')).replace(/^export /gm, '');
    const main = (await read('main.js')).replace(/^import \{[\s\S]*?\} from '\.\/pricing\.js';\n/m, '');
    window.eval(pricing + '\n' + main);

    const $ = (selector) => window.document.querySelector(selector);
    const text = (selector) => $(selector)?.textContent.trim();
    const click = (selector) => {
      const element = $(selector);
      assert.ok(element, `missing ${selector}`);
      element.click();
    };

    // Annual prices are the server of truth in the markup.
    assert.equal(text('[data-amount="personal"]'), '$35');
    assert.equal(text('[data-amount="studio"]'), '$109');
    assert.equal(text('[data-amount="team"]'), '$9');
    assert.equal(text('[data-note="team"]'), '$324 billed yearly for 3 seats');
    assert.equal(text('[data-saving]'), 'save up to 35%');
    assert.equal(text('[data-own="studio"]'), '$179');

    // Monthly toggle re-renders flat and per-seat prices correctly.
    click('[data-billing="monthly"]');
    assert.equal(text('[data-amount="studio"]'), '$12.90');
    assert.equal(text('[data-period="studio"]'), '/ month');
    assert.equal(text('[data-amount="team"]'), '$11');
    assert.equal(text('[data-note="team"]'), '$33 per month for 3 seats');
    assert.equal($('[data-billing="monthly"]').getAttribute('aria-pressed'), 'true');

    // Seat picker multiplies per-seat prices.
    click('[data-seat-picker] [data-seats="1"]');
    assert.equal(text('[data-seats]'), '4');
    assert.equal(text('[data-note="team"]'), '$44 per month for 4 seats');
    click('[data-billing="annual"]');
    assert.equal(text('[data-note="team"]'), '$432 billed yearly for 4 seats');
    assert.equal(text('[data-amount="team"]'), '$9');

    // Order dialog reflects the selected plan, cadence and seat count.
    click('[data-buy="studio"]');
    assert.ok($('#buy-dialog').hasAttribute('open'), 'order dialog did not open');
    assert.equal(text('[data-summary-plan]'), 'Studio');
    assert.equal(text('[data-summary-billing]'), 'Annual subscription');
    assert.equal(text('[data-summary-total]'), '$109 / year');
    assert.equal(text('[data-summary-devices]'), '4 devices');
    assert.equal(text('#buy-title'), 'Reserve Studio');
    click('.dialog-close');
    assert.ok(!$('#buy-dialog').hasAttribute('open'), 'dialog did not close');

    click('[data-buy="team"]');
    assert.equal(text('[data-summary-plan]'), 'Studio Team · 4 seats');
    assert.equal(text('[data-summary-total]'), '$432 / year');
    assert.equal(text('[data-summary-devices]'), '4 per seat (pooled)');
    click('.dialog-close');

    // Buy-once buttons must override the billing toggle.
    click('[data-buy="personal"][data-mode="perpetual"]');
    assert.equal(text('[data-summary-billing]'), 'One-off purchase');
    assert.equal(text('[data-summary-total]'), '$69 once');
    assert.match(text('[data-summary-includes]'), /12 months of updates/);
    click('.dialog-close');

    // Get dialog and close buttons.
    click('[data-get]');
    assert.ok($('#get-dialog').hasAttribute('open'), 'get dialog did not open');
    assert.equal(text('#get-title'), 'Get the studio');
    click('#get-dialog .dialog-close');

    assert.equal($('[data-year]').textContent, String(new Date().getFullYear()));
    assert.deepEqual(errors, []);
  }
);

test(
  'marketplace: category filters and package detail query',
  { skip: JSDOM ? false : 'jsdom not installed — run npm install in site/' },
  async () => {
    const html = (await read('marketplace.html')).replace(/<script[\s\S]*?<\/script>/g, '');
    const dom = new JSDOM(html, {
      url: 'https://alpha0.test/marketplace.html',
      pretendToBeVisual: true,
      runScripts: 'outside-only',
    });
    const { window } = dom;
    window.eval(await read('marketplace-data.js'));
    window.eval(await read('marketplace.js'));
    const $ = (selector) => window.document.querySelector(selector);
    $('[data-filter="Writer"]').click();
    const visible = [...window.document.querySelectorAll('[data-package-card]')].filter((card) => !card.hidden);
    assert.equal(visible.length, 2);
    assert.equal(visible[0].dataset.package, 'storyboard-kit');
    assert.equal(visible[1].dataset.package, 'board-print');
    assert.equal($('[data-result-count]').textContent, '2');

    const detailHtml = (await read('marketplace-package.html')).replace(/<script[\s\S]*?<\/script>/g, '');
    const detailDom = new JSDOM(detailHtml, {
      url: 'https://alpha0.test/marketplace-package.html?pkg=type-foundry',
      pretendToBeVisual: true,
      runScripts: 'outside-only',
    });
    detailDom.window.eval(await read('marketplace-data.js'));
    detailDom.window.eval(await read('marketplace.js'));
    assert.equal(detailDom.window.document.querySelector('h1').textContent, 'Type Foundry');
    assert.match(detailDom.window.document.title, /Type Foundry/);
    assert.equal(detailDom.window.document.querySelector('[data-pkg-version]').textContent, '2.1.0');
    assert.equal(detailDom.window.document.querySelector('[data-pkg-price]').textContent, '$18');
  }
);

test(
  'markup: unique ids, working anchors, icons and local assets',
  { skip: JSDOM ? false : 'jsdom not installed — run npm install in site/' },
  async () => {
    for (const page of ['index.html', 'features.html', 'platforms.html', 'pricing.html', 'licensing.html', 'faq.html', 'marketplace.html', 'marketplace-package.html', 'forum.html', 'forum-thread.html', 'legal.html']) {
      const dom = new JSDOM(await read(page), { url: 'https://alpha0.test/' + page });
      const document = dom.window.document;
      const ids = new Set();
      for (const element of document.querySelectorAll('[id]')) {
        assert.ok(!ids.has(element.id), `${page}: duplicate id #${element.id}`);
        ids.add(element.id);
      }
      for (const anchor of document.querySelectorAll('a[href^="#"]')) {
        const href = anchor.getAttribute('href');
        if (href === '#') continue;
        assert.ok(ids.has(href.slice(1)), `${page}: ${href} points at nothing`);
        assert.ok(!anchor.getAttribute('href').includes(' '), `${page}: malformed ${href}`);
      }
      const symbols = new Set([...document.querySelectorAll('symbol[id]')].map((symbol) => symbol.id));
      for (const use of document.querySelectorAll('use[href^="#"]')) {
        assert.ok(symbols.has(use.getAttribute('href').slice(1)), `${page}: missing icon ${use.getAttribute('href')}`);
      }
      for (const image of document.querySelectorAll('img[src]')) {
        const src = image.getAttribute('src');
        if (src.startsWith('data:') || src.startsWith('http')) continue;
        assert.ok(existsSync(new URL(src, root)), `${page}: missing image ${src}`);
      }
      for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
        assert.ok(existsSync(new URL(link.getAttribute('href'), root)), `${page}: missing stylesheet`);
      }
      for (const script of document.querySelectorAll('script[src]')) {
        assert.ok(existsSync(new URL(script.getAttribute('src'), root)), `${page}: missing script`);
      }
      assert.ok(document.querySelector('h1'), `${page}: no h1`);
      for (const button of document.querySelectorAll('button')) {
        const label = (button.textContent ?? '').trim() || button.getAttribute('aria-label');
        assert.ok(label, `${page}: unlabelled button`);
      }
    }
  }
);

test(
  'store deep link opens the order dialog with the right plan and seats',
  { skip: JSDOM ? false : 'jsdom not installed — run npm install in site/' },
  async () => {
    const html = (await read('pricing.html')).replace(/<script[\s\S]*?<\/script>/g, '');
    const dom = new JSDOM(html, {
      url: 'https://alpha0.studio/pricing.html?plan=team&billing=monthly&seats=5',
      pretendToBeVisual: true,
      runScripts: 'outside-only',
    });
    const { window } = dom;
    window.matchMedia = () => ({ matches: false });
    window.fetch = () => Promise.reject(new Error('offline test'));
    window.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    window.HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    window.HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
    window.eval(await read('site.config.js'));
    const pricing = (await read('pricing.js')).replace(/^export /gm, '');
    const main = (await read('main.js')).replace(/^import \{[\s\S]*?\} from '\.\/pricing\.js';\n/m, '');
    window.eval(pricing + '\n' + main);

    const $ = (selector) => window.document.querySelector(selector);
    const text = (selector) => $(selector)?.textContent.trim();
    assert.ok($('#buy-dialog').hasAttribute('open'), 'order dialog did not open');
    assert.equal(text('[data-summary-plan]'), 'Studio Team · 5 seats');
    assert.equal(text('[data-summary-billing]'), 'Monthly subscription');
    assert.equal(text('[data-summary-total]'), '$55 / month');
    assert.equal(text('[data-seats]'), '5');
    assert.equal($('[data-billing="monthly"]').getAttribute('aria-pressed'), 'true');
    assert.equal(window.location.search, '');
  }
);

test(
  'pre-launch download buttons open the get dialog instead of leaving the page',
  { skip: JSDOM ? false : 'jsdom not installed — run npm install in site/' },
  async () => {
    const html = (await read('platforms.html')).replace(/<script[\s\S]*?<\/script>/g, '');
    const dom = new JSDOM(html, {
      url: 'https://alpha0.studio/platforms.html',
      pretendToBeVisual: true,
      runScripts: 'outside-only',
    });
    const { window } = dom;
    window.matchMedia = () => ({ matches: false });
    window.fetch = () => Promise.reject(new Error('offline test'));
    window.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    window.HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute('open', '');
    };
    window.HTMLDialogElement.prototype.close = function () {
      this.removeAttribute('open');
    };
    window.eval(await read('site.config.js'));
    const pricing = (await read('pricing.js')).replace(/^export /gm, '');
    const main = (await read('main.js')).replace(/^import \{[\s\S]*?\} from '\.\/pricing\.js';\n/m, '');
    window.eval(pricing + '\n' + main);
    window.document.querySelector('[data-download="macOS"]').click();
    assert.ok(window.document.querySelector('#get-dialog').hasAttribute('open'));
    assert.equal(window.location.search, '');
  }
);

test(
  'account page ships sign-up, sign-in, profile and danger controls',
  { skip: JSDOM ? false : 'jsdom not installed — run npm install in site/' },
  async () => {
    const html = (await read('auth.html')).replace(/<script[\s\S]*?<\/script>/g, '');
    const dom = new JSDOM(html, { url: 'https://alpha0.studio/auth.html' });
    const { window } = dom;
    const $ = (selector) => window.document.querySelector(selector);
    const $$ = (selector) => window.document.querySelectorAll(selector);
    assert.ok($('[data-account-panel]'), 'auth panel missing');
    assert.ok($$('[data-auth-tab]').length === 2 && $$('[data-acct-tab]').length === 3, 'auth / account tabs missing');
    assert.ok($('[data-signup-form]') && $('[data-signup-form] [data-signup-status]'), 'sign-up form incomplete');
    assert.ok($('[data-signin-form]') && $('[data-signin-form] [data-signin-status]'), 'sign-in form incomplete');
    assert.ok($('[data-signup-form] input[type="email"]'), 'sign-up needs an email field');
    assert.ok($('[data-signin-form] input[type="password"]'), 'sign-in needs a password field');
    assert.ok($('[data-profile-form]') && $('[data-profile-bio]'), 'profile editor missing');
    assert.ok($$('[data-color]').length >= 5, 'accent swatches missing');
    assert.ok($('[data-avatar-btn]') && $('[data-avatar-input]') && $('[data-avatar-clear]'), 'avatar controls missing');
    assert.ok($('[data-pw-toggle]') && $('[data-signin-toggle]'), 'password visibility toggles missing');
    assert.ok($('[data-device-list]') && $('[data-signout-all]'), 'device management missing');
    assert.ok($('[data-recover-link]') && $('[data-recover-form]'), 'password recovery missing');
    assert.ok($('[data-recovery-offer]') && $('[data-recovery-regen]'), 'recovery kit UI missing');
    assert.ok($('[data-delete-password]'), 'typed deletion confirmation missing');
    assert.ok($('[data-email-form]') && $('[data-export-btn]'), 'email change + data export missing');
    assert.ok($('[data-account-menu]')?.getAttribute('role') === 'menu', 'account menu semantics missing');
    assert.ok($('[data-stat-replies]') && $('[data-stat-votes]') && $('[data-stat-saved]') && $('[data-stat-installed]'), 'activity stats missing');
    assert.ok($('[data-saved-grid]') && $('[data-recent-replies]'), 'saved grid / reply trail missing');
    const csp = window.document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    assert.ok(csp && csp.content.includes("script-src 'self'"), 'CSP with self scripts missing');
    assert.ok(window.document.querySelector('meta[name="referrer"]'), 'referrer meta missing');
    assert.ok($('[data-pw-meter]') && $('[data-audit-list]') && $('[data-sec-session]'), 'security layer markup missing');
    assert.ok($('[data-password-form]') && $('[data-signout-all]') && $('[data-device-list]'), 'device/password controls missing');
    assert.ok($('[data-signout]') && $('[data-delete-account]'), 'sign-out / delete controls missing');
    assert.ok($('[data-account-chip]'), 'header account chip missing');
    assert.match($('[data-account-chip]').textContent, /Sign in/, 'signed-out chip should say Sign in');
    assert.ok($('img[src*="assets/characters/vane"]'), 'auth page should carry its character');
    assert.ok(window.document.querySelector('link[rel="canonical"]'), 'canonical missing');
  }
);

test(
  'search page ships a valid page index island and result scaffolding',
  { skip: JSDOM ? false : 'jsdom not installed — run npm install in site/' },
  async () => {
    const html = (await read('search.html')).replace(/<script(?![^>]*type="application\/json")[\s\S]*?<\/script>/g, '');
    const dom = new JSDOM(html, { url: 'https://alpha0.studio/search.html' });
    const { window } = dom;
    const $ = (selector) => window.document.querySelector(selector);
    assert.ok($('[data-search-form] [data-search-input]'), 'search input missing');
    assert.ok($('[data-search-count]') && $('[data-search-results]'), 'result scaffolding missing');
    assert.ok($('[data-account-chip]'), 'header account chip missing');
    assert.ok(window.document.querySelector('meta[http-equiv="Content-Security-Policy"]'), 'CSP meta missing');
    const island = window.document.getElementById('search-pages');
    assert.ok(island, 'search-pages island missing');
    const pages = JSON.parse(island.textContent);
    assert.ok(pages.length >= 10, `expected the full page index, got ${pages.length}`);
    for (const entry of pages) {
      assert.ok(entry.title && entry.url && entry.blurb && entry.keywords?.length >= 2, `bad index entry: ${entry.title}`);
      assert.ok(!entry.url.startsWith('http'), 'index urls must be relative');
    }
    const titles = new Set(pages.map((entry) => entry.title));
    for (const expected of ['Marketplace', 'Forum', 'Pricing', 'Account']) {
      assert.ok(titles.has(expected), `page index is missing ${expected}`);
    }
  }
);
