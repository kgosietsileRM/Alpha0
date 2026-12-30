import type { PointerEvent, MouseEvent, ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { gesture } from '@/app/gesture';
import { modal, say } from '@/app/overlays';
import { colorField, field, help, numField, toggleField, two } from '@/components/Fields';
import { Icon, styleVars, tip, cx } from '@/components/controls';
import { clamp, uid } from '@/model/math';
import type { Anchor } from '@/commands/registry';
import type { Point } from '@/model/types';
import type { PageMap } from './appearance';
import { bounds, enclose, frameColor, release, type Region } from './network';
import { cardHeight, WIDTH } from './layout';
import type { XY, View } from './layout';
import type { FrameGroup, GraphNode, GraphNote, GuideMark, NodeGraph } from './types';
import { guideSpan } from './types';
import { isZoneNode, maxFrames, maxMarks, maxNotes, zoneMembers, zonePartner } from './graph';
import { actionMenu, type MenuAction } from './NodeLibrary';
import s from './Board.module.css';

export type BoardTool = 'Navigate' | 'Box' | 'Draw' | 'Note' | 'Cut' | 'Reroute';
export type GraphEdit = (fn: (graph: NodeGraph) => void, redraw?: boolean) => void;
export const action = (
  name: string,
  icon: string,
  run: () => void,
  shortcut = '',
  unavailable = false
): MenuAction => ({ name, icon, run, shortcut, unavailable });
export const branch = (...args: Parameters<typeof action>): MenuAction => ({
  ...action(...args),
  branch: true,
});
export const atMouse = (e: MouseEvent | PointerEvent) => {
  e.preventDefault();
  e.stopPropagation();
  return { x: e.clientX, y: e.clientY };
};
export function frameRects(g: NodeGraph, nodes: GraphNode[], pages: PageMap) {
  const index = new Map(nodes.map((n) => [n.id, n]));
  const groups = (g.frames ?? []).map((f) => {
    const kids = f.members.flatMap((id) => index.get(id) ?? []);
    const box = bounds(kids, pages);
    return {
      f,
      kids,
      rect: {
        x: box.x - 23,
        y: box.y - 58,
        width: f.folded ? 256 : box.width + 46,
        height: f.folded ? 41 : box.height + 81,
      },
    };
  });
  const folded = new Map<string, Region>();
  for (const { f, kids, rect } of groups) if (f.folded) for (const n of kids) folded.set(n.id, rect);
  return { groups, folded };
}
const addCheck = (n: number, max: number) =>
  n >= max && (say(`Limit of ${max} items on this board`, 'Info'), true);
interface BoardOptions {
  graph: NodeGraph;
  edit: GraphEdit;
  locked: boolean;
  selected: GraphNode[];
  nodes: GraphNode[];
  center: () => XY;
  view: View;
  setTool: (v: BoardTool) => void;
  tool: BoardTool;
  jump: (t: GuideMark) => void;
  select: (ids: string[]) => void;
  focus: (items: GraphNode[]) => void;
  create: (items: GraphNode[]) => void;
}
export function boardCommands({
  graph: g,
  edit,
  locked,
  selected,
  nodes,
  view,
  center,
  tool,
  setTool,
  jump,
  focus,
  select,
  create,
}: BoardOptions) {
  const walk = (ids: string[]) => nodes.filter((n) => ids.includes(n.id));
  const block = () => locked && (say('Unlock this graph first', 'Lock'), true);
  const color = (n = 0) => frameColor[n % frameColor.length];
  function group(items = selected, frame?: FrameGroup) {
    if (block() || !items.length || (!frame && addCheck(g.frames?.length ?? 0, maxFrames))) return;
    const ids = items.map((n) => n.id);
    modal(
      frame ? 'Edit node frame' : 'Group in frame',
      <>
        {field('Group name', 'name', frame?.title ?? `Group ${(g.frames?.length ?? 0) + 1}`, 'text', {
          focus: true,
          required: true,
          maxLength: 64,
        })}
        {two(
          colorField('Group color', 'color', frame?.color ?? color(g.frames?.length)),
          toggleField('Collapse group', 'fold', frame?.folded)
        )}
        {help(
          `${items.length} nodes · Drag the group header to move them together. Collapsing does not affect evaluation.`
        )}
      </>,
      {
        icon: 'Group',
        keepPlaying: true,
        ok: frame ? 'Update' : 'Create frame',
        submit: (v) => {
          if (!v.name.trim()) return false;
          edit((graph) => {
            const target = frame
              ? graph.frames!.find((a) => a.id === frame.id)!
              : enclose(graph, ids, v.name.trim(), v.color);
            Object.assign(target, { title: v.name.trim(), color: v.color, folded: !!v.fold });
          }, false);
          select(ids);
          if (!frame) requestAnimationFrame(() => focus(items));
        },
      }
    );
  }
  function ungroup(frame?: FrameGroup) {
    if (block()) return;
    const ids = selected.map((n) => n.id);
    edit((next) => {
      next.frames = next.frames?.filter((t) =>
        frame ? t.id !== frame.id : !t.members.some((k) => ids.includes(k))
      );
    }, false);
  }
  /** Alt+J: take the selected nodes out of their frames (frames stay). */
  function releaseSelected() {
    if (block() || !selected.length) return;
    edit(
      (next) =>
        release(
          next,
          selected.map((n) => n.id)
        ),
      false
    );
  }
  function toggle(id: string) {
    if (!block())
      edit((graph) => {
        const f = graph.frames?.find((t) => t.id === id);
        if (f) f.folded = !f.folded;
      }, false);
  }
  function groupMenu(at: Anchor, frame: FrameGroup) {
    const list = walk(frame.members),
      extra = selected.filter((n) => !frame.members.includes(n.id));
    actionMenu(
      at,
      [
        frame.title,
        action('Select group', 'SquareDashedMousePointer', () => select(frame.members)),
        action('Frame group', 'Scan', () => focus(list)),
        action(
          frame.folded ? 'Expand group' : 'Collapse group',
          'PanelTopClose',
          () => toggle(frame.id),
          '',
          locked
        ),
        action('Edit group…', 'Pencil', () => group(list, frame), '', locked),
        !!extra.length &&
          action(
            'Add selection to group',
            'Plus',
            () =>
              edit((next) => {
                const more = extra.map((n) => n.id);
                release(next, more);
                next.frames?.find((t) => t.id === frame.id)?.members.push(...more);
              }, false),
            '',
            locked
          ),
        action('Make custom node', 'Component', () => create(list), '', locked),
        action('Ungroup', 'Ungroup', () => ungroup(frame), 'Ctrl Alt J', locked),
      ],
      245
    );
  }
  function groups(at: Anchor) {
    actionMenu(
      at,
      [
        action('Group in frame…', 'Group', () => group(), 'Ctrl J', locked || !selected.length),
        action(
          'Release selection',
          'Ungroup',
          () =>
            edit(
              (n) =>
                release(
                  n,
                  selected.map((t) => t.id)
                ),
              false
            ),
          '',
          locked || !selected.length
        ),
        action('Ungroup selected', 'Ungroup', () => ungroup(), 'Ctrl Alt J', locked || !selected.length),
        'Groups',
        ...(g.frames ?? []).map((f) =>
          branch(`${f.title} · ${f.members.length}`, 'Group', () => groupMenu(at, f))
        ),
        !g.frames?.length && 'Select cards, then choose Group in frame',
      ],
      253
    );
  }
  function marker(axis: GuideMark['axis'] = 'XY', old?: GuideMark, location?: XY) {
    if (block() || (!old && addCheck(g.guides?.length ?? 0, maxMarks))) return;
    const pos = location ?? center();
    const named = axis === 'FX' ? 'X Field' : axis === 'FY' ? 'Y Field' : axis === 'FXY' ? 'Field' : 'Marker';
    modal(
      old ? 'Edit graph marker' : 'Add graph marker',
      <>
        {field('Marker name', 'name', old?.title ?? `${named} ${(g.guides?.length ?? 0) + 1}`, 'text', {
          focus: true,
          required: true,
          maxLength: 64,
        })}
        {two(
          field('Axis', 'axis', old?.axis ?? axis, [
            ['XY', 'X + Y · bookmark'],
            ['X', 'X · top edge'],
            ['Y', 'Y · left edge'],
            ['FX', 'FX · field X span'],
            ['FY', 'FY · field Y span'],
            ['FXY', 'FX + FY · field span'],
          ]),
          colorField('Marker color', 'color', old?.color ?? color((g.guides?.length ?? 0) + 2))
        )}
        {two(
          numField('X coordinate', 'x', old?.x ?? Math.round(pos.x), -1e7, 1e7),
          numField('Y coordinate', 'y', old?.y ?? Math.round(pos.y), -1e7, 1e7)
        )}
        {two(
          numField('Span end X', 'x2', old?.x2 ?? Math.round(pos.x) + 240, -1e7, 1e7),
          numField('Span end Y', 'y2', old?.y2 ?? Math.round(pos.y) + 240, -1e7, 1e7)
        )}
        {help(
          'Click an edge tab to return here at any zoom. Drag to reposition, or right-click to rename or remove it. Field spans (FX/FY) shade the band between the start and span-end coordinates across the whole graph; clear a span end for a single line.'
        )}
      </>,
      {
        icon: 'BookmarkPlus',
        keepPlaying: true,
        ok: old ? 'Update' : 'Add marker',
        submit: (v) => {
          if (!v.name.trim()) return false;
          const fieldAxis = (v.axis as string).startsWith('F');
          const a: GuideMark = {
            id: old?.id ?? uid(),
            title: v.name.trim(),
            color: v.color,
            x: +v.x,
            y: +v.y,
            axis: v.axis as GuideMark['axis'],
            ...(fieldAxis && v.x2 !== '' && Number.isFinite(+v.x2) ? { x2: +v.x2 } : {}),
            ...(fieldAxis && v.y2 !== '' && Number.isFinite(+v.y2) ? { y2: +v.y2 } : {}),
          };
          edit((next) => {
            if (old) {
              const t = next.guides!.find((m) => m.id === old.id)!;
              Object.assign(t, a);
              t.x2 = a.x2;
              t.y2 = a.y2;
            } else (next.guides ??= []).push(a);
          }, false);
        },
      }
    );
  }
  function markMenu(at: Anchor, m: GuideMark) {
    actionMenu(at, [
      m.title,
      action('Go to marker', 'LocateFixed', () => jump(m)),
      action('Edit marker…', 'Pencil', () => marker(m.axis, m), '', locked),
      action(
        'Move to view center',
        'Crosshair',
        () =>
          edit(
            (next) =>
              Object.assign(
                next.guides!.find((t) => t.id === m.id)!,
                center()
              ),
            false
          ),
        '',
        locked
      ),
      action(
        'Remove marker',
        'Trash2',
        () =>
          edit((next) => {
            next.guides = next.guides?.filter((t) => t.id !== m.id);
          }, false),
        '',
        locked
      ),
    ]);
  }
  function markers(at: Anchor) {
    actionMenu(
      at,
      [
        action('Add X/Y marker…', 'BookmarkPlus', () => marker(), 'Shift M', locked),
        action('Add X marker…', 'SeparatorVertical', () => marker('X'), '', locked),
        action('Add Y marker…', 'SeparatorHorizontal', () => marker('Y'), '', locked),
        action('Add FX field marker…', 'SeparatorVertical', () => marker('FX'), '', locked),
        action('Add FY field marker…', 'SeparatorHorizontal', () => marker('FY'), '', locked),
        action('Add FX/FY field marker…', 'BookmarkPlus', () => marker('FXY'), '', locked),
        !!selected.length &&
          action(
            'Mark selection…',
            'Scan',
            () => {
              const r = bounds(selected);
              marker('XY', undefined, { x: r.x + r.width / 2, y: r.y + r.height / 2 });
            },
            '',
            locked
          ),
        'Jump to marker',
        ...(g.guides ?? []).map((t) => action(t.title, 'Bookmark', () => jump(t), t.axis)),
        !!g.guides?.length &&
          branch('Manage markers…', 'SlidersHorizontal', () =>
            actionMenu(
              at,
              g.guides!.map((t) => branch(t.title, 'Pencil', () => markMenu(at, t), t.axis))
            )
          ),
      ],
      235
    );
  }
  function note(pos?: XY, old?: GraphNote, target?: GraphNode) {
    if (block() || (!old && addCheck(g.notes?.length ?? 0, maxNotes))) return;
    const ink = !!old?.ink;
    const loc = pos ?? center();
    const anchor = target ?? (selected.length === 1 && !pos && !old ? selected[0] : undefined);
    modal(
      old ? 'Edit annotation' : 'Add annotation',
      <>
        {!ink &&
          field('Annotation', 'text', old?.text ?? '', 'textarea', {
            focus: true,
            rows: 4,
            maxLength: 2000,
            required: true,
          })}
        {two(
          colorField('Color', 'color', old?.color ?? '#ffca79'),
          numField(
            ink ? 'Stroke width' : 'Note width',
            'width',
            old?.width ?? 234,
            ink ? 1 : 140,
            ink ? 40 : 720
          )
        )}
        {!ink &&
          field('Attach to', 'node', old?.anchor ?? anchor?.id ?? '', [
            ['', 'Canvas'],
            ...nodes.map((n, j) => [n.id, `${j + 1} · ${n.label || n.component?.title || n.kind}`]),
          ])}
        {help('Annotations travel with this network. They never appear on the exported animation.')}
      </>,
      {
        icon: ink ? 'PencilLine' : 'StickyNote',
        keepPlaying: true,
        ok: old ? 'Update' : 'Add note',
        submit: (v) => {
          if (!ink && !v.text.trim()) return false;
          const node = nodes.find((t) => t.id === v.node);
          const a: GraphNote = {
            id: old?.id ?? uid(),
            x: old?.x ?? (node ? node.x + 12 : loc.x - +v.width / 2),
            y: old?.y ?? (node ? node.y - 114 : loc.y - 50),
            text: v.text ?? '',
            color: v.color,
            width: +v.width,
            ink: old?.ink,
            anchor: v.node || undefined,
          };
          edit((next) => {
            if (old)
              Object.assign(
                next.notes!.find((t) => t.id === old.id)!,
                a
              );
            else (next.notes ??= []).push(a);
          }, false);
          if (node && !old) requestAnimationFrame(() => focus([node]));
        },
      }
    );
  }
  function noteMenu(at: Anchor, a: GraphNote) {
    actionMenu(at, [
      a.ink ? 'Sketch' : 'Annotation',
      action('Edit annotation…', 'Pencil', () => note(undefined, a), '', locked),
      action('Center in view', 'Scan', () =>
        jump({ ...a, title: '', axis: 'XY', x: a.x + (a.ink ? 0 : a.width * 0.5) })
      ),
      action(
        'Remove annotation',
        'Trash2',
        () =>
          edit((t) => {
            t.notes = t.notes?.filter((n) => n.id !== a.id);
          }, false),
        '',
        locked
      ),
    ]);
  }
  function ink(trail: XY[]) {
    if (block() || trail.length < 2 || addCheck(g.notes?.length ?? 0, maxNotes)) return;
    const { x, y } = trail[0];
    const points = trail.map((p): Point => [Math.round(p.x - x), Math.round(p.y - y)]);
    edit(
      (next) =>
        (next.notes ??= []).push({
          id: uid(),
          x,
          y,
          text: '',
          width: clamp(3 / view.zoom, 1, 40),
          color: '#ffcb75',
          ink: points,
        }),
      false
    );
  }
  function annotations(at: Anchor) {
    actionMenu(
      at,
      [
        action('Add text note…', 'StickyNote', () => note(), 'Shift N', locked),
        action('Place note on canvas', 'MousePointerClick', () => setTool('Note'), '', locked),
        action(
          tool === 'Draw' ? 'Finish drawing' : 'Draw annotation',
          'PencilLine',
          () => setTool(tool === 'Draw' ? 'Navigate' : 'Draw'),
          'D',
          locked
        ),
        !!g.notes?.length && 'Annotations',
        ...(g.notes ?? []).map((a, i) =>
          branch(a.ink ? `Stroke ${i + 1}` : a.text.slice(0, 26), a.ink ? 'PencilLine' : 'StickyNote', () =>
            noteMenu(at, a)
          )
        ),
      ],
      238
    );
  }
  return {
    group,
    groups,
    ungroup,
    releaseSelected,
    groupMenu,
    toggle,
    marker,
    markers,
    markMenu,
    editMark: (m: GuideMark) => marker(m.axis, m),
    note,
    annotations,
    noteMenu,
    ink,
  };
}
type Board = ReturnType<typeof boardCommands>;
export function Frames({
  data,
  board,
  select,
  move,
  selection,
  drop,
}: {
  data: ReturnType<typeof frameRects>;
  board: Board;
  selection: string[];
  /** Frame a node is being dragged over: it will join this frame on drop. */
  drop?: string;
  select: (ids: string[]) => void;
  move: (e: PointerEvent, n: GraphNode, ids: string[]) => void;
}) {
  return (
    <>
      {data.groups.map(({ f, kids, rect: r }) =>
        kids.length ? (
          <div
            key={f.id}
            data-frame-group={f.id}
            className={s.frame}
            data-active={f.members.every((id) => selection.includes(id)) || undefined}
            data-drop={drop === f.id || undefined}
            data-folded={f.folded || undefined}
            style={styleVars({ left: r.x, top: r.y, width: r.width, height: r.height, '--tint': f.color })}
          >
            <header
              data-board-control=""
              onDoubleClick={() => board.toggle(f.id)}
              onPointerDown={(e) => move(e, kids[0], f.members)}
              onContextMenu={(e) => board.groupMenu(atMouse(e), f)}
            >
              <button
                type="button"
                {...tip(f.folded ? 'Expand group' : 'Collapse group')}
                onClick={() => board.toggle(f.id)}
              >
                <Icon name={f.folded ? 'ChevronRight' : 'ChevronDown'} />
              </button>
              <b>{f.title}</b>
              <small>{kids.length}</small>
              <button type="button" {...tip('Select group')} onClick={() => select(f.members)}>
                <Icon name="Group" size={15} />
              </button>
              <button
                type="button"
                {...tip('Group options')}
                onClick={(e) => board.groupMenu(e.currentTarget, f)}
              >
                <Icon name="Ellipsis" />
              </button>
            </header>
          </div>
        ) : null
      )}
    </>
  );
}
/** Monotone-chain convex hull — the rough outline hugging a set of cards. */
function hullOf(points: { x: number; y: number }[]) {
  const seen = new Set<string>();
  const pts = points
    .filter((p) => {
      const k = p.x + ',' + p.y;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: typeof pts = [],
    upper: typeof pts = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0)
      lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0)
      upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}
/** Paired encapsule outlines (Closure / Repeat / For Each): headerless and
 * elastic — a faint filled polygon takes the rough convex shape of the
 * enclosed cards plus the boundary pair, morphing as nodes move. */
export function Zones({
  graph,
  selection,
  pages,
}: {
  graph: NodeGraph;
  selection: string[];
  pages?: PageMap;
}) {
  return (
    <>
      {graph.nodes
        .filter((n) => isZoneNode(n))
        .map((z) => {
          const partner = zonePartner(graph, z),
            members = zoneMembers(graph, z),
            PAD = 18,
            corners: { x: number; y: number }[] = [];
          for (const n of [z, ...(partner ? [partner] : []), ...members]) {
            const h = cardHeight(n, pages);
            corners.push(
              { x: n.x - PAD, y: n.y - PAD },
              { x: n.x + WIDTH + PAD, y: n.y - PAD },
              { x: n.x - PAD, y: n.y + h + PAD },
              { x: n.x + WIDTH + PAD, y: n.y + h + PAD }
            );
          }
          const hull = hullOf(corners),
            minX = Math.min(...hull.map((p) => p.x)),
            minY = Math.min(...hull.map((p) => p.y)),
            maxX = Math.max(...hull.map((p) => p.x)),
            maxY = Math.max(...hull.map((p) => p.y));
          return (
            <div
              key={z.id}
              data-zone={z.id}
              className={s.zonePoly}
              data-kind={z.kind}
              data-active={selection.includes(z.id) || undefined}
              style={styleVars({
                left: minX,
                top: minY,
                width: Math.max(1, maxX - minX),
                height: Math.max(1, maxY - minY),
              })}
            >
              <svg viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} aria-hidden="true">
                <polygon points={hull.map((p) => `${p.x},${p.y}`).join(' ')} />
              </svg>
              <small className={s.zoneCount}>{members.length}</small>
            </div>
          );
        })}
    </>
  );
}
interface MarkProps {
  g: NodeGraph;
  view: View;
  edit: GraphEdit;
  board: Board;
  locked: boolean;
}
/** Field-marker span bands. Mounted under the world layer so nodes and
 * cables always paint above the tint; pins live in Markers above. Band
 * name labels clamp to the viewport edge when their field is off-view
 * (only the name stays floating) and stagger into rows like bookmark
 * pins when several labels would overlap. Double-click a name to edit. */
