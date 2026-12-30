import { nodeButtons } from '@/studio/settings';
import { resolvedKey } from './keymap';
import { artKeys } from '@/art/catalog';
import { drawingKeys } from '@/ink/tools';
import { cur } from '@/state/access';
import { lights, shapes } from '@/space/data';
import { q } from '@/app/dom';
import { modal } from '@/app/overlays';
import { extensions } from '@/commands/extensions';
import { help, linkButton } from '@/components/Fields';
import formStyles from '@/components/Fields.module.css';
import { Icon, cmd, cx } from '@/components/controls';
import { FX, modes } from '@/model/constants';
import { patchUI, readUI, useEditor } from '@/state/editor';
import { useLayoutEffect, useState } from 'react';
import { mainMenu, newItems, spaceMenuRows } from './menus';
import { TextInput } from '@/components/FormControls';

export function hotList(overrides = readUI().shortcutMap) {
  return [
    ['Play / pause', 'Space', 'play'],
    ['Play backwards', 'Shift+Space', 'reverse'],
    ['Previous frame', 'ArrowLeft', 'step', '-1'],
    ['Next frame', 'ArrowRight', 'step', '1'],
    ['Previous keyframe', 'Shift+ArrowLeft', 'jump', 'key:-1'],
    ['Next keyframe', 'Shift+ArrowRight', 'jump', 'key:1'],
    ['Previous drawing', ',', 'jump', 'cel:-1'],
    ['Next drawing', '.', 'jump', 'cel:1'],
    ['Work area start', 'Home', 'first'],
    ['Work area end', 'End', 'last'],
    ['Set start', '[', 'work-edge', 'a'],
    ['Set end', ']', 'work-edge', 'b'],
    ['Go to frame', 'G', 'goto'],
    ['Mute preview', 'Shift+M', 'mute'],
    ['Add marker', '*', 'marker'],
    ...Object.entries(modes).map(([k, v], i) => [v[0], String(i + 1), 'mode', k]),
    ['Cut · Edit video and audio', '', 'reel-room', 'Cut'],
    ['Clip effects · Picture and audio', '', 'reel-room', 'Effects'],
    ['Audio mixer · Tracks and groups', '', 'reel-room', 'Mixer'],
    ['Sound library · Sounds and SFX', '', 'reel-room', 'Sounds'],
    ['Record voice · Microphone takes', '', 'reel-room', 'Record'],
    ['Sync · Detect beats and drive animation', '', 'reel-room', 'Sync'],
    ['Toggle timeline', '', 'toggle-timeline'],
    ['Maximize timeline', 'Tab', 'maximize', 'time'],
    ['Timeline preview window · Show or hide', '', 'timeline-preview'],
    ['Maximize preview', '`', 'maximize', 'monitor'],
    ['Timeline zoom in', '=', 'zoom', 'in'],
    ['Timeline zoom out', 'Alt+-', 'zoom', 'out'],
    ['Fit timeline', 'Shift+Z', 'zoom', 'fit'],
    ['Scene duration · Timeline length', '', 'scene-duration'],
    ['Selection', 'V', 'tool', 'select'],
    ['Hand', 'H', 'tool', 'hand'],
    ['Drawing tools', '', 'ink-shelf'],
    ...drawingKeys(),
    ...artKeys(),
    ['Pixel brush', 'Alt+B', 'ink-mode', 'pixel'],
    ['Eraser', 'E', 'tool', 'eraser'],
    ['Shape', 'Q', 'tool', 'shape'],
    ['Text', 'T', 'tool', 'text'],
    ['Razor', 'C', 'clip-tool', 'razor'],
    ['Range tool', 'R', 'clip-tool', 'range'],
    ['Insert drawing', 'F7', 'cel', 'new'],
    ['Copy drawing', 'F6', 'cel', 'copy'],
    ['Extend hold', 'F5', 'cel', 'more'],
    ['Shorten hold', 'Shift+F5', 'cel', 'less'],
    ['Add keyframe', 'K', 'add-key'],
    ['Toggle auto-key', 'A', 'toggle', 'auto'],
    ['Toggle snapping', 'S', 'toggle', 'snap'],
    ['Toggle onion skin', 'O', 'toggle', 'onion'],
    ['Reveal animated', 'U', 'reveal', 'animated'],
    ['Nudge earlier', 'Alt+ArrowLeft', 'nudge', '-1'],
    ['Nudge later', 'Alt+ArrowRight', 'nudge', '1'],
    ['Rename layer', 'Enter', 'rename'],
    ['New project', 'Ctrl+N', 'new'],
    ['Open project', 'Ctrl+O', 'open'],
    ['Save project', 'Ctrl+S', 'save'],
    ['Import media', 'Ctrl+I', 'import'],
    ['Export', 'Ctrl+M', 'export'],
    ['Undo', 'Ctrl+Z', 'undo'],
    ['Redo', 'Ctrl+Shift+Z', 'redo'],
    ['Cut', 'Ctrl+X', 'cut'],
    ['Copy', 'Ctrl+C', 'copy'],
    ['Paste', 'Ctrl+V', 'paste'],
    ['Duplicate', 'Ctrl+D', 'duplicate'],
    ['Delete', 'Delete', 'delete'],
    ['Select all', 'Ctrl+A', 'select-all', 'auto'],
    ['Find layer', 'Ctrl+F', 'layer-search'],
    ['Group', 'Ctrl+G', 'group'],
    ['Pre-compose', 'Ctrl+Shift+C', 'precompose'],
    ['New layer', 'Ctrl+Alt+N', 'add-menu'],
    ['Director · camera shots and cuts', 'Shift+D', 'space-director'],
    ['Save working view or active camera', 'Shift+V', 'space-save'],
    ['Focus and depth tools', 'Shift+P', 'space-lens'],
    ['Previous camera shot', 'Alt+[', 'space-step-shot', '-1'],
    ['Next camera shot', 'Alt+]', 'space-step-shot', '1'],
    ['Frame 3D selection', 'Shift+F', 'space-frame'],
    ['Key 3D transforms', 'Shift+K', 'space-key'],
    ['Clean camera preview', 'Shift+H', 'space-overlay', 'clean'],
    ['Search commands', 'Ctrl+K', 'palette'],
    ['Customize workspace', '', 'personalize'],
    ['Personal profiles', '', 'profiles'],
    ['Material Studio', '', 'map-studio'],
    ['Shortcuts', '?', 'shortcuts'],
  ].map((a) => [a[0], resolvedKey(overrides, a[0], a[1]), a[2], a[3] || '']);
}

