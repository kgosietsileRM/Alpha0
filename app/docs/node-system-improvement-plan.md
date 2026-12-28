# Node system improvement plan

## Goal and scope

Make the complete node system reliable, predictable, discoverable and faster under real workloads, while preserving existing projects and improving parity with applicable Artist tools, effects and properties. This plan covers all 627 cataloged kinds across 13 categories identified in [the audit](node-system-audit.md), plus graph editing, groups, assets, serialization, evaluation, playback and export. The inventory is a snapshot; regenerate it when the catalog changes.

The audit established implementation facts, not the severity of every suspected issue. First reproduce risks and measure performance; do not treat untested possibilities as proven bugs. This is an implementation plan, not a claim that the work is complete.

### Principles

- Keep `app/` and its Tauri shell as the primary desktop application. Migrate measured processing hotspots to Rust gradually; preserve a correct TypeScript/browser path.
- Preserve old project and graph behavior wherever possible. Never silently lose nodes, links, layer data, media references or artwork. Version intentional behavioral changes and provide migration or an explicit compatibility option where needed.
- Existing `.a0` JSON remains compatible. Node graphs use `.and`; `.aa0` assets are converted layers/groups with dependencies, not arbitrary media. Respect the configured `.aa0` import behavior and warn and allow incomplete export for missing linked/offline media.
- Distinguish previews from final export, but make quality differences visible. Do not silently reduce export quality or raise resource limits without safeguards.
- Preserve automatic **and** manual artistic controls for Smart Smear.
- Deliver in small independently reviewable changes, each with regression tests and release notes for user-visible changes. Do not wait for every phase before shipping safety fixes.

## Roadmap and dependencies

| Phase | Outcome | Depends on | Ship gate |
|---|---|---|---|
| 0 | Reproducible baseline, inventory and measurement harness | None | Representative fixtures run and current behavior recorded |
| 1 | Safe render ownership and deterministic, isolated flow state | 0 | Playback, seek, instances, preview and export regression tests pass |
| 2 | Observable resource limits and dependable output | 0; coordinate with 1 | No silent truncation; export policies and boundary tests pass |
| 3 | Catalog-wide contract coverage and compatibility | 0; builds on 1–2 | Every kind has a maintained contract record and automated baseline checks |
| 4 | Artist workflows, groups, assets and family-specific fixes | 1–3 foundations | Parity matrix is actionable; each shipped family passes its acceptance suite |
| 5 | Measured scalability and staged Rust migration | 0–3; can proceed incrementally | Benchmarks show improvement without correctness or memory regressions |
| 6 | Simulation fidelity, advanced motion and final polish | 1–5 foundations as relevant | Quality is explicit, deterministic and tested at preview and export |

Phases are logical dependencies, not a fixed calendar. A small warning or test can ship sooner. Several tracks can run in parallel after the baseline; avoid simultaneously rewriting the same runtime interfaces without an agreed contract.

## Phase 0 — establish evidence and a repeatable baseline

1. **Freeze representative fixtures.** Create small deterministic scenes and graphs for each family, plus mixed graphs with groups, linked assets, animation, offline media and overlapping outputs. Include a stateful graph evaluated sequentially, repeatedly at one frame, backward and in random frame order; two instances with matching local IDs; and preview/export interleaving. Preserve minimal reproductions of confirmed failures separately from stress fixtures.
2. **Record current behavior.** Capture graph diagnostics, output values, selected images/audio and serialization round trips. Label expected behavior versus observed-but-unapproved behavior; a snapshot is not automatically correct. Note browser, platform, scene settings, device and version.
3. **Create an opt-in local performance harness.** Measure compile, graph evaluation, rendering, peak memory where measurable, cache hit/miss and frame latency for 100, 500 and near-limit nodes; several hundred layers; nested groups; mixed audio/video; vector-heavy and simulation-heavy scenes. Include playback, repeated paints, pointer edits, forward/reverse/random scrubbing and export. Report warm/cold runs, median and p95, workload size and output hashes; do not upload user projects or telemetry without consent.
4. **Regenerate the catalog inventory in CI.** Capture each kind, family, declared sockets, controls, defaults and applicable dynamic sockets. Detect duplicate IDs and undocumented additions. Track automated coverage by actual contracts and assertions, not by searching for the kind ID in test text.
5. **Desktop test environment.** Set up a Tauri-capable CI or developer machine with Rust, system dependencies and display support. Record commands, platform and limitations. Until this exists, explicitly mark native/desktop validation as pending; do not claim browser tests verify Tauri.

