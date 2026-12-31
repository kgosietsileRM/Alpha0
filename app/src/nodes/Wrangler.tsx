import { modal, say } from '@/app/overlays';
import { nodeButtons } from '@/studio/settings';
import { graphDocument } from '@/commands/nodes';
import { draftForm } from '@/commands/forms';
import type { Anchor } from '@/commands/registry';
import { field, confirmDialog, help, two, numField } from '@/components/Fields';
import { Icon, tip, cx } from '@/components/controls';
import { importFiles } from '@/engine/io';
import { clamp, copy } from '@/model/math';
import { action, branch, type BoardTool, type GraphEdit } from './Board';
import { isBoundary, specFor } from './catalog';
import type { PageMap } from './appearance';
import {
  attach,
  arrange,
  byID,
  chain,
  insertRelay,
  linkPair,
  matches,
  mergeNodes,
  bypassNodes,
  replaceKind,
  reroutes,
  spareNodes,
  swap,
  modes,
  modeIcons,
  spawn,
} from './network';
import { cloneSubgraph } from './files';
import { createNode, validateGraph, type GraphLayer } from './graph';
import { cardHeight, WIDTH, type XY } from './layout';
import { instance, nodeName } from './modules';
import { actionMenu, nodeLibrary, type Choice } from './NodeLibrary';
import { textureSetup } from './textures';
import type { GraphMode, GraphNode, NodeGraph, Wire, NodeType } from './types';
import s from './Wrangler.module.css';

export type Preview = { id: string; index: number };
interface Options {
  group: GraphLayer;
  selected: GraphNode[];
  all: GraphNode[];
  pages: PageMap;
  lens: GraphMode;
  definitions: NodeType[];
  edit: GraphEdit;
  single: (ids?: string[]) => void;
  center: () => XY;
  focus: (nodes: GraphNode[]) => void;
  setTool: (tool: BoardTool) => void;
  watch?: Preview;
  setWatch: (state?: Preview) => void;
  wire?: Wire;
}
type Work = (next: NodeGraph, pick: GraphNode[]) => GraphNode[] | void;
/** Branch rewrites are prepared on plain data. Only a successful, acyclic graph
 * is committed, and each gesture always creates a single undo step. */
