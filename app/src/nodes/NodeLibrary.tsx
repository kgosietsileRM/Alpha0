import { MenuItem } from '@/components/MenuItem';
import { nodeButtons } from '@/studio/settings';
import { belongs } from './network';
import { face } from './modules';
import type { GraphMode, NodeType, NodeSpec } from './types';
import { drawingSpec } from './draw/catalog';
import { closePop, modal, pop } from '@/app/overlays';
import type { Anchor } from '@/commands/registry';
import { Icon, cx, styleVars } from '@/components/controls';
import formStyles from '@/components/Fields.module.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { catalog, categories, nodeKinds, subcategoryFor, type NodeKind } from './catalog';
import s from './NodeLibrary.module.css';
import { recipes, type Recipe } from './recipes';
import type { CreativePackage } from '@/alpha/creativePlugins';

export type MenuAction = {
  name: string;
  icon: string;
  run: () => void;
  shortcut?: string;
  unavailable?: boolean;
  branch?: boolean;
};
export function actionMenu(anchor: Anchor, items: (MenuAction | string | false)[], width = 222) {
  pop(
    anchor,
    <div className={s.actions}>
      {items.map((item, i) =>
        !item ? null : typeof item === 'string' ? (
          <label key={i}>{item}</label>
        ) : (
          <MenuItem
            build={item.branch ? item.run : undefined}
            key={i}
            role="menuitem"
            disabled={item.unavailable}
            onClick={() => {
              closePop();
              item.run();
            }}
          >
            <Icon name={item.icon} size={15} />
            <span>{item.name}</span>
            {item.shortcut && <kbd>{item.shortcut}</kbd>}
          </MenuItem>
        )
      )}
    </div>,
    width
  );
}

export function presetMenu(
  at: Anchor,
  onRecipe: (kind: Recipe) => void,
  installed: CreativePackage[] = [],
  onPlugin?: (plugin: CreativePackage) => void
) {
  const sections: [string, Recipe[]][] = [
    ['Animation & image', ['starter', 'floating', 'comet', 'tracingArm', 'styled', 'geometry', 'filter']],
    ['Creative starters', ['soundDesign', 'photoDevelop', 'vectorMotion']],
    ['Fields & materials', ['petals', 'opal']],
    [
      '3D Scene & rigs',
      ['orrery', 'blocks3', 'cables3', 'rig3', 'woods3', 'globe3', 'pulse3', 'rail3', 'rise3', 'relay3'],
    ],
    [
      'Simulate',
      ['sparks', 'bounce', 'fabric', 'contour', 'fireflies', 'vortex', 'sea', 'lens', 'clouds', 'plume', 'smoke'],
    ],
    ['Audio', ['reactive', 'mix', 'fade']],
  ];
  pop(
    at,
    <div className={s.actions}>
      {installed.length > 0 && onPlugin && (
        <MenuItem
          build={(row) =>
            actionMenu(
              row,
              installed.map((plugin) => ({
                name:
                  installed.filter((p) => p.id === plugin.id).length > 1
                    ? `${plugin.name} · ${plugin.version}`
                    : plugin.name,
                icon:
                  plugin.kind === 'sound' ? 'AudioWaveform' : plugin.kind === 'photo' ? 'Image' : 'Shapes',
                run: () => onPlugin(plugin),
              })),
              220
            )
          }
        >
          <Icon name="Blocks" size={15} />
          <span>Installed plugins</span>
          <kbd>›</kbd>
        </MenuItem>
      )}
      {sections.map(([label, keys]) => (
        <MenuItem
          key={label}
          build={(row) =>
            actionMenu(
              row,
              keys.map((k) => {
                const [name, icon] = recipes[k];
                return { name, icon, run: () => onRecipe(k) };
              }),
              208
            )
          }
        >
          <Icon name="Folder" size={15} />
          <span>{label}</span>
          <kbd>›</kbd>
        </MenuItem>
      ))}
    </div>,
    208
  );
}

export type Choice = NodeKind | NodeType;
export const describeChoice = (k: Choice): NodeSpec =>
  typeof k === 'string'
    ? catalog[k]
    : {
        ...catalog.component,
        ...face(k),
        category: k.category,
        description:
          k.description ||
          'Custom node · ' +
            (k.body.nodes.length - 2) +
            ' internal nodes · Edit one to update all linked instances.',
      };