**Done when:** baseline fixtures can be rerun, suspected state/native issues have minimal reproducers or a documented negative result, and performance reports are reproducible enough for before/after comparison. No numerical performance target is assumed before baseline measurement.

## Phase 1 — correctness of time, state and processing ownership

### 1A. Define deterministic stateful graph semantics

**Affected areas:** `app/src/nodes/evaluate.ts`, `runtime.ts`, `modules.ts`, graph and export callers.

1. Specify an evaluation identity that separates project/revision, scene, graph owner, full nested-instance path, node and evaluation context. Preview, export and audio sampling must not accidentally share mutable state; explicitly define which contexts may share immutable results.
2. Define frame semantics before coding: what constitutes the initial frame; behavior at the same frame twice, fractional frames, skipped frames, reverse seeks, loops, edits, scene switches and graph replacement; and whether each stateful node needs preceding-frame input. Do not claim the current feedback node enables arbitrary cyclic wiring: graph validation currently rejects cycles.
3. Choose a deterministic model for random access. Preferred direction: isolated evaluation sessions with bounded checkpoints and replay from a known starting point. Where replay is too expensive, expose an explicit bake/cache workflow or an accurately labeled preview approximation; final export must use the specified deterministic semantics. Define checkpoint invalidation for changes to upstream controls, linked media and graph definitions.
4. Make reads at a previously evaluated frame idempotent; keep frame results separate from state transitions. Scope, evict and dispose sessions on project/scene changes and export completion. Keep resource use bounded and handle cancellation.
5. Reproduce and test duplicate IDs, custom-node instances, preview/export interleaving and cache eviction. Add migration or a compatibility mode if correcting old state behavior materially changes existing projects; never silently change saved artwork without a documented policy.

**Acceptance:** same project, inputs and frame yield the specified result regardless of evaluation order or interleaved instances; repeated reads do not advance state; independently instantiated graphs do not affect each other; memory does not grow without bound in the stress test. Document any intentional exception and its UI behavior.

### 1B. Fix asynchronous native processing ownership

**Affected areas:** `app/src/fx/pixels.ts`, `app/src/reel/grade.ts`, `app/src/nodes/geometry.ts`, `app/src/engine/native*.ts`, relevant Rust commands.

1. Capture timing and output parity in actual browser and Tauri runs. Confirm when and whether late mutations become observable; treat cross-consumer corruption as a risk until reproduced.
2. Immediately eliminate unsafe fire-and-forget mutation of returned buffers or arrays. For synchronous consumers, use the synchronous TypeScript result without scheduling native work. For asynchronous workflows, return an owned result through an awaited interface; never mutate data already exposed to other consumers.
3. Design a render job with immutable inputs, revision/frame/quality identity, cancellation and stale-result rejection. Make fallback explicit and ensure a failed or unsupported native call runs the TypeScript implementation exactly once. Gate platform-specific calls correctly; validate dimensions, payload and returned byte lengths.
4. Add browser and desktop tests for native availability, errors, large payloads, stale responses, input ownership and TypeScript/Rust parity, with defined numeric or pixel tolerances where exact equality is inappropriate.
5. Keep the synchronous path until all relevant callers can safely use the async contract. Do not assume that merely invoking Rust speeds up rendering; account for serialization, copying and IPC overhead.

**Acceptance:** no late mutation of a published result; failures have a correct fallback; stale jobs cannot overwrite newer frames; desktop and browser output match the documented tolerance. Desktop claims require actual Tauri validation.

## Phase 2 — limits, diagnostics and dependable exports

### 2A. Replace silent truncation with actionable diagnostics

**Affected areas:** `nodes/geometry.ts`, `nodes/evaluate.ts`, drawing/flow code, graph UI and export UI.

