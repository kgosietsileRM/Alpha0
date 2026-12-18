# Alpha0 preview

Alpha0 starts at the Home screen; the Home icon returns without closing the current project. Use the mode selector beside the project name to switch between Artist, Writer, Marketplace and Developer. These modes share Artist's appearance preferences, theme, accent, type and controls.

## Projects and Writer

Save a project as `.a0`; choose **Save as template** for `.a0t`. Opening a template gives the new project its own ID. Writer's script, planning notes and storyboard shot descriptions are stored in the project, and shots can link to a scene and open it in Artist. The current Writer preview is text-based: it is not yet a screenplay formatter, image storyboard, or animatic generator. Save a project file to keep the work.

## Export

The movable, non-modal Export window uses the existing scene renderer. You can keep editing and playing while preparing export settings; rendering may pause playback. It offers PNG, JPEG (white background), PNG sequence ZIP with optional WAV, GIF, WAV, exposure-sheet CSV, A0, A0T and Writer script TXT. Video formats depend on browser codec support; MP4 appears only where supported. Export can use the work area, full scene or a custom frame range, where applicable. Render times and supported codecs vary by browser.

## Local Marketplace and plugins

Marketplace stores imported files in this browser's IndexedDB. Adding a package alone does not install or run it. For a `.a0x`, choose **Review & install** to see its name, author, version, description and built-in actions. Installed panels can be opened or uninstalled; removing a file deletes its local copy. Keep backups: clearing browser storage removes local items. There are no online accounts, catalog, payments, downloads or publishing service yet.

Developer now uses a visual canvas. Use **Add Node**, drag node headers, and drag an output socket to an action or branch input socket (or click the output and then the input). Middle-drag or Alt-drag the canvas to pan, scroll to zoom, and press F to frame the graph. Select an output twice to disconnect it. The panel preview updates while editing; it does not execute actions. Toggle selection in a branch currently uses a dropdown. Add Row and Column nodes, then connect a UI node’s green Parent output to a container’s Children input to nest layouts; use the node-header arrows to change sibling order. Layout cycles are rejected. The preview simulates button actions without executing them. Dragging, branching, cycle validation, local draft saving and exporting a validated `.a0x` are supported. The `.a0x` package preserves graph connections and canvas positions: use **Open .a0x** to edit it again. The local draft is also saved in this browser. Older supported panel packages can be opened with an automatic layout; save the exported file elsewhere for a portable backup.

For panel graphs, **Install locally** validates the graph, displays its reachable built-in actions for confirmation, and installs it into Marketplace without a file export. **Local plugins** opens stored panel graphs in Developer for editing; installing an edited local graph asks before updating the original copy. If that copy has changed or been removed since opening, the update is rejected to protect newer changes. Export a draft for backup. Marketplace can open, uninstall, or remove it. The panel runtime supports Save project, Open export and Open guide; it cannot execute arbitrary code. Creative processing graphs are authored in the separate **Creative graph** tab, as described below. Panel graphs can be linked to creative graphs through constrained toggle bindings, as described below; the plugin platform remains incomplete.

Custom graph nodes are separate: export individual definitions or a project collection as `.and`; definitions may include author, version, license, website, tags, dependencies and compatibility metadata.

## Creative graph starters

Artist → Node Graph → Presets → Creative starters now includes three editable, non-destructive graphs using existing Artist nodes. They are also offered as limited installable `.a0x` creative starter packages:

- **Generative sound bed** combines two tone generators with slow pitch and level modulation and an editable timeline fade envelope, then routes them to scene audio. Keep monitoring levels conservative. It does not yet have MIDI, a piano roll, note-triggered ADSR or the full requested synthesizer.
- **Photo develop** chains brightness, contrast and saturation through an editable feathered oval mask for a visual graph member, replacing that source in the composite without altering the original layer. Select a member before applying the preset. It does not yet offer Lightroom-equivalent tools or curves, and its mask is limited to one oval.
- **Vector motion** uses a noise field to deform, repeat, style and rotate geometry. Select a shape or drawing member to read its paths; otherwise it uses a generated star. It does not yet include glassmorphism or the full vector-effects collection.