export function wrangler({
  group,
  selected,
  all,
  pages,
  edit,
  center,
  focus,
  single,
  lens,
  definitions,
  watch,
  setWatch,
  wire,
  setTool,
}: Options) {
  const g = group.nodeGraph,
    active = selected.at(-1),
    locked = !!group.lock;
  function work(fn: Work, source = selected, fit = false) {
    if (locked) return say('Unlock this graph first', 'Lock');
    try {
      const next = copy(g),
        picks = source.map((n) => byID(next, n.id)).filter(Boolean);
      const list = fn(next, picks);
      validateGraph(next);
      edit((data) => Object.assign(data, next));
      if (list) single(list.map((n) => n.id));
      if (fit) requestAnimationFrame(() => focus(fit && list?.length ? list : next.nodes));
    } catch (e) {
      say(e instanceof Error ? e.message : 'Cannot apply this action', 'Info');
    }
  }
  const need = (n: number = 1) => !locked && selected.length >= n;
  function preview(n = active) {
    if (!n) return say('Select a node to preview', 'Eye');
    const spec = specFor(n),
      count = spec.outputs.length || spec.inputs.length;
    if (!count) return say('No sockets to preview', 'Info');
    setWatch({ id: n.id, index: watch?.id === n.id ? (watch.index + 1) % count : 0 });
    single([n.id]);
  }
  function mix(items = selected, op = 'Mix') {
    work((g, p) => [mergeNodes(g, p, op)], items, true);
  }
  function mixMenu(el: Anchor) {
    actionMenu(el, [
      'Merge selected',
      ...['Mix', 'Add', 'Multiply', 'Subtract', 'Divide', 'Maximum', 'Minimum'].map((op) =>
        action(op, 'Blend', () => mix(selected, op))
      ),
      'Typed by their shared outputs',
    ]);
  }
  function lazy(at: Anchor, a: GraphNode, b: GraphNode, choose: boolean) {
    const options = matches(g, a, b);
    if (!options.length) return say('No compatible sockets', 'Info');
    const place = (wire: Wire) =>
      work((next) => {
        attach(next, wire);
        return [b];
      });
    if (!choose) {
      place(options[0].wire);
      return;
    }
    const keys = Array.from(new Set(options.map((t) => t.from)));
    const pick = (p: (typeof keys)[number]) =>
      actionMenu(
        at,
        [
          p.title + ' → ' + nodeName(b),
          ...options
            .filter((t) => t.from === p)
            .map((t) =>
              action(t.to.title, 'ArrowRightToLine', () => place(t.wire), t.busy ? 'Replace' : t.to.type)
            ),
        ],
        265
      );
    if (keys.length === 1) pick(keys[0]);
    else
      actionMenu(
        at,
        [nodeName(a) + ' →', ...keys.map((p) => branch(p.title, 'ArrowUpRight', () => pick(p), p.type))],
        238
      );
  }
  function link(style: 'best' | 'all' | 'names' | 'chain' = 'best', replace = false) {
    if (!need(2)) return say('Select at least two nodes', 'Info');
    work((graph, list) => {
      let count = 0;
      if (style === 'chain') {
        list.sort((a, b) => a.x - b.x);
        list.slice(1).forEach((n, j) => {
          count += linkPair(graph, list[j], n, 'best', replace);
        });
      } else for (const n of list.slice(0, -1)) count += linkPair(graph, list.at(-1)!, n, style, replace);
      if (!count) throw Error('No matching free sockets · Choose Replace to rewire');
    });
  }
  function linked(up: boolean, deep = true) {
    single(
      chain(
        g,
        selected.map((n) => n.id),
        up,
        deep
      )
    );
  }
  function output() {
    if (!need()) return;
    work(
      (graph, p) => {
        const n = p.at(-1)!;
        const options = {
          image: 'imageOut',
          geometry: 'geometryOut',
          audio: 'audioOut',
          space: 'render3D',
          value: 'viewer',
          boolean: 'viewer',
          surface: 'surfaceOut',
          field: 'monoMap',
        } as const;
        const from =
          specFor(n).outputs.find(
            (q) =>
              q.id === (watch?.id === n.id ? specFor(n).outputs[watch.index]?.id : '') &&
              Object.hasOwn(options, q.type)
          ) ?? specFor(n).outputs.find((q) => Object.hasOwn(options, q.type));
        if (!from) throw Error('Choose a socket with a scene or preview output');
        const kind = options[from.type as keyof typeof options];
        const to =
          graph.nodes.find(
            (t) =>
              t.kind === kind &&
              !graph.links.some(
                (w) => w.to === t.id && w.input === specFor(t).inputs.find((i) => i.type === from.type)?.id
              )
          ) ?? spawn(graph, kind, { x: n.x + WIDTH + 78, y: n.y });
        const inlet = specFor(to).inputs.find((q) => q.type === from.type) ?? specFor(to).inputs[0];
        attach(graph, { from: n.id, output: from.id, to: to.id, input: inlet.id });
        return [n, to];
      },
      selected,
      true
    );
  }
  function reroute(which = 'Connected') {
    if (wire) {
      const a = byID(g, wire.from),
        b = byID(g, wire.to);
      if (!a || !b) return;
      work((graph) => [
        insertRelay(graph, wire, {
          x: (a.x + b.x + WIDTH) / 2,
          y: (a.y + b.y + cardHeight(a) + cardHeight(b)) / 2,
        }),
      ]);
      return;
    }
    work(
      (graph, p) => {
        const nodes = reroutes(graph, p, which);
        if (!nodes.length) throw Error('No matching outputs');
        return nodes;
      },
      selected,
      true
    );
  }
  function layout(mode: Parameters<typeof arrange>[2] = 'Layout') {
    work(
      (graph, p) => {
        arrange(graph, p, mode, pages);
        return p;
      },
      selected.length > 1 ? selected : all,
      true
    );
  }
  function duplicate() {
    work((graph, list) => {
      list = list.filter((n) => !isBoundary(n));
      if (!list.length) throw Error('Each group has one input and one output node');
      const data = cloneSubgraph(list, graph, 55);
      const ids = new Map(list.map((n, j) => [n.id, data.nodes[j].id]));
      const external = graph.links
        .filter((w) => !ids.has(w.from) && ids.has(w.to))
        .map((w) => ({ ...w, to: ids.get(w.to)! }));
      graph.nodes.push(...data.nodes);
      graph.links.push(...data.links, ...external);
      if (data.frames) (graph.frames ??= []).push(...data.frames);
      if (data.notes) (graph.notes ??= []).push(...data.notes);
      return data.nodes;
    });
  }
  function useSettings() {
    if (!active) return;
    work((_, list) => {
      let count = 0;
      for (const t of list.slice(0, -1))
        if (t.kind === active.kind && t.component?.id === active.component?.id) {
          t.values = copy(active.values);
          t.pins = copy(active.pins);
          count++;
        }
      if (!count) throw Error('Select two or more nodes of the same type');
    });
  }
  function reset() {
    work((_, list) => {
      for (const n of list) {
        n.values = createNode(n.kind).values;
        n.muted = false;
        delete n.pins;
      }
    });
  }
  function labels() {
    modal(
      'Batch labels',
      <>
        {field('Operation', 'mode', 'Set label', [
          'Set label',
          'Prefix',
          'Suffix',
          'Find & replace',
          'Copy active label',
          'Clear labels',
        ])}
        {two(
          field('Find', 'find', '', 'text', { maxLength: 60 }),
          field('Text', 'text', '', 'text', { maxLength: 60, focus: true })
        )}
        {help('Use # to number each selected node in selection order.')}
      </>,
      {
        icon: 'Pencil',
        keepPlaying: true,
        ok: 'Apply labels',
        submit: (v) =>
          work((_, list) => {
            list
              .filter((n) => !isBoundary(n))
              .forEach((n, k) => {
                const old = nodeName(n),
                  text = v.text.replaceAll('#', String(k + 1));
                n.label = (
                  v.mode === 'Prefix'
                    ? text + old
                    : v.mode === 'Suffix'
                      ? old + text
                      : v.mode === 'Clear labels'
                        ? ''
                        : v.mode === 'Copy active label'
                          ? nodeName(active!)
                          : v.mode === 'Find & replace'
                            ? old.replaceAll(v.find, text)
                            : text
                ).slice(0, 60);
              });
          }),
      }
    );
  }
  function factor(delta?: number) {
    const apply = (v: number) =>
      work((_, list) => {
        let count = 0;
        for (const n of list) {
          const k = ['factor', 'influence', 'gain', 'amount'].find((k) => typeof n.values[k] === 'number');
          if (k) {
            n.values[k] = delta !== undefined ? clamp(Number(n.values[k]) + delta, -1e7, 1e7) : v;
            count++;
          }
        }
        if (!count) throw Error('Choose a mix, gain or effect node');
      });
    if (delta !== undefined) return apply(0);
    modal(
      'Change factor',
      <>
        {numField('Factor or amount', 'v', 0.5)}
        {help(
          'Apply to the first available Factor, Influence, Gain or Amount on each card. Connected values stay wired.'
        )}
      </>,
      draftForm((v) => apply(+v.v))
    );
  }
  function cycle(direction = 1) {
    work((_, list) => {
      let count = 0;
      for (const n of list) {
        const op = specFor(n).controls.find(
          (p) =>
            ['blend', 'op', 'mode', 'curve', 'pattern', 'shape', 'wave', 'filter'].includes(p.id) &&
            p.options?.length
        );
        if (op?.options) {
          const opts = op.options;
          n.values[op.id] =
            opts[(opts.indexOf(String(n.values[op.id])) + direction + opts.length) % opts.length];
          count++;
        }
      }
      if (!count) throw Error('No blend or operation to cycle');
    });
  }
  function unused(remove = false) {
    const spares = spareNodes(g);
    if (!spares.length) return say('No unused nodes', 'Info');
    single(spares.map((n) => n.id));
    if (remove)
      confirmDialog(
        'Delete unused nodes',
        `Remove ${spares.length} cards that do not lead to an output? Disconnected experiments may be included. This is undoable.`,
        'Delete unused',
        () =>
          work((graph, items) => {
            bypassNodes(
              graph,
              items.map((n) => n.id)
            );
            return [];
          }, spares)
      );
  }
  function switchNode(at: Anchor) {
    if (active)
      nodeLibrary(
        at,
        (k: Choice) =>
          work((graph, p) => {
            const replacement = typeof k === 'string' ? createNode(k) : instance(k);
            replaceKind(graph, p.at(-1)!, replacement);
          }),
        undefined,
        { lens, definitions }
      );
  }
  function textures() {
    work(
      (graph, list) => {
        const target = list.at(-1),
          results = textureSetup(graph, center(), target);
        return [...results, ...list.slice(-1)];
      },
      selected,
      true
    );
    if (active && ['pbrSurface', 'materialMaps', 'material3D'].includes(active.kind)) single([active.id]);
  }
  function textureFiles() {
    if (locked) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.onchange = () => {
      const files = Array.from(input.files ?? []).filter(
        (f) => f.type.startsWith('image/') || /\.(png|jpg|jpeg|webp|avif)$/i.test(f.name)
      );
      if (!files.length || files.length > 12) return say('Choose 1–12 image maps', 'Info');
      const pos = center();
      void importFiles(files, (assets) => {
        const owner = graphDocument(group.id);
        if (!owner || owner.lock) return;
        const next = copy(owner.nodeGraph),
          target = active && byID(next, active.id);
        try {
          const added = textureSetup(next, pos, target, assets);
          validateGraph(next);
          Object.assign(owner.nodeGraph, next);
          const list = target ? [...added, target] : added;
          single(target ? [target.id] : list.map((t) => t.id));
          requestAnimationFrame(() => focus(list));
        } catch (e) {
          say(e instanceof Error ? e.message : 'Unable to wire texture set', 'Info');
        }
      });
    };
    input.click();
  }
  function reconnect() {
    work((graph, list) => {
      bypassNodes(
        graph,
        list.map((t) => t.id)
      );
      return [];
    });
  }
  function swapLinks() {
    work(swap);
  }
  function menu(at: Anchor) {
    const none = !need(),
      two = !need(2),
      empty = locked || !all.length;
    const wireOps = () =>
      actionMenu(
        at,
        [
          'From last selected',
          action('Link active to selected', 'Cable', () => link(), 'K', two),
          action('Link by socket name', 'Link2', () => link('names'), 'Shift K', two),
          action('Link matching types', 'GitBranch', () => link('all'), '', two),
          action('Replace existing links', 'ArrowLeftRight', () => link('best', true), 'Alt K', two),
          action('Chain left to right', 'Route', () => link('chain'), '', two),
          action('Connect to output', 'ArrowUpRight', output, 'O', none),
          action('Delete & reconnect', 'Unplug', reconnect, 'Ctrl Backspace', none),
          'Insert reroutes',
          ...['Connected', 'Unused', 'All'].map((k) =>
            action(k + ' outputs', 'Cable', () => reroute(k), '', none && !wire)
          ),
          action('Cut cables with a stroke', 'Scissors', () => setTool('Cut'), 'Ctrl RMB', locked),
          action('Reroute with a stroke', 'SplinePointer', () => setTool('Reroute'), '', locked),
        ],
        263
      );
    const batch = () =>
      actionMenu(
        at,
        [
          action('Copy settings from active', 'ClipboardCopy', useSettings, '', two),
          action('Duplicate with inputs', 'CopyPlus', duplicate, 'Alt D', none),
          branch('Switch node type…', 'ReplaceAll', () => switchNode(at), '', none),
          action('Batch labels…', 'Pencil', labels, '', none),
          action('Reset node settings', 'RotateCcw', reset, '', none),
          action('Next operation', 'ChevronRight', () => cycle(), 'Alt →', none),
          action('Previous operation', 'ChevronLeft', () => cycle(-1), 'Alt ←', none),
          action('Change factor…', 'SlidersHorizontal', () => factor(), '', none),
          action('Increase factor', 'Plus', () => factor(0.1), 'Alt +', none),
          action('Decrease factor', 'Minus', () => factor(-0.1), 'Alt −', none),
        ],
        254
      );
    const selection = () =>
      actionMenu(
        at,
        [
          ...['Inputs', 'Outputs'].flatMap((k, j) => [
            action('Select immediate ' + k.toLowerCase(), 'GitBranch', () => linked(!j, false), '', !active),
            action('Select all ' + k.toLowerCase(), 'Workflow', () => linked(!j), '', !active),
          ]),
          action(
            'Select same type',
            'Component',
            () =>
              single(
                g.nodes
                  .filter((t) => t.kind === active?.kind && t.component?.id === active?.component?.id)
                  .map((n) => n.id)
              ),
            '',
            !active
          ),
          action('Select unused', 'ScanSearch', () => unused()),
          action('Delete unused…', 'Trash2', () => unused(true), '', locked),
        ],
        243
      );
    const tidy = () =>
      actionMenu(
        at,
        [
          'Arrange selection or all',
          action('Arrange by flow', 'Workflow', () => layout(), 'Shift L', empty),
          action('Align nodes', 'AlignHorizontalJustifyCenter', () => layout('Align'), 'Shift =', empty),
          action('Arrange in row', 'ArrowRightLeft', () => layout('Row'), '', empty),
          action('Arrange in column', 'ArrowUpDown', () => layout('Column'), '', empty),
        ],
        242
      );
    actionMenu(
      at,
      [
        'Node Wrangler',
        action('Preview / cycle', 'Eye', () => preview(), 'Ctrl Shift click', !active),
        action('Mix selected', 'Blend', () => mix(), 'Ctrl 0', two),
        branch('Merge with…', 'Combine', () => mixMenu(at), '', two),
        action('Swap links', 'ArrowLeftRight', swapLinks, 'Alt S', none || selected.length > 2),
        branch('Connect & reroute', 'Cable', wireOps),
        branch('Switch, label & edit', 'Pencil', batch),
        branch('Select & clean up', 'ScanSearch', selection),
        branch('Align & arrange', 'AlignHorizontalJustifyCenter', tidy),
        'Textures',
        action('Texture setup', 'Grid2x2', textures, 'Ctrl T', locked),
        action('Import PBR textures…', 'Images', textureFiles, 'Ctrl Shift T', locked),
        action('Wrangler gestures…', 'CircleHelp', gestures),
      ],
      280
    );
  }
  function shortcut(e: KeyboardEvent, at: XY) {
    const k = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey,
      alt = e.altKey,
      shift = e.shiftKey;
    if (k === 'w' && shift && !mod && !alt) return () => menu(at);
    if (k === 't' && mod && !alt) return shift ? textureFiles : textures;
    if (k === 'l' && shift && !mod) return () => layout();
    if (k === 'k' && !mod && active) return () => link(shift ? 'names' : 'best', alt);
    if (k === 'o' && !mod && !alt && !shift && active) return output;
    if (k === 'd' && alt && active) return duplicate;
    if (k === 's' && alt && active) return swapLinks;
    if (k === 'backspace' && mod && active) return reconnect;
    if (alt && ['arrowleft', 'arrowright'].includes(k) && active)
      return () => cycle(k === 'arrowleft' ? -1 : 1);
    if (alt && ['+', '=', '-'].includes(k) && active) return () => factor(k === '-' ? -0.1 : 0.1);
    if (mod && selected.length >= 2 && ['=', '+', '-', '/', '*', '0'].includes(k))
      return () =>
        mix(
          selected,
          k === '-' ? 'Subtract' : k === '/' ? 'Divide' : k === '*' ? 'Multiply' : k === '0' ? 'Mix' : 'Add'
        );
    if (shift && (k === '+' || k === '=') && !mod) return () => layout('Align');
  }
  return {
    work,
    preview,
    mix,
    menu,
    lazy,
    link,
    shortcut,
    reroute,
    switchNode,
    layout,
    reconnect,
    textures,
    textureFiles,
    output,
    duplicate,
    swapLinks,
    cycle,
    factor,
    labels,
    useSettings,
    reset,
    unused,
    linked,
  };
}
function gestures() {
  const mouse = nodeButtons();
  modal(
    'Node Wrangler',
    <div className={s.shortcuts}>
      {[
        ['Alt + right drag', 'Link cards automatically. Hold Shift too to pick both sockets.'],
        ['Ctrl Shift + right drag', 'Mix cards by common output type.'],
        ['Ctrl 0 / + / − / * / ÷', 'Mix, add, subtract, multiply or divide selected signals.'],
        ['Ctrl Shift + click', 'Watch a socket live. Repeat on the same card to cycle.'],
        ['Ctrl + right drag', 'Cut every cable crossed by the stroke.'],
        ['Shift + right drag on cable', 'Insert reroutes on crossed links.'],
        [`${mouse.select} drag on grid`, 'Drag left to touch or enclose, right to enclose only. Shift adds.'],
        [`${mouse.pan} drag on grid`, 'Pan the view. Swap buttons in Preferences → Nodes.'],
        ['Ctrl J / Ctrl G', 'Make a frame / create and enter a linked group.'],
        ['Shift W', 'Open all Wrangler commands. Menus also work on a touch screen.'],
        [
          'Ctrl T / Ctrl Shift T',
          'Add texture mapping / import named PBR maps. If a browser reserves these keys, use the Wrangler menu.',
        ],
      ].map(([key, name]) => (
        <div key={key}>
          <kbd>{key}</kbd>
          <span>{name}</span>
        </div>
      ))}
    </div>,
    { width: 540, icon: 'WandSparkles', nocancel: true, ok: 'Done' }
  );
}
interface ToolProps {
  lens: GraphMode;
  setLens: (m: GraphMode) => void;
  tool: BoardTool;
  cancel: () => void;
  groups: (a: HTMLElement) => void;
  custom: (a: HTMLElement) => void;
  markers: (a: HTMLElement) => void;
  notes: (a: HTMLElement) => void;
  wrangle: (a: HTMLElement) => void;
  menu: (a: HTMLElement) => void;
  studio?: () => void;
}
export function NetworkToolbar(p: ToolProps) {
  const { lens, setLens } = p;
  const modesMenu = (at: Anchor) =>
    actionMenu(
      at,
      modes.map((m, j) => action(m, modeIcons[j], () => setLens(m), lens === m ? '✓' : ''))
    );
  return (
    <div className={s.toolbar} data-network-toolbar="">
      <div className={s.bar}>
        <div role="group" aria-label="Node graph modes" className={s.modes}>
          {modes.map((name, i) => (
            <button
              type="button"
              key={name}
              data-lens={name}
              aria-pressed={lens === name}
              {...tip(name + '|Focus this part of the shared graph')}
              onClick={() => setLens(name)}
            >
              <Icon name={modeIcons[i]} size={14} />
              <span>{name}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className={s.compact}
          {...tip('Graph mode · ' + lens)}
          data-switch-menu=""
          onClick={(e) => modesMenu(e.currentTarget)}
        >
          <Icon name={modeIcons[modes.indexOf(lens)]} size={14} />
          <span>{lens}</span>
          <Icon name="ChevronDown" size={12} />
        </button>
        {p.tool === 'Navigate' ? (
          <div className={s.tools}>
            {(
              [
                ['Group in frame|Ctrl J', 'Group', p.groups],
                ['Custom nodes|Ctrl G', 'Component', p.custom],
                ['Graph markers|Shift M', 'BookmarkPlus', p.markers],
                ['Annotations|Shift N', 'StickyNote', p.notes],
              ] as const
            ).map(([name, icon, handler]) => (
              <button
                key={icon}
                type="button"
                className={s.aux}
                {...tip(name)}
                data-switch-menu=""
                onClick={(e) => handler(e.currentTarget)}
              >
                <Icon name={icon} size={15} />
              </button>
            ))}
            <button
              type="button"
              className={s.more}
              {...tip('Network tools')}
              data-switch-menu=""
              onClick={(e) => p.menu(e.currentTarget)}
            >
              <Icon name="Waypoints" size={15} />
            </button>
            <button
              type="button"
              className={s.wand}
              {...tip('Node Wrangler|Shift W')}
              data-switch-menu=""
              onClick={(e) => p.wrangle(e.currentTarget)}
            >
              <Icon name="WandSparkles" size={15} />
              <span>Wrangler</span>
            </button>
            {p.studio && (
              <button
                type="button"
                className={cx(s.aux, s.studio)}
                {...tip('Material Studio')}
                onClick={p.studio}
              >
                <Icon name="SwatchBook" size={15} />
              </button>
            )}
          </div>
        ) : (
          <button className={s.done} type="button" onClick={p.cancel}>
            {p.tool} · Done <Icon name="X" size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
