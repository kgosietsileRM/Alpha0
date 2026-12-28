# Node system audit

Snapshot: 2026-12-18; current working tree, including uncommitted changes. This is a source and catalog audit, not a claim of individual functional verification. The runtime catalog was enumerated through Vitest: **627 kinds across 13 categories**. The appendix lists every kind. Dynamic sockets, presets and custom-node instances are not additional kinds. No performance benchmark or desktop/Tauri test was performed for this audit.

## Priority findings

### P0 — stateful nodes depend on evaluation history (confirmed implementation; impact needs reproduction)
`app/src/nodes/evaluate.ts:211-218,1863-1924` stores state in a module-global map indexed only by node ID. Accumulate and gated accumulate reset on nonconsecutive frames; loop back returns its initial value after a jump. Hold, toggle and edge detection reset only on backward seeks, not all frame jumps as the comment suggests. `clearFlowState` has no call sites in `app/src`. Results can therefore depend on how frames are visited, and IDs are not scoped by scene, graph instance, preview or export. Potential cross-instance contamination and memory growth need a reproducer; they are not asserted as measured defects. Add tests for sequential playback, repeat evaluation of the same frame, random seeking, preview vs export, duplicate/custom instances and scene changes. Define deterministic seek semantics; use instance-scoped state and checkpoint/replay or explicit baked simulation, with lifecycle cleanup.

### P0 — native acceleration is fire-and-forget, not a replacement (confirmed implementation; desktop effects unverified)
`app/src/fx/pixels.ts:477`, `app/src/reel/grade.ts:28`, and `app/src/nodes/geometry.ts:65,119` execute TypeScript synchronously while an async native request later mutates the same returned data. Thus callers cannot rely on the native result being available synchronously; native and TS work can both run, and late mutation risks inconsistent consumers if the result is retained. `app/src/engine/native.ts` catches invocation failure; wrappers shown do not check Tauri before invoking despite comments. Confirm actual timing, overhead, and parity in desktop and browser; avoid promising Rust speedups. Use an explicitly asynchronous, ownership-safe render pipeline with cancellation/version checks, or keep synchronous TS without scheduling duplicate native work. Migrate measured hotspots to Rust in stages and add cross-backend output/parity tests.

### P1 — silent complexity truncation can alter artwork (confirmed)
`nodes/geometry.ts:11-23` retains at most 128 paths and 8,192 points total, cutting excess paths/points; `nodes/evaluate.ts:179-180,578-590,1066-1082` caps picture/audio parts at 64 and effect/operation lists at 32 via slices. These protect runtime but can silently omit geometry, media parts or later operations. Add visible node diagnostics before truncation, distinguish preview limits from export limits, allow configurable budgets, and test boundary/overflow and closed paths. Do not simply remove bounds without memory and security limits.

### P1 — simulation fidelity is deliberately bounded (confirmed; performance not benchmarked)
Fluid domain is 24–128 cells on its longest dimension and runs at 20 Hz (`nodes/flowSolver.ts:15-24`); volume grid sides are 12–60 (`nodes/fields.ts:125`); cloth rows/columns are 2–32 with 1–10 solver passes and contour topology has a 1,280-vertex limit (`nodes/clothMesh.ts:22-23,175`). Water/flow-line counts and step counts are bounded (`nodes/fluids.ts:26,127-129`). These are stylized bounded solvers, not a promise of high-resolution physical simulation. Show limits and effective resolution, provide preview/export quality tiers, deterministic checkpoints and progressive/off-thread computation; benchmark representative scenes before changing caps.

### P1 — graph structure and workflows have hard limits (confirmed)
Graphs allow 768 ordinary nodes, pin lists up to 32 and dynamic inputs up to 12 additional inputs (`nodes/graph.ts:14,171`, `nodes/catalog.ts`); custom definitions are limited to 96 types, 1,536 expanded nodes and 8 levels (`nodes/modules.ts:29-31`). A socket has one incoming wire; cycles are rejected (`nodes/graph.ts:172-200`). These are legitimate safety constraints but restrict massive rigs and true feedback graphs. Explain quotas in the UI and errors, add graph usage meters and expandable groups; for real temporal feedback use explicitly scoped simulation state, not unbounded cycles. Profile editor operations near limits before raising them.

### P1 — Artist parity and Smart Smear (documented limitation)
`app/docs/smart-smear.md` says some legacy layer effects and Artist tools lack dedicated nodes. Smart Smear derives motion from projected layer-origin movement; it does not track deformation, rotation around the origin, animated pixels, or optical flow; CPU trail length is bounded and up to eight passes. Create a maintained tool/property/effect-to-node parity matrix and prioritize missing high-use workflows; consider optional motion vectors or optical flow, preserve manual controls, and test preview/export consistency.

