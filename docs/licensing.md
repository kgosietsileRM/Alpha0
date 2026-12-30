# Licensing architecture

How Alpha0 turns a purchase into a working, offline-friendly license — and how each
piece is wired. The marketing copy lives on the site (`site/`), the business model is
explained in `docs/pricing.md`, and the service's own API reference is in
`licensing/server/README.md`.

## Principles

1. **One key, five platforms.** Platform is a device property, not a product SKU.
2. **Email + device binding.** A key only works with the buyer's email and only on the
   number of devices the plan allows.
3. **Offline by default.** Activation needs the network. Editing, rendering and
   exporting do not.
4. **No dark patterns.** A lapsed license never encrypts or withholds project files.
5. **No raw hardware identifiers.** The server stores a locally derived hash, a device
   name and a platform — never a MAC address or serial number.

## Components

```
┌──────────────────────┐   1. buy / webhook     ┌──────────────────────────┐
│ Merchant of record   │ ─────────────────────▶ │ licensing/server         │
│ (Paddle, Stripe, …)  │  HMAC-signed events    │ Node, zero deps          │
└──────────────────────┘                        │ JSON store + outbox      │
                                                │ ES256 signing key        │
                                                └────────────┬─────────────┘
                                                             │ 2. activate / validate
                                                             │    (TLS, JSON)
┌────────────────────────────────────────────────────────────▼─────────────┐
│ Alpha0 app (Tauri 2: macOS, Windows, Linux, iOS, Android)                │
│  src/licensing/                                                          │
│   api.ts      HTTP client + friendly errors                              │
│   device.ts   install id + hardware hints → SHA-256 device id            │
│   keys.ts     key format/checksum + embedded public JWKs                 │
│   token.ts    compact JWS verification (WebCrypto ES256)                 │
│   status.ts   trial / active / grace / expired evaluation                │
│   store.ts    zustand store, persistence, background refresh             │
│   gate.tsx    requireFeature() + <StudioLock>                            │
└──────────────────────────────────────────────────────────────────────────┘
```

The app never asks the server whether an export is allowed. It verifies a signed token
locally; the server is only needed to activate, refresh or deactivate.

## The catalog is the source of truth

`pricing/catalog.json` defines plans, prices, device limits, profile limits, trial
policy, entitlements and add-ons. Three consumers mirror it:

| Consumer | File | How drift is prevented |
| --- | --- | --- |
| Marketing site | `site/catalog.json` (copy), `site/pricing.js` (fallback) | `site/test/site.test.mjs` |
| App | `app/src/licensing/plans.ts` | `app/tests/unit/licensing.test.ts` |
| Server | `licensing/server/src/catalog.mjs` (reads the JSON) | `licensing/server/test/licensing.test.mjs` |

Change prices in `pricing/catalog.json` first, copy it to `site/catalog.json`, update
`plans.ts`, then run all three test suites. Per-seat annual prices are quoted **per
month** and multiplied by 12 in `amountFor`; flat annual prices are already yearly
totals. Mixing those two conventions is the easiest way to misprice Team.

## License keys

```
A0-STDO-7Q4M-XK2P-9WTA-3FHB-N
│  │    │              │    └ checksum (mod 32)
│  │    └ 16 data chars └──────┘
│  └ plan code: PERS | STDO | TEAM
└ product prefix
```

- Crockford base32 (`0-9A-HJKMNP-TV-Z`): no I, L, O or U, so keys survive being read
  aloud or retyped.
- 80 bits of entropy from `randomInt`, plus a mod-32 checksum to catch typos.
- `normaliseLicenseKey()` accepts lower case, spaces and missing hyphens. The stored
  value is always canonical.
- The server stores `sha256(key)`, not the key. It can re-issue only through the
  original email/outbox flow.

## Device identity: why not "the MAC address"

The brief was a key "coupled with email and MAC address". A literal MAC-only binding
breaks real users:

- Wi-Fi ↔ Ethernet ↔ dock ↔ VPN changes the adapter order and address.
- Modern phones and tablets do not expose hardware MAC addresses to apps at all.
- Virtual machines and privacy randomisation change them frequently.
- A raw MAC is a persistent hardware identifier and a privacy liability.