- Audit every truncation and clamp, including 128 geometry paths/8,192 points, 64 image/audio parts, 32 operations, raster working sizes and solver limits. Record exactly which nodes and sockets apply; do not treat all numeric clamps as bugs.
- Emit structured diagnostics containing severity, node and socket, requested versus permitted amount, and whether data was dropped or quality reduced. Aggregate repeated messages without hiding their source. Show them on nodes, in a graph issue list and in export preflight; avoid noisy warnings per pixel or frame.
- For excessive geometry, preserve closure and topology or clearly report an incomplete result; do not cut a contour and present it as intact. Prefer explicit error or safe degradation to silent artwork change.
- Define separate bounded interactive and export budgets. Where export cannot satisfy the request, explain it and let the user choose a higher safe budget, simplify, cancel, or explicitly continue with an incomplete result. Never imply an incomplete result is complete. Missing linked/offline media follows the existing warn-and-allow-incomplete policy.
- Test at one below, exactly at and one above each limit, including nested groups and file round trips. Protect against malicious or excessively large imported graphs.

**Acceptance:** no covered truncation is invisible; export preflight identifies affected nodes and the chosen action; limits are bounded and tests prove no silent data loss.

### 2B. Make graph constraints understandable

Show graph, pin, dynamic socket, custom type, nesting and expanded-size usage where it helps, before users hit limits. Improve rejection messages with the relevant limit and recovery action. Keep cycle rejection and single-input rules explicit; consider multi-input convenience only with a clearly defined order and compatible file representation. Test loading invalid, near-limit and over-limit projects without losing the original file. Do not raise caps until benchmarks and resource budgets support it.

### 2C. Verify output and saving workflows

- Test multiple output precedence, baked-key precedence, hidden/out-of-range groups, image/audio terminal routing and disabled groups. Make conflicting outputs identifiable in the UI.
- Verify `.and` graph and `.aa0` asset export/import, dependencies, nested definitions, conditional controls and offline media. Preserve old `.a0` loading. Test exports and imports in both browser and Tauri where supported, including cancellation, failures and paths chosen by the user.
- Project creation must not save automatically. First Save/Save As chooses a location; subsequent saves overwrite the selected or opened file. Verify these application-wide behaviors when exercising node projects; do not change them as a side effect of this work.

**Acceptance:** a saved, reopened or exported representative graph preserves connections, output and dependencies; failures are actionable and do not overwrite the only good project.

## Phase 3 — systematic tests and compatibility

### 3A. Catalog-wide contract suite

For every kind, maintain its documented inputs, outputs, defaults, valid ranges/units, expected missing-input behavior, errors, applicable data types and deterministic requirements. Generate tests that:

- construct, validate, serialize and reload default nodes; exercise dynamic sockets and compatible/incompatible wiring;
- check declared output types and finite values on representative legal inputs, plus boundary and malformed inputs;
- test graph compilation with shuffled node order, disabled nodes, missing dependencies and nested groups;
- confirm documented diagnostics and limits rather than just “does not throw.”

Generated smoke tests cannot establish artistic correctness. For each family, add meaningful input/output assertions and independent reference cases, and record which kinds still lack them. Avoid a misleading percentage based solely on generated execution or literal mentions.

### 3B. Integration and regression layers

- **Unit/property:** numeric domains, graph validation, deterministic state and seed behavior, topology and conversion invariants.
- **Visual:** approved golden images for representative geometry, effects, materials, rigging, Smart Smear and 3D, with justified tolerances and platform notes. Cover transparent edges, transformed layers and high-resolution export.
- **Audio:** deterministic generated signals and offline renders; test gain, order, timing, channel counts and sample rates using numerical tolerances and clipping checks.
- **Browser:** graph editing, sockets, selection, group creation, undo/redo, warnings, playback, import/export and hundreds-of-layers workflows.
- **Tauri:** save dialogs, filesystem, native fallback, cancellation and output parity, on available supported platforms. Record untested platforms explicitly.
- **Compatibility:** fixtures for old `.a0`, current project archives, `.and` and `.aa0`; test schema upgrades, missing plugins/media and safe failures. Never overwrite the input during a migration test.

**Acceptance:** catalog changes require contract records and baseline checks; family releases require meaningful representative assertions and relevant integration tests. A passing suite must not be described as proving every artistic result.

## Phase 4 — family-specific improvements and Artist parity