### P2 — caching and scalability (confirmed architecture; performance risk)
`nodes/runtime.ts:151-181,258` compiles scene graph groups for cache entries and keeps at most five sampled frames per entry; invalidation includes project identity, formula and plugin changes. Connection validation walks links while exploring dependencies (`nodes/graph.ts:172-190`). These choices can cause recomputation or scale poorly on large edits, scrub-heavy work, and dense graphs, but no timing has been measured. Instrument compile/evaluate/render, memory and cache misses; benchmark 100/500/near-limit nodes, many layers, multi-frame scrubbing, and expensive images/simulations. Consider dependency-based invalidation, adjacency indexes, bounded byte-aware caches, workers and progressive previews only where data supports them.

### P2 — test coverage and discoverability
`tests/unit/nodes.test.ts` includes a catalog-wide default-node evaluation smoke test, plus many focused suites. It does not prove every node produces correct outputs under connected, animated, edge-case or export conditions. A literal kind-ID search found 298 of 627 mentioned in test source; this is only an imperfect search signal (shared/generated tests may cover unmentioned kinds, mentions are not assertions). Build generated socket/type/default/boundary and serialization tests for every kind, supplemented by meaningful visual/audio goldens and end-to-end graphs per family. Document units, input defaults, missing-input behavior, limits, error states and working examples in the node library.

## Family-by-family assessment

These are review priorities, not claims that every member has a specific defect. The appendix identifies each member.

- **Input (28):** verify original-track sampling, layer ownership, missing/offline data and frame offsets; document input-vs-driven property semantics (`nodes/runtime.ts`, `nodes/evaluate.ts`). Add layer, media and nested-group tests.
- **Output (9):** verify target scope, multiple-writer ordering, baked-channel precedence and asset terminals; `runtime.ts` records later-output overrides. Test image/audio replacements, group visibility and export routing.
- **Custom (3):** boundary and instance interfaces have nesting/size limits above. Test stale/deleted definitions, dependency and metadata migration, nested IDs, exposed sockets and `.and`/asset round trips.
- **Flow & Time (23):** stateful behavior is highest-risk finding above; validate sample order, FPS, jumps, loops and export. Stateless operators still need boundary and connected-input tests.
- **Math (58):** verify invalid numeric input, divide-by-zero, domains, units and interpolation edge cases; add property-based tests and explicit diagnostics rather than silently masking non-finite values.
- **Create (164):** drawing generators use shared bounded geometry; drawing pixel processing uses a 512-by-512 maximum working raster (`nodes/draw/pixels.ts:71-72`), affecting resolution on relevant operations. Test path detail, transformed coordinates, transparency, large canvas and export fidelity; offer explicit quality choices.
- **Vector FX (89):** shared 128-path/8,192-point limits can truncate results. Test open/closed contours, self-intersections, holes, winding, degenerate paths and bounds; improve error visibility and compare sampled output to reference images.
- **Simulate (52):** bounded fluid, particle, cloth and volume algorithms above. Test seeds, seeking, colliders, scale, long timelines and stability; distinguish procedural approximations from full physical solvers.
- **Rig (32):** test long hierarchies, constraints, coordinate spaces, inactive/missing bones, skinned artwork and repeat instances. Prioritize visual regression and rigging/weight-paint interaction; functional parity not established by this review.
- **3D Scene (30):** test camera/projection, transforms, clipping, nested scenes, material and compositor interoperability and export. Clarify supported rendering model and avoid implying a general-purpose 3D renderer without verification.
- **Material (59):** test shader inputs, texture color/alpha, UV mapping, missing images, light response and final render parity. Profile raster/tile generation and cache reuse; verify desktop/browser outputs.
- **Video & Image (47):** effect racks have 32-operation limits; raster and native issues above apply where routed through shared processing. Test alpha, color, order of operations, large resolutions, animated controls and video export.
- **Audio (33):** buses have a 64-part cap; validate sample rate, seek, latency, automation, offline render, long media and graph/image cache isolation. Do not infer real-time or audio quality from catalog entries.

## Suggested implementation order

1. Reproduce and fix state isolation/determinism; add browser and export regressions.
2. Fix native execution ownership and timing; test Tauri/TS parity before staged migration.
3. Surface all truncation and limits; add quota/overflow tests and safe export options.
4. Build catalog-driven conformance plus representative visual/audio and serialization tests; publish the parity matrix.
5. Benchmark first, then optimize graph invalidation, raster pipelines, simulation and editor interaction based on measurements.

## Complete catalog inventory

`Mention` means the literal kind ID occurs in at least one test file, **not** that behavior is adequately tested; blank does not mean untested. Entries reflect runtime catalog titles and categories as found in this working tree.

### 3D Scene (30)