So the app builds a **composite device fingerprint** (`app/src/licensing/device.ts`):

```
installId   random UUID, stored locally (alpha0.device.install.v1)
machineId   /etc/machine-id (Linux), MachineGuid (Windows), IOPlatformUUID (macOS)
macs        multicast/zero-filtered adapter addresses, sorted (desktop only)
os, arch, userAgent
                         ↓ SHA-256
deviceId = first 32 hex chars  ← what the server stores and binds
```

- Raw hints never leave the machine; only the derived id, a friendly name, the platform
  and the OS string are sent.
- The MAC participates as one desktop hint, exactly as a hardware signal — not as the
  sole key, and never on mobile.
- The install id makes the id stable across network changes, and lets a reinstall be
  treated as a new device rather than silently reusing a slot.
- A user can rename the device before activating; the name is cosmetic.

Losing the install id (clearing app storage, OS reinstall) produces a new device id.
The user frees the old slot in **License & plans → Devices**.

## Tokens

Compact JWS, ES256 (P-256 + SHA-256, raw `r||s`), `typ: "A0-LICENSE"`.

```json
{
  "v": 1,
  "iss": "alpha0-license",
  "aud": "alpha0-app",
  "sub": "lic_…",
  "email": "ada@example.com",
  "plan": "studio",
  "mode": "annual",
  "seats": 1,
  "deviceLimit": 4,
  "deviceId": "9f2c…",
  "deviceName": "Studio Mac",
  "entitlements": ["core", "export", "marketplaceInstall", "developerAuthoring"],
  "updatesUntil": 1790000000,
  "renewsAt": 1790000000,
  "keyHint": "A0-…-3FHB",
  "iat": 1767000000,
  "exp": 1767600000
}
```

- App verification (`token.ts`): header `alg` must be ES256, `typ`/`iss`/`aud` are
  checked, `kid` selects an embedded public JWK, `exp` is enforced with a 60-second
  skew allowance, and `deviceId` must match this machine.
- The app deliberately does **not** trust the claims JSON returned alongside the token;
  it re-verifies the token and uses those claims.
- Lifetime: 7 days for subscriptions, 400 days for perpetual licenses.
- Student terms add `"program": "student"` and `"profileLimit": 2`, and are signed
  with `collabHosted` and `prioritySupport` already removed from `entitlements`. The
  app does not re-derive those exclusions; it trusts the signed claim and shows the
  narrower device/profile limits and the `Student · N days left` chip.
- Multiple public keys are supported (`LICENSE_PUBLIC_KEYS`), which is what key rotation
  looks like: ship a build that trusts `prod-2`, start signing with it, retire `prod-1`.

## Status evaluation

`status.ts` turns claims + local state into one of:

| Status | Meaning | Entitlements |
| --- | --- | --- |
| `trial` | 90 days (3 months) from first launch, Personal + Studio features | Personal + Studio |
| `active` | Valid token and current subscription/ownership (students: a 12-month term) | Plan |
| `grace` | Token expired < 14 days ago, or subscription renewal passed within 30 days | Plan (offline/grace) |
| `expired` | Grace exhausted, subscription ended, no WebCrypto and no recent check | `core` |
| `revoked` | Server reported revocation/refund | `core` |
| `invalid` | Signature invalid or device mismatch | `core` |
| `unlicensed` | No key stored and no trial left | `core` |

`core` — opening, editing, saving and organising projects — is never gated. Exports,
plugin installation and Studio authoring are.

The background clock recomputes every 5 minutes and refreshes online at most once every
20 hours, plus on `online` events. A silent network failure changes nothing; a signed
token keeps working until its grace window closes.

## Flows

### Trial

First launch writes `alpha0.license.trial.v1 = { startedAt }` locally. No account, no
card, no server call. The trial runs for 90 days (three months) and unlocks the Studio
superset, which includes every Personal tool; Team admin is excluded. After 90 days the
status becomes `unlicensed` and export/plugin actions open the license dialog. The trial
record is local, so a determined user can reset it by clearing storage; at this price
point that is an acceptable trade for zero signup friction. Server-issued trials are a
possible v2.