Applying a preset replaces the current graph nodes after confirmation; it does not delete timeline layers. The change is undoable. Graph effects remain editable and save with the project.

## Installing creative graph packages

In Marketplace, choose **Add creative starter packages**, then **Review & install** on each package. In Artist, create or select a Node Graph group and use **Presets → Installed plugins**. A photo graph needs a visual member in its group. In the node-graph options menu, **Package creative plugin** can export a compatible graph as `.a0x` or install it locally after confirmation; only the currently allowlisted sound, image and vector nodes are supported. Local installation and Marketplace review reject a different installed creative package with the same ID and version; use a new version for changes. Packaging is also available in Developer → Creative graph.

Applying a creative package stores an editable graph plus its plugin ID and version in the project. A matching package must be installed locally for the graph output to be enabled. Missing dependencies are flagged in the node editor; the graph is bypassed until the dependency is installed. The project currently retains the editable graph data as well as the external dependency. Installation is local to the browser, with no online service. Packages contain validated data only; they cannot execute arbitrary code.

These are early graph-based starter plugins, not the completed synthesizer, Lightroom-equivalent editor or vector suite. MIDI and piano-roll control, more photo masking tools and curves, glassmorphism, and broader plugin tooling remain unfinished.

The new creative starter packages are version 0.2.0. Use **Add creative starter packages** again to add the new files, then review and install them. Existing 0.1.0 packages and projects remain separate; older projects continue to require their recorded version.

## Developer creative graphs

Switch to **Developer → Creative graph** to start with a sound, photo or vector graph, or open a saved local creative package. Add supported nodes, drag their headers, drag from an output to an input (or click each socket), and edit a selected node in the inspector. Middle-drag or Alt-drag pans, wheel zooms, and F or **Frame all** fits the graph. Delete a selected node with Delete. Drafts are saved in browser storage, including incomplete drafts; export backups. Both graph editors provide grouped undo and redo for changes and node drags.

Select a node and tick **Expose in Artist** on an unconnected numeric input to create a labelled plugin control. Export or install a validated graph, then apply it to an Artist Node Graph via **Presets → Installed plugins**. Its exposed controls edit the project graph non-destructively and persist in project saves. If an exposed input is wired later in Artist, the corresponding control is disabled. Projects require the recorded plugin ID and version; use a new version after changing a published graph. The embedded live preview uses an isolated sample scene and Artist’s graph evaluator and renderer. For sound, its waveform is illustrative; **Audition** mixes one second through Artist’s audio renderer at reduced volume. Photo graphs can use a temporarily selected local PNG, JPEG or WebP for preview; it is not imported into the project or package. Check the final output in Artist.

To link a custom panel, first install a panel graph locally. In Creative graph, use **Choose local panel**, then select a processing node and assign one of the panel’s toggles or sliders to an unconnected numeric input. For a toggle, set distinct on and off values; a slider passes its numeric value directly. The panel and bindings are copied into the creative package, so later edits to the source panel do not silently modify installed plugins. The linked panel is shown in Developer for testing and in Artist when the plugin is applied; toggling changes the corresponding project graph values. An input wired later in Artist disables the affected toggle. Linked panel buttons can invoke the same approved built-in actions as panel-only plugins; those actions are listed at installation. This supports toggle-to-number and slider-to-number bindings, not arbitrary linked graphs or general code.

### Panel data and execution wires

Panel graphs distinguish execution pulses from typed, pull-evaluated data. Toggle, slider and number-field changes can start execution; button clicks and branches can trigger the existing allowlisted host actions. Number and boolean constants, math, comparisons and logic nodes provide pure values. Toggle, slider and number-field values can feed compatible data inputs, including branch conditions and widget visibility. Data socket types are checked and data cycles are rejected; changing a logic operation to `not` removes its now-unused second input cable. Pure values are evaluated when read, not executed as actions. These are bounded declarative graphs, not arbitrary plugin code. The current palette is deliberately partial: it does not yet implement all Serpens-style nodes, containers, timing or loops.