| Kind | Title | Literal test mention |
|---|---|---|
| `get3D` | Get 3D Property | yes |
| `set3D` | Set 3D Property | yes |
| `object3D` | 3D Primitive | yes |
| `member3D` | 3D Layer | yes |
| `card3D` | 2.5D Card | — |
| `image3D` | Image Card 3D | yes |
| `material3D` | 3D Material | yes |
| `shade3D` | Assign Material | — |
| `camera3D` | 3D Camera | yes |
| `lens3D` | Camera Lens | yes |
| `savedCam3D` | Saved Views Camera | yes |
| `handheld3D` | Handheld Camera | yes |
| `rack3D` | Rack Focus | yes |
| `meter3D` | Lens Meter | yes |
| `orbitCam3D` | Orbit Camera | yes |
| `rail3D` | Camera Rail | yes |
| `focus3D` | Track Focus | yes |
| `dollyZoom3D` | Dolly Zoom | yes |
| `mixCameras3D` | Blend Cameras | yes |
| `cut3D` | Camera Cut | yes |
| `light3D` | 3D Light | yes |
| `world3D` | 3D Environment | — |
| `kit3D` | Studio Lighting | yes |
| `grade3D` | Film Grade | yes |
| `slot3D` | Material Slot | yes |
| `stack3D` | Multiplane Stack | — |
| `transform3D` | 3D Transform | — |
| `measure3D` | Read Transform | yes |
| `merge3D` | Join 3D | yes |
| `render3D` | Render 3D | yes |

### Audio (33)

| Kind | Title | Literal test mention |
|---|---|---|
| `volume` | Gain & Pan | yes |
| `fader` | Volume Fader | yes |
| `fadeAudio` | Volume Envelope | yes |
| `duck` | Sidechain Duck | yes |
| `decibel` | Decibels | yes |
| `mixer` | Mix Audio | yes |
| `envelope` | Audio Level | — |
| `tone` | Tone Generator | yes |
| `clipBands` | Audio bands | — |
| `avEQ` | Three-band EQ | yes |
| `avHigh` | High-pass | yes |
| `avLow` | Low-pass | yes |
| `avCompressor` | Compressor | yes |
| `avGate` | Noise gate | yes |
| `avDelay` | Stereo delay | yes |
| `avEcho` | Echo | — |
| `avReverb` | Room reverb | — |
| `avDrive` | Soft saturation | yes |
| `avWidth` | Stereo width | yes |
| `avLimit` | Peak limiter | yes |
| `avDeEsser` | De-esser | yes |
| `avHum` | Hum remover | yes |
| `avDenoise` | Noise reduction | yes |
| `avPresence` | Vocal presence | yes |
| `avChorus` | Chorus | yes |
| `avFlanger` | Flanger | yes |
| `avPhaser` | Phaser | yes |
| `avTremolo` | Tremolo | — |
| `avPan` | Auto-pan | yes |
| `avPitch` | Pitch shifter | yes |
| `avCrush` | Bitcrusher | yes |
| `avRing` | Ring modulator | yes |
| `avOverdrive` | Overdrive | — |

### Create (164)