### Activation

1. User opens **License & plans** (Help menu, Home chip, or a gated action).
2. Enters key + purchase email. The key is validated locally (shape + checksum) first.
3. `POST /v1/activate` with `{ key, email, device: { id, name, platform, os } }`.
4. Server normalises the key, hashes it, finds the license, compares the email
   case-insensitively, checks status and the device limit.
5. Server stores the device record, signs a token and returns
   `{ token, claims, license, devices }`.
6. App verifies the token, persists `{ email, key, token, lastOnlineAt, devices }` in
   local storage and recomputes entitlements.

Errors are mapped to human copy in `friendlyLicenseError()`; the dialog shows the
message and keeps the form filled in.

### Refresh

`POST /v1/validate` with `{ key, email, deviceId }`. It also updates `lastSeenAt`, which
is why the device list on the site/app can show activity without a heartbeat endpoint.

### Deactivation

`POST /v1/deactivate` removes the device record and frees the slot immediately. The app
clears the local token. Removing the current device signs this machine out; the license
key stays known so re-activation is one click.

### Refunds, revocations and lapsed subscriptions

- The payment webhook marks the license `refunded`/`revoked` or lets the subscription
  expire.
- The server refuses further activation/validation with `license_inactive` or
  `subscription_expired`.
- Existing tokens keep working for their remaining lifetime/offline grace. This is
  intentional: revoking a refund should not corrupt a project mid-edit. Fresh
  validations lock the app down to `core`.

### Plan changes

The server issues a new token with new claims. The app adopts it on the next refresh; no
reinstall. Device limits are evaluated live.

## Entitlements and gates

| Feature id | Personal | Studio | Team | Gate location |
| --- | --- | --- | --- | --- |
| `core` | ✓ | ✓ | ✓ | never gated |
| `export` | ✓ | ✓ | ✓ | `commands/project.tsx`, `nodes/files.ts`, Workspace export button |
| `marketplaceInstall` | ✓ | ✓ | ✓ | `alpha/Workspace.tsx` review/install |
| `developerAuthoring` | — | ✓ | ✓ | Developer workspace → `<StudioLock>` |
| `collaboration` | — | ✓ | ✓ | local profiles (`UserManager`) |
| `collabHosted` | — | sub only | ✓ | future review UI |
| `prioritySupport` | — | ✓ | ✓ | support routing |
| `adminConsole` | — | — | ✓ | future team admin |

Usage patterns:

```tsx
import { requireFeature } from '@/licensing/gate';

function exportProject() {
  if (!requireFeature('export')) return; // opens the license dialog
  …
}

const canDevelop = useFeature('developerAuthoring');
```

**Profile limits** are enforced in `components/UserManager.tsx`: going past the limit
opens the plans tab and shows “N of M profile slots”. Current limits: 1 / 8 / 24.

## App storage

| Key | Contents |
| --- | --- |
| `alpha0.license.v1` | `{ email, key, token, lastOnlineAt, devices }` |
| `alpha0.license.trial.v1` | `{ startedAt }` |
| `alpha0.license.api.v1` | `{ base }` — optional self-hosted API override |
| `alpha0.device.install.v1` | Random install id used in the device hash |

Stored via `studio/settings` (`readLocal`/`storeLocal`) so the same persistence rules as
the rest of the app apply. Signing out clears license state but leaves the trial record
and install id intact.

## Service API summary

The app uses four endpoints (full reference in `licensing/server/README.md`):

| App call | Endpoint |
| --- | --- |
| `activateLicense()` | `POST /v1/activate` |
| `validateLicense()` | `POST /v1/validate` |
| `deactivateDevice()` | `POST /v1/deactivate` |
| `fetchLicense()` | `GET /v1/license?key=&email=&deviceId=` |

Base URL: `VITE_LICENSE_API` → `/license-api/v1` in dev (Vite proxy) →
`https://license.alpha0.studio/v1` in production. Users can override it in the license
dialog's advanced field; that override is stored locally.

