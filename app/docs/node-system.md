# Node system semantics

The node graph is the shared evaluation core for preview and export: the
same compiled graph produces both, so what you see is what renders. This
note records the contracts the engine guarantees. Each is pinned by unit
tests so a future change cannot silently alter the semantics.

## Stateful flow nodes

Feedback-style nodes (`Loop Back`, `Accumulate`, `Gated Accumulate`,
`Hold Value`, `Toggle`, `Edge Detect`) advance one frame at a time:

- **Sequential playback** accumulates frame by frame.
- **Seeking** — any non-consecutive frame, forward or backward — resets the
  node to its Initial value. This is long-standing documented behaviour;
  existing artwork renders exactly as before.
- **Re-reading the current frame is idempotent**: evaluating the same frame
  twice returns the cached output without advancing or resetting state.
- State is scoped by project, scene, graph owner and node id, so
  independent graphs (including duplicated node ids) never share it.
- **Exports clear all flow state first** and clear the node cache, so a
  render replays from clean state instead of inheriting wherever preview
  playback happened to stop.

## Limits are diagnostics, not silent truncation

Engine caps exist to keep evaluation bounded. Exceeding one reports a
per-node issue with requested vs kept counts, shown in Node Properties and
surfaced again by the export preflight:

| Resource | Cap |
| --- | --- |
| Geometry paths | 128 |
| Geometry points | 8192 |
| Image / audio parts per picture or bus | 64 |
| Effect operations per chain | 32 |

## Export preflight

Before rendering, the export dialog evaluates the export's first frame:

- Offline media sources prompt with **Render anyway** (unchanged behaviour).
- Limit truncations prompt the same way, listing each notice.
- An encode that produces no data is an error, never a zero-byte file:
  every write path verifies its blob first.

Nothing is blocked outright — warnings state exactly what will be missing
or truncated, and the artist decides.

## Catalog contracts

Every registered node kind (623 at the time of writing) must be
discoverable — title, known category, icon, description — declare unique
port and control ids, and evaluate at frame 0 with default values without
throwing. Kinds this build does not know (a project saved by a newer
version, a removed plugin node) degrade to an *Unknown Node* placeholder:
evaluation warns, the node and its settings stay in the document, and
nothing crashes.

## Artist parity

Every Artist layer effect in the FX catalog is reachable in the graph:
picture-processor effects as dedicated nodes, the remaining classic
effects through the **Layer Effect** node. `tests/unit/artist-parity.test.ts`
is the ratchet — a new effect that is neither fails the suite until it is
wired up.

## Performance harness

`npm run bench:nodes` benchmarks graph evaluation and compilation over
representative chains (math, geometry, image). Numbers are for relative
comparison on one machine. Current baseline (sandbox, indicative only):
a 120-node math chain evaluates in ~0.3 ms, a ×48 geometry array in
~0.04 ms, a 40-effect image chain in ~0.1 ms — graph evaluation itself is
not a Rust-migration candidate; pixel kernels remain the measured-cost
path and already run through awaited native jobs with TS fallbacks.