| Kind | Title | Literal test mention |
|---|---|---|
| `ellipse` | Ellipse | yes |
| `polygon` | Polygon / Star | yes |
| `rectangle` | Rectangle | yes |
| `spiral` | Spiral | yes |
| `line` | Line | yes |
| `layerPath` | Layer Path | yes |
| `transform` | Transform Geometry | yes |
| `array` | Array | yes |
| `join` | Join Geometry | yes |
| `sample` | Sample Path | yes |
| `geometryProperties` | Geometry Properties | yes |
| `paint` | Fill & Stroke | yes |
| `arrayPolar` | Polar Array | — |
| `arrayGrid` | Rectangular Array | — |
| `arrayPath` | Array on Path | — |
| `instancesOnPoints` | Instances on Points | — |
| `instancesOnFaces` | Instances on Faces | — |
| `geometryToMesh` | Geometry to Vector Mesh | — |
| `pointsOfGeometry` | Geometry Points | — |
| `arcGeo` | Arc | — |
| `ringGeo` | Ring | — |
| `blobGeo` | Blob | — |
| `gridGeo` | Grid Lines | — |
| `sineGeo` | Sine Wave | — |
| `zigzagGeo` | Zigzag | — |
| `bezierGeo` | Bézier Path | — |
| `roundedRectGeo` | Rounded Rectangle | — |
| `ringsGeo` | Concentric Rings | — |
| `gridMesh` | Grid Mesh | — |
| `lissajousGeo` | Lissajous | — |
| `roseGeo` | Rose | — |
| `randomWalkGeo` | Random Walk | — |
| `areaOf` | Area & Centroid | — |
| `boundsOf` | Bounds | — |
| `drawPen` | Pen | yes |
| `drawPencil` | Pencil | yes |
| `drawCurvature` | Curvature | — |
| `drawAnchor` | Anchor Point | — |
| `drawInsert` | Add Anchor Point | — |
| `drawRemove` | Delete Anchor Point | — |
| `drawLine` | Line Segment | — |
| `drawArc` | Arc | — |
| `drawSpiral` | Spiral | — |
| `drawGrid` | Rectangular Grid | — |
| `drawPolar` | Polar Grid | — |
| `drawRectangle` | Rectangle | yes |
| `drawRounded` | Rounded Rectangle | — |
| `drawEllipse` | Ellipse | yes |
| `drawPolygon` | Polygon | — |
| `drawStar` | Star | yes |
| `drawFlare` | Flare | yes |
| `drawPaintbrush` | Paintbrush | yes |
| `drawBlob` | Blob Brush | — |
| `drawSmooth` | Smooth | — |
| `drawPathEraser` | Path Eraser | — |
| `drawJoin` | Join | — |
| `drawShaper` | Shaper | — |
| `drawSelect` | Selection | — |
| `drawDirect` | Direct Selection | — |
| `drawPathSelect` | Path Selection | — |
| `drawGroupPick` | Group Selection | — |
| `drawWand` | Magic Wand | — |
| `drawLasso` | Lasso | — |
| `drawHand` | Hand | yes |
| `drawViewRotate` | Rotate View | — |
| `drawZoomTool` | Zoom | — |
| `drawDirectColor` | Eyedropper | — |
| `drawSample` | Color Sampler | yes |
| `drawMeasure` | Measure | — |
| `drawDimension` | Dimension | — |
| `drawNote` | Note | yes |
| `drawCount` | Count | — |
| `drawArtboard` | Artboard | — |
| `drawSlice` | Slice | — |
| `drawSliceSelect` | Slice Selection | — |
| `drawPrintTile` | Print Tiling | — |
| `drawPerspGrid` | Perspective Grid | — |
| `drawPerspSelect` | Perspective Selection | — |
| `drawCustom` | Custom Shape | — |
| `drawSpray` | Symbol Sprayer | — |
| `drawShiftSymbols` | Symbol Shifter | — |
| `drawScrunch` | Symbol Scruncher | — |
| `drawSizeSymbols` | Symbol Sizer | — |
| `drawSpinSymbols` | Symbol Spinner | — |
| `drawStain` | Symbol Stainer | — |
| `drawScreenSymbols` | Symbol Screener | — |
| `drawStyleSymbols` | Symbol Styler | — |
| `drawColumns` | Column Graph | — |
| `drawStackColumns` | Stacked Column Graph | — |
| `drawBars` | Bar Graph | yes |
| `drawStackBars` | Stacked Bar Graph | — |
| `drawLinePlot` | Line Graph | — |
| `drawAreaPlot` | Area Graph | — |
| `drawScatter` | Scatter Graph | — |
| `drawPie` | Pie Graph | — |
| `drawRadar` | Radar Graph | — |
| `drawGradient` | Gradient | yes |
| `drawMesh` | Mesh | — |
| `drawBuilder` | Shape Builder | — |
| `drawLiveFill` | Live Paint Bucket | — |
| `drawLivePick` | Live Paint Selection | — |
| `drawText` | Type | — |
| `drawAreaText` | Area Type | — |
| `drawPathText` | Type on a Path | — |
| `drawVerticalText` | Vertical Type | yes |
| `drawVerticalArea` | Vertical Area Type | — |
| `drawVerticalPath` | Vertical Type on a Path | — |
| `drawTouchText` | Touch Type | yes |
| `drawRotateArt` | Rotate | — |
| `drawReflect` | Reflect | — |
| `drawScaleArt` | Scale | — |
| `drawShear` | Shear | — |
| `drawReshape` | Reshape | — |
| `drawWidth` | Width | — |
| `drawPuppet` | Puppet Warp | — |
| `drawFree` | Free Transform | — |
| `drawWarp` | Warp | — |
| `drawTwirl` | Twirl | — |
| `drawPucker` | Pucker | — |
| `drawBloat` | Bloat | — |
| `drawScallop` | Scallop | — |
| `drawCrystal` | Crystallize | — |
| `drawWrinkle` | Wrinkle | — |
| `drawBlendArt` | Blend | — |
| `drawSubtract` | Vector Eraser | — |
| `drawScissors` | Scissors | — |
| `drawKnife` | Knife | — |
| `drawAlong` | Objects on Path | — |
| `drawRectSelect` | Rectangular Marquee | — |
| `drawOvalSelect` | Elliptical Marquee | yes |
| `drawRowSelect` | Single Row Marquee | — |
| `drawColSelect` | Single Column Marquee | — |
| `drawPolyLasso` | Polygonal Lasso | — |
| `drawMagnet` | Magnetic Lasso | — |
| `drawQuick` | Quick Selection | — |
| `drawObjectSelect` | Object Selection | — |
| `drawCrop` | Crop | — |
| `drawCropPlane` | Perspective Crop | — |
| `drawFrame` | Frame | — |
| `drawSpot` | Spot Healing Brush | — |
| `drawHealing` | Healing Brush | — |
| `drawPatch` | Patch | — |
| `drawAware` | Content-Aware Move | — |
| `drawRedEye` | Red Eye | — |
| `drawClone` | Clone Stamp | — |
| `drawPattern` | Pattern Stamp | — |
| `drawHistory` | History Brush | yes |
| `drawArtHistory` | Art History Brush | — |
| `drawPxBrush` | Brush | yes |
| `drawPxPencil` | Pixel Pencil | — |
| `drawReplaceColor` | Color Replacement | — |
| `drawMixer` | Mixer Brush | — |
| `drawEraser` | Eraser | yes |
| `drawBgErase` | Background Eraser | — |
| `drawMagicErase` | Magic Eraser | — |
| `drawBucket` | Paint Bucket | yes |
| `drawBlurBrush` | Blur | — |
| `drawSharpen` | Sharpen | — |
| `drawSmudge` | Smudge | — |
| `drawDodge` | Dodge | — |
| `drawBurn` | Burn | — |
| `drawSponge` | Sponge | — |
| `drawTextMask` | Horizontal Type Mask | yes |
| `drawVerticalMask` | Vertical Type Mask | — |

