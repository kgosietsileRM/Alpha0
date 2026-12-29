import { MenuItem } from '@/components/MenuItem';
import { nodeButtons } from '@/studio/settings';
import { belongs } from './network';
import { face } from './modules';
import type { GraphMode, NodeType, NodeSpec } from './types';
import { drawingSpec } from './draw/catalog';
import { closePop, modal, openBranch, pop } from '@/app/overlays';
import type { Anchor } from '@/commands/registry';
import { Icon, cx, styleVars, tip } from '@/components/controls';
import formStyles from '@/components/Fields.module.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { catalog, categories, nodeKinds, subcategoryFor, type NodeKind } from './catalog';
import s from './NodeLibrary.module.css';
import { recipes, type Recipe } from './recipes';
import type { CreativePackage } from '@/alpha/creativePlugins';
import { Select, TextInput } from '@/components/FormControls';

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
/** Nodes of one category/subcategory (or global search results) as a menu
 * level inside the popover/flyout. Drawing Tools keep their
 * Vector/Pixel/family filters with local state, because branch contents
 * are built once when the parent row is hovered. */
function NodeList({
  entries,
  browse = false,
  searchMode = false,
  onChoose,
  onToggleHidden,
}: {
  entries: Choice[];
  browse?: boolean;
  searchMode?: boolean;
  onChoose: (kind: Choice) => void;
  onToggleHidden?: (type: NodeType) => void;
}) {
  const [mode, setMode] = useState('All');
  const [family, setFamily] = useState('');
  const famOf = (kind: Choice) => {
    const d = tool(kind);
    return browse && mode === 'Pixel' ? d?.pixelFamily : d?.family;
  };
  const included = (n: Choice) => {
    const d = tool(n);
    return d && (mode === 'All' || (mode === 'Vector' ? d.vector : d.pixel));
  };
  const tools = entries.flatMap((k) => tool(k) ?? []);
  const families = [...new Set(entries.filter(included).map(famOf))].sort();
  const shown = entries.filter(
    (n) => !browse || typeof n !== 'string' || (included(n) && (!family || famOf(n) === family))
  );
  return (
    <>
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
          <Select
            className={s.fieldSelect}
            ariaLabel="Drawing family"
            value={family}
            onChange={setFamily}
            options={[
              { value: '', label: 'All tool families' },
              ...families.flatMap((f) => (f ? [{ value: f, label: f }] : [])),
            ]}
          />
        </div>
      )}
      <div className={s.nodeList}>
        {shown.map((k) => {
          const spec = describeChoice(k),
            drawing = tool(k),
            fam = famOf(k);
          return (
            <MenuItem
              {...tip((drawing && fam ? fam + ' · ' : '') + spec.description)}
              key={typeof k === 'string' ? k : k.id}
              className={s.row}
              data-kind={typeof k === 'string' ? k : 'component'}
              data-custom={typeof k === 'string' ? undefined : k.id}
              data-family={fam}
              aria-label={drawing ? spec.title + ' Tool' : spec.title}
              style={styleVars({ '--category': tag(spec.category)[1] })}
              onClick={() => onChoose(k)}
            >
              <Icon name={spec.icon} size={15} />
              <span className={s.title}>{spec.title}</span>
              {typeof k !== 'string' && (
                <i
                  className={s.custom}
                  title="Custom node"
                  data-custom-icon=""
                  style={typeof k !== 'string' && k.color ? { color: k.color } : undefined}
                >
                  <Icon name="Component" size={14} />
                </i>
              )}
              {searchMode && drawing && (
                <small className={s.drawTag} aria-hidden="true">
                  Draw
                </small>
              )}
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
            </MenuItem>
          );
        })}
        {!shown.length && <p className={s.empty}>No matching nodes</p>}
      </div>
    </>
  );
}
function NodeLibrary({ onAdd, filter, lens = 'Complete', definitions = [], openLibrary, onToggleHidden, showHidden = false }: Props) {
  const [all, setAll] = useState(lens === 'Complete');
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null),
    root = useRef<HTMLDivElement>(null);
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
  const choiceSub = (k: Choice) => (typeof k === 'string' ? subcategoryFor(k) : k.subcategory || 'Custom');
  const subsFor = (cat: string) => {
    const m = new Map<string, number>();
    for (const n of options) {
      if (describeChoice(n).category !== cat) continue;
      const sname = choiceSub(n);
      m.set(sname, (m.get(sname) ?? 0) + 1);
    }
    return [...m.entries()];
  };
  const entriesFor = (cat: string, sub: string) =>
    options.filter((n) => describeChoice(n).category === cat && choiceSub(n) === sub);
  const normalize = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/[-–—/]+/g, ' ')
      .replace(/\s+/g, ' ');
  const term = normalize(query);
  const results = options.filter((n) => {
    if (!term) return false;
    const { category: c, title, description, controls, inputs, outputs } = describeChoice(n);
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
      if (drawing && typeof kind === 'string' && subcategoryFor(kind) === 'Drawing Tools' && term === title) return -1;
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
  const choose = (k: Choice) => {
    closePop();
    onAdd(k);
  };
  // Cascading branches, opened by MenuItem hover/click through the app
  // menu system (flyouts aligned to the hovered row, Back row included).
  // A category with one subcategory opens its nodes directly.
  const buildSub = (cat: string, sub: string) => (row: HTMLElement) =>
    pop(
      row,
      <NodeList
        entries={entriesFor(cat, sub)}
        browse={sub === 'Drawing Tools'}
        onChoose={choose}
        onToggleHidden={onToggleHidden}
      />,
      296,
      'node-list'
    );
  const buildCategory = (cat: string) => (row: HTMLElement) => {
    const subs = subsFor(cat);
    if (subs.length > 1)
      pop(
        row,
        <>
          {subs.map(([name, count]) => (
            <MenuItem key={name} className={s.row} build={buildSub(cat, name)} aria-label={name}>
              <span className={s.rowName}>{name}</span>
              <small className={s.count}>{count}</small>
            </MenuItem>
          ))}
        </>,
        212,
        'node-subcategory'
      );
    else
      pop(
        row,
        <NodeList
          entries={entriesFor(cat, subs[0]?.[0] ?? 'General')}
          browse={subs[0]?.[0] === 'Drawing Tools'}
          onChoose={choose}
          onToggleHidden={onToggleHidden}
        />,
        296,
        'node-list'
      );
  };
  useLayoutEffect(() => {
    search.current?.focus({ preventScroll: true });
    // Pre-open the branch for the surface this library was opened from.
    const wanted =
      lens === 'Material'
        ? 'Material'
        : lens === 'Compositing'
          ? 'Video & Image'
          : lens === 'Geometry'
            ? 'Create'
            : lens === 'Audio'
              ? 'Audio'
              : 'Input';
    const row = root.current?.querySelector<HTMLElement>(`[aria-label="${wanted}"]`);
    if (row) openBranch(row, buildCategory(wanted));
    // Mount only: branches are built from the opening options.
  }, []);
  return (
    <div
      ref={root}
      className={s.library}
      onKeyDown={(e) => {
        // While typing in search, Enter/Arrows jump into the results.
        // Everywhere else the app menu keys rove focus between rows.
        if (!(e.target instanceof HTMLInputElement)) return;
        if (e.key === 'Escape') {
          closePop();
          e.stopPropagation();
          e.preventDefault();
        } else if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          const rows = root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
          const row =
            e.key === 'ArrowUp' ? rows?.[rows.length - 1] : rows?.[0];
          if (e.key === 'Enter') row?.click();
          else row?.focus();
        }
      }}
    >
      <div className={cx('searchbox', s.search)}>
        <Icon name="Search" />
        <TextInput
          inputRef={search}
          value={query}
          placeholder="Search nodes…"
          ariaLabel="Search nodes"
          onChange={setQuery}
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
      {term ? (
        <NodeList entries={results} searchMode onChoose={choose} onToggleHidden={onToggleHidden} />
      ) : (
        names.map((name) => {
          const [icon, bg] = tag(name);
          return (
            <MenuItem
              key={name}
              className={s.row}
              build={buildCategory(name)}
              aria-label={name}
            >
              <span className={s.chip} style={{ background: bg }}>
                <Icon name={icon} size={13} />
              </span>
              <span className={s.rowName}>{name}</span>
              <small className={s.count}>{counts.get(name)}</small>
            </MenuItem>
          );
        })
      )}
    </div>
  );
}
export function nodeLibrary(
  at: Anchor,
  onAdd: Props['onAdd'],
  filter?: Props['filter'],
  more: Omit<Props, 'onAdd' | 'filter'> = {}
) {
  pop(at, <NodeLibrary {...more} key={Date.now()} onAdd={onAdd} filter={filter} />, 248, 'add-nodes');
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
