# Alpha0

A local-first creative studio for animation, compositing, illustration, writing and
node-driven effects. One project file, four workspaces, five platforms: **macOS, iOS,
Android, Windows and Linux**.

This repository contains the application, the marketing site, the pricing catalog and
the license service that sells and activates it.

> **Status:** 0.1.0 preview. The studio runs; installers and store builds are being
> signed. Pricing and licensing are implemented end to end in development.

## Repository map

| Path | What it is |
| --- | --- |
| `app/` | React 19 + TypeScript + Vite + Tauri 2 application |
| `app/src/licensing/` | Key format, device fingerprint, token verification, status evaluation, store and gates |
| `pricing/catalog.json` | **The single source of truth** for plans, prices, limits and entitlements |
| `site/` | Multi-page marketing site, marketplace, forum, pricing UI and legal pages |
| `licensing/server/` | Zero-dependency Node license service, CLI, tests and dev keys |
| `docs/` | Architecture, pricing rationale and product guides |
| `justfile` | Task recipes for the app, site, license service and platform builds |

## Quick start

```bash
# Application (needs Rust 1.94+ and the Tauri platform prerequisites)
cd app && pnpm install
just              # desktop app
just web-dev      # browser-only Vite server

# Marketing site — no build step
just site         # http://localhost:4173

# License service
just license-server   # needs A0_ADMIN_TOKEN and A0_WEBHOOK_SECRET in production
just license-issue email=ada@example.com plan=studio mode=annual
```

Development wiring for activation:

```bash
A0_ADMIN_TOKEN=dev A0_WEBHOOK_SECRET=dev npm start --prefix licensing/server
A0_LICENSE_PROXY=http://127.0.0.1:8787 pnpm -C app dev
```

## Pricing at a glance

USD, one license covers all five platforms.

| | Personal | Studio | Studio Team |
| --- | --- | --- | --- |
| Own it | $69 | $179 | — |
| Annual | $35/yr | $109/yr | $9/seat/mo ($324/yr for 3) |
| Monthly | $4.50 | $12.90 | $11/seat/mo |
| Devices | 2 | 4 | 4 per seat, pooled |

3-month Personal and Studio trial, 30-day renewal grace, 14-day refunds, 12 months
of updates with a perpetual license. Verified students get **24 months of Studio free**,
issued as two 12-month terms (2 devices, 2 profiles, no hosted review or priority
support); proof of enrolment is checked before each term. The reasoning, unit economics and open questions
are in [docs/pricing.md](docs/pricing.md).

## Licensing

A purchase produces a key in the form `A0-STDO-XXXX-XXXX-XXXX-XXXX-C`, paired with the
buyer's email. Activation binds the key to a locally generated device fingerprint
(install id + machine hints, hashed on the device); the server stores the hash, a device
name and the platform, never a raw MAC address. The service signs a short-lived ES256
token that the app verifies offline, so editing and rendering never depend on the
network.

- Architecture and threat model: [docs/licensing.md](docs/licensing.md)
- Service API and deployment: [licensing/server/README.md](licensing/server/README.md)
- Marketing site and deploy config: [site/README.md](site/README.md)
- Product guide: [app/docs/alpha0.md](app/docs/alpha0.md)

## Tests

```bash
just typecheck                                # TypeScript
just test                                     # Vitest, 1076 tests
cd licensing/server && npm test               # 25 license-service tests
cd site && npm test                           # 17 site tests (jsdom optional)
```

The pricing catalog has three mirrors — the site copy, `app/src/licensing/plans.ts`
and the server's reader — and each test suite fails if they drift.

## Builds

`just build-mac`, `just build-win`, `just build-lnx`, `just build-ios`, `just build-apk`
produce native bundles; `just build` and `just build-portable` produce web builds. See
`app/README.md` for platform prerequisites and the current scope.
