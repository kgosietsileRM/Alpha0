# Alpha0 license service

A small, dependency-free Node service that issues and validates Alpha0 licenses. It
owns the license database, signs short-lived ES256 tokens for the app, and accepts
signed webhooks from a payment provider.

- **Runtime:** Node ≥ 20.11, zero npm dependencies
- **Storage:** one JSON file, written atomically (`A0_LICENSE_DB`)
- **Outbox:** newline-delimited JSON of emails to send (`A0_OUTBOX`)
- **Catalog:** `../../pricing/catalog.json` is the single source of prices
- **App contract:** `../../docs/licensing.md`

This service does **not** process payments. A merchant of record (Paddle, Lemon
Squeezy, Stripe, …) sends a signed `order.paid` webhook; the service issues the key,
writes an email job to the outbox, and returns the key once to the webhook caller.

## Quick start

```bash
cd licensing/server
A0_ADMIN_TOKEN=dev A0_WEBHOOK_SECRET=dev npm start
```

Then, in another shell:

```bash
# Issue a license without a payment provider (development only)
node src/cli.mjs issue --email ada@example.com --plan studio --mode annual

# Verified student: 12-month Studio term, capped at 24 free months per email
node src/cli.mjs issue --email ada@example.edu --program student --institution "Example University"

# Inspect and manage licenses (ids come from `list`)
node src/cli.mjs list
node src/cli.mjs renew --id lic_xxx --until 2027-12-31
node src/cli.mjs revoke --id lic_xxx
node src/cli.mjs reinstate --id lic_xxx

# Generate a production signing pair (writes keys/production-private.jwk.json)
node src/cli.mjs keygen
```

Point the app at the service during development with Vite's proxy:

```bash
# terminal 1
A0_ADMIN_TOKEN=dev A0_WEBHOOK_SECRET=dev npm start --prefix licensing/server

# terminal 2 — /license-api/* is proxied to http://127.0.0.1:8787
A0_LICENSE_PROXY=http://127.0.0.1:8787 pnpm -C app dev
```

In production the app calls `https://license.alpha0.studio/v1` unless overridden in
the app's license settings or with `VITE_LICENSE_API` at build time.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `A0_HOST` | `0.0.0.0` | Bind address |
| `A0_PORT` / `PORT` | `8787` | Listen port |
| `A0_LICENSE_DB` | `licensing/server/.data/licenses.json` | License + order records |
| `A0_OUTBOX` | `licensing/server/.data/outbox.jsonl` | Queued key-delivery emails |
| `A0_ADMIN_TOKEN` | — | Required for `/v1/admin/*`; unset disables admin |
| `A0_WEBHOOK_SECRET` | — | HMAC secret for payment webhooks |
| `A0_CHECKOUT_URL` | — | Base checkout URL returned by `POST /v1/orders` |
| `A0_ALLOWED_ORIGINS` | `*` | Comma-separated CORS allowlist |
| `A0_LOG_REQUESTS` | off | `1` logs method, path, status, duration — never bodies |
| `A0_LICENSE_KEY_FILE` | dev key | Path to a P-256 private JWK |
| `A0_LICENSE_PRIVATE_KEY` | — | Inline private JWK JSON (takes precedence) |
| `A0_LICENSE_KID` | key's `kid` | Key id embedded in token headers |
| `A0_ALLOW_DEV_KEYS` | off | Set to `1` only for a deliberate dev `NODE_ENV=production` |

Set `NODE_ENV=production` in production: the service refuses to sign with the
committed development key unless `A0_ALLOW_DEV_KEYS=1`. `A0_ADMIN_TOKEN` and
`A0_WEBHOOK_SECRET` must be long random values. Run behind TLS (Caddy, nginx, Fly,
Render, …) and keep the data directory on a persistent volume. The service is
single-process by design: run one replica, or move the store to SQLite/Postgres before
scaling out.

## Routes

### Public

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| `GET` | `/v1/health` | — | `{ ok, service, version, catalog, plans, keyId, studentFreeMonths, now }` |
| `GET` | `/v1/public-key` | — | `{ keys: [publicJwk] }` |
| `POST` | `/v1/activate` | `{ key, email, device: { id, name, platform, os, fingerprint? } }` | `{ token, claims, license, devices }` |
| `POST` | `/v1/validate` | `{ key, email, deviceId }` | `{ token, claims, license, devices }` |
| `POST` | `/v1/deactivate` | `{ key, email, deviceId }` | `{ ok, devices }` |
| `GET` | `/v1/license` | `?key=&email=&deviceId=` | `{ license, devices }` |
| `POST` | `/v1/orders` | `{ planId, billing, seats?, email }` | `201 { order, checkoutUrl }` |

Errors are `{ error: { code, message, details? } }` with stable codes:

```
missing_key invalid_key license_not_found email_mismatch license_inactive
subscription_expired device_limit device_not_activated invalid_device
invalid_seats unsupported_billing invalid_signature invalid_json invalid_body
invalid_date unknown_plan rate_limited webhook_disabled missing_event_id
unknown_event unauthorized unknown_program invalid_term student_limit_reached
not_found server_error
```