Numeric data nodes also support modulo, negation, absolute value, minimum/maximum, clamp, rounding, power, square root, interpolation and trigonometry. Comparisons include inequality and inclusive bounds; logic includes XOR. Operations expose only their required input sockets, and changing an operation removes incompatible input cables. Non-finite numeric results resolve to zero and finite results are bounded. These additions do not imply support for the rest of a general-purpose scripting inventory: execution, state, collection, object and I/O families remain limited or unimplemented.

The **Sequence** execution node runs its First path to completion before its Second path. Both paths participate in cycle validation and installation permission review. Execution is capped at 256 visited steps per pulse to prevent exponential fan-out from consuming unbounded resources; paths beyond that budget are not executed. Sequence and Branch are currently the only dedicated flow-control nodes.

Developer's panel and creative graph canvases use Artist's node-canvas and node-card styling. With a graph canvas focused, **Shift+A** opens the searchable node palette, **N** toggles properties, and **F** frames the graph. Search accepts Enter to add the first match and Escape to return to the canvas. Both editors have matching zoom and frame controls; mouse wheel zooms and middle-drag or Alt-drag pans.

The left **Graph nodes** dock lists the current graph's nodes using the same panel styling as Artist's node editor. Select a row to select and center that node; use the left-panel toolbar button to hide or reopen the dock. It is available in both Developer graph modes.

Both Developer **Add Node** menus use Artist's two-column node-library styling: browse categories on the left and nodes on the right, hover a category to switch, or search across categories. Arrow keys move through results, Enter adds the highlighted node, and Escape closes the menu. Only nodes actually supported by each Developer graph appear.

### Panel graph repository and inspector

The panel graph's left Codebase dock lists its graph pages. Use **Add graph page** to create a page and select a page to edit it; **Main** is the installed panel's entry graph. The right inspector's **Properties** tab follows node selection and shows plugin properties when nothing is selected. **Pages & variables** renames and deletes non-main pages and manages plugin-wide or page-scoped boolean, number, and text defaults. Pages and defaults persist in the browser draft and are validated and included in exported or locally installed `.a0x` files.

**Page calls:** on an additional page, add an execution node and choose it as the page entry in Pages & variables. On another page, add an **Invoke page** node, select that page and connect execution to it. The entry runs before the caller's Then output. Cyclic page calls, missing entries and invalid targets are rejected; all reachable built-in actions are included in installation review, and each pulse is capped at 256 steps.

**Variables:** create a number or boolean variable in Pages & variables, then use **Get variable** as a typed data source and **Set variable** as an execution node with a typed value input. Set happens only when its execution input receives a pulse; subsequent reads, including those on called pages, see the new value. Plugin-wide variables can be referenced by any page; page-scoped variables can only be referenced on their own page. State lasts for the current panel instance and resets to defaults when the panel is reopened. Text defaults can be saved but do not yet have get/set nodes. Creative graph pages and variables are not yet supported. Keep backups using Export `.a0x`.

In Creative graph, the Inspector now has the same two tabs and shows the selected creative node’s controls in Properties, or plugin properties when no node is selected. Its Codebase shows the current Main creative graph; selecting Main clears the node selection. Creative multi-page editing and variable storage remain unsupported and are identified as such in its Pages & variables tab.

### Developer workspace: text and Creative pages

Panel data graphs support bounded text constants and scoped text Get/Set variable nodes. Text outputs can be wired to supported widget labels. Text values are limited to 400 characters, and panel variable state belongs to an instance and resets on reopening.

Creative packages can store multiple independently edited graph pages and plugin-wide or page-scoped variable defaults in their workspace. Switch pages from Codebase to edit and preview them; pages and defaults survive export and reopening. **Runtime limitation:** Artist evaluates only the Main Creative graph. Auxiliary Creative pages cannot invoke one another, and Creative variable defaults are not yet connected to graph evaluation. These are authoring and persistence features, not runtime linking.

Creative pages can be duplicated and reordered in the Pages & variables inspector. Duplicating copies the graph and its page-scoped variable defaults with new variable IDs and the new page scope; global variables remain shared. Main remains fixed first in Codebase. Existing Creative runtime limitations above still apply.
