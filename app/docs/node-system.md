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

## Slots, units and grouped layers

Custom-node slots carry a flavour (`Port.slot`) on a wire type: float and
integer ride on `value`, string on `text`, layer-group on `layer`, and
enum/menu/collection/list/vec2/vec3 are their own types
(`slotKindType` in `groupSlots.ts`; `bindSlots` rejects mismatches).
Integer slots round through `fieldNumber` in the editors. Collection slots
store comma-joined layer ids; list slots store multi-line text.

Number fields display in a per-node unit (`values[<id>Unit']`, validated in
`graph.ts` to a string of at most 24 chars and only on ports carrying a
unit). Stored values always stay in the port's canonical unit (authored
`Port.unit`, else the unit inferred from the title or id by
`inferredUnit` in `units.ts`); the editors convert between family members
for display only, so wires and engines never change meaning. Unknown
(custom) unit labels convert by identity and display as written.

Consecutive ports/controls sharing `section` render under one header on
the card and as an accordion group in the inspector; folded card sections
persist as `GraphNode.secClosed` (validated) and filter `cardRows`.

A group layer linked to a node is evaluated through its contained leaves
(`leafLayers`, recursive through nested groups). Domain-bound nodes
(`layerPath`, `getText`/`setText`, `setPath`, and any node fed by a
layer-group slot — including inside custom nodes via the `groupStrict` set
from `expand`) pick leaves of their domain; union nodes (`layerPath`)
combine all matching leaves, and wrong-type contents (other than neutral
null/guide/camera/light/environment/bone leaves) reject the operation
with an issue naming the offending types. Single-layer readers
(set/read/getColor/…) take the first leaf, and an empty group is rejected
wherever the node actually consumes the layer.

Socket glyphs follow the signal family unless a port pins `Port.shape`:
field = diamond, geometry = vertical rectangle, dynamic-input extras =
square, fluid = triangle, volume/points/table = 2x2 grid, everything else
circle (`socketShapeOf` in `schema.ts`).

Two structured list types ride on text storage forms: `points` carries
point strokes (`{type:'points', strokes}`; literals are `x,y` lists with
`|` stroke breaks) and `table` carries labelled numeric rows for charts
(literals are CSV). `compatible()` lets text parse into either and either
serialize back to text, and wraps a single `vec2` as a one-point list;
geometry never flattens silently into points. Producers pair structured
outputs with legacy scalar ones rather than replacing them (readers emit
`position` vec2s, charts emit their animated `table`, Drawable Canvas emits
`points` first), and Curve Graph's `field` output maps a sample's U through
its curve via `fieldOf`, so one drawn curve serves math, path shaping,
ramps and textures. Dedicated readers index both list types without
converting through geometry or text: `pointFromStrokes` (1-based stroke,
0-based index, clamp/loop) and `tableCell` (row/series + label). Exact
duplicate constant aliases (`constString`, `constLayer`, `color`,
`constObject` — twins of Text, Layer Ref, the Input Color and 3D Layer)
carry `hidden: true` on their spec: they leave the Add Node library
(`nodeKinds`) but stay in the catalog, so saved projects that use them
keep evaluating unchanged. Whole-placement vector ports follow the same
additive rule: Create generators, Vector FX centres and offsets, 3D
placement nodes and camera/light aims gained wired `position`/`target`
vec2/vec3 ports (plus a `centre` vec2 on Geometry Properties) that
override their scalar X/Y/Z or Aim X/Y/Z fallbacks only when connected,
so saved graphs render identically. The same wired-vector override now
covers simulation centres (attractors, colliders, inflows, obstacles,
vortex fields, soft-body rest rings, volume translation), image-FX
centres (the processor Centre socket ahead of Center/Light X/Y, plus
Layer Effect), the 2D rig tools' start/end/target/centre points and
Gradient Texture / Surface Light placement — the evaluator wrap keeps
axis keys (x/y) and centre keys (cx, centerX, lightX) on separate
vector sources so a centre vector never moves a pivot. The Lasso, Polygon Lasso, Magnet
and Crop Plane tools and Point From Strokes gained the generic sketch
pad. Long port lists that predate sections are
grouped on the card by the `sectionGroups` registry in `catalog.ts`
(applied to inputs at catalog assembly; a few nodes such as Read
Transform section their outputs spec-side instead). Custom-node definitions carry optional
`color` (`#rrggbb` card-header/library tint), `subcategory` (Add Node
grouping below the category), `width` (default card width, applied by
`instance`) and `exported`; `face()` copies the presentation fields onto
placements and `bindTypes` validates their shapes. Exporting packs deep
copies flagged `exported: true`, and the group editor locks metadata
fields on exported definitions. Socket authoring metadata —
`description`, `step`, `shape`, `defaultAttribute` — is validated by
`bindSlots`; authored or inferred min/max (`range` — inference lives in
`inferredRange` in `units.ts`: opacity 0–100, counts non-negative integers,
plain percents 0–100 with wide/signed families exempted, pure sizes
non-negative) clamps in `fieldNumber` and in the evaluator's input build
for every port, and a field port's `defaultAttribute`
synthesizes an attribute-reading field signal when unwired (threaded
through custom-node expansion via the `defaultAttrs` map in `expand`).

## Artist parity

Every Artist layer effect in the FX catalog is reachable in the graph:
picture-processor effects as dedicated nodes, the remaining classic
effects through the **Layer Effect** node. `tests/unit/artist-parity.test.ts`
is the ratchet — a new effect that is neither fails the suite until it is
wired up.

## Performance notes

`compileGraph` precomputes everything evaluation needs per program — the
node lookup (`byNode`), the consumed-output set and each node's resolved
spec (`specs`) — so `evaluateGraph` does no per-frame map/set building;
programs are cached per project revision in the runtime and reused across
frames. Compiling with `{ timing: true }` records per-node evaluation
milliseconds on `GraphResult.times` (used by the editor's Profile graph
action via `profileNetwork`); untimed programs pay nothing. Isolated
previews (`previewNetwork`, the material study, the creative-plugin
preview) cache their compiled programs keyed by scene/graph identity and
definition set, so playback frames evaluate without recompiling. In the
editor, `NodeCard` is memoized and receives stable handler props (via
latest-ref dispatch), so pan/zoom/drag/selection re-render only the cards
they affect; `innerSignals` views are memoized per result.

## Performance harness

`npm run bench:nodes` benchmarks graph evaluation and compilation over
representative chains (math, geometry, image). Numbers are for relative
comparison on one machine. Current baseline (sandbox, indicative only):
a 120-node math chain evaluates in ~0.3 ms, a ×48 geometry array in
~0.04 ms, a 40-effect image chain in ~0.1 ms — graph evaluation itself is
not a Rust-migration candidate; pixel kernels remain the measured-cost
path and already run through awaited native jobs with TS fallbacks.