const tool = (k: Choice) => (typeof k === 'string' ? drawingSpec(k) : undefined);
const tag = (s: string) =>
  Object.hasOwn(categories, s) ? categories[s as keyof typeof categories] : categories.Custom;
interface Props {
  onAdd: (kind: Choice) => void;
  filter?: (kind: Choice) => boolean;
  lens?: GraphMode;
  definitions?: NodeType[];
  openLibrary?: () => void;
  /** Toggle a custom definition's visibility in this library. */
  onToggleHidden?: (type: NodeType) => void;
  /** Include hidden custom definitions (shown dimmed, restorable). */
  showHidden?: boolean;
}
function NodeLibrary({ onAdd, filter, lens = 'Complete', definitions = [], openLibrary, onToggleHidden, showHidden = false }: Props) {
  const [all, setAll] = useState(lens === 'Complete');
  const [query, setQuery] = useState(''),
    [group, setGroup] = useState(
      lens === 'Material'
        ? 'Material'
        : lens === 'Compositing'
          ? 'Video & Image'
          : lens === 'Geometry'
            ? 'Create'
            : lens === 'Audio'
              ? 'Audio'
              : 'Input'
    ),
    [sub, setSub] = useState(''),
    [mode, setMode] = useState('All'),
    [family, setFamily] = useState(''),
    [active, setActive] = useState(0);
  const search = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  const [showHiddenNow, setShowHiddenNow] = useState(showHidden);
  const hiddenCount = definitions.filter((d) => d.hidden).length;
  const palette: Choice[] = [
    ...nodeKinds,
    ...definitions.filter((d) => showHiddenNow || !d.hidden),
  ];
  const options = palette.filter(
    (k) =>
      (!filter || filter(k)) && (all || query.trim() || typeof k !== 'string' || belongs(catalog[k], lens, k))
  );
  const counts = new Map<string, number>();
  for (const n of options) {
    const name = describeChoice(n).category;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names = [...new Set([...Object.keys(categories), ...counts.keys()])].filter((s) => counts.has(s));
  const category = names.includes(group) ? group : names[0];
  const choiceSub = (k: Choice) => (typeof k === 'string' ? subcategoryFor(k) : 'Custom');
  const subCounts = new Map<string, number>();
  for (const n of options) {
    if (describeChoice(n).category !== category) continue;
    const sname = choiceSub(n);
    subCounts.set(sname, (subCounts.get(sname) ?? 0) + 1);
  }
  const subs = [...subCounts.keys()];
  const subcategory = subs.includes(sub) ? sub : subs[0];
  const normalize = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[-–—/]+/g, ' ')
      .replace(/\s+/g, ' ');
  const term = normalize(query);
  const browse = subcategory === 'Drawing Tools' && !term;
  const tools = options.flatMap((k) => tool(k) ?? []);
  const included = (n: Choice) => {
    const d = tool(n);
    return d && (mode === 'All' || (mode === 'Vector' ? d.vector : d.pixel));
  };
  const familyName = (kind: Choice) => {
    const d = tool(kind);
    return browse && mode === 'Pixel' ? d?.pixelFamily : d?.family;
  };
  const families = [...new Set(options.filter(included).map(familyName))].sort();
  const results = options.filter((n) => {
    const { category: c, title, description, controls, inputs, outputs } = describeChoice(n);
    if (!term)
      return (
        c === category &&
        choiceSub(n) === subcategory &&
        (!browse || typeof n !== 'string' || (included(n) && (!family || familyName(n) === family)))
      );
    const text = normalize(
      [
        title,
        c,
        tool(n)?.keywords ?? '',
        description,
        ...controls.flatMap((c) => [c.title, ...(c.options ?? [])]),
        ...[...inputs, ...outputs].map((p) => p.title),
      ].join(' ')
    );
    return term.split(/\s+/).every((word) => text.includes(word));
  });
  if (term) {
    const rank = (kind: Choice) => {
      const title = normalize(describeChoice(kind).title);
      const drawing = tool(kind);
      if (drawing && subcategory === 'Drawing Tools' && term === title) return -1;
      if (drawing && (title + ' tool' === term || 'draw ' + title === term || 'drawing ' + title === term))
        return -1;
      if (
        drawing &&
        ((drawing.pixel && 'pixel ' + title === term) || (drawing.vector && 'vector ' + title === term))
      )
        return -1;
      if (drawing && (term === 'drawing' || term === normalize(drawing.alias))) return 0;
      return title === term ? 0 : title.startsWith(term) ? 1 : title.includes(term) ? 2 : 3;
    };
    results.sort((a, b) => rank(a) - rank(b));
  }
  const kind = results[active] ?? results[0];
  const choose = (k: Choice) => {
    closePop();
    onAdd(k);
  };
  function pickCategory(name: string) {
    setGroup(name);
    setSub('');
    setActive(0);
    setQuery('');
    if (list.current) list.current.scrollTop = 0;
  }
  function pickSub(name: string) {
    setSub(name);
    setActive(0);
    setQuery('');
    if (list.current) list.current.scrollTop = 0;
  }
  // Cascading-menu hover: moving over a category or subcategory column
  // immediately re-scopes the node list (browse mode only; search results
  // span all categories until a column is clicked).
  function hoverCategory(name: string) {
    if (term || name === category) return;
    setGroup(name);
    setSub('');
    setActive(0);
    if (list.current) list.current.scrollTop = 0;
  }
  function hoverSub(name: string) {
    if (term || name === subcategory) return;
    setSub(name);
    setActive(0);
    if (list.current) list.current.scrollTop = 0;
  }
  useLayoutEffect(() => {
    // Hovering a type switch opens its choices, not a text editing session.
    if (!search.current?.closest('[data-menu-level]:not([data-menu-level="0"])'))
      search.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      className={s.library}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          closePop();
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        if (e.target instanceof HTMLSelectElement) return;
        if (!['Enter', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Enter') {
          if (kind) choose(kind);
          return;
        }
        if (!results.length) return;
        const i = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
        setActive(i);
        list.current?.children[i]?.scrollIntoView({ block: 'nearest' });
      }}
    >
      <div className={s.body}>
        <div className={s.groups} role="menu" aria-label="Node categories">
        <div className={cx('searchbox', s.search)}>
          <Icon name="Search" />
          <input
            ref={search}
            type="search"
            value={query}
            placeholder="Search nodes…"
            aria-label="Search nodes"
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              if (list.current) list.current.scrollTop = 0;
            }}
          />
          {lens !== 'Complete' ? (
            <button
              className={s.scope}
              type="button"
              aria-label="Browse all node modes"
              aria-pressed={all}
              onClick={() => {
                setAll(!all);
                setQuery('');
                setActive(0);
              }}
            >
              {all || term ? 'All modes' : lens}
            </button>
          ) : (
            !term && <kbd>Shift A</kbd>
          )}
          {hiddenCount > 0 && onToggleHidden && (
            <button
              className={s.browse}
              type="button"
              aria-label={showHiddenNow ? 'Hide hidden custom nodes' : `Show ${hiddenCount} hidden custom nodes`}
              title={showHiddenNow ? 'Hide hidden custom nodes' : `Show hidden (${hiddenCount})`}
              aria-pressed={showHiddenNow}
              onClick={() => setShowHiddenNow(!showHiddenNow)}
            >
              <Icon name={showHiddenNow ? 'Eye' : 'EyeOff'} size={16} />
            </button>
          )}
          {openLibrary && (
            <button
              className={s.browse}
              type="button"
              aria-label="Custom node library"
              title="Custom node library"
              onClick={() => {
                closePop();
                openLibrary();
              }}
            >
              <Icon name="Component" size={16} />
            </button>
          )}
        </div>
          <div className={s.groupList}>
          {names.map((name) => {
            const [icon, bg] = tag(name);
            return (
              <button
                key={name}
                type="button"
                role="menuitem"
                aria-label={name}
                aria-pressed={!term && name === category}
                className={cx(!term && name === category && s.current)}
                onClick={() => pickCategory(name)}
                onPointerMove={(e) => {
                  if (e.pointerType === 'mouse' && !e.buttons) hoverCategory(name);
                }}
              >
                <span style={{ background: bg }}>
                  <Icon name={icon} size={13} />
                </span>
                {name}
                <small aria-hidden="true">{counts.get(name)}</small>
                <i className={s.chev} aria-hidden="true">
                  <Icon name="ChevronRight" size={12} />
                </i>
              </button>
            );
          })}
          </div>
        </div>
        {subs.length > 1 && (
        <div className={s.subs} role="menu" aria-label="Node subcategories">
          {subs.map((name) => (
            <button
              key={name}
              type="button"
              role="menuitem"
              aria-label={name}
              aria-pressed={!term && name === subcategory}
              className={cx(!term && name === subcategory && s.current)}
              onClick={() => pickSub(name)}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' && !e.buttons) hoverSub(name);
              }}
            >
              {name}
              <small aria-hidden="true">{subCounts.get(name)}</small>
              <i className={s.chev} aria-hidden="true">
                <Icon name="ChevronRight" size={12} />
              </i>
            </button>
          ))}
        </div>
        )}
        <div className={s.stack}>
          {browse && (
            <div className={s.filters}>
              <div>
                {['All', 'Vector', 'Pixel'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={m === mode}
                    onClick={() => {
                      setMode(m);
                      setFamily('');
                      setActive(0);
                      if (list.current) list.current.scrollTop = 0;
                    }}
                  >
                    {m}
                    <small>
                      {m === 'All'
                        ? tools.length
                        : tools.filter((d) => (m === 'Vector' ? d.vector : d.pixel)).length}
                    </small>
                  </button>
                ))}
              </div>
              <select
                aria-label="Drawing family"
                value={family}
                onChange={(e) => {
                  setFamily(e.target.value);
                  setActive(0);
                  if (list.current) list.current.scrollTop = 0;
                  e.currentTarget.blur();
                }}
              >
                <option value="">All tool families</option>
                {families.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </div>
          )}
          <div ref={list} className={s.choices}>
            {results.map((k, i) => {
              const spec = describeChoice(k),
                drawing = tool(k);
              return (
                <button
                  role="menuitem"
                  type="button"
                  key={typeof k === 'string' ? k : k.id}
                  data-kind={typeof k === 'string' ? k : 'component'}
                  data-custom={typeof k === 'string' ? undefined : k.id}
                  data-family={familyName(k)}
                  aria-label={drawing ? spec.title + ' Tool' : spec.title}
                  className={cx(kind === k && s.current)}
                  style={styleVars({ '--category': tag(spec.category)[1] })}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(k)}
                >
                  <Icon name={spec.icon} size={15} />
                  <span>{spec.title}</span>
                  {typeof k !== 'string' && (
                    <i className={s.custom} title="Custom node" data-custom-icon="">
                      <Icon name="Component" size={14} />
                    </i>
                  )}
                  {!!term && drawing && <small aria-hidden="true">Draw</small>}
                  {typeof k !== 'string' && onToggleHidden && (
                    <span
                      role="button"
                      tabIndex={-1}
                      aria-label={k.hidden ? `Show ${k.name} in library` : `Hide ${k.name} from library`}
                      title={k.hidden ? 'Show in library' : 'Hide from library'}
                      className={s.eye}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onToggleHidden(k);
                      }}
                      onMouseDown={(e) => e.stopPropagation()}
                    >
                      <Icon name={k.hidden ? 'EyeOff' : 'Eye'} size={13} />
                    </span>
                  )}
                </button>
              );
            })}
            {!results.length && <p>No matching nodes</p>}
          </div>
        </div>
      </div>
      <div className={s.description}>
        <Icon name="Info" size={14} />
        <span>
          {kind && tool(kind) && <b>{familyName(kind)} · </b>}
          {kind ? describeChoice(kind).description : 'Try a name like Math or Scene Time.'}
        </span>
      </div>
    </div>
  );
}
export function nodeLibrary(
  at: Anchor,
  onAdd: Props['onAdd'],
  filter?: Props['filter'],
  more: Omit<Props, 'onAdd' | 'filter'> = {}
) {
  pop(at, <NodeLibrary {...more} key={Date.now()} onAdd={onAdd} filter={filter} />, 640, 'add-nodes', s.menu);
}
export function nodeGuide() {
  const mouse = nodeButtons();
  modal(
    'Node Graph',
    <div className={formStyles.guideCopy}>
      <h3>One timeline, one clock</h3>
      <p>
        Add a Node Graph Layer from the timeline’s Layer menu. Drag layers or whole groups onto that row. Use
        the member panel to add or remove layers without deleting them.
      </p>
      <h3>Wire a property</h3>
      <p>
        Layer Ref reads the original animated value. In the starter graph, choose a layer, then a property.
        Drag B on Math to offset it. Set Property sends the result to the timeline. Disconnect its Value
        socket to restore the source.
      </p>
      <h3>Build and navigate</h3>
      <p>
        <kbd>Shift A</kbd> or right-click the grid to add. Drag a header to move a node. Drag from socket to
        socket, or click each in turn. Click a linked input to disconnect. {mouse.pan}-drag or middle-drag on
        the grid to pan. Wheel to zoom, <kbd>M</kbd> to mute selected nodes, <kbd>F</kbd> to fit and{' '}
        <kbd>Tab</kbd> to maximize. Double-click a regular card title to zoom to it. On phones, tap a compact
        card to open its controls and use Fit all nodes to return.
      </p>
      <h3>Organize the network</h3>
      <p>
        Hold the <b>{mouse.select.toLowerCase()} mouse button</b> and drag on the grid or in an empty part of
        a frame. Drag left to select every card the box touches, right to select only fully enclosed cards.
        Shift adds. Ctrl J creates a visual frame.
      </p>
      <p>
        To swap the mouse buttons, open <b>Node preferences → Box selection button</b> in the graph’s … menu.
        On a touch screen, swipe to pan or choose <b>Network tools → Box select</b> to select nodes.
      </p>
      <h3>Group Input and Group Output</h3>
      <p>
        Ctrl G turns the selection into a linked node and opens it. Crossing cables become slots. Drag an
        input to Group Input’s open socket, or an output to Group Output’s. Use + to choose a slot type. Click
        empty space for Group Properties: name, Add Node category, description and slots.
      </p>
      <p>
        Back or Esc returns to the parent. Find the group in Add Node → Custom until you change its category.
        Double-click the title to edit all linked instances. Choose Make unique to edit one copy and its
        nested groups independently.
      </p>
      <p>
        Complete, Geometry, Material and Audio look at one network. Search reaches across modes. Use the
        marker menu to add X/Y bookmarks and the annotation menu for text and freehand notes.
      </p>
      <h3>Node Wrangler</h3>
      <p>
        Alt right-drag between cards to link, hold Shift as well to choose sockets. Ctrl Shift right-drag
        between cards to mix. Ctrl right-drag through cables cuts them, Shift right-drag from a cable inserts
        reroutes. Ctrl Shift click previews a node and cycles outputs. Shift W opens the tool list.
      </p>
      <h3>Field sockets</h3>
      <p>
        Blue diamonds evaluate per point, vertex, object or pixel. Feed a number in as a constant. Use Sample
        Index, Attribute Statistic or Evaluate at Position to get a number back. Try Presets → Pulse petals
        for an animated example.
      </p>
      <h3>Material Studio</h3>
      <p>
        Try Presets → Opal study. Select Principled Surface and open Material Studio in Node Properties. The
        Finish, Maps and Coat tabs share all sockets. Texture setup in Wrangler adds a procedural pattern to a
        selected material. For your own layer or 3D object use Materials → Open in Node Graph.
      </p>
      <h3>Custom node library</h3>
      <p>
        Use Custom nodes → Library &amp; import to save a reusable copy or move it between projects as a
        .knodes.json file. Project instances stay linked. Your library stores a snapshot, so use Update
        library copy after changing a definition.
      </p>
      <h3>Node Properties</h3>
      <p>
        Click a card or choose a node from the right panel. Press <kbd>N</kbd> or use the right panel button
        to show or hide it. Edit settings here even on a collapsed card. Use Connect or the small colored dots
        to choose a source, and the unlink icon to disconnect it.
      </p>
      <h3>Draw with nodes</h3>
      <p>
        Choose Add Node → Drawing, filter by family or search a tool by name. Try Star Tool → Paintbrush →
        Image Output. Wire Geometry for paths or Image for pixels. A Mask uses image alpha.
      </p>
      <p>
        Click the preview on a card to edit in Node Properties. Drag available handles, or wire the same
        controls to animate them. The preview is private to the editor. Connect an output to include artwork
        in the scene and exports. In a fresh graph try Presets → Comet trail for a wired example.
      </p>
      <h3>3D scenes and rigs</h3>
      <p>
        Choose + 3D → Build 3D node graph. Start from your selection or try Aurora globe, Ripple tiles,
        Lantern rail or Building reveal. All four also work from Presets. Double-click a generated object to
        inspect its node. Use Go to render to trace the branch, or Add Render 3D to display it.
      </p>
      <p>
        Join 3D puts objects in one depth-tested scene. Try Sphere Array → Color Instances → Radial Effector.
        Connect an Orbit Camera, Camera Rail or Blend Cameras to Render 3D. Use Studio Lighting for a light
        rig and Film Grade for a cinematic look. Set Image only to route the picture to a filter or file.
      </p>
      <p>
        Stage on Render 3D can follow timeline cameras, lights or both without removing the wired inputs.
        Camera from F sets the first frame of that handoff. Choose Independent to return to the wired scene.
        To match the current view, open Camera shots from the monitor and cut to a new editable camera.
      </p>
      <p>
        Use Get and Set 3D Property for timeline members, or Set Bone Property for an imported joint. These
        numeric drivers can be baked. Try a 3D Layer with Animation Clips, Blend FK Pose or Material Slot. On
        a single model, the fields list available names. For a new rig use Bone Chain → Two Bone IK with a 3D
        Controller for the target and another for the pole.
      </p>
      <h3>Style geometry</h3>
      <p>
        Try Presets → Styled geometry. Connect a shape to Geometry Properties, then to Geometry Output. Leave
        Style on As is to keep the incoming colors, stroke and opacity. To override them, choose Fill &amp;
        stroke. In Quick, pick each color or type its hex code. Set each opacity separately and use Stroke px
        for the line width (2 by default). Details has dashes, caps, joins and fill rules.
      </p>
      <p>
        On Geometry Properties, Transform changes position, size, scale, rotation and pivot. Path rounds,
        reverses, trims or resamples the actual vertices. Use As is here to edit paths without repainting
        them. A dot marks a tab with live inputs. Dashed wires are inactive until you switch styles again.
      </p>
      <h3>Cloth and pins</h3>
      <p>
        Try Presets → Contour cloth. Select Cloth, then Pick pins in viewport. Click or tap inside the blue
        rest contour to add pins. Drag a pin to move it. Right-click or select it and use the trash button to
        remove it. Fit cloth magnifies the cut. Done or Escape finishes. The first pick replaces automatic
        anchors.
      </p>
      <p>
        Use closed Geometry to set the cut, or a member for its outline and artwork. Edit the upstream shape
        to resize the cloth. Connect Layer artwork or Texture image, then route Image to Image Output to see
        it bend. The Mesh and Outline outputs stay editable paths.
      </p>
      <h3>Simulate and render</h3>
      <p>
        Try Presets → Ink vortex or Drifting clouds (on phones, … → Graph presets). Both play without member
        layers. Chain orange Forces sockets from Wind or Collider into a body, particles or cloth, then
        connect Geometry Output. Use local X/Y as offsets on Set Property in Add mode.
      </p>
      <p>
        Feed geometry or a source layer into Particle Emitter, Fluid Inflow or Cloud Volume. Emit from the
        interior or outline. Feed a second path or Layer Ref into Collider. Obstacle blocks the inside,
        Boundary keeps motion inside. A Physics Collider force uses its own shape and contact settings. Try
        Firefly enclosure and Shaped smoke.
      </p>
      <p>
        Connect blue Fluid sockets from Fluid Inflow to Fluid Output, or feed Fluid to Volume into Volume
        Output. Pink Volume sockets carry 3D density. Choose Image only when sending the result on to Image
        Output. For sound levels, use Volume Fader or Volume Envelope under Audio.
      </p>
      <h3>Outputs and baking</h3>
      <p>
        Connect geometry, image or audio outputs to render at the graph layer. Replace sources avoids doubling
        a connected layer. Use Bake to write driven numeric channels as editable keys. Restore baked channels
        from the graph menu. File Output never runs automatically.
      </p>
    </div>,
    { width: 480, icon: 'Workflow', nocancel: true, ok: 'Got it' }
  );
}