Start with an auditable matrix: each applicable Artist tool, effect and property; corresponding node(s), controls, automation, input/output type, timeline behavior, limitations, export behavior, test status and priority. Mark implemented, partial, missing or intentionally not applicable, with evidence. Include older effects as well as shared catalog effects. Choose the most-used missing workflows first; obtain product decisions where behavior is ambiguous.

### Inputs, outputs and custom nodes
- Make original-track versus node-driven reads clear; test frame offsets, layer scope, missing layers, linked/offline media and nested members.
- Make output conflicts, bake ranges and image/audio terminal behavior discoverable; test multiple writers, ordering and asset conversion.
- Test custom node boundary ports, exposed properties, missing definitions, version changes, nested identity, dependencies, undo/redo and `.and`/`.aa0` round trips. Provide safe repair guidance instead of silently dropping links.

### Flow, time and math
- Apply Phase 1 semantics to feedback, accumulate, hold, toggle and edge detection; test loops, fps changes, same-frame reads, random access and multiple instances.
- Define numeric units, edge behavior for division by zero and invalid domains, interpolation and non-finite inputs. Prefer visible diagnostics with consistent documented fallback. Add property-based tests and representative reference calculations.

### Create and Vector FX
- Test path winding, holes, open/closed paths, self-intersection, degenerate shapes, coordinate spaces, style and stroke preservation. Report complexity caps and clipping.
- Identify which drawing/pixel nodes use the bounded working raster, then expose a truthful preview/export quality choice and test large outputs, transparency, color and transformed artwork. Avoid applying a blanket 512-pixel claim to unaffected nodes.
- Optimize path sampling and allocation only after profiling; protect visual output with golden tests.

### Simulation
- Document which nodes are procedural/stylized and which use numerical simulation, including effective grid sizes, steps and iteration caps. Test seeds, collisions, force limits, time jumps, long timelines, degenerate contours and stability.
- Add bounded checkpoints and deterministic replay, then measured quality presets. Any increased grid/particle/mesh budget must have memory estimation, cancellation and safe error handling.

### Rig and 3D Scene
- Rig: validate constraint ordering, coordinate spaces, deep hierarchies, missing bones, skinned paths, weight painting and interactive selection. Add reproducible silhouette/pose checks across animation and export; do not assume prior fixes eliminated all selection issues.
- 3D: document supported primitives, materials, lights, cameras and rendering limitations; test projections, clipping, transforms, nested scene ownership, compositing and export. Do not claim general-purpose 3D parity without evidence.

### Materials, video/image and audio
- Materials: cover color/alpha, UVs, missing textures, lighting, tile caches and preview/export consistency. Profile before changing shader/tile scheduling.
- Video/image: verify effect order, color and alpha, animation, multi-source graphs, high resolution and final output. Surface rack/part limits. Test shared Artist layer effects against their node equivalents.
- Audio: verify routing, effect order, channels, sample rate, time offsets, mute/volume, seek and offline render. Keep audio evaluation state and caches isolated from visual preview; test clicks, clipping and processing latency with generated signals.

### Smart Smear

First add reference scenes for translation, parent/camera movement, rotation, deformation, animated pixels, multi-source images and manual-only operation. Preserve the existing motion-following and manual distance/direction combination. Evaluate optional motion vectors or optical flow as a separate quality/capability tier only after cost and quality research; define behavior when unavailable. Keep deterministic fallback and clearly state that origin tracking cannot detect every kind of motion. Test layer effect, graph, preview and export parity.

**Acceptance for each family:** its parity entries are reviewed, shipped nodes have documented contracts and diagnostics, representative correctness tests and relevant export tests pass, and remaining gaps are listed rather than implied complete.

## Phase 5 — measured performance and gradual Rust migration

### 5A. Optimize graph execution and editor responsiveness

1. Use Phase 0 workloads to identify the highest costs and publish baseline results. Separate compile time, execution, rendering, IPC, React/editor interaction and memory.
2. Where measured, add adjacency indexes for graph traversal and reuse compiled topology while invalidating only affected dependencies. Keep validation authoritative and reject cycles.
3. Revisit the five-frame cache with byte-aware bounds, explicit eviction and per-context isolation. Do not cache mutable outputs across frames/instances. Verify invalidation on project, plugin, graph, input and quality changes.
4. Consider worker jobs, cancellation, progressive previews, virtualization or incremental recomputation only when benchmarks justify them. Keep interaction responsive and final output deterministic; never update the display with a stale result.
5. Test graphs near supported limits and hundreds of layers, measuring latency and memory as well as correctness. Establish budgets after baseline on named reference hardware; fail performance checks only when variability is understood.