export function MarkerBands({
  g,
  view,
  size,
  board,
  jump,
}: {
  g: NodeGraph;
  view: View;
  size: { width: number; height: number };
  board: Board;
  jump: (m: GuideMark) => void;
}) {
  // Single click brings the field into view; double-click edits. The
  // jump waits out the double-click window so editing does not jump.
  const pending = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(pending.current), []);
  const press = (m: GuideMark) => {
    clearTimeout(pending.current);
    pending.current = window.setTimeout(() => jump(m), 260);
  };
  const lines: { marker: GuideMark; horizontal: boolean; at: number; size: number }[] = [];
  for (const m of g.guides ?? []) {
    if (!m.axis.startsWith('F')) continue;
    const span = guideSpan(m);
    if (span.x1 !== undefined && m.axis !== 'FY') {
      const left = view.x + span.x1 * view.zoom,
        width = (span.x2! - span.x1) * view.zoom;
      lines.push({
        marker: m,
        horizontal: true,
        at: clamp(left + width / 2, 56, Math.max(56, size.width - 56)),
        size: width,
      });
    }
    if (span.y1 !== undefined && m.axis !== 'FX') {
      const top = view.y + span.y1 * view.zoom,
        height = (span.y2! - span.y1) * view.zoom;
      lines.push({
        marker: m,
        horizontal: false,
        at: clamp(top + height / 2, 14, Math.max(14, size.height - 14)),
        size: height,
      });
    }
  }
  // Stagger labels into rows (like bookmark pins) when they overlap.
  const labelAt = new Map<string, number>();
  for (const horizontal of [true, false]) {
    const placed: { from: number; to: number; row: number }[] = [];
    for (const line of lines.filter((l) => l.horizontal === horizontal)) {
      const half = Math.min(96, line.marker.title.length * 4 + 12) + 4;
      let row = 0;
      while (placed.some((p) => p.row === row && line.at + half > p.from && line.at - half < p.to)) row++;
      placed.push({ from: line.at - half, to: line.at + half, row });
      labelAt.set(line.marker.id + (line.horizontal ? ':x' : ':y'), Math.min(row, 6));
    }
  }
  return (
    <div className={s.bandLayer}>
      {g.guides?.flatMap((m) => {
        if (!m.axis.startsWith('F')) return [];
        const span = guideSpan(m);
        const out: ReactNode[] = [];
        const edit = (e: MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          clearTimeout(pending.current);
          board.editMark(m);
        };
        if (span.x1 !== undefined && m.axis !== 'FY') {
          const left = view.x + span.x1 * view.zoom,
            width = (span.x2! - span.x1) * view.zoom,
            row = labelAt.get(m.id + ':x') ?? 0;
          out.push(
            <div
              key={m.id + ':bx'}
              className={s.fieldBand}
              style={styleVars({ '--tint': m.color, left, width })}
            >
              <span
                className={s.fieldBandLabel}
                style={{ left: clamp(left + width / 2, 56, Math.max(56, size.width - 56)) - left, top: 26 + row * 20 }}
                {...tip(`${m.title} · Click to show field · Double-click to edit`)}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => press(m)}
                onDoubleClick={edit}
              >
                {m.title}
              </span>
            </div>
          );
        }
        if (span.y1 !== undefined && m.axis !== 'FX') {
          const top = view.y + span.y1 * view.zoom,
            height = (span.y2! - span.y1) * view.zoom,
            row = labelAt.get(m.id + ':y') ?? 0;
          out.push(
            <div
              key={m.id + ':by'}
              className={cx(s.fieldBand, s.fieldBandY)}
              style={styleVars({ '--tint': m.color, top, height })}
            >
              <span
                className={s.fieldBandLabel}
                style={{ top: clamp(top + height / 2, 14, Math.max(14, size.height - 14)) - top, left: 26 + row * 20 }}
                {...tip(`${m.title} · Click to show field · Double-click to edit`)}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => press(m)}
                onDoubleClick={edit}
              >
                {m.title}
              </span>
            </div>
          );
        }
        return out;
      })}
    </div>
  );
}
export function Markers({
  g,
  view,
  edit,
  board,
  locked,
  size,
  jump,
}: { size: { width: number; height: number }; jump: (m: GuideMark) => void } & MarkProps) {
  const [move, drag] = useState<{ id: string; axis: string; d: number; end?: boolean }>();
  const [hover, over] = useState('');
  function start(e: PointerEvent, m: GuideMark, axis: 'X' | 'Y', end = false) {
    if (e.button !== 0) return;
    atMouse(e);
    const horizontal = axis === 'X',
      coordinate = end ? (horizontal ? 'x2' : 'y2') : horizontal ? 'x' : 'y';
    const delta = (dx: number, dy: number) => Math.round((horizontal ? dx : dy) / view.zoom);
    gesture(
      e.nativeEvent,
      (dx, dy) => {
        if (!locked) drag({ id: m.id, axis, d: delta(dx, dy), end });
      },
      (did, ev) => {
        drag(undefined);
        if (ev.type === 'pointercancel') return;
        if (!did) jump(m);
        else if (!locked)
          edit((graph) => {
            const t = graph.guides!.find((a) => a.id === m.id)!;
            t[coordinate] = clamp(
              (t[coordinate] ?? 0) + delta(ev.clientX - e.clientX, ev.clientY - e.clientY),
              -1e7,
              1e7
            );
          }, false);
      },
      horizontal ? 'ew-resize' : 'ns-resize',
      3,
      () => drag(undefined)
    );
  }
  const occupied: { X: number[]; Y: number[] } = { X: [], Y: [] };
  const pin = (m: GuideMark, axis: 'X' | 'Y', end: boolean) => {
    const field = m.axis.startsWith('F');
    const horizontal = axis === 'X',
      key = end ? (horizontal ? 'x2' : 'y2') : horizontal ? 'x' : 'y',
      extent = horizontal ? size.width : size.height;
    const value =
      (m[key] ?? (horizontal ? m.x : m.y)) +
      (move?.id === m.id && move.axis === axis && !!move.end === end ? move.d : 0);
    const at = view[horizontal ? 'x' : 'y'] + value * view.zoom,
      near = at < 28,
      far = at > extent - 28;
    const show = hover === m.id || (move?.id === m.id && move.axis === axis);
    if (field) {
      // Field handles are dots on the edge line; off-view they disappear
      // entirely (only the band name stays floating, in MarkerBands).
      if (at < 0 || at > extent) return null;
      return (
        <div key={m.id + axis + (end ? '2' : '')} style={styleVars({ '--tint': m.color })}>
          {show && !end && (
            <span
              className={cx(horizontal ? s.vertical : s.horizontal, s.fieldLine)}
              style={horizontal ? { left: at } : { top: at }}
            />
          )}
          <button
            type="button"
            data-edge-marker={axis}
            data-board-control=""
            className={cx(s.fieldDot, !horizontal && s.fieldDotY)}
            style={horizontal ? { left: at, top: 11 } : { top: at, left: 11 }}
            {...tip(
              `${m.title} · ${axis}${end ? ' end' : ''} ${Math.round(value)} · Click to center, drag to move, right-click to edit`
            )}
            aria-label={`${axis}${end ? ' end' : ''} marker · ${m.title}`}
            onMouseEnter={() => over(m.id)}
            onMouseLeave={() => over('')}
            onContextMenu={(e) => board.markMenu(atMouse(e), m)}
            onPointerDown={(e) => start(e, m, axis, end)}
            onClick={(e) => {
              if (!e.detail) jump(m);
            }}
          >
            <span className={s.fieldDotCore} />
          </button>
        </div>
      );
    }
    const loc = clamp(at, 40, extent - 40);
    const lines = occupied[axis],
      row = lines.filter((q) => Math.abs(q - loc) < 69).length;
    lines.push(loc);
    const inset = Math.min(4, row) * 17;
    return (
      <div key={m.id + axis + (end ? '2' : '')} style={styleVars({ '--tint': m.color })}>
        {show && !end && (
          <span
            className={cx(horizontal ? s.vertical : s.horizontal, field && s.fieldLine)}
            style={horizontal ? { left: at } : { top: at }}
          />
        )}
        <button
          type="button"
          data-edge-marker={axis}
          data-board-control=""
          className={cx(s.pin, !horizontal && s.side, field && s.fieldPin)}
          style={horizontal ? { left: loc, top: inset } : { top: loc, left: inset }}
          {...tip(
            `${m.title} · ${axis}${end ? ' end' : ''} ${Math.round(value)} · Click to center, drag to move, right-click to edit`
          )}
          aria-label={`${axis}${end ? ' end' : ''} marker · ${m.title}`}
          onMouseEnter={() => over(m.id)}
          onMouseLeave={() => over('')}
          onContextMenu={(e) => board.markMenu(atMouse(e), m)}
          onPointerDown={(e) => start(e, m, axis, end)}
          onClick={(e) => {
            if (!e.detail) jump(m);
          }}
        >
          <b>{near ? '‹' : far ? '›' : field ? 'F' + axis : axis}</b>
          <span>{show ? Math.round(value) : m.title}</span>
        </button>
      </div>
    );
  };
  return (
    <div className={s.edges}>
      {g.guides?.flatMap((m) => {
        const field = m.axis.startsWith('F');
        const span = guideSpan(m);
        const out: ReactNode[] = [];
        for (const axis of ['X', 'Y'] as const) {
          if (!m.axis.includes(axis)) continue;
          out.push(pin(m, axis, false));
          if (
            field &&
            (axis === 'X'
              ? span.x1 !== undefined && m.axis !== 'FY'
              : span.y1 !== undefined && m.axis !== 'FX')
          )
            out.push(pin(m, axis, true));
        }
        return out;
      })}
    </div>
  );
}
export function Notes({
  g,
  view,
  edit,
  board,
  locked,
  moving,
  draw,
  folded,
}: MarkProps & { moving?: { ids: string[]; delta: XY }; draw: boolean; folded: Map<string, Region> }) {
  const [drag, set] = useState<{ id: string; x: number; y: number }>();
  function start(e: PointerEvent, a: GraphNote) {
    if (e.button !== 0 || locked || draw || (e.target as Element).closest('button')) return;
    atMouse(e);
    gesture(
      e.nativeEvent,
      (dx, dy) => set({ id: a.id, x: dx / view.zoom, y: dy / view.zoom }),
      (did, ev) => {
        set(undefined);
        if (!did || ev.type === 'pointercancel') return;
        edit((next) => {
          const t = next.notes!.find((n) => n.id === a.id)!;
          t.x += (ev.clientX - e.clientX) / view.zoom;
          t.y += (ev.clientY - e.clientY) / view.zoom;
        }, false);
      },
      'grabbing',
      3,
      () => set(undefined)
    );
  }
  return (
    <>
      {g.notes?.map((a) => {
        if (a.anchor && folded.has(a.anchor)) return null;
        const d =
          drag?.id === a.id ? drag : a.anchor && moving?.ids.includes(a.anchor) ? moving.delta : undefined;
        const x = a.x + (d?.x ?? 0),
          y = a.y + (d?.y ?? 0),
          target = a.anchor && g.nodes.find((n) => n.id === a.anchor);
        const handle = {
          'data-board-control': '',
          onPointerDown: (e: PointerEvent) => start(e, a),
          onDoubleClick: () => board.note(undefined, a),
          onContextMenu: (e: MouseEvent) => board.noteMenu(atMouse(e), a),
        };
        const style = styleVars({ left: x, top: y, '--tint': a.color });
        if (a.ink)
          return (
            <svg key={a.id} className={s.stroke} width="1" height="1" style={style} data-sketch="">
              <polyline
                {...handle}
                pointerEvents={draw ? 'none' : 'stroke'}
                strokeWidth={a.width}
                points={a.ink.join(' ')}
              />
            </svg>
          );
        const by = target && moving?.ids.includes(target.id) ? moving.delta : undefined;
        return (
          <div
            key={a.id}
            style={{ ...style, width: a.width }}
            {...handle}
            className={s.note}
            data-annotation=""
          >
            {target && (
              <svg width="1" height="1">
                <path d={`M 14 10 L ${target.x + 50 - x + (by?.x ?? 0)} ${target.y - y + (by?.y ?? 0)}`} />
              </svg>
            )}
            <div>
              <Icon name={a.anchor ? 'Pin' : 'StickyNote'} size={14} />
              <p>{a.text}</p>
              <button
                type="button"
                {...tip('Annotation options')}
                onClick={(e) => board.noteMenu(e.currentTarget, a)}
              >
                <Icon name="Ellipsis" size={15} />
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