### Custom (3)

| Kind | Title | Literal test mention |
|---|---|---|
| `groupInput` | Group Input | yes |
| `groupOutput` | Group Output | yes |
| `component` | Custom node | yes |

### Flow & Time (23)

| Kind | Title | Literal test mention |
|---|---|---|
| `time` | Scene Time | yes |
| `work` | Work Area | yes |
| `wave` | Oscillator | yes |
| `remap` | Time Remap | — |
| `beat` | Beat Clock | yes |
| `marker` | Marker | — |
| `switch` | Switch | yes |
| `gate` | Gate | — |
| `sequence` | Sequence | yes |
| `repeat` | Repeat | — |
| `hold` | Step & Hold | — |
| `imageSwitch` | Switch Image | — |
| `ifColor` | Switch Color | — |
| `ifText` | Switch Text | — |
| `ifGeometry` | Switch Geometry | — |
| `multiSwitch` | Multi Switch | — |
| `loopBack` | Feedback Loop | — |
| `accumulate` | Accumulate | — |
| `gatedAccumulate` | While Accumulate | — |
| `holdValue` | Sample & Hold | — |
| `toggle` | Toggle | yes |
| `edgeDetect` | Rising Edge | — |
| `relay` | Reroute | yes |

### Input (28)

| Kind | Title | Literal test mention |
|---|---|---|
| `ref` | Layer Ref | yes |
| `read` | Get Property | yes |
| `getColor` | Get Color | yes |
| `getText` | Get Text | yes |
| `value` | Value | yes |
| `scene` | Scene Info | yes |
| `info` | Layer Info | — |
| `text` | Text | yes |
| `format` | Format Number | yes |
| `media` | Import Media | yes |
| `data` | Import Data | yes |
| `file` | File Output | yes |
| `constBool` | Boolean | yes |
| `constCollection` | Collection | yes |
| `constLayer` | Layer | yes |
| `constColor` | Color | yes |
| `constImage` | Image | yes |
| `constVector` | Vector | yes |
| `constMaterial` | Material | yes |
| `constObject` | Object | yes |
| `constRotation` | Rotation | yes |
| `constString` | String | yes |
| `gizmoXY` | XY Gizmo | yes |
| `gizmoXYZ` | XYZ Gizmo | yes |
| `gizmoDial` | Dial Gizmo | yes |
| `gizmoTransform` | Transform Gizmo | yes |
| `gizmoLinear` | Linear Gizmo | yes |
| `assetInput` | Node Asset Properties | yes |

### Material (59)

| Kind | Title | Literal test mention |
|---|---|---|
| `sineField` | Wave Field | — |
| `falloffField` | Falloff Field | — |
| `spiralField` | Spiral Field | — |
| `gradientField` | Gradient Field | — |
| `warpField` | Warped Noise Field | — |
| `materialMaps` | Vector Material | yes |
| `materialUV` | UV Transform | yes |
| `materialStyle` | Surface Finish | yes |
| `materialWarp` | UV Warp | — |
| `materialReceive` | Light Response | — |
| `materialMask` | Material Mask | — |
| `materialBlend` | Blend Materials | — |
| `surfaceLamp` | 2D Surface Light | yes |
| `pbrSurface` | Principled Surface | yes |
| `mixSurface` | Mix Surfaces | yes |
| `surfaceOut` | Material Output | yes |
| `libraryMap` | Material Library | yes |
| `imageMap` | Image Texture | yes |
| `separateMap` | Separate Channels | — |
| `layerMap` | Mix Texture | — |
| `gradeMap` | Texture Levels | — |
| `checkerMap` | Checker Texture | — |
| `gradientMap` | Gradient Texture | — |
| `stripesMap` | Stripe Texture | — |
| `noiseMap` | Noise Texture | — |
| `brickMap` | Brick Texture | — |
| `dotsMap` | Dot Texture | — |
| `marbleMap` | Marble Texture | — |
| `voronoiMap` | Voronoi Texture | — |
| `positionField` | Position | yes |
| `indexField` | Index | yes |
| `normalField` | Normal | — |
| `uvField` | Texture Coordinate | yes |
| `numberField` | Value to Field | yes |
| `vectorField` | Vector Math | — |
| `calcField` | Field Math | yes |
| `rangeField` | Map Range · Field | — |
| `compareField` | Compare · Field | yes |
| `logicField` | Boolean Math · Field | — |
| `mixField` | Mix Fields | yes |
| `randomField` | Random Value | — |
| `noiseField` | Noise Texture | — |
| `mappingField` | Mapping | yes |
| `tileField` | Pattern Texture | yes |
| `distanceField` | Distance Field | — |
| `captureField` | Capture Attribute | yes |
| `attributeField` | Named Attribute | yes |
| `setPosition` | Set Position | yes |
| `separateField` | Separate Geometry | yes |
| `paintField` | Color by Field | — |
| `sampleField` | Sample Index | yes |
| `statsField` | Attribute Statistic | yes |
| `evaluateField` | Evaluate at Position | yes |
| `objectField` | Set Instance Fields | yes |
| `vertexField` | Set Mesh Position | yes |
| `rampMap` | Color Ramp | yes |
| `packMap` | Combine Channels | yes |
| `monoMap` | Field to Texture | — |
| `normalMap` | Bump to Normal | yes |