export function keyName(e: KeyboardEvent) {
  let k = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  // Option can produce a special character (or a dead key) on Mac.
  if (e.altKey && /^Key[A-Z]$/.test(e.code) && !/^[A-Z]$/.test(k)) k = e.code.slice(-1);
  if (!e.altKey && !e.ctrlKey && !e.metaKey) {
    if (['?', '*', '+'].includes(k)) return k;
    if (k === '=' && e.shiftKey) return '+';
    if (k === '~' || (e.shiftKey && (e.code === 'Backquote' || k === '`'))) return 'Shift+~';
  }
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${k}`;
}
export let searchCommands: string[][] = [];
function CommandSearch({ palette, rows }: { palette: boolean; rows: string[][] }) {
  const [query, setQuery] = useState('');
  const [choice, choose] = useState(0);
  const words = query.toLowerCase().trim().split(/\s+/);
  const binding = useEditor((s) => s.ui.shortcutCapture);
  const filtered = rows
    .map(([label, key], id) => ({ label, key, id }))
    .filter(({ label, key }) => words.every((w) => (label + ' ' + key).toLowerCase().includes(w)));
  const current = palette ? filtered[choice]?.id : undefined;
  useLayoutEffect(() => {
    if (current != null) q('#command-' + current)?.scrollIntoView({ block: 'nearest' });
  }, [current, query]);
  return (
    <>
      <div className={cx('searchbox', formStyles.commandBar)}>
        <Icon name="Search" />
        <TextInput
          placeholder="Type a command…"
          id="hot-search"
          dataFocus
          autoComplete="off"
          value={query}
          ariaLabel="Find a command"
          aria-controls="hot-list"
          aria-activedescendant={current == null ? undefined : 'command-' + current}
          onKeyDown={(ev) => {
            if (!palette || ev.nativeEvent.isComposing) return;
            if (ev.key === 'Enter') {
              ev.preventDefault();
              ev.stopPropagation();
              if (current != null) q('#command-' + current)?.click();
            } else if (filtered.length && ['ArrowDown', 'ArrowUp'].includes(ev.key)) {
              ev.preventDefault();
              const n = filtered.length;
              choose((choice + (ev.key === 'ArrowDown' ? 1 : -1) + n) % n);
            }
          }}
          onChange={(v) => {
            setQuery(v);
            choose(0);
          }}
        />
      </div>
      {palette && (
        <div className={formStyles.commandHint}>
          <span>
            {filtered.length} {filtered.length === 1 ? 'result' : 'results'}
          </span>
          <span>↑ ↓ Select · Enter Run</span>
        </div>
      )}
      {!palette && help('Click a shortcut to change it. Use ⌘ in place of Ctrl on macOS.')}
      <div id="hot-list" className={cx('scroll', formStyles.hotList)}>
        {filtered.length
          ? filtered.map(({ label, key, id }) => (
              <button
                className={formStyles.keyRow}
                type="button"
                key={id}
                id={'command-' + id}
                aria-current={id === current || undefined}
                {...cmd(palette ? 'search-command' : 'rebind', id)}
              >
                <span>{label}</span>
                {(key || !palette) && (
                  <kbd className={binding === label ? formStyles.listening : undefined}>
                    {binding === label ? 'Press keys…' : key || '—'}
                  </kbd>
                )}
              </button>
            ))
          : help('No matching commands')}
      </div>
    </>
  );
}

export function hotDialog(palette = false) {
  let rows = hotList();
  if (palette) {
    for (let kind of ['File', 'Edit', 'View', 'Layer', 'Animation', 'Help'])
      for (const row of mainMenu(kind).filter((a): a is string[] => Array.isArray(a)))
        if (!rows.some((r) => r[2] === row[1] && r[3] === (row[4] || '')))
          rows.push([row[0], '', row[1], row[4] || '']);
    for (let key of extensions.keys()) rows.push([key, '', 'extension', key]);
    for (const row of newItems().filter((a): a is string[] => Array.isArray(a)))
      if (row[1] !== 'space-menu')
        rows.push([row[4] === 'nodes' ? row[0] : 'New ' + row[0], '', row[1], row[4] || '']);
    for (const row of spaceMenuRows()) if (Array.isArray(row)) rows.push([row[0], '', row[1], row[4] || '']);
    rows.push(
      ...['Pick focus', 'Track focus', 'Rack focus', 'Push / pull', 'Measure'].map((t) => [
        t + ' · Focus & depth',
        '',
        'space-lens',
        t,
      ]),
      ['Manage workspace layouts', '', 'manager', ''],
      ['Working view · Output gate', '', 'space-overlay', 'gate'],
      ['Open showcase project · Emberfall film', '', 'showcase', ''],
      ['Saved views · Director', '', 'space-director', 'Saved views'],
      ['Camera path · Sequence', '', 'space-director', 'Sequence'],
      ['Record camera motion · Bake to keys', '', 'space-director', 'Record'],
      ['Scene outliner', '', 'space-outliner', ''],
      ['3D view tools', '', 'space-views', ''],
      ['3D snapping…', '', 'space-snap-settings', ''],
      ['Parent to new controller', '', 'space-control', '']
    );
    for (const s of shapes) rows.push(['Add 3D ' + s.toLowerCase(), '', 'space-block', s]);
    for (const t of lights) rows.push(['Add ' + t.toLowerCase() + ' light', '', 'space-light', t]);
    const camera = cur()?.space;
    if (camera?.role === 'Camera') {
      rows.push(
        ['Animate camera move…', '', 'space-animate', ''],
        ['Orbit camera…', '', 'space-orbit', ''],
        ['Cut here · selected camera', '', 'camera-cut', '']
      );
      if (camera.projection !== 'Orthographic') rows.push(['Dolly zoom…', '', 'space-dolly', '']);
    }
    for (let [k, fx] of Object.entries(FX)) rows.push(['Apply ' + fx[0], '', 'fx-add', k]);
  }
  searchCommands = rows;
  modal(palette ? 'Search commands' : 'Keyboard shortcuts', <CommandSearch palette={palette} rows={rows} />, {
    width: 450,
    keepPlaying: true,
    nofooter: palette,
    footer: linkButton('keys-default', 'RotateCcw', 'Reset all'),
    nocancel: true,
    onclose: () => patchUI({ shortcutCapture: null }),
    icon: palette ? 'Search' : 'Keyboard',
    submit: () => {
      if (palette) {
        q('#hot-list button[aria-current]')?.click();
        return false;
      }
    },
  });
}

export function showGuide() {
  const mouse = nodeButtons();
  modal(
    'Quick guide',
    <div className={formStyles.guideCopy}>
      <h3>Find your tools</h3>
      <p>
        Click the orange K, then hover over an arrow to open its submenu. Click the final command to run it.
        Tap a branch on a touchscreen, or use the arrow keys and Enter. Escape closes the menu. The left rail
        follows the selected layer. The right rail opens one Inspector section at a time. Click the active
        icon to fold a dock. Open the profile circle for local workspace options.
      </p>
      <p>
        Use the three panel icons in the app header to hide or show the left, right and bottom docks. The
        bottom dock is the timeline. In Edit, it’s the lower panel of the current room; the separate
        clapperboard hides or restores the entire Edit area. Choose <b>Layout</b> beside the icons to switch
        arrangements or save your own. On a small screen, look for the split-window icon.
      </p>
      <h3>Make the workspace yours</h3>
      <p>
        Press <kbd>Ctrl/Cmd ,</kbd> and choose <b>Cursors</b> to test the Precision tools, switch to a drawing
        reticle or use system pointers. Hover over the samples to check your size, accent and contrast on
        light and dark backgrounds. This never changes your brush width or rendered image.
      </p>
      <p>
        Choose <b>Alpha0 → Customize workspace</b> or right-click the header. Drag a command to the header or
        floating toolbox. Click its name to rename it. You can also edit the menus, reorder views and rooms or
        give a particular task its own toolbar. <b>Done</b> keeps your changes.
      </p>
      <p>
        Press <kbd>Ctrl/Cmd + ,</kbd> for <b>Settings &amp; Preferences</b>. Search for a control, star it, or
        use <b>Changed</b> to find and reset an override. Try <b>Color studio</b> and toggle <b>Preview</b>
        to compare. Save a named setup under <b>Profiles</b>. Use <b>Apply</b> to save without closing, or
        <b> OK</b> to save and close.
      </p>
      <p>
        Drag a panel tab to either side to dock it, or into the center to float it. Drag a dialog’s title bar
        to move it, double-click the title to maximize or restore it and drag its bottom-right corner to
        resize. <b>Settings → Windows</b> controls how dialogs open and close.
      </p>
      <h3>Paint and light a surface</h3>
      <p>
        Open <b>Alpha0 → Material Studio</b>. Drag the title or resize any edge. Use Compact or minimize the
        panel to work on the canvas without closing it. Pin the artwork to keep editing it when you select
        another layer. Choose <b>Create fabric sample</b> to try it on a new layer. Select Patina in the
        material dropdown. Choose Clouds and click <b>+ Layer</b>. Try Overlay, add a radial mask, then use{' '}
        <b>Paint mask</b> with black to hide part of the clouds. Choose <b>UV</b> and drag on the tile. Click{' '}
        <b>Sphere</b> and drag to turn its preview light.
      </p>
      <p>
        2D edits are live. Browse the <b>Library</b> to star a preset or save a project copy. Open
        <b> Tools</b> beside Maps to check seams, isolate channels, generate normals or pack an ORM tile.
        <b> Map PNG</b> exports one mapped tile. <b>Bake ZIP</b> exports the object’s map set. Click
        <b> Done</b> and save the project to keep the editable stack.
      </p>
      <p>
        For a 3D object, try <b>Library → Brass</b> or drop named textures on <b>Load PBR set</b>. Drag the
        preview to rotate and Shift-drag to move the lights. Use the split beside <b>Before</b>
        to compare. The draft and its textures stay separate until you choose <b>Apply material</b> or
        <b> Open in Node Graph</b>.
      </p>
      <p>
        Open the <b>Emberfall showcase</b> from the Alpha0 menu. Its <b>01 · Dusk Standoff</b> act binds the
        Emberfall copper material to the sun, and the end-title bar wears Emberfall neon. Press Space to play the
        film, then open any act from the scene navigator to edit it.
      </p>
      <p>
        Select a shape or drawing and open <b>Materials</b>. Choose a swatch, select a map and use{' '}
        <b>Paint</b> to draw on the tile or on the artwork. In <b>Mapping</b>, drag a UV mesh point and key UV
        warp. Use <b>Light</b> to add a 2D light. Shared swatches update all bound objects. Choose{' '}
        <b>Make unique</b>
        before changing just one copy.
      </p>
      <h3>Preview the shot</h3>
      <p>
        Press <kbd>Space</kbd> to play or pause. Drag the ruler to scrub. Move the gray work-area handles
        above the markers to limit playback, or press <kbd>[</kbd> and <kbd>]</kbd>. Double-click the ruler to
        add a cue.
      </p>
      <p>
        Keep playing as you adjust a layer, video effect, mixer insert or node. Drag to hear or see the
        change. Release to keep it or press <kbd>Esc</kbd> to cancel. A typed number previews before
        <kbd> Enter</kbd>. An animated value uses the frame where you started the adjustment, not every frame
        the playhead crosses.
      </p>
      <p>
        Press <kbd>Tab</kbd> for the full timeline, then click <b>Preview</b> to see the scene as you edit.
        Drag the window by its title or resize it from the bottom right. Its playhead, timecode and sound are
        shared with the timeline. Close it with ×, or press Tab to restore the workspace.
      </p>
      <h3>Change scene length</h3>
      <p>
        Drag <b>End</b> on the ruler, or click <b>Duration</b> to enter frames or seconds. On a phone, tap the
        frame count at the bottom. Press <kbd>Shift Z</kbd> to see the whole timeline.
      </p>
      <p>
        Pull a layer’s right edge past End to add time. Hold <kbd>Shift</kbd> to stretch it instead. Moving
        clips, keys or drawings later, extending a hold or placing longer audio or video also adds time
        without extending other layers. Trimming a layer never shortens the scene. Shorten it yourself to hide
        later frames, then lengthen it to bring them back.
      </p>
      <h3>Move and animate</h3>
      <p>
        Select a layer. Drag the rider in the preview or drag a number in the Inspector. Toggle a property's
        diamond to set a key, move forward, then change its value. Choose Easing on the right rail. The two
        orange handles edit the outgoing easing. In Graph Editor, drag a key to change both its time and its
        value.
      </p>
      <p>
        Expand <b>Anchor &amp; skew</b> in Transform to move a pivot without moving the artwork at this frame.
        Try <b>Depth &amp; tilt</b> on a 2.5D card, <b>Rest geometry</b> in a bone rig, or{' '}
        <b>Constraint tuning</b>
        in Parent &amp; rig. In Timing, Start moves keys too. Duration trims unless you turn on stretching.
      </p>
      <p>
        In Expressions pick a channel, open <b>Inline editor</b> and try a starter. Check the value, then
        press
        <kbd>Ctrl/Cmd Enter</kbd> to apply. <b>Bake to keys</b> samples a range and disables the formula and
        link for the channel. Undo restores the original curve.
      </p>
      <h3>Draw in layers</h3>
      <p>
        Open <b>Draw</b> or the crossed pencil and ruler. Choose <b>Vector</b> or <b>Pixel</b>; each remembers
        your tools. Search for a name in either mode. Hold a rail icon with a corner triangle to see its
        group. Pick a tool or slide onto it and release. Tap the icon again to use the last choice. The
        settings beside the mode switch follow the active tool. Scroll or use the chevrons to see more. Drag a
        field name or type a value. Use the bookmark for presets and the sliders for the full panel.
      </p>
      <p>
        The blue box marks the selection, even while you draw. Press <kbd>V</kbd> and drag a corner to scale,
        a side to stretch, or the top circle to rotate. Hold Shift to change the proportions lock or rotate by
        15° steps. Turn on <b>Pivot</b> to adjust the center without moving the artwork.
      </p>
      <p>
        Use <b>Snap</b> to catch anchors, bounds and canvas guides. Hold Ctrl/Cmd to bypass snapping. For
        brushes with <b>Straight line</b>, hold Shift while drawing or tap the switch. Try a Soft or Firm
        response curve with pressure or speed.
      </p>
      <p>
        Press <kbd>P</kbd> for Pen. Click for corners and drag for direction handles. Click the first point to
        close a path. Press Enter to finish, <kbd>V</kbd> to select. Use <kbd>Shift C</kbd> to adjust points
        or handles, <kbd>+</kbd> to add, <kbd>−</kbd> to remove.
      </p>
      <p>
        Draw a rectangle (<kbd>M</kbd>) or ellipse (<kbd>L</kbd>); hold Shift for a square or circle. Drag
        outward from the center for stars, polygons and spirals. Use the sliders button above the canvas for
        new drawings, or the <b>Drawing</b> panel on the right to adjust a selected object. Editing its
        anchors turns a live shape into a path.
      </p>
      <p>
        Sketch with <kbd>N</kbd> or try Shaper (<kbd>Shift N</kbd>) for clean shapes. Paintbrush (<kbd>B</kbd>
        ) makes styled paths. Blob Brush (<kbd>Shift B</kbd>) merges overlapping matching fills in a group.
        Pixel brush (<kbd>Alt B</kbd>) accumulates paint, and <kbd>E</kbd> erases on the layer. To cut vector
        segments, choose Path Eraser. The pencil in the header adds a draw group.
      </p>
      <p>
        Open the <b>Emberfall showcase</b> from the Alpha0 menu and step into <b>01 · Dusk Standoff</b> to see the
        editable shrine artwork and bone-rigged fighters. Use <kbd>Shift M</kbd> to mute,{' '}
        <kbd>=</kbd> to zoom the timeline in and <kbd>Alt −</kbd> to zoom out.
      </p>
      <h3>Vector and pixel tools</h3>
      <p>
        Try <b>Symbols</b> for repeated shapes or <b>Graphs</b> for editable data. Drag a graph box and paste
        rows with labels and values. Use <kbd>T</kbd> for point or box text. Type on a Path follows a curve.
        Touch Type moves one letter; Shift scales, Alt rotates.
      </p>
      <p>
        <kbd>Alt A</kbd> adjusts anchors, <kbd>Alt E</kbd> starts Free Transform and <kbd>Shift E</kbd> erases
        vector areas. Choose Gradient (<kbd>Alt G</kbd>) and drag on a closed path. Mesh adds individual color
        points. Shape Builder combines overlapping shapes. Use Slices or Artboards to save named PNG regions;
        guides and Rotate View never alter a movie.
      </p>
      <p>
        In <b>Pixel</b>, make a selection, then paint. Your first pixel edit on vector, text or image artwork
        asks first.
        <b> Make a pixel copy</b> hides the editable original. Choose <b>New paint layer</b> to start
        transparent instead. Copy a shared drawing with <kbd>F6</kbd> before editing just one exposure.
      </p>
      <p>
        Shift adds and Alt subtracts from the pixel selection. Use <kbd>V</kbd> to move it and Escape to
        deselect. Alt-click a source for Clone or Healing. Save a Snapshot before using History Brush. Smart
        tools analyze nearby pixels offline; check edges before applying an edit. Crops trim only the active
        layer.
      </p>
      <h3>Pose a character</h3>
      <p>
        Choose Bone rig on the right. Start with a two-bone chain or draw from a joint tip to extend it. Key
        the pose, advance, then drag a bone to rotate, or use IK to reach with two joints. Bind attaches a
        cutout. Weights paints influence; Shift erases it. Use the layer’s bone icon to hide or reopen the
        controls.
      </p>
      <h3>Reuse the artwork</h3>
      <p>
        Choose Make asset on a draw group. Add switches, variants and sliders to control its parts. Enable
        animation to key a property. Add copy uses the defaults; Duplicate keeps existing values and keys.
        Edit source changes every linked copy. Open the <b>Emberfall showcase</b> and play <b>04 · Storm of Blows</b> to
        see the hero's afterimages replay the aerial combo a few frames late, then use the back arrow to return.
      </p>
      <h3>Stage a 3D shot</h3>
      <p>
        Click 3D above the canvas, then + 3D → New 3D scene. Try Orbit plaza for camera work or Signal arm to
        animate a rig. To stage existing artwork, use Multiplane setup. Uncheck layers to leave them flat and
        type a depth to pin a card while you test the camera move.
      </p>
      <p>
        In <b>Split</b> or <b>Quad</b>, drag the divider to resize the viewports. Drag the center handle in
        Quad to resize both ways. Double-click to equalize. Use <b>3D view tools → Stacked split</b>
        for a vertical layout.
      </p>
      <p>
        Search Scene objects on the left rail. Use <kbd>Shift F</kbd> to frame it, <kbd>Shift K</kbd> to key
        its transform. In Perspective, drag the background to orbit, Shift-drag to pan and scroll to zoom. Use
        two fingers to pan and zoom on touch. In Move, drag a dot on a selected motion path to edit that key.
      </p>
      <p>
        Choose Cut to working view to make a shot from your angle. Click the shot name to browse cameras.
        Select a camera to preview a move, orbit or dolly zoom. Try Lighting studio, then enable Cinematic for
        focus blur and grading. Press <kbd>Shift H</kbd> to check the framing without handles.
      </p>
      <p>
        Import a GLB or select a glTF, OBJ or FBX with its textures and companion files. Choose Orient or
        Materials on the model. In Skeleton, find a bone by name and save a pose. Blend poses with Apply &amp;
        key, crossfade two clips or select an end bone and add IK with a target and pole.
      </p>
      <h3>Direct a sequence</h3>
      <p>
        Open the <b>Emberfall showcase</b>, switch to <b>03 · Spirit Clash · 3D</b>, then press <kbd>Shift D</kbd> for
        Director. Choose Clash close and Trim in. Compare the two frames, set the cut, then drag the Compare
        divider to see the change. Apply edits commits the whole session; Escape discards it.
      </p>
      <p>
        <kbd>Shift V</kbd> bookmarks a working angle. The camera pane has its own bookmark. In Director,
        reorder Saved views, preview a Sequence and add it to Shots. Aim at a prop to follow it. Record
        samples the active cameras, including graph animation, onto new keyframe tracks.
      </p>
      <p>
        <kbd>Shift P</kbd> opens Focus &amp; depth. Tap a surface to focus, track it, or choose Rack focus to
        animate the change. Cinematic shows the blur. Push / pull moves a prop in depth; Hold size preserves
        its apparent size. Use Measure or the depth scope to check the result. Escape exits the tool.
      </p>
      <h3>Control a layer with nodes</h3>
      <p>
        Choose Layer → Add Node Graph Layer on the timeline. Drag a layer label onto that group. Press{' '}
        <kbd>6</kbd> to open the Node Graph Editor and change Math’s B value. The preview follows the same
        timeline. Disconnect Set Property’s Value input to return to the original animation.
      </p>
      <p>
        <kbd>Shift A</kbd> adds nodes. Drag between sockets to wire them. On empty space,{' '}
        {mouse.select.toLowerCase()}-drag to select and {mouse.pan.toLowerCase()}-drag to pan. Swap buttons in{' '}
        <b>Preferences → Nodes</b>. Wheel to zoom, <kbd>F</kbd> to fit, <kbd>Tab</kbd> to maximize. Choose
        Bake to make editable keys or open the graph’s options for the node guide.
      </p>
      <p>
        For a ready-to-run 3D graph choose + 3D → Build 3D node graph → Ripple tiles. Double-click a tile in
        the viewport to see the generator in Node Properties. Go to render takes you to the shot. Open Camera
        shots → Match framing &amp; cut here to take over with a timeline camera. For a two-camera graph with
        animated focus, try Focus relay. Its Lens Meter reports where the subject lands in the frame.
      </p>
      <h3>Arrange the Edit desk</h3>
      <p>
        Drag a tab to a side or the bottom to dock it. Drop in the center to float. Double-click a tab to
        maximize; <kbd>Esc</kbd> restores it. Use <b>Layout</b> to save or reset the panels. On a small
        screen, tap the icons beside the panel name to switch panels. <b>Animate</b> returns to view 1.
      </p>
      <p>
        <b>Final</b> shows the complete scene. Choose <b>Stage</b> to inspect one effect or image socket. Drag
        the <b>Wipe</b> or choose <b>A / B</b> to compare with the input. Wheel to zoom; drag to pan. The
        comparison, channel view and guides stay out of exports.
      </p>
      <h3>Cut video and mix audio</h3>
      <p>
        In Edit, room tabs sit above the tracks and zoom is at the bottom right. In <b>Mixer</b>, select a
        strip and click an empty insert slot. Click its name to edit, or its light to bypass. Drag the grip to
        change the order. Move EQ points or drag knobs vertically. Shift makes smaller changes, and a
        double-click resets a knob. Use the slot menu to duplicate, replace or remove the effect.
      </p>
      <p>
        Press <kbd>7</kbd> for Edit. Choose <b>Cut → + Video</b> for a video layer. Linked rows move and trim
        picture and sound together. Combined puts both on one layer. Use Reference for tracing without
        rendering the footage. Keep originals over 12 MiB for relinking.
      </p>
      <p>
        Drag an edge to trim. Press <kbd>C</kbd> for Blade, <kbd>R</kbd> for Range and <kbd>V</kbd> to move
        clips again. Overlap two shots on one track to crossfade them. Use Volume to draw level keys on a
        waveform. Right-click a clip for trim commands. Ctrl/Cmd-wheel zooms the tracks. The curve icon on a
        track opens automation. Click to add a point, drag it to adjust, right-click it to remove it.
      </p>
      <p>
        In <b>Effects</b> drag an effect into the stack. Click a parameter to see its keys. Switch to
        <b> Nodes</b> to wire the graph. A new branch needs an output connection to affect the final mix or
        image. In <b>Mixer</b> click a strip, then a destination below to route it. Try a whoosh in{' '}
        <b>Sounds</b>, or use <b>Record</b> for a voice take. Microphone access may need a separate browser
        tab.
      </p>
      <p>
        In <b>Sync</b> try Detect beats on Night drive. Choose Rider and Opacity, then Live response. Press{' '}
        <kbd>Space</kbd> to play, <kbd>T</kbd> to tap cues. Bake keys to edit the result in Graph Editor.
      </p>
      <h3>Edit time</h3>
      <p>
        Drag keys, bars and exposures. Adjust bar edges to trim. Alt-drag a bar to slip; Shift-drag its right
        edge to stretch. Select multiple layers or keys with Shift, or drag a box in an empty lane. Press{' '}
        <kbd>R</kbd> for a range, <kbd>C</kbd> for the razor, <kbd>V</kbd> to return.
      </p>
      <h3>Draw on cels</h3>
      <p>
        Use <kbd>F7</kbd> for a fresh drawing, <kbd>F6</kbd> to copy and <kbd>O</kbd> for onion skin. Numbers
        refer to shared drawings. Right-click an exposure to make it unique, change its length, or reuse a
        drawing. Double-click a cell in X-Sheet to substitute it.
      </p>
      <h3>Build a scene</h3>
      <p>
        Import images, video and audio with the + in Assets. Drag a thumbnail into a lane or double-click to
        insert. Choose Effects → Quick looks → Two-tone to add a pair of filters. Expand Mix &amp; options to
        blend an effect. Try a soft band under Mask presets. Use Compositing to refine a track matte or sample
        motion at a custom shutter angle. Right-click any layer for more operations.
      </p>
      <h3>Navigate</h3>
      <p>
        Wheel on the ruler to zoom. Drag the bottom navigator or Shift-wheel to pan. Resize any panel at a
        divider. Press <kbd>Ctrl K</kbd> for command search. On small screens, tap the K mark for menus.
      </p>
      <h3>Keep your work</h3>
      <p>
        Press <kbd>Ctrl M</kbd> to preview an export. Scrub for a PNG or choose the work area, a whole scene,
        a shot or a custom range. Previewing does not move the timeline playhead.
      </p>
      <p>
        Save an editable .a0 project file with <kbd>Ctrl S</kbd>. The recovery slot is local and is not a
        backup. Use a normal browser tab if an embedded viewer blocks storage, media or downloads.
      </p>
    </div>,
    { nocancel: true, ok: 'Got it', width: 510, icon: 'BookOpen' }
  );
}
