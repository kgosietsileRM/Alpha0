# Alpha0 documentation

| Document | What it covers |
| --- | --- |
| [Pricing model](pricing.md) | The final plans, unit economics, what changed from the first draft, how to change a price safely |
| [Licensing architecture](licensing.md) | Key format, email + device binding, token verification, statuses, gates, storage, threat model |
| [Licence service](../licensing/server/README.md) | API, CLI, configuration, webhooks, signing keys, deployment checklist |
| [Website](../site/README.md) | Site structure, deploy config, pricing UI, deep links, tests |
| [App guide](../app/docs/alpha0.md) | Using Alpha0, file formats and current limitations |
| [App README](../app/README.md) | Development, builds, Tauri shell and the licensing integration |

The single source of truth for plans and prices is
[`pricing/catalog.json`](../pricing/catalog.json). The site copy, the app mirror and the
server all derive from it, and each test suite fails on drift.
