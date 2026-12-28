# Alpha0 website

The public site for Alpha0: product story, the five platforms, pricing, licensing,
FAQ, legal — plus a package **marketplace** and a community **forum**. Plain HTML,
CSS and ES modules. **No build step, no runtime dependencies**, deployable to any
static host.

```
site/
  index.html              home: hero, workspaces, community spotlights, pricing teaser
  features.html           the four workspaces, feature passes, export formats, engine
  platforms.html          five platform cards, download flow, system requirements
  pricing.html            plans, billing toggle, seat picker, comparison, student program
  licensing.html          activation, device fingerprints, offline behaviour
  faq.html                trial, licenses, refunds, education, marketplace and forum
  legal.html              license agreement, terms of sale, privacy policy
  marketplace.html        searchable / filterable package catalogue
  marketplace-package.html package detail (query: ?pkg=essential-motion)
  forum.html              categories, thread search, new-thread draft dialog
  forum-thread.html       sample thread, votes, reply composer
  styles.css              product-UI styles (dark panels, editor mock, plan cards)
  site.css                ultra-dark site layer (#ff784b accent) + marketplace/forum
  main.js                 shared chrome, pricing UI, dialogs, platform detection (module)
  pricing.js              price maths + fallback catalog shared with the tests
  marketplace-data.js     plain package catalogue data
  marketplace.js          catalogue filters, sort and package detail renderer
  forum.js                thread search, new-thread draft, reply preview
  legal.js                legal TOC scrollspy
  site.config.js          deploy-time settings: version, stage, download URLs, emails
  catalog.json            copy of ../../pricing/catalog.json (checked by tests)
  assets/                 mark.svg, favicon.svg, icon.png
  test/                   node:test suites (pricing parity, markup, optional jsdom smoke)
```

## Run it

Any static file server works. From this directory:

```bash
npm start            # python3 -m http.server 4173 --bind 0.0.0.0
# or
python3 -m http.server 4173
```

Open <http://localhost:4173>. Use a server rather than `file://`: browsers block ES
module imports from local files, so the interactive pricing needs HTTP. Without
JavaScript the static plan copy and prices in the markup still render; the
marketplace and forum remain readable, just without filtering or draft tools.

## Pages and navigation

Every page carries the same sticky header, mobile navigation, icon sprite, footer
and dialog conventions. Navigation links are real page URLs; there is no client-side
router and no hash-based single-page shell.

- **Home** introduces the product, the four workspaces and the two community sites.
- **Features** holds the full workspace and pipeline story.
- **Platforms** holds `[data-platform]` cards, `[data-download]` buttons and the
  get dialog. In prelaunch, a download button opens the dialog; in `live`, it opens
  the configured URL.
- **Pricing** holds all `data-amount`, `data-period`, `data-note`, `data-own`,
  `data-buy`, billing, seat and dialog hooks. Deep links target
  `pricing.html?plan=studio&billing=annual&seats=3`.
- **Licensing** explains the key, the device fingerprint and offline activation.
- **FAQ** holds the long answers and links to the student offer on pricing.
- **Marketplace** filters eight catalogue entries by category, text and sort order.
  Each card links to the detail page, which renders the selected package from
  `marketplace-data.js` via `?pkg=`.
- **Forum** filters thread rows, opens a new-thread dialog and saves drafts locally.
  A thread page supports votes and a local reply preview.

Legacy hash links (`/#pricing`, `/#features`, `/#platforms`, `/#faq`, `/#students`) are forwarded by `main.js` to the matching page, so older app builds and bookmarks keep working.

The marketplace and forum are **honest previews**: there is no server, account
system, posting or package download. Copy says so, and the JavaScript only stores
drafts in `localStorage` when the browser allows it.

## Configure before launch

Everything lives in `site.config.js`:

```js
window.ALPHA0_SITE = {
  version: '0.1.0',
  releaseStage: 'prelaunch', // switch to "live" when installers exist
  salesEmail: 'hello@alpha0.studio',
  supportEmail: 'support@alpha0.studio',
  repoUrl: 'https://github.com/kgosietsileRM/Alpha0',
  catalogUrl: './catalog.json',
  downloads: { macOS: null, Windows: null, Linux: null, iOS: null, Android: null },
  storeUrl: null,
};
```

- **Downloads** — set each value to a signed `.dmg`, `.exe`, `.AppImage`, App Store or
  Play Store URL. In `prelaunch`, the buttons use a mailto "notify me" flow; in `live`
  they open the URL.