### Math (58)

| Kind | Title | Literal test mention |
|---|---|---|
| `math` | Math | yes |
| `map` | Map Range | yes |
| `mix` | Mix | yes |
| `clamp` | Clamp | yes |
| `random` | Random Value | — |
| `noise` | Noise | yes |
| `distance` | Distance & Angle | — |
| `vecMath` | Vector Math | — |
| `vec3Math` | Vector 3D Math | — |
| `angleMath` | Angle Math | — |
| `ease` | Ease Curve | — |
| `sCurve` | S-Curve | — |
| `quantize` | Quantize | yes |
| `wrapValue` | Wrap Values | — |
| `hash` | Hash | — |
| `combineValues` | Combine Values | yes |
| `stepRamp` | Step Ramp | — |
| `trigonometry` | Trigonometry | — |
| `exponential` | Exponential | — |
| `bitwise` | Bitwise | — |
| `gaussian` | Gaussian | — |
| `deadZone` | Dead Zone | — |
| `remainder` | Remainder | — |
| `compare` | Compare | yes |
| `boolean` | Boolean Math | yes |
| `between` | In Range | — |
| `toBoolean` | Value to Boolean | — |
| `toValue` | Boolean to Value | — |
| `angleUnit` | Angle Unit | — |
| `lengthUnit` | Distance Unit | — |
| `percentRatio` | Percent / Ratio | — |
| `frameSeconds` | Frames / Seconds | — |
| `colorGray` | Color to Luminance | — |
| `grayColor` | Value to Color | — |
| `hsvSplit` | Separate HSV | — |
| `hsvCombine` | Combine HSV | — |
| `gradientColor` | Gradient Color | — |
| `vec2Split` | Separate XY | — |
| `vec2Combine` | Combine XY | — |
| `vec3Split` | Separate XYZ | — |
| `vec3Combine` | Combine XYZ | — |
| `textNumber` | Text to Number | — |
| `textJoin` | Join Text | yes |
| `listText` | List to Text | — |
| `textList` | Text to List | — |
| `collectLayers` | Layer to Collection | — |
| `firstLayer` | Collection to Layer | — |
| `enumText` | Enum to Index | — |
| `textCase` | Change Case | — |
| `numberText` | Number to Text | — |
| `boolText` | Boolean to Text | — |
| `colorText` | Color to Text | — |
| `textColor` | Text to Color | — |
| `vecText` | Vector to Text | — |
| `textVec` | Text to Vector | — |
| `polarCombine` | Polar to Vector | — |
| `timecodeText` | Timecode Text | — |
| `listItem` | List Item | — |

### Output (9)

| Kind | Title | Literal test mention |
|---|---|---|
| `set` | Set Property | yes |
| `setColor` | Set Color | yes |
| `setText` | Set Text | yes |
| `setPath` | Set Path | yes |
| `imageOut` | Image Output | yes |
| `audioOut` | Audio Output | yes |
| `geometryOut` | Geometry Output | yes |
| `viewer` | Viewer | — |
| `assetOutput` | Node Asset Output | yes |

### Rig (32)

| Kind | Title | Literal test mention |
|---|---|---|
| `control3D` | 3D Controller | yes |
| `parent3D` | Parent 3D | yes |
| `constrain3D` | 3D Constraint | — |
| `chain3D` | Bone Chain | — |
| `ik3D` | Two Bone IK | yes |
| `fk3D` | FK Pose | yes |
| `pose3D` | Blend FK Pose | yes |
| `clip3D` | Animation Clips | yes |
| `readBone` | Get Bone Property | yes |
| `writeBone` | Set Bone Property | yes |
| `rigSource2` | Rig Input | yes |
| `rigPreset2` | Skeleton | yes |
| `rigLink2` | Bone | yes |
| `rigJoint2` | Joint limits | yes |
| `rigPivot2` | Joint pivot | yes |
| `rigTurn2` | FK pose | yes |
| `rigIK2` | Two-bone IK | yes |
| `rigMagnet2` | Magnet | yes |
| `rigWeld2` | Parent weld | yes |
| `rigContact2` | Contact timing | yes |
| `rigPose2` | Pose preset | yes |
| `rigView2` | Turnaround | yes |
| `rigFace2` | Expression | yes |
| `rigRead2` | Joint position | yes |
| `rigMesh2` | Skin mesh | yes |
| `rigPin2` | Mesh pin | yes |
| `rigWeight2` | Weight brush | yes |
| `rigFactor2` | Deformation factor | yes |
| `rigSkin2` | Skin artwork | yes |
| `rigCut2` | Cutout part | yes |
| `rigDraw2` | Skeleton drawing | yes |
| `rigOut2` | Rig Output | yes |

