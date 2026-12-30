# Alpha0 server

A zero-dependency Node.js server that turns the static site into a
full-stack application: real accounts, real persistence, real sessions.

## Stack

- **Node >= 22.5** — built-in `node:sqlite` (SQLite WAL), `node:http`, `node:crypto`
- **Zero npm packages** — nothing to install, nothing to audit
- **Database**: `server/data/alpha0.db` (created on first boot; delete it to reset)

## Run

```sh
node server/index.js            # http://0.0.0.0:8787
```

Environment variables:

| Variable  | Default                        | Purpose                    |
| --------- | ------------------------------ | -------------------------- |
| `A0_PORT` | `8787`                         | Listen port                |
| `A0_HOST` | `0.0.0.0`                      | Bind address               |
| `A0_DB`   | `server/data/alpha0.db`        | SQLite database path       |

The server serves the generated `site/` directory and the JSON API from
the same origin. The frontend probes `/api/health` on load: when it
answers, accounts/replies/votes/library run against the server; when it
does not (static hosting), everything falls back to the browser-local
layer. Same pages, same UI, both worlds.

## API

| Method | Route                              | Auth | Purpose                          |
| ------ | ---------------------------------- | ---- | -------------------------------- |
| GET    | `/api/health`                      | –    | Liveness + catalogue counts      |
| POST   | `/api/auth/signup`                 | –    | Create account, start session    |
| POST   | `/api/auth/signin`                 | –    | Sign in (rate limited)           |
| POST   | `/api/auth/signout`                | –    | Destroy session                  |
| POST   | `/api/auth/recover`                | –    | Reset password with a kit code   |
| GET    | `/api/auth/session`                | –    | Current user or `null`           |
| PATCH  | `/api/profile`                     | ✓    | Name, bio, accent, avatar        |
| POST   | `/api/profile/password`            | ✓    | Change password (revokes others, rotates kit) |
| POST   | `/api/profile/email`               | ✓    | Change email (password-confirmed) |
| POST   | `/api/recovery`                    | ✓    | Regenerate recovery kit (password-confirmed) |
| GET    | `/api/sessions`                    | ✓    | Devices (UA/IP fingerprint, sid) |
| POST   | `/api/sessions/revoke`             | ✓    | Revoke one device by sid         |
| POST   | `/api/sessions/revoke-others`      | ✓    | Revoke every other device        |
| GET    | `/api/export`                      | ✓    | Download all own data as JSON    |
| DELETE | `/api/account`                     | ✓    | Delete account (password-confirmed, replies anonymized) |
| GET    | `/api/library`                     | ✓    | Saved, installs, votes           |
| PUT/DEL| `/api/library/saved/:slug`         | ✓    | Save / unsave a package          |
| PUT/DEL| `/api/library/installs/:slug`      | ✓    | Mark install / remove            |
| GET    | `/api/threads/:slug/replies`       | –    | Server replies for a thread      |
| POST   | `/api/threads/:slug/replies`       | ✓    | Post a reply (2 000 char cap)    |
| GET    | `/api/threads/:slug/votes`         | –    | Vote counts + mine               |
| POST   | `/api/threads/:slug/votes`         | ✓    | Toggle vote (one per user)       |
| GET    | `/api/audit`                       | –    | Security trail (own + global)    |

## Security

- **scrypt** password hashing (N=16384, r=8, p=1), 16-byte random salt,
  constant-time comparison
- **DB-backed sessions** in HttpOnly cookies — `SameSite=None; Secure;
  Partitioned` (CHIPS) when secure so embedded previews keep sessions,
  `Lax` on plain HTTP; 30-day sliding expiry, per-device revocation
- **Recovery kits**: 16-character single-use codes hashed at rest (never
  stored raw); rotation on password change and after recovery
- **Auth rate limit** configurable with `A0_AUTH_LIMIT` (default 20 per
  5 minutes per IP); per-email lockout after 5 failures
- **Brute-force throttle**: 5 failed passwords in 10 minutes locks that
  email for 5 minutes (per-email, DB-persisted)
- **Rate limits**: 240 req/min per IP overall, 20 auth attempts / 5 min
- **Origin checks** on every mutating request (CSRF), strict JSON body
  caps (250 KB, 20 KB for replies), slug whitelists against the catalogue
- **Headers**: `X-Content-Type-Options`, `Referrer-Policy`,
  `X-Frame-Options`, `Permissions-Policy`; path traversal blocked
- **Audit trail** in the database; the client never decides security

## Deploy

```sh
docker compose up -d --build          # container with a data volume
# or bare metal:
cp deploy/alpha0.service /etc/systemd/system/ && systemctl enable --now alpha0
```

Behind nginx/Caddy: terminate TLS at the proxy, set `A0_TRUST_PROXY=1`,
and forward to `127.0.0.1:8787`. Cookies gain the `Secure` flag and HSTS
automatically when the request arrives over HTTPS. Static assets are
ETag-revalidated and gzip-compressed by the server itself.

## Operations

- `GET /api/health` reports `{ok, version, uptime, packages, threads}` — wire it to your monitor
- `SIGTERM`/`SIGINT` close the HTTP server first, then checkpoint the SQLite WAL and exit
- `A0_LOG=json` switches request logs to one JSON object per line
- Delete `server/data/alpha0.db*` to reset everything (dev only)

## Tests

```sh
cd server && npm test      # 17 integration tests on a temp database
```
