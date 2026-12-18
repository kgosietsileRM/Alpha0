> Historical Artist-mode reference. Naming, file formats and some workflows may differ from the current Alpha0 app. See [Alpha0 guide](alpha0.md) for current features and limitations.

# Kinetic · React animation editor

A browser-based animation and compositing workspace. The seven timeline views — **Timeline, Compositing, Dope Sheet, Graph Editor, X-Sheet, Node Graph Editor and Edit (video & audio)** — share one project, selection, frame clock and undo history.

The interface is written in **React 19 and TSX**, with **strict TypeScript**, **Zustand 5**, **Vite 7** and **CSS Modules**. Three.js, WebGL 2, Canvas 2D, SVG and Web Audio handle rendering, curves and playback. The project runs independently of the earlier HTML editor. It does not need a backend, API keys, cloud storage or external asset hosting.

## Open the editor

**No setup:** Open `Kinetic-React.html` beside this source folder in a current browser. A fresh `npm run build:portable` produces the same standalone app as `dist/portable/index.html`. For local saves and renders, open the downloaded file in its own browser tab rather than an embedded preview.

- **Edit during playback:** Press **Space**, select *Night drive* and move **Audio → Pan**. Or change **Exposure** in a video grade, drag a sound node’s **Hertz** or edit a mixer insert. The monitor and mix follow changes before release. **Esc** cancels an adjustment. An animated channel edits the frame where you started, not every frame that passes. [Live controls, undo and routing](docs/editor.md#edit-during-playback).
- **Adjust a drawing tool:** Press **B** and change Size or the brush tip beside **Vector / Pixel**. Drag a label to adjust a number, scroll for more properties or open the sliders for the full panel. The header covers the 23 core and 107 additional tools. Try **Snap to artwork**, **Shift** for a straight stroke, or the bookmark to save and recall a setup. [Canvas controls](docs/editor.md#canvas-quick-properties).
- **Transform a selection:** Press **V**. Drag a corner, an edge or the rotation circle. The selection stays outlined when you change tools, but the handles no longer intercept strokes. [Selection and pivot](docs/editor.md#selection-and-transform-box).
- **Watch while editing:** Press **Tab** and toggle **Preview**. Move the live window by its title bar and resize it from the bottom right. [Timeline preview](docs/editor.md#timeline-preview-window).
- **Navigate menus:** Click **Kinetic**, hover over **Layer → New layer → 3D & Parallax** and click the command you want. Branches also work by tap and arrow keys. Open **Preferences → Cursors** to try Precision, Reticle or System and set size, accent and contrast. [Menus and pointers](docs/editor.md#hover-menus-and-pointers).
- **Explore the Inspector:** Select *Rider*. Open **Transform → Anchor & skew**, **Easing → Bézier handles** or **Layer effects → Quick looks**. Each of the ten sections has expandable controls. Try validating an expression at the playhead, then sample it into keyframes. [Inspector walkthrough](docs/editor.md#inspector-controls).
- **Build a network:** Press **6**, create a graph layer and choose **Presets → Opal study**. Switch among **Complete, Geometry, Material** and **Audio** without breaking any links. Choose **Pulse petals** to see an audio envelope animate a contour point by point. [Graph modes](docs/editor.md#shared-graph-modes) · [26 field nodes](docs/editor.md#per-element-fields).
- **Select nodes:** Left-drag on the empty grid or in an open frame. Drag toward the left to select every card the box touches, toward the right to select only fully enclosed cards. Hold **Shift** to add. Right-drag to pan. Swap the buttons in **Preferences → Nodes → Box selection button**. **Ctrl J** makes a visual frame. [Frames and markers](docs/editor.md#select-and-organize-nodes).
- **Build a reusable node:** Select Math in a starter graph and press **Ctrl G**. The group opens with **Group Input** and **Group Output** already wired. Drag B to Group Input’s empty socket or use **+**. Click empty space for **Group Properties**. Choose **Back**, then **Add Node → Custom** to insert another linked instance. [Walkthrough](docs/editor.md#linked-custom-nodes) · [Slots](docs/editor.md#group-input-and-group-output) · [Linked copies and library](docs/editor.md#linked-and-independent-copies).
- **Work faster:** Press **Shift W** in a graph for Wrangler. Try **Alt + right-drag** to connect two cards or **Ctrl Shift + click** to preview a socket. **Shift M** adds an edge marker; **Shift N** adds a note. [Wrangler shortcuts](docs/editor.md#node-wrangler).
- **Arrange 3D views:** Pick **Split** or **Quad** and drag the divider. Drag the Quad center handle for both axes, double-click to equalize, or use **3D view tools → Stacked split**. [Viewports and navigation](docs/editor.md#use-the-views).
- **Shade a model:** Select a 3D object and open **Material Studio**. Browse finishes, drop a PBR texture set, orbit the model and Shift-drag to relight. Wipe between the original and draft. Use **Apply material** to commit or **Open in Node Graph** to continue with nodes. This graph button also works on 2D artwork. [3D Material Studio](docs/editor.md#3d-material-studio) · [Maps and PBR texture import](docs/editor.md#material-nodes).
- **Play and edit Tideglass:** Choose **Kinetic → Try Tideglass · Materials** to add four editable scenes to your project. Or open `Tideglass.kinetic.json` by itself. Alter the waves in the live print, animate the sail's UV warp, rewind a tearing fabric panel and relight the enamel card. `Tideglass.mp4` shows *Night sail* with the stereo score. [Example walkthrough](docs/editor.md#explore-tideglass).
- **Switch layouts:** The three dock buttons and **Layout** live in the application header in every view. Toggle the left, right or bottom dock; choose **Focus on artwork**, **Material painting** or **Wide timeline**. Save your own arrangement under **Manage layouts**. [Docks and Edit rooms](docs/editor.md#move-and-recall-panels).
- **Customize the editor:** Right-click the header or choose **Kinetic → Customize workspace**. Drag a command to the quick toolbar or floating toolbox. Rename it, edit menus or change the order of views. Use **Ctrl/Cmd + ,** for the live color and type editor, profiles, workspace plan, dialog behavior and resets. [Tools and profiles](docs/editor.md#personalize-the-workspace) · [Windows](docs/editor.md#move-and-resize-dialogs).
- **Build a material:** Choose **Kinetic → Material Studio**. Move, resize or minimize the floating panel while working on the timeline. Try **Patina**, paint a mask, pin the target or save a swatch. **Tools** checks seams and exports tiles, normals and packed ORM maps. [Step-by-step](docs/editor.md#material-studio) · [Light and deformation](docs/editor.md#materials-and-light) · [Material nodes](docs/editor.md#material-nodes).
- **Compare a look or a sound:** Select *Rider* and choose **Inspector → Effects → + → Bulge & pinch**. Open **Effect editor**, try **Pinch**, and drag the wipe. On *Night drive*, add **Chorus** in Audio, open the sliders button and press **Play timeline**. Watch the live waveform and try the bypass button. With the timeline stopped, **Listen** compares an isolated **Before / After** excerpt. [Effect editors and presets](docs/editor.md#effect-editors-and-presets).
- **Hear the mixer inserts:** Press **7 → Mixer**, select a track and use **Channel → Inserts**. Search a blank slot or open an occupied slot to edit its filters, dynamics or stereo effects. [Channel inserts and processor editors](docs/editor.md#channel-inserts-and-processor-editors).
- **Keep editing:** **Ctrl/Cmd S** downloads a `.kinetic.json` project, with artwork, animation, effects, mixer settings and embedded media. Keep the originals for linked audio or video over 12 MiB. Use **Ctrl/Cmd O** to reopen it.
- **Share a render:** Choose **Kinetic → Export** (**Ctrl/Cmd M**) and check the frame range. A rendered movie or still does not replace the editable project.
- **Set up the Edit desk:** Press **7**. Drag a panel tab to an edge to dock it, or to the center to float. Double-click its title to focus it. Save your arrangement under **Layout**. Choose **Wipe** to compare a grade, **Stack / Nodes** to work on the same clip and the track curve icon to edit automation. [Workspace and viewer](docs/editor.md#arrange-the-edit-workspace) · [Automation](docs/editor.md#edit-automation-lanes).
- **Try the six-second example:** Use **Ctrl/Cmd O** to open `Phase-Shift.kinetic.json` beside this folder. Press **7** and **Space**. All four media files are embedded. [Change the cut, mix and beat response](docs/editor.md#edit-phase-shift). `Phase-Shift.mp4` is a viewing copy.
- **Add video:** Press **7 → Cut → + Video** or use **+ Layer → Video…**. Choose a movie, set source in/out and decide how to place its soundtrack. Try **Linked rows** for picture and sound that trim together. Drag a second shot over the first on the same track to create a transition. [Placement, cuts and crossfades](docs/editor.md#edit-video-and-audio).
- **Work with sound:** In *Sunset Run*, try **7 → Sync → Detect beats**. Choose *Rider*, select **Bass** and switch on **Live response**. Or open **Sounds**, preview *Quick pass* and place it on the timeline. **Mixer** controls tracks, groups, returns and master. **Record** supports voice takes and punching in to picture where microphone permission is available. [Mixer](docs/editor.md#mix-sound) · [Recording](docs/editor.md#sound-library-and-voice-takes) · [Sync](docs/editor.md#sync-sound-to-animation).
- **Add effects:** Select a clip in **Cut → FX**. Try **Chroma key** and **Color grade** on picture or **Dialogue** on sound. Use the diamonds to animate values. **Link to nodes** and **Copy branch** both wait for an explicit output connection. [Clip effects and node branches](docs/editor.md#clip-effects-and-node-branches).
- **Make room to draw:** Click **Timeline** next to Undo to hide the lower panel. Click again to restore the same view and height. The side panels and playback controls stay available.
- **Start drawing:** Open **Draw** or the crossed pencil and ruler. Choose **Vector** or **Pixel**. Search by tool name, or hold a left-rail icon for its group and tap it later for the last selection. Try **Kinetic → Try Orbit garden · Drawing**, then edit the star or make a pixel copy. See [core paths, shapes and brushes](docs/editor.md#core-drawing-tools) and the [full workspace guide](docs/editor.md#vector-and-pixel-workspace).
- **Adjust a tool:** Click **Settings** in the toolbox or the sliders over the canvas. Drag the title bar, collapse it with **−** or save up to three setups per tool and mode. Try pressure or speed-sensitive brushes, mirrored strokes, precise path edits and feathered pixel selections. [Floating controls and pen/touch input](docs/editor.md#floating-drawing-controls).
- **Draw with nodes:** Press **6**, open or create a graph, then **Add Node → Drawing**. All **130 drawing tools** are individual nodes. Try **Star → Gradient** with a Geometry wire. Click the Gradient preview, then **Connect Image Output** when you want it in the scene. For a wired example, try **Presets → Comet trail** in a fresh graph. [Preview, wire and animate drawing tools](docs/editor.md#drawing-nodes).
- **Try an editable rig:** Choose **Kinetic → Rig examples**. Drag Relay’s wrist target with **IK**, paint Saffron’s tail in **Skin**, or move a foot contact on Rook’s timeline. Each example adds its own scene without replacing your project. The existing **Bone rig** Inspector has six sections: Joints, Magnets, Skin, Parts, Face and Motion. [Rig walkthrough](docs/editor.md#2d-bone-rigs) · [Independent motion](docs/editor.md#shared-art-independent-motion) · [2D Rig nodes](docs/editor.md#2d-rig-nodes).
- **Check a step:** Open *Rook*, choose **Go to full contact · 16** under **Magnets**, then **Plant in scene**. Scrub to 19. **Release plant** restores the original target curve. Turn on **Motion trails** to see the path of a hand or foot. **Ctrl/Cmd-click** a dot to visit it. [Motion, loops and Clean Up](docs/editor.md#motion-loops-and-clean-up).
- **Pose in a graph:** In a fresh graph, try **Presets → Drawing arm**. Select **Two-bone IK**, open Node Properties if needed (**N**), and drag the diamond. The oscillator still drives Y. In a new disconnected branch, select a named bone and drag an **FK pose** handle before choosing an output. [2D rig previews](docs/editor.md#2d-rig-nodes).
- **Explore the 2D tools:** Choose **Kinetic → Try Pocket pals · 2D**. Press **Space** to play. A walkthrough is in the [editor guide](docs/editor.md#linked-character-assets).

## Run locally

Use Node.js **20.19+ on the 20.x line** or **22.12+** with npm. Open the `kinetic` folder in your terminal:

```sh
npm ci
npm run dev
```

Open the address Vite prints (normally `http://localhost:5173`). Press **Space** to play *Sunset Run*, a six-second scene with seven layers, animated position and rotation, scarf drawings, a moving highway and an original synthesized soundtrack. Press **1–7** to switch views or **Ctrl/Cmd K** to search commands. **Kinetic → File → New project** starts an empty scene.

**Change one instance:** In *Pocket pals*, select either *Pico* and change **Expression** or **Wave**. This changes only that copy. Open **Edit source** and click the bone icon on **Waving arm** to see the underlying rig that both copies share. Use the back arrow above the monitor to return.

**Draw and animate:** Use the **pencil** in the header to create a draw group. Vector strokes and shapes get separate layers. Pixel marks accumulate on the active paint layer. Switch between Inspector sections on the right rail, and collapse either dock by pressing its active icon. Choose **Bone rig → Start with a two-bone chain**, key a pose, then use **IK** or **Pose**. **Kinetic → Export** renders the scene. [2D tools](docs/editor.md#drawing-groups) · [Rigging](docs/editor.md#2d-bone-rigs).

**Change the scene length:** Drag **End** on the timeline ruler, or click **Duration** and enter a total frame count or seconds. On a phone, tap the frame count at the bottom. Pull the right edge of **Rider** into the striped area: the scene and playback end move with it, but the other layers keep their timing. Trimming back won’t shorten the scene. A shorter scene hides later animation until you lengthen it again. [Duration and playback](docs/editor.md#extend-a-timeline).

**Cut a short film:** Press **Ctrl/Cmd K**, search `Sky courier` and choose **Create scene**. Play the three shots. Press **Shift D** for Director, select **Alongside → Trim in**, move the cut and choose **Set cut**. Drag **Compare** across the frame to check the change. Choose **Apply edits** or cancel without touching the scene. [Director walkthrough](docs/editor.md#director).

**Plan camera moves:** Bookmark two angles with **Shift V**. In **Director → Sequence**, choose a smooth path or timed cuts, then aim at a moving subject. **Record** turns a live camera rig or graph into editable tracks. **Shift P** opens the surface focus, focus pull, depth measurement and push/pull tools. [Focus and depth](docs/editor.md#focus-and-depth).

**Stage a 3D shot:** Click **3D** above the monitor, then **+ 3D → New 3D scene**. Try **Signal arm** and play. Select the animated target in **Scene objects**, press **Shift F** to frame its path and drag a key in a working view. **Orbit plaza** demonstrates camera blocking. To keep your original artwork, use **Multiplane setup**, pin the depth of individual layers and test the move before applying it. [Cameras, rigs and imports](docs/editor.md#3d-scenes-and-parallax).

**Start from nodes:** Choose **+ 3D → Build 3D node graph → Ripple tiles**. Double-click a generated tile to jump to its node. Inspect its branch, follow **Go to render** and make a shot from the live graph camera. Try **Focus relay** for a two-camera shot with handheld drift, a moving focus target and a lens meter. The library has **416 built-in nodes in 24 categories** and **33 presets**, including 50 spatial nodes across **3D Scene**, **3D Rig** and **Instances**. [Build, render and link a 3D graph](docs/editor.md#3d-scene-3d-rig-and-instances).

**Check a shot before exporting:** Open **Lighting studio** to try a light rig, then **3D render settings → Export look** to compare preview and output. **Ctrl/Cmd M** opens an independent frame preview: pick a still, check the current shot or enter an inclusive frame range without moving the playhead. [Export options](docs/editor.md#media-saving-and-export).

**Try a graph:** In the timeline, open **+ Layer → Add Node Graph Layer**. Drag the **Rider** label into the new group, then click **Open graph** or press **6**. Enter `120` for **B** on the Math card. At frame 48 the rider’s X Position becomes `1050` instead of `930`, without changing a source key. Click the connected **Value** input on Set Property to disconnect, or choose **Bake** to write a range of keys. [Node controls, presets and file nodes](docs/editor.md#node-graph-editor).

**Node Properties:** Select a card to edit it in the panel on the right. With the pointer over the graph, press **N** to toggle the panel or open it as a drawer on narrow screens. Connect an input from its colored dot, or use its unlink button to disconnect it. The card and panel edit the same node, even when the card is collapsed.

**Style a shape:** Open **Presets → Styled geometry** in a graph. The animated star goes through **Geometry Properties → Geometry Output**. Leave the output on **As is** to keep the incoming style, or choose **Fill & stroke** to override the colors, their opacities and one stroke width (default **2 px**). [Appearance, transforms and paths](docs/editor.md#geometry-properties-and-output).

**Pin a cloth:** Try **Presets → Contour cloth** with or without a visual member. Select **Cloth → Pick pins in viewport** and click inside the blue mesh. Drag a pin to move it; right-click to remove it. Choose **Done** and play. Resize the upstream shape, not the cloth. **Image → Image Output** bends the member artwork, while **Mesh** and **Outline** remain paths. [Mesh, pins and colliders](docs/editor.md#cloth-mesh-pins-and-artwork).

**Try a simulation:** Press **6**, create a graph layer, and choose **Presets → Ink vortex**. Scrub or play, then switch **Fluid Output** from Ink to Water. **Ember plume** turns a fluid into a luminous 3D density field. Try **Firefly enclosure** for particles emitted from a ring inside a hexagon, or **Shaped smoke** to send a plume around a diamond. These work without members. [Physics, fluids, volumes and audio controls](docs/editor.md#physics-fluids-and-volumes).

For editing exercises, shortcuts, file formats and tool limitations, see the [editor guide](docs/editor.md).

## Build and test

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Runs TypeScript against the app, tests and configuration without emitting JS. |
| `npm test` | Runs the Vitest suites for the store, history, animation model, draw groups, Bézier subdivision, live shape recipes, brush profiles, polygon booleans, color fields, charts, pressure and coalesced input, brush spacing and blends, selection refinement, presets, pixel masks and repair, 2D skinning, linked controls, timeline extension, expressions, spatial projections, shot boundaries, camera paths, optical depth and camera recording, pose and clip blending, IK, node evaluation, field solvers, volume rendering, baking, media routing, processor frequency response, alpha handling, comparison taps and project interchange. |
| `npm run build` | Type-checks, then produces the static web app in `dist/`. |
| `npm run preview` | Serves the production build locally, usually on port 4173. Run `build` first. |
| `npm run build:portable` | Type-checks and inlines the app, fonts, artwork and notices into `dist/portable/index.html`. |
| `npm run test:e2e` | Builds the portable file, then exercises the editor through its public UI in Playwright Chromium. |
| `npm run format` | Formats source, tests and Vite/Playwright configuration with Prettier. |

Install Chromium once before browser testing: `npx playwright install chromium` (on a minimal Linux host, use `npx playwright install --with-deps chromium`). To run the same browser suite against a running server without rebuilding, set `KINETIC_URL` to its address. For example, in a POSIX shell:

```sh
KINETIC_URL=http://localhost:5173/ npx playwright test
```

For live editing, run `npm test -- tests/unit/live-playback.test.ts`, then `npx playwright test live-playback.e2e` against a portable build or running server. These tests check sample timing, processor state, actual Web Audio blocks, decoded video pixels, gesture cancellation and single-step undo while the transport runs.

For the header, dialog manager, tool builder, settings profiles and layered texture engine, run `npm test -- tests/unit/personal.test.ts`. After a portable build, use `npx playwright test personal.e2e` to exercise the editor from its public UI, including known RGBA values, file exchange, history and phone layouts.

For network, field and shader tests run `npm test -- tests/unit/network.test.ts tests/unit/field-materials.test.ts`. After a portable build, `npx playwright test network.e2e` exercises directional selection, library exchange, linked editing, reroutes, previews, PBR import and 2D/3D material rendering.

For the studio changes, run `npm test -- tests/unit/studio-upgrade.test.ts`. After a portable build, run `npx playwright test studio-upgrade.e2e browser/embedded.e2e cloth.e2e`. This covers downloadable layouts, preference persistence, the storage-restricted viewer, mobile controls, channel inserts, audio round trips, paint and cut continuity, lights, 3D map packages, graph routing and deterministic tears. With `KINETIC_URL` unset, `KINETIC_PORTABLE=file:///absolute/path/to/index.html` selects another local standalone candidate, including for iframe tests.

For the media workspace, run `npm test -- tests/unit/reel.test.ts`, then `npx playwright test reel.e2e` after the portable build. `tests/media/` contains two original short synthetic VP9/Opus clips and a test tone. The suite uses a simulated microphone, never your hardware. It checks successive preview frames, paired edits, transitions, reference-only placement, linked-file recovery, node branches, narrow layouts, takes, beat response and actual decoded WAV/WebM output.

For rig regression tests, run `npm test -- tests/unit/puppet.test.ts tests/unit/rig-nodes.test.ts tests/unit/flat.test.ts`. After the portable build, `npx playwright test puppet.e2e flat.e2e` covers linked rest edits, gesture cancellation, FK and IK, timed plants, motion trails and loop easing, weight and volume proofs, bitmap alpha, cutouts, the three editable examples, timeline clips, local motion, protected graph handles, explicit outputs, save/reopen and PNG rendering.

For the canvas header and timeline preview, run `npm test -- tests/unit/canvas-tools.test.ts tests/unit/previewWindow.test.ts`. After building the portable file, run `npx playwright test canvas-tools.e2e timeline-preview.e2e`. This checks both directions of header/panel edits, pen and brush gestures, selection geometry and clean exports, window placement, transport and decoded video.

For a drawing-only regression pass, first build the portable file, then run `npx playwright test art.e2e ink.e2e ink-rail.e2e flat.e2e drawing-controls.e2e canvas-tools.e2e browser/embedded.e2e`. The UI tests include actual canvas gestures, undo/redo, exposure changes, project downloads and reopening, PNG comparisons, frame image relinking, touch interaction and a scripts-only viewer with no network access. The viewer tests require the portable build and run when `KINETIC_URL` is unset.

**Web deployment:** Serve `dist/index.html` and `dist/assets/` together over HTTPS. Vite uses relative asset paths so a subdirectory works. The root `index.html` is Vite's development entry, not a standalone file.

**Portable build:** Run `npm run build` **before** `npm run build:portable` when creating both outputs: the standard build clears `dist/`. The portable build includes artwork, fonts and license notices, and requires no server. Chromium is recommended for video codecs.

## Source map

| Path | Responsibility |
| --- | --- |
| `src/main.tsx` · `src/app/App.tsx` | StrictMode entry, editor layout and file inputs. |
| `src/app/` | Studio lifecycle, window listeners, resize grips, pointer gestures, drawing tools, overlays and inspector interactions. |
| `src/components/` | Header, media/effects library, monitor, transport, inspector, easing editor, controls, dialogs and popovers. |
| `src/state/` | Typed editor store, selections, UI defaults, document transactions, undo/redo and selectors. |
| `src/model/` | Project and layer types, demo scene, tracks, cels, interpolation, easing and numeric expressions. |
| `src/draw/` | Device input, stroke sampling, constraints, reflection, movable tool panel, sample rendering, presets and exact edits. |
| `src/art/` | Shared catalog, two drawing modes, tool settings, graph shapes, type layout, symbols, color, cuts, transforms, measurement, boards and perspective. |
| `src/art/pixel/` | Per-exposure RGBA, confirmation transactions, alpha selections, edge following, texture repair, filters and history brush. |
| `src/ink/` | Grouped drawing rail, tool catalog, vector dock and inspector, editable cubic paths, live figures, brush tips, shape recognition, silhouette union, swept editing, hit tests and the Orbit garden scene. |
| `src/flat/` | Draw groups, pixel journals, bone hierarchy, two-link IK, skin fields, cutout attachments, linked asset definitions and the editable Pocket pals example. |
| `src/puppet/` | Joint and constraint solvers, alpha-aware skins, pins, sparse weights, face and motion channels, instance timing, rig Inspector and three editable examples. |
| `src/timeline/` | Ruler, layer tree, tracks, key and clip editing, graph geometry, X-Sheet and viewport windowing. |
| `src/nodes/` | Typed catalog, linked definitions, field evaluation, Wrangler, graph canvas, geometry, forces, fluids, voxels, media signals, presets, baking and explicit file actions. |
| `src/nodes/draw/` | Drawing node definitions and operations, preview handles, sketches and output navigation. The compositor evaluates pixel passes through `src/engine/drawingPass.ts`. |
| `src/space/` | Spatial layer data, cameras and transforms, skeletons and IK, local model loaders, GPU and basic canvas renderers, viewport guides and spatial Inspector. |
| `src/studio/` | Header dock controls, device settings, previewable themes, tool and menu editor, profiles, task-specific panel arrangements, graph portals and layout exchange. |
| `src/surface/` | 2D and 3D material editors, layer stacks, masks, tile transforms and sampling, painting, bindings, lighting, card passes, physical shaders and the editable Tideglass score and artwork. |
| `src/fx/` | Definitions for the 13 additional stereo and 15 visual effects, shared rendering kernels, pre-insert monitoring, movable editors and preset storage. |
| `src/desk/` | Edit room geometry, panel layout preferences, media and layers, comparison monitor, clip effects, parameter automation, beat guides and the compact timeline. |
| `src/reel/` | Shared clip and transition timing, track editing, preview decoders, audio DSP, image processors, node connections, sound design, microphone recording and audio response. |
| `src/engine/` | Canvas compositing, caches, video sampling, audio mixing, playback, media import, persistence and export. |
| `src/commands/` | Shared commands and forms for menus, buttons, shortcuts, palette search and batch edits. |
| `src/styles/base.css` · `*.module.css` | Theme variables, reset and shared primitives; component and panel styles live in co-located CSS Modules. |
| `src/assets/` · `licenses/` | Bundled artwork, fonts and third-party notices. |
| `tests/unit/` · `tests/browser/` | Vitest and Playwright regression suites. |

### How state changes

- `createEditorStore` in `src/state/editor.ts` creates a Zustand store. `useEditor` and `useView` subscribe to selected values. `selectScene` and `selectCurrent` resolve the current scene and layer in a published project snapshot. `useViewport` and `useOverlays` hold timeline metrics and transient dialogs/menus separately.
- Use `mutate` or `editLayer` from `src/state/history.ts` for a document edit. A gesture begins once, publishes temporary values during movement and commits a single undo step on release. The store retains at most 100 undo checkpoints. Playback and scrubbing change the clock without cloning the document.
- `components/LiveFields.tsx` groups number, color and pointer events with `ParameterEdit`. A pending checkpoint anchors the edit frame. Temporary values are available to picture and sound while the playhead advances, without adding animation keys on later frames. On acceptance the editor validates the document and schedules recovery. Undo, redo and cancellation preserve a running clock in the same scene.
- `workingProject()` returns the writable document for edit transactions and the rendering engine. React components should read from selectors rather than writing to a rendered snapshot. Decoded video, audio and cached canvases stay out of history.
- The project format remains version 1 (`.kinetic.json`). Frames are zero-based; a layer or work range `[start, end)` excludes `end`. Exposure `d: 0` means blank. Optional `nodeGraph` data lives on a group, not a second document. The Inspector, monitor and export evaluate the same channels; the curve editor edits their source keys.
- `src/app/useStudio.ts` initializes media and registers abortable listeners after React mounts the canvases. It cleans them up on unmount. DOM measurement and the frame loop stay outside React's render phase.

### 2D rendering and animation

- `draw/QuickBar.tsx` gets its fields from `draw/quick.ts` and the same recipes used by the full palette. `draw/Selection.tsx` and `SnapCue.tsx` draw screen-space SVG guides, separate from the sampled image. `draw/transform.ts` converts grip drags into parent-space channel edits.
- `timeline/PreviewWindow.tsx` supplies the optional timeline-only monitor. `engine/compositor.ts` renders the current scene directly at the window’s preview resolution, with the existing playhead and audio transport. Bounds are device-local UI state.
- `ink/tools.ts` defines the 23 core tools, their four groups, shortcuts, icons and hints. `ink/Rail.tsx` handles taps, holds and slide selection. Each core choice goes through `ink-tool` so the four remembered choices stay in sync with shortcuts and the full toolbox. They are workspace preferences, not scene data. `ink/input.ts` turns pointer gestures into edits. `ink/guide.ts` paints transient handles only on the overlay. `ink/targets.ts` maps edits through camera, parent, group and 2.5D transforms. Changes enter the shared history and invalidate preview frames.
- `art/catalog.ts` and `art/commands.tsx` group the additional tools without duplicate commands. The toolbox searches both modes. `art/input.ts` routes gestures; `art/overlay.ts` paints temporary contours and guide surfaces separately from `engine/compositor.ts`. New fields are optional; `art/validate.ts` checks imported content including bounded bitmap data.
- `art/pixel/surface.tsx` maps the scene into the active drawing plane. It captures the raw layer without baking effects into it a second time, asks before rasterization and commits the result to one drawing. Tiles are cropped, compressed and embedded in the project. Selection masks, history-brush samples, patterns and clone points are transient. Smart selections and repairs use local image processing only, with no remote model or API.
- New vector `Stroke.art` records store explicit paths with relative cubic handles or a compact live figure. `ink/figures.ts` caches generated geometry per immutable recipe; opening the anchor editor does not expand a recipe until the geometry is changed. `ink/blob.ts` uses Clipper for filled contours and holes; `ink/sweep.ts` cuts surviving cubic intervals and smooths local anchors. Legacy point strokes still render with their original interpolation. `ink/validate.ts` checks imported art before use.
- `flat/draw.ts` assigns new objects to groups and remembers a paint target. `flat/raster.ts` caches disposable paint surfaces independently of the editable stroke journal. Vector strokes are centered at creation. `timeline/duration.ts` distinguishes resizing the scene from growing it for an edit. `timeline/timeDrag.ts` keeps the time scale stable during a drag, pans at the edge and commits timing and duration together.
- `puppet/kinematics.ts` solves rig-plane FK, registration and prioritized IK; `flat/reach.ts` supplies the analytic two-link step. `puppet/performance.ts` combines expressions, poses, constraints and protected node drivers. `flat/skin.ts` selects the authored surface or legacy weight field. `puppet/coverage.ts`, `mesh.ts`, `warp.ts` and `weights.ts` handle alpha, topology, deformed paths and sparse animation. Heatmaps and draft strokes are monitor-only. `puppet/check.ts` validates rig references and budgets at transaction, import and save boundaries.
- `flat/assets.ts` resolves shared character controls. `puppet/instances.ts` can copy just the rig tracks into the parent clock; it does not clone the skeleton or media. `nodes/rigFlow.ts` passes immutable rig signals between the 22 entries in `nodes/rigCatalog.ts`; `nodes/runtime.ts` only installs rigs and drivers returned by a connected output.

### Surface and insert processing

- `components/StudioWindow.tsx` provides a common modal frame, focus boundaries, form validation, dismissal policy and resize controls. Device-local placements use `studio/windows.ts`. `studio/Preferences.tsx` publishes a temporary presentation draft separately from applied settings; `studio/personal.ts` whitelists commands and keeps dynamic menu arguments in the running editor. Profiles do not contain arbitrary CSS, scripts, executable menu actions, media or device permissions.
- `surface/MapStudio.tsx` selects materials and owns the live draft; `surface/StudioFields.tsx` and `surface/Proof.tsx` edit sources in that draft. A paint, UV or slider gesture commits the project once. `surface/texture.ts` resolves the channel foundation, optional coats and masks. Each enabled coat is masked in source space, transformed, clipped if requested and blended in stack order. `surface/bake.ts` shares the mapped tile with the preview and reuses the card renderer for output. Old maps need no migration.
- `surface/model.ts` defines the optional project library and per-layer binding. Per-object and light values are ordinary animatable tracks. `surface/uv.ts` fits the rest lattice to path samples and preserves both warp endpoints through cuts. `surface/shade.ts` samples the shared map coordinates before skinning. Card capture and ZIP export reuse the same passes. In graph cloth, `nodes/fracture.ts` releases triangle-corner constraints without changing rest coordinates.
- `engine/playhead.ts` resolves a partial start, loop, ping-pong or reverse run for both picture and audio. `engine/queue.ts` schedules short, contiguous Web Audio buffers. `MixStream` in `engine/audio.ts` pulls the current document, retaining DSP history between blocks. `engine/scopes.ts` samples only watched inserts. A time or range change can resync the transport; a parameter change does not restart it. Exports use the offline mix, independent of speaker mute and volume.
- `reel/insert.ts` resolves sparse slots and parametric filters. `reel/mix.ts` processes blocks, wet/dry blends and meter taps. `reel/spectrum.ts` measures both channels after the blend. `engine/audio.ts` uses the same sampling clock for a direct track and a mixer path. The track rack is distinct from clip FX automation. Old crossover units keep their original sound until conversion.
- Browser preferences, workspace snapshots and user effect-preset libraries are separate from the undoable project. Loading a version 1 file without material, tearing or rack extensions does not add surface effects to its layers.

### Spatial rendering

- `space/data.ts` is the JSON-level interface. Optional `layer.space`, `scene.space` and `scene.views` data leave existing artwork, 2D cameras and project version 1 intact. Numeric spatial properties are ordinary keyframe tracks. Navigation and pane layouts are working state, never camera animation.
- `space/Outliner.tsx`, `work.ts` and `Viewports.tsx` share object IDs, navigation and viewport tools. `editing.ts` supplies framing, shot matching, curve keys, lighting, depth distributions and pose transforms. `transform.ts` maps a single gesture to editable local axes; `trails.ts` samples the tracks directly without seeking the timeline.
- `space/pose.ts` resolves pivots, hierarchy, targets, two-link IK, animation clips and bone attachments at an absolute time. `space/scene.ts` stages the resulting objects, materials and lights. `space/paint.ts` shares a WebGL 2 renderer across panes and exports; without it a simpler CPU painter is used. `space/cinema.ts` processes a color buffer and depth texture for lens blur, bloom and a filmic output curve.
- `space/angles.ts` defines saved views and the common path sampler for graph cameras, previews and timeline keys. `space/editorial.ts` uses `engine/outputRange.ts` to resolve actual cuts. `space/Director.tsx` owns a private edit stack; `DirectorProof.tsx` queues previews and shares independent video decoders between them. `space/optics.ts` plans non-destructive focus edits and camera-relative depth gestures.
- `engine/compositor.ts` batches spatial runs in timeline order. A flat layer between runs is a compositing boundary, not a depth-tested object. `nodes/spaceCatalog.ts` and `nodes/spaceFlow.ts` describe 3D graphs without storing GPU objects. Their output can feed image filters and warps, nested scenes, export or a new card.
- `nodes/spatialBuilder.ts` constructs ordinary graphs from selected layers and presets. `space/stageLink.ts` resolves camera and light overrides against the timeline while retaining wired fallbacks and hidden dependencies. `nodes/SpaceProbe.tsx` previews the inspected branch; `spatialChoices.ts` resolves named model inputs without changing their numeric socket format.
- `engine/proof.ts` uses disposable scenes, isolated video decoders and cancellable, delayed paints for dialogs. `engine/outputRange.ts` resolves frame, shot and custom boundaries for the export summary and encoder. Camera matching and proofing do not serialize GPU objects or generate rendered media inside the project.
- `space/assets.ts` decodes GLB/glTF, OBJ/MTL and FBX with the Three.js loaders. Local sidecars are resolved by file name and bundled as source data with the saved project. Decoded scenes and textures stay outside the history. For reliable exchange use a self-contained GLB with standard materials, uncompressed geometry and embedded PNG/JPEG textures. No decoder or asset is downloaded at runtime.

### Node evaluation

- The node editor is mounted in the timeline only in `nodes` mode. Its canvas, graph picker, member list, Node Properties panel, time slider and playback controls use the same scene, frame and history as the other six views. The web app loads the panel and export encoders on demand. The offline build embeds them.
- `schema.ts`, `catalog.ts`, `spaceCatalog.ts` and `dynamicsCatalog.ts` define categories, sockets and controls. `graph.ts` checks types, single-input wiring, cycles and group membership. `evaluate.ts` compiles a dependency order, samples original tracks and produces frame-local signals. `runtime.ts` caches a small number of samples, separated by scene and document revision. `val` resolves a live driver or falls back to the track. `bake.ts` samples before modifying tracks and keeps a reversible source curve.
- `nodes/groupSlots.ts` defines the typed public slots and the two protected interface nodes. Older endpoint lists upgrade on load to stable slot IDs and wires. `nodes/modules.ts` binds nested definitions bottom-up and routes public inputs, overrides, pass-throughs and outputs during compilation and unpack. The evaluator runs the internal nodes under instance-qualified paths.
- `Subgraph.tsx` creates and enters a group directly. `GroupProperties.tsx` edits the shared definition; `NodeCard.tsx` and `NodeEditor.tsx` expose the same slots on the canvas. `network.ts`, `BoardInput.tsx` and `Wrangler.tsx` implement graph rewrites and pointer gestures. Library snapshots and `.knodes.json` files contain data, not code.
- `nodes/fieldCatalog.ts` and `nodes/element.ts` define per-sample fields, path attributes and texture generation. `surface/shaderNodes.ts`, `shaderFlow.ts` and `readMap.ts` bridge image, field and physical surface signals. `surface/FinishStudio.tsx` previews an isolated branch and commits a single graph edit. `space/scene.ts` applies graph maps and offsets to stage-owned resources.
- Paths carry their own paint through branches, transforms, arrays and joins. `nodes/appearance.ts` defines the paint modes and upgrades older single-color outputs on import. `nodes/geometryProperties.ts` edits vertices; `engine/geometryPaint.ts` draws them at the preview or export resolution. The active card tab belongs to the editor view, not the saved graph.
- `NodeFields.tsx` supplies the same controls to cards and the right-hand `NodeProperties.tsx`. `ClothPins.tsx` projects the undeformed mesh into the monitor and uses the inverse transform to test pointer positions in graph space. `simulationInputs.ts` converts member outlines into that same space. `contours.ts` tests compound fills, emits samples and resolves collisions; `clothMesh.ts` builds regular grids and constrained triangular cuts.
- `physics.ts` integrates local bodies and constrained meshes, keeping bounded, full-step cloth checkpoints for repeatable scrubbing. `flowSolver.ts` evaluates immutable 2D flow recipes with bounded checkpoints. `volume.ts` constructs lazy 3D density grids, and `volumeRender.ts` projects or slices them. `engine/fieldImages.ts` handles raster surfaces, triangular artwork warps and fluid displacement at the compositor’s output scale. The audio pass skips unrelated visual nodes.
- Picture and sound sockets carry render instructions, not bitmaps or audio buffers. The compositor, footage sampler and audio mixer consume them during preview and export. Only explicit actions in `src/nodes/files.ts` import media, read samples or request downloads. A `.nodes.json` file contains data and binding hints, not executable code or the imported media.

### Add a command

`src/commands/extensions.tsx` exports `Kinetic` for source-level extensions. For example, in an imported TypeScript module:

```ts
import { Kinetic } from '@/commands/extensions';

Kinetic.register('Key selection at half opacity', () => {
  Kinetic.edit(({ layers, frame, putKey }) => {
    for (const layer of layers) putKey(layer, 'opacity', frame, 50, 'Linear');
  });
});
```

Import the module once from `src/commands/index.ts`. The command appears in command search and the transaction can be undone. Project files contain data, not executable extension code.

## Saving and media

**Ctrl/Cmd S** downloads an editable project, including embedded media. Audio and movies larger than 12 MiB stay linked: move those originals along with the project and relink when opening. **Ctrl/Cmd O** opens a saved project. IndexedDB recovery is local to the current browser and origin, not a sync service. Keep a downloaded copy before switching browsers or hosts. Video codec support and performance vary. For frame-accurate interchange use a PNG sequence and WAV.

The demo uses original generated art and synthesized audio. React, React DOM, Scheduler, Zustand, Lucide, Inter, IBM Plex Mono, Three.js, Delaunator, Constrainautor, robust-predicates, Clipper (including JSBN), fflate, gifenc, mp4-muxer and webm-muxer notices are in `licenses/` and included in both build formats.

Alpha0 preview: see [the Alpha0 guide](docs/alpha0.md) for Writer, local packages, exports and current limitations.