### Simulate (52)

| Kind | Title | Literal test mention |
|---|---|---|
| `spring` | Spring | — |
| `gravity` | Gravity | yes |
| `bounce` | Bounce | — |
| `orbit` | Orbit | — |
| `pendulum` | Pendulum | — |
| `wind` | Wind | yes |
| `dragField` | Drag & Friction | yes |
| `attractor` | Attractor | yes |
| `vortex` | Vortex | yes |
| `turbulence` | Turbulence | yes |
| `collider` | Collider | yes |
| `sampleForce` | Sample Force | yes |
| `rigid` | Rigid Body | yes |
| `particles` | Particle Emitter | yes |
| `rope` | Rope | yes |
| `cloth` | Cloth | yes |
| `softBody` | Soft Body | yes |
| `follow` | Inertial Follow | yes |
| `velocity` | Layer Velocity | yes |
| `fluidDomain` | Fluid Domain | yes |
| `inflow` | Fluid Inflow | yes |
| `fluidObstacle` | Fluid Obstacle | yes |
| `fluidVortex` | Fluid Vortex | yes |
| `buoyancy` | Buoyancy | yes |
| `flowForce` | Fluid Forces | yes |
| `fluidSolver` | Fluid Solver | yes |
| `flowSample` | Sample Fluid | yes |
| `streamlines` | Flow Lines | yes |
| `fluidWarp` | Fluid Displace | yes |
| `fluidVolume` | Fluid to Volume | yes |
| `fluidOut` | Fluid Output | yes |
| `ocean` | Ocean Waves | yes |
| `ripples` | Ripples | yes |
| `splash` | Splash | yes |
| `foam` | Foam | yes |
| `volumeSphere` | Volume Sphere | yes |
| `volumeBox` | Volume Cube | yes |
| `cloud` | Cloud Volume | yes |
| `pointsVolume` | Points to Volume | yes |
| `extrudeVolume` | Shape to Volume | yes |
| `volumeTransform` | Transform Volume | yes |
| `volumeMix` | Mix Volumes | yes |
| `volumeDensity` | Volume Density | yes |
| `volumeBlur` | Volume Blur | yes |
| `volumeNoise` | Volume Noise | yes |
| `sampleVolume` | Sample Volume | yes |
| `volumeSlice` | Volume Slice | yes |
| `volumePoints` | Volume to Points | yes |
| `scatter` | Volume Scatter | yes |
| `absorption` | Volume Absorption | yes |
| `emission` | Volume Emission | yes |
| `volumeOut` | Volume Output | yes |

### Vector FX (89)