### Admin (`x-admin-token: $A0_ADMIN_TOKEN`)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/admin/licenses` | List records (`?email=` optional) |
| `POST` | `/v1/admin/licenses` | Issue a key directly |
| `POST` | `/v1/admin/licenses/:id/revoke` | Revoke by internal license id |
| `POST` | `/v1/admin/licenses/:id/reinstate` | Reactivate |
| `POST` | `/v1/admin/licenses/:id/renew` | `{ until? }` extend the period; students add up to 12 months, no date |

Issue:

```bash
curl -sS http://localhost:8787/v1/admin/licenses \
  -H "x-admin-token: $A0_ADMIN_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"email":"ada@example.com","planId":"studio","mode":"annual"}'
```

Student term (the `program` field is the only accepted value today; `termMonths`
is optional, 1–12, default 12; `institution` is optional and stored for support):

```bash
curl -sS http://localhost:8787/v1/admin/licenses \
  -H "x-admin-token: $A0_ADMIN_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"email":"ada@example.edu","program":"student","institution":"Example University"}'
```

A student license is Studio annual with **1 seat**, `deviceLimit: 2`,
`profileLimit: 2`, `renewing: false`, and entitlements minus `collabHosted` and
`prioritySupport`. The server tracks the allowance across every student key issued to
that email: another term is allowed only while fewer than `policy.studentFreeMonths`
(24) months have been granted. Renew the existing license instead of issuing a second
key for the same student — a second key consumes another term from the same allowance. `POST .../renew` appends one 12-month term and returns
`409 student_limit_reached` once the allowance is spent. Do not pass `until` for a
student renewal (`400 invalid_date`); proof of enrolment is checked by a human before
each term, not by this service.

After the allowance, issue the ordinary 50% education price through the checkout flow —
a student key is not a discount entitlement.

### Webhooks

`POST /v1/webhooks/payments` verifies `x-alpha0-signature: t=<unix>,v1=<hex>` where
`v1 = HMAC-SHA256(secret, "<t>.<raw body>")`. Timestamps outside a 300-second window
are rejected. Events are idempotent by `event.id`; replays return the stored result.

| Event | Effect |
| --- | --- |
| `order.paid` | Issue a key for `data.email` + `data.planId` + `data.mode`, queue the email |
| `subscription.renewed` | Extend the period (`data.licenseId` or `data.key`, optional `until`) |
| `subscription.cancelled` | Set `renewing=false`; access continues to the paid period end |
| `license.refunded` | Mark the license `refunded` |

## Keys and tokens

- `keys/dev-private.jwk.json` + `dev-public.jwk.json` are **development only** and
  committed deliberately so tests and local runs work. Never ship `dev-1`.
- `node src/cli.mjs keygen` writes `keys/production-private.jwk.json` (git-ignored) and
  prints the public JWK. Keep the private key in your secret manager; embed the public
  key in `app/src/licensing/keys.ts` (`LICENSE_PUBLIC_KEYS`) and serve it from
  `/v1/public-key`.
- Tokens are compact JWS, ES256, `typ: "A0-LICENSE"`, header `kid`, claims:
  `v, iss, aud, sub, email, plan, mode, seats, deviceLimit, deviceId, entitlements[],
  updatesUntil, renewsAt, keyHint, iat, exp`; student tokens also carry
  `program: "student"` and `profileLimit`.
- Access tokens live 7 days (perpetual: 400 days). The app verifies the signature
  offline and keeps working through its grace window, revalidating in the background.
- Device identity: the server stores an id generated by the app plus a display name,
  platform, OS and timestamps. The app hashes install and hardware hints locally; it
  never sends a raw MAC address. See `docs/licensing.md` for the reasoning.

## Tests

```bash
npm test   # node --test test/*.test.mjs — 25 tests, temp store, no network
```

The suite covers key format and checksum, catalog parity with the app, checkout
maths (including annual per-seat × 12), activation, email matching, device limits,
deactivation, revocation, renewal, the student allowance (including the 24-month cap
across keys), webhook signatures and idempotency.

## Production checklist

- [ ] Run `node src/cli.mjs keygen`; store the private JWK in a secret manager and set `A0_LICENSE_KEY_FILE`.
- [ ] Embed the public JWK in `app/src/licensing/keys.ts` and ship an app build.
- [ ] Set `NODE_ENV=production`, `A0_ADMIN_TOKEN` (32+ random bytes) and `A0_WEBHOOK_SECRET`.
- [ ] Terminate TLS; restrict `A0_ALLOWED_ORIGINS` to the Tauri webview origins you use.
- [ ] Put `.data/` on a backed-up persistent volume and test a restore.
- [ ] Connect the outbox to a transactional email provider; verify key delivery.
- [ ] Send a real sandbox webhook and replay it to confirm idempotency.
- [ ] Alert on 5xx rate, webhook signature failures and disk space.
- [ ] Have the license agreement and privacy policy reviewed (`site/legal.html`).