Error codes the app distinguishes: `device_limit`, `invalid_key`, `email_mismatch`,
`license_not_found`, `license_inactive`, `subscription_expired`,
`device_not_activated`, `network`, `timeout`, `bad_response`.

## Security model and honest limitations

**What the design does well**

- Keys are unguessable and typo-resistant; the server stores hashes.
- Tokens are signed with a key that never ships in the app.
- Device binding is privacy-preserving and tolerant of network changes.
- Offline use is real, not a 24-hour leash.
- Refunds/revocations take effect within one token lifetime (or immediately for new
  activations).

**What it does not do (yet)**

- **Client-side enforcement is patchable.** A determined user can edit a web build to
  skip `requireFeature`. Closing that requires code signing/notarisation, Tauri
  integrity checks and native enforcement of the export path. The goal today is honest
  customers, not DRM.
- **The trial is local.** Clearing app storage resets it. A server trial tied to a
  device or email is the next step if abuse shows up.
- **Fingerprints drift.** OS reinstalls and storage resets create a new device; the user
  frees slots manually. Do not make the fingerprint stricter without a recovery path.
- **Revocation is eventual when offline.** Grace windows trade piracy friction for
  legitimate offline work.
- **No self-serve web portal yet.** The server has admin endpoints and the app manages
  devices, but customers cannot sign in on the web to download invoices or move licenses.
- **Payment checkout is external.** `POST /v1/orders` records intent and returns a
  checkout URL; the merchant of record owns cards, tax and receipts.

## Native side

`src-tauri/src/device.rs` exposes one command:

```rust
#[tauri::command]
pub fn device_identity() -> DeviceIdentity
```

- Linux: `/etc/machine-id`/`/var/lib/dbus/machine-id`, sysfs adapters.
- macOS: `ioreg` IOPlatformUUID and `ifconfig` enet addresses.
- Windows: `HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid` via `reg`, `getmac`.
- Filters multicast, loopback, zero and locally administered addresses; caps the list.
- All commands have timeouts and fall back to `None`/empty rather than failing
  activation. Web builds use only the install id + UA.

There is no Rust toolchain in this environment, so `device.rs` and its registration in
`lib.rs` are correct by inspection only. Run `cargo check` in `app/src-tauri` on a
machine with Rust before shipping.

## Testing

```bash
# app licensing logic (key format, catalog parity, token verification, status matrix)
cd app && pnpm test -- tests/unit/licensing.test.ts

# service (25 tests, temp store, no network)
cd licensing/server && npm test

# site pricing copy + DOM smoke
cd site && npm install && npm test
```

Manual happy path:

```bash
cd licensing/server
A0_ADMIN_TOKEN=dev A0_WEBHOOK_SECRET=dev A0_LICENSE_DB=/tmp/a0.json npm start
node src/cli.mjs issue --email a@b.co --plan studio --mode annual

cd ../../app
A0_LICENSE_PROXY=http://127.0.0.1:8787 pnpm dev
# Home → license chip → activate with the printed key and a@b.co
```

Then check: Home chip turns green; export works; Developer unlocks; a second browser
profile activates as a second device; the fifth device on Studio is refused with
`device_limit`; deactivating one frees the slot; stopping the server and reloading still
works offline; revoking the license and refreshing drops to `core`.

## Shipping checklist

- [ ] Fresh production key pair; private key in a secret manager; public key embedded and in the build.
- [ ] `NODE_ENV=production`, TLS, CORS allowlist, rate limiting in front, backups of `.data/`.
- [ ] Real payment webhook replayed twice (idempotent) and refund tested end to end.
- [ ] Outbox wired to transactional email; key delivery confirmed from a cold start.
- [ ] `cargo check`/`cargo test` run on each platform; device ids observed on macOS, Windows and Linux.
- [ ] iOS/Android builds activate and deactivate without exposing MACs.
- [ ] License agreement, refund policy and privacy text reviewed (`site/legal.html`).
- [ ] Support runbook: lost key, lost email access, device reset, refund, disputed charge.
