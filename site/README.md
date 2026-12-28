# Alpha0 website

The public marketing site for Alpha0: product story, the five platforms, pricing,
licensing explainer, FAQ and legal pages. Plain HTML, CSS and ES modules — **no build
step, no runtime dependencies**, deployable to any static host.

```
site/
  index.html          landing page (hero, workspaces, features, platforms, pricing, licensing, FAQ)
  legal.html          license agreement, terms of sale, privacy policy
  legal.js            footer year on the legal page
  styles.css          product-UI styles (dark panels, responsive, reduced-motion aware)
  refresh.css         editorial light page layer (paper, ink, type, section rhythm)
  main.js             pricing UI, billing toggle, seat picker, dialogs, platform detection
  pricing.js          price maths + fallback catalog shared with the tests
  site.config.js      deploy-time settings: version, stage, download URLs, emails
  catalog.json        copy of ../../pricing/catalog.json (checked by tests)
  assets/             mark.svg, favicon.svg, icon.png
  test/               node:test suites (pricing parity, markup, optional jsdom smoke)
  package.json        only dev tooling and the python serve script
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
JavaScript the static plan copy and prices in the markup still render.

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

The sale prices themselves are **not** configured here. They come from
`catalog.json`, which is a copy of `pricing/catalog.json`; the tests fail if the copy
drifts. `pricing.js` mirrors the same numbers as an offline fallback and is also
checked against the catalog.

## Pricing UI behavior

- The trial is **three months** and unlocks both Personal and Studio tools; Team admin is
  not included. Student applications get 24 months of Studio free instead.

- Annual (default) shows flat plans per year and Team per seat per month, with the
  yearly total spelled out (“$324 billed yearly for 3 seats”).
- Monthly re-renders Personal/Studio per month and Team per seat per month. Annual
  savings are computed, not hard-coded; the badge currently reads “save up to 35%”.
- The seat picker is clamped to 3–60 and updates the Team total live.
- One-off buttons ignore the toggle and open the dialog with “One-off purchase”.
- The dialog repeats plan, cadence, total and device limit before asking for an email,
  then opens a prefilled reservation email. Nothing is stored or charged.
- Store links from the app (`/?plan=studio&billing=annual&seats=3`) prefill the
  billing toggle, seat count and order dialog, then clean the URL. This is the hand-off
  from **License & plans → Choose Studio** in the desktop app.
- The student block (`#students`) is static copy with the same 24-month policy as
  `catalog.json`; `site/test/site.test.mjs` checks the two stay in step. Applications go
  to `education@alpha0.studio` — this site has no upload form and stores no proof.
- Every price is in USD and drops out of the markup into `[data-amount]`,
  `[data-period]`, `[data-note]`, `[data-own]` hooks so the JS has one job.

## Tests

```bash
npm install   # only needed for the optional jsdom DOM smoke test
npm test
```

- `test/site.test.mjs` — catalog copy parity, fallback parity, price maths (including
  per-seat annual × 12), savings, every `data-*` price hook, platform coverage, deploy
  config, no localhost calls, legal anchors. **Runs with zero dependencies.**
- `test/ui-smoke.test.mjs` — jsdom boots the page scripts and asserts the rendered
  annual/monthly prices, seat maths, order summaries, dialog open/close and get-dialog;
  plus unique ids, working anchors, icon references and local assets. Skips cleanly if
  jsdom is not installed.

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
- [ ] Open Graph image and title checked in a link preview.
- [ ] Lighthouse pass on a throttled connection; fonts stay system-only.

## Design notes

- Dark, high-contrast, one ember accent (`#ff784b`) matching the app icon; text is
  never pure white on pure black.
- The hero editor mock is CSS/SVG only: no screenshot to keep in sync, no image weight.
- Responsive at 1080/960/680/400 px; the nav collapses under 960 px, the editor mock
  flattens and the inspector hides under 1080 px.
- `prefers-reduced-motion` disables reveal animations and dialog motion.
- The page works without JavaScript: prices, plan copy and the legal links are all in
  the HTML. Only the billing toggle, dialogs and platform detection need JS.