- **storeUrl** — a hosted checkout base. When set (and `releaseStage` is `live`), the
  order dialog redirects with `?plan=&billing=&seats=`. Until then, reserving opens a
  prefilled mailto to `salesEmail`. No payment details touch this site.
- **releaseStage** — flips copy (“Preview” chip, download note, get-dialog intro) and
  the order dialog heading (“Reserve” vs “Complete your purchase”).
- **version** — shown in the footer and the header chip when live.

Sale prices are **not** configured here. They come from `catalog.json`, a copy of
`pricing/catalog.json`; the tests fail if the copy drifts. `pricing.js` mirrors the
same numbers as an offline fallback and is checked against the catalog.

## Pricing UI behavior

- The trial is **three months** and unlocks both Personal and Studio tools; Team
  admin is not included. Student applications get 24 months of Studio free instead.
- Annual (default) shows flat plans per year and Team per seat per month, with the
  yearly total spelled out (“$324 billed yearly for 3 seats”).
- Monthly re-renders Personal/Studio per month and Team per seat per month. Annual
  savings are computed, not hard-coded; the badge currently reads “save up to 35%”.
- The seat picker is clamped to 3–60 and updates the Team total live.
- One-off buttons ignore the toggle and open the dialog with “One-off purchase”.
- The dialog repeats plan, cadence, total and device limit, then opens a prefilled
  reservation email. Nothing is stored or charged.
- Store links from the app (`pricing.html?plan=studio&billing=annual&seats=3`) prefill
  the billing toggle, seat count and order dialog, then clean the URL. A legacy
  `/?plan=…` link is forwarded to `pricing.html` with the query intact. This is the
  hand-off from **License & plans → Choose Studio** in the desktop app.
- The student block (`pricing.html#students`) is static copy with the same 24-month
  policy as `catalog.json`; `site/test/site.test.mjs` checks the two stay in step.
  Applications go to `education@alpha0.studio` — this site has no upload form and
  stores no proof.
- Every price is in USD and drops out of the markup into `[data-amount]`,
  `[data-period]`, `[data-note]`, `[data-own]` hooks so the JS has one job.

## Tests

```bash
npm install   # only needed for the optional jsdom DOM smoke test
npm test
```

- `test/site.test.mjs` — catalog copy parity, fallback parity, price maths (including
  per-seat annual × 12), savings, every `data-*` price hook, platform coverage,
  multi-page chrome, marketplace/forum presence, deploy config, no localhost calls,
  legal anchors. **Runs with zero dependencies.**
- `test/ui-smoke.test.mjs` — jsdom boots the pricing page and asserts annual/monthly
  prices, seat maths, order summaries, dialog open/close, the get dialog and the
  prelaunch download flow; filters the marketplace and renders a package-detail query;
  plus unique ids, working anchors, icon references and local assets on every page.
  Skips cleanly if jsdom is not installed.

## Deploy

Upload the directory as-is to Netlify, Cloudflare Pages, GitHub Pages, S3/CloudFront,
Caddy or nginx. Recommended headers:

```
Cache-Control: public, max-age=3600
# HTML: no-cache or short max-age so config changes land
Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'
```

`'unsafe-inline'` is required for styles because the editor mock uses custom-property
style attributes; there are no inline scripts. No cookies, analytics, fonts or
third-party scripts are loaded, so the site needs no consent banner. If you add
analytics, update `legal.html` first.

### Launch checklist

- [ ] `releaseStage: 'live'` and all five download URLs tested from a clean browser.
- [ ] `storeUrl` points at the real merchant checkout; a sandbox purchase issues a key.
- [ ] Sales/support/privacy addresses are real and monitored.
- [ ] `catalog.json` re-copied after any price change; `npm test` green.
- [ ] Legal reviewed by a lawyer for the jurisdictions you sell into.
- [ ] Open Graph image and title checked in a link preview on each page type.
- [ ] Lighthouse pass on a throttled connection; fonts stay system-only.

## Design notes

- **Ultra dark only.** The page uses the application's default accent (`#ff784b`)
  and near-black surfaces; there is no light/paper theme or theme switch.
- Type is a tight geometric sans for headings, a mono for labels and a serif italic
  only for package monograms — no third-party font requests.
- The hero editor mock is CSS/SVG only: no screenshot to keep in sync, no image weight.
- Responsive at 1180/1020/960/680/400 px; the nav collapses under 960 px, the editor
  mock flattens and popularity cards stack.
- `prefers-reduced-motion` disables reveal animations and dialog motion; focus rings
  and forced-colors fallbacks are preserved.
- The page works without JavaScript: prices, plan copy, catalogue cards and legal
  links are in the HTML. Only the billing toggle, dialogs, filters and drafts need JS.