### 5B. Rust stages

- **Stage 0:** safe ownership, parity and measurement from Phase 1; no migration merely for its own sake.
- **Stage 1:** pick one pure, compute-heavy kernel with measurable end-to-end benefit, bounded inputs and a TS reference. Compare total latency including IPC and copies. Add parity, fallback, malformed-input and stress tests.
- **Stage 2:** migrate additional independent geometry/raster/simulation kernels one by one, reusing versioned request/response contracts and cancellation where supported. Batch only when it reduces overhead without obscuring errors or increasing memory beyond budget.
- **Stage 3:** evaluate longer-lived native jobs or simulation sessions only after lifecycle, deterministic seek, isolation and memory management are proven. Never require Rust for portable/browser operation unless explicitly designed and documented.

**Promotion gate per kernel:** measurable improvement on representative Tauri workloads, correct visual/audio/numeric output within documented tolerance, safe error/fallback handling, bounded memory, no late mutation, and browser behavior retained. If performance or parity is worse, keep TS and document the result.

## Phase 6 — higher fidelity and product polish

After deterministic processing and measurements are in place, design preview/final quality tiers for applicable raster and simulation nodes. Show effective resolution, resource estimates, active approximations and export settings. Include cancellation and graceful resource exhaustion. Validate increased simulation detail, preview/export consistency and checkpoint invalidation on target hardware. Continue with prioritized Artist parity gaps and optional advanced Smart Smear motion based on the matrix and measured value.

Improve node discovery with searchable categories, units, examples, tooltips, socket explanations, warnings and templates. Add a usage meter and navigation to the source of a diagnostic. Ensure controls, focus states and node panels respect selected themes and accessibility needs.

## Release, rollout and risk controls

- Preserve the existing uncommitted work and land changes in cohesive, reviewable units. Before modifying a file already being worked on, integrate rather than replace its changes.
- Keep compatibility fixtures and schema versions; when behavior must change, document before/after, test old files and provide a migration or explicit user choice as appropriate. Avoid silently rewriting a project on open.
- Ship diagnostics before increasing budgets; ship safe ownership before routing jobs to Rust; ship deterministic state before relying on random-access simulation exports.
- For any default change that affects old artwork, compare before/after fixtures and decide whether to preserve legacy behavior. Provide rollback or a feature flag for high-risk runtime changes.
- Use a release checklist: typecheck, unit/property tests, browser integration, portable build, compatibility/round-trip checks, benchmark comparison, and Tauri/native tests on supported environments. Record any skipped platform or missing desktop environment.
- Manual acceptance: create/open a project; connect, animate and group nodes; use large layer sets and assets; scrub/preview; save, reopen and export to a user-selected location; inspect warnings and compare output. Confirm first-save and overwrite semantics.

## Decisions to resolve before implementation

1. What are the intended initial frame, seek and backward-compatibility semantics for existing stateful nodes? Propose deterministic checkpoint/replay; validate against representative existing projects.
2. When limits prevent complete final output, which operations should block export and which should offer explicit incomplete export? Preserve the established offline-media warning/continue behavior.
3. Which existing Artist gaps are most important to users? Rank from the parity matrix rather than implementing by catalog size.
4. Which hardware and platforms define performance/desktop acceptance budgets? Collect baseline data first.
5. What quality/time/memory tradeoffs are acceptable for optional higher-resolution simulation and advanced Smart Smear motion?

## Initial implementation backlog

1. Build stateful playback/seek/instance/export reproducers and document expected semantics.
2. Add native ownership/timing tests and remove unsafe late mutation with a correct TS fallback.
3. Add structured resource-limit diagnostics and export preflight for geometry and image/audio/effect chains.
4. Add compatibility fixtures for `.a0`, `.and` and `.aa0`, including missing dependencies and save destination behavior.
5. Build generated catalog contracts and family test dashboards; establish the Artist parity matrix.
6. Measure representative graph, editor, simulation and render workloads; choose the first optimization and first Rust candidate based on evidence.