| Kind | Title | Literal test mention |
|---|---|---|
| `instance3D` | 3D Instances | yes |
| `grid3D` | 3D Grid | yes |
| `radial3D` | Radial Array | yes |
| `scatter3D` | 3D Scatter | yes |
| `path3D` | Instances on Path | yes |
| `sphere3D` | Sphere Array | yes |
| `gradient3D` | Color Instances | yes |
| `effector3D` | Radial Effector | yes |
| `reveal3D` | Reveal Instances | yes |
| `animate3D` | Animate Instances | yes |
| `twist` | Twist | yes |
| `bend` | Bend | yes |
| `taper` | Taper | — |
| `waveFx` | Wave | — |
| `noiseDisplace` | Noise Displace | — |
| `jitter` | Jitter Points | — |
| `mirror` | Mirror Geometry | — |
| `scalePaths` | Scale Paths | — |
| `smoothPath` | Smooth Path | — |
| `simplifyPath` | Simplify Path | — |
| `resamplePath` | Resample Path | — |
| `slicePathFx` | Trim Path | — |
| `reversePath` | Reverse Path | — |
| `outlineScale` | Inset / Outset | — |
| `chamferCorners` | Chamfer Corners | — |
| `explodePaths` | Explode Paths | — |
| `sortPaths` | Sort Paths | — |
| `weldPoints` | Weld Points | — |
| `splitCorners` | Split at Corners | — |
| `pointsToPath` | Points to Path | — |
| `softenPaths` | Soften Paths | — |
| `dropShadow` | Drop Shadow | — |
| `glassFx` | Glassmorphism | — |
| `glowPaths` | Glow | — |
| `contourPaths` | Contour Rings | — |
| `snapGrid` | Snap to Grid | — |
| `gradientScale` | Gradient Scale | — |
| `variableStroke` | Variable Stroke | — |
| `echoPaths` | Echo Trail | — |
| `bevelFx` | Bevel | — |
| `gradientTrail` | Gradient Trail | — |
| `motionBlur` | Motion Blur | — |
| `zoomBurst` | Zoom Burst | — |
| `strokeToFill` | Stroke to Fill | — |
| `bulge` | Bulge | yes |
| `ripple` | Ripple | yes |
| `halftoneDots` | Halftone Dots | — |
| `gradientStroke` | Gradient Stroke | — |
| `longShadow` | Long Shadow | — |
| `convexHull` | Convex Hull | — |
| `surfaceFill` | Surface Fill | — |
| `gradientBands` | Gradient Bands | — |
| `delaunayMesh` | Delaunay Mesh | — |
| `meshEdges` | Mesh Wireframe | — |
| `meshOutline` | Mesh Outline | — |
| `subdivideMesh` | Subdivide Mesh | — |
| `smoothMesh` | Smooth Mesh | — |
| `displaceMesh` | Displace Mesh | — |
| `meshGradient` | Mesh Gradient | — |
| `instanceFill` | Instance Fill | — |
| `instancesInShape` | Instances in Shape | — |
| `instanceMirrorGrid` | Mirrored Instance Grid | — |
| `joinPaths` | Join Paths | — |
| `breakPaths` | Break into Segments | — |
| `splineThrough` | Spline Through Points | — |
| `closePaths` | Close Paths | — |
| `crosshatch` | Crosshatch Fill | — |
| `layeredFill` | Layered Fill | — |
| `voronoiCells` | Voronoi Cells | — |
| `meshDual` | Mesh Dual | — |
| `polygonTriangulate` | Polygon Triangulate | — |
| `meshCentroids` | Mesh Centroids | — |
| `instancesAlternating` | Alternating Instances | — |
| `mirroredRing` | Mirrored Ring | — |
| `instanceExtrude` | Instance Extrude | — |
| `bridgePaths` | Bridge Paths | — |
| `extendPaths` | Extend Paths | — |
| `clipBox` | Clip to Box | — |
| `boundsPath` | Bounding Box Path | — |
| `rotatePaths` | Rotate Paths | — |
| `shearPaths` | Shear | — |
| `flipPaths` | Flip Paths | — |
| `offsetPaths` | Offset Path | — |
| `roundCorners` | Round Corners | — |
| `dashSplit` | Dash Split | — |
| `hatchFill` | Hatch Fill | — |
| `scatterInside` | Scatter Inside | — |
| `arraySpiral` | Spiral Array | — |
| `arrayScatter` | Scatter Array | — |

### Video & Image (47)

| Kind | Title | Literal test mention |
|---|---|---|
| `color` | Color | yes |
| `combine` | Combine RGB | yes |
| `split` | Separate RGB | — |
| `mixColor` | Mix Color | — |
| `composite` | Mix Images | yes |
| `layerEffect` | Layer Effect | yes |
| `filter` | Image Filter | yes |
| `moveImage` | Transform Image | — |
| `videoTime` | Video Time | yes |
| `clipInput` | Clip input | yes |
| `avKey` | Chroma key | yes |
| `avGrade` | Color grade | yes |
| `avTone` | Shadows & highlights | — |
| `avGrain` | Film grain | yes |
| `avSplit` | RGB split | — |
| `avPoster` | Posterize | — |
| `avCrop` | Crop frame | — |
| `avTint` | Duotone | yes |
| `avInvert` | Invert | yes |
| `avSepia` | Sepia | yes |
| `avHueShift` | Hue rotate | yes |
| `avThreshold` | Threshold | yes |
| `avPixelate` | Pixelate | yes |
| `avVignette` | Vignette | yes |
| `avEmboss` | Emboss | yes |
| `avSoften` | Soften | yes |
| `avChromaSplit` | Chromatic split | yes |
| `avMirror` | Mirror | yes |
| `avSketch` | Sketch | yes |
| `avFade` | Fade | yes |
| `avSolarize` | Solarize | yes |
| `avSmartSmear` | Smart Smear | yes |
| `avDirectionalBlur` | Directional blur | yes |
| `avZoomBlur` | Radial zoom blur | — |
| `avSharpen` | Sharpen | yes |
| `avRays` | Light rays | — |
| `avFlare` | Lens flare | — |
| `avOutline` | Outline | yes |
| `avInnerShadow` | Inner shadow | yes |
| `avBevel` | Bevel | yes |
| `avHalftone` | Halftone | yes |
| `avInk` | Ink edges | yes |
| `avTwirl` | Twirl | yes |
| `avBulge` | Bulge & pinch | yes |
| `avKaleidoscope` | Kaleidoscope | — |
| `avScanlines` | Scanlines | yes |
| `avGlitch` | Animated glitch | yes |

