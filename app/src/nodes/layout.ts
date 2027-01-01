import { settings } from '@/studio/settings';
import { drawingSpec, isDrawing } from './draw/catalog';
import { SKETCH_HEIGHTS, sketchKinds } from './draw/sketch';
import { clamp } from '@/model/math';
import { activePaintPort, hasPaint, propertyPages, type PageMap, type PropertyPage } from './appearance';
import { dynamicExtraId, dynamicInputs, isBoundary, MAX_DYNAMIC_INPUTS, specFor } from './catalog';
import type { Control, GraphNode, NodeGraph, Port } from './types';

export interface XY {
  x: number;
  y: number;
}
export interface View extends XY {
  zoom: number;
}
export interface Socket {
  id: string;
  port: string;
  side: 'in' | 'out';
}
export const WIDTH = 210,
  HEADER = 31,
  ROW = 27,
  PAD = 6;
type FieldRow =
  | { part: 'field'; field: Control }
  | { part: 'input' | 'output'; port: Port }
  | { part: 'pages'; choices: PropertyPage[]; active: PropertyPage }
  | { part: 'inherited' }
  | { part: 'pins' }
  | { part: 'action' }
  | { part: 'dynamic' }
  | { part: 'fields'; index: number }
  | { part: 'fields-add' }
  | { part: 'section'; title: string }
  | { part: 'sketch' };
export const finishPages: PropertyPage[] = [
  { name: 'Finish', keys: ['shading', 'color', 'roughness', 'metallic', 'opacity', 'radiance', 'glow'] },
  { name: 'Maps', keys: ['base', 'alpha', 'normal', 'height', 'rough', 'metal', 'ao', 'emit'] },
  {
    name: 'Coat',
    keys: ['coat', 'polish', 'sheen', 'ior', 'transmit', 'thickness', 'normalScale', 'bump', 'occlusion'],
  },
];
export const junction = (n: GraphNode) => n.kind === 'relay' && !!n.collapsed;
export const relayWidth = 42;
export const cardMinWidth = 150,
  cardMaxWidth = 560;
export const cardWidth = (n: GraphNode) =>
  junction(n) ? relayWidth : clamp(n.w ?? WIDTH, cardMinWidth, cardMaxWidth);
function applySecClosed(n: GraphNode, rows: FieldRow[]): FieldRow[] {
  const closed = n.secClosed;
  if (!closed?.length) return rows;
  const folded = new Set(closed),
    out: FieldRow[] = [];
  let current: string | undefined, skipping = false;
  for (const row of rows) {
    if (row.part === 'section') {
      current = row.title;
      skipping = folded.has(current);
      out.push(row);
      continue;
    }
    const sec =
      row.part === 'input' || row.part === 'output' ? row.port.section : row.part === 'field' ? row.field.section : undefined;
    if (sec === undefined) {
      current = undefined;
      skipping = false;
    } else if (sec !== current) {
      current = sec;
      skipping = folded.has(sec);
    }
    if (!skipping) out.push(row);
  }
  return out;
}
export function cardRows(n: GraphNode, pages?: PageMap): FieldRow[] {
  return applySecClosed(n, cardRowsOpen(n, pages));
}
function cardRowsOpen(n: GraphNode, pages?: PageMap): FieldRow[] {
  if (n.collapsed) return [];
  const spec = specFor(n);
  const withSections = <T extends object>(rows: T[], sectionOf: (r: T) => string | undefined): (T | { part: 'section'; title: string })[] => {
    const out: (T | { part: 'section'; title: string })[] = [];
    let current: string | undefined;
    for (const row of rows) {
      const sec = sectionOf(row);
      if (sec && sec !== current) {
        current = sec;
        out.push({ part: 'section', title: sec });
      } else if (!sec) current = undefined;
      out.push(row);
    }
    return out;
  };
  const inputs = withSections(
    spec.inputs.map((port) => ({ part: 'input' as const, port })),
    (r) => r.port.section
  );
  const controls = withSections(
    spec.controls.map((field) => ({ part: 'field' as const, field })),
    (r) => r.field.section
  );
  const outputs = withSections(
    spec.outputs.map((port) => ({ part: 'output' as const, port })),
    (r) => r.port.section
  );
  if (isBoundary(n) || n.kind === 'assetInput' || n.component) return [...inputs, ...outputs] as FieldRow[];
  const drawing = drawingSpec(n.kind);
  if (drawing || n.kind === 'pbrSurface') {
    const choices = drawing?.pages ?? finishPages;
    const active = choices.find((p) => p.name === pages?.get(n.id)) ?? choices[0];
    const rows: FieldRow[] = choices.length > 1 ? [{ part: 'pages', choices, active }] : [];
    for (const id of active.keys) {
      const row =
        inputs.find((r) => r.part === 'input' && r.port.id === id) ??
        controls.find((r) => r.part === 'field' && r.field.id === id);
      if (row) rows.push(row);
    }
    if (sketchKinds.has(n.kind))
      rows.splice(rows[0]?.part === 'pages' ? 1 : 0, 0, { part: 'sketch' as const });
    return [...rows, ...outputs];
  }
  if (hasPaint(n)) {
    const choices = propertyPages(n);
    const active = choices.find((p) => p.name === pages?.get(n.id)) ?? choices[0];
    const firstInput = inputs.find((r) => r.part === 'input'),
      firstField = controls.find((r) => r.part === 'field');
    const rows: FieldRow[] = [
      ...(firstInput ? [firstInput] : []),
      ...(firstField ? [firstField] : []),
    ] as FieldRow[];
    if (active) {
      rows.push({ part: 'pages', choices, active });
      for (const id of active.keys) {
        const row =
          inputs.find((r) => r.part === 'input' && r.port.id === id) ??
          controls.find((r) => r.part === 'field' && r.field.id === id);
        if (row) rows.push(row);
      }
    } else rows.push({ part: 'inherited' });
    return [...rows, ...outputs];
  }
  const dynMeta = dynamicInputs[n.kind];
  const rows = [
    ...inputs.filter((r) => r.part === 'section' || (r.part === 'input' && r.port.type === 'layer')),
    ...controls,
    ...inputs.filter((r) => r.part === 'input' && r.port.type !== 'layer'),
    ...outputs,
  ] as FieldRow[];
  // The open dotted socket row: it sits below the last dynamic extra
  // until that side is full. Bundle Output never gets one — its outputs
  // are generated from the bundle.
  const dynCount = Math.max(0, Math.min(MAX_DYNAMIC_INPUTS, Math.floor(n.dyn ?? 0) || 0));
  if (dynMeta && n.kind !== 'bundleOut' && dynCount < MAX_DYNAMIC_INPUTS) {
    if (dynMeta.outputs) rows.push({ part: 'dynamic' });
    else {
      const anchor =
        dynCount > 0 ? dynamicExtraId(dynMeta, dynCount - 1) : spec.inputs[dynMeta.at - 1]?.id;
      const at = anchor ? rows.findIndex((r) => r.part === 'input' && r.port.id === anchor) : -1;
      if (at >= 0) rows.splice(at + 1, 0, { part: 'dynamic' });
      else {
        const first = rows.findIndex((r) => r.part === 'input');
        rows.splice(first >= 0 ? first : rows.length, 0, { part: 'dynamic' });
      }
    }
  }
  if (n.kind === 'cloth') rows.splice(2, 0, { part: 'pins' });
  if (['data', 'media', 'file'].includes(n.kind)) rows.push({ part: 'action' });
  // Field operations on any node whose main output is geometry or volume.
  if (spec.outputs.some((p) => p.type === 'geometry' || p.type === 'volume'))
    rows.push(
      ...(n.fieldOps ?? []).map((_, index) => ({ part: 'fields' as const, index })),
      { part: 'fields-add' as const }
    );
  if (sketchKinds.has(n.kind)) {
    const at = rows.findIndex(
      (r) => r.part !== 'section' && !(r.part === 'input' && r.port.type === 'layer')
    );
    rows.splice(at === -1 ? 0 : at, 0, { part: 'sketch' as const });
  }
  return rows;
}
export const fieldPreview = (n: GraphNode) =>
  ['imageMap', 'rampMap', 'monoMap', 'normalMap', 'packMap'].includes(n.kind) ||
  n.kind === 'fluidOut' ||
  n.kind === 'volumeOut' ||
  n.kind === 'volumeSlice';
/** Rendered height of the gizmo pose control block per gizmo node kind:
 * pad/dial/track plus the keyframe diamond row and axis labels, gaps
 * included. Mirrors the fixed heights in NodeCard.module.css; the default
 * covers the plain XY pad node. */
const poseHeights: Partial<Record<string, number>> = {
  gizmoDial: 74,
  gizmoLinear: 38,
  gizmoXYZ: 110,
  gizmoTransform: 110,
};
/** Per-row rendered heights, parallel to cardRows. Every row is ROW tall
 * except gizmo pose rows, whose pads/dials render as blocks. */
export function rowHeights(n: GraphNode, pages?: PageMap): number[] {
  return cardRows(n, pages).map((row) =>
    row.part === 'sketch'
      ? (SKETCH_HEIGHTS[n.kind] ?? ROW * 4)
      : row.part === 'field' && row.field.id === 'pose'
        ? (poseHeights[n.kind] ?? 86)
        : row.part === 'fields'
          ? ROW * 2 + 4
          : ROW
  );
}
export function cardHeight(n: GraphNode, pages?: PageMap) {
  if (n.collapsed) return HEADER;
  const extra =
    isBoundary(n) || n.kind === 'assetInput'
      ? n.slots?.length
        ? 1
        : 2
      : fieldPreview(n) || isDrawing(n.kind)
        ? 3
        : 0;
  return HEADER + PAD * 2 + rowHeights(n, pages).reduce((sum, h) => sum + h, 0) + extra * ROW;
}
/** A live cable on another page docks at the page bar. An input that is
 * bypassed by the current style docks at Style and is drawn as a dashed line. */
export function portAt(n: GraphNode, s: Socket, pages?: PageMap) {
  // A reroute is a dot: both sockets sit at its centre, so cables attach
  // from any direction instead of only left-to-right through a card.
  if (n.kind === 'relay')
    return { x: n.x + cardWidth(n) / 2, y: n.y + cardHeight(n, pages) / 2, parked: false };
  const side = s.side === 'out' ? 'output' : 'input';
  const rows = cardRows(n, pages);
  let index = rows.findIndex((row) => row.part === side && row.port.id === s.port);
  if (isBoundary(n) && s.port === '') index = rows.length;
  const parked = s.side === 'in' && !activePaintPort(n, s.port);
  if (index === -1 && !n.collapsed && hasPaint(n)) index = parked ? 1 : 2;
  if (index === -1 && !n.collapsed && (isDrawing(n.kind) || n.kind === 'pbrSurface')) index = 0;
  const heights = rowHeights(n, pages);
  const self = heights[index] ?? ROW;
  const before = heights.slice(0, Math.max(0, index)).reduce((sum, h) => sum + h, 0);
  return {
    x: n.x + (s.side === 'out' ? cardWidth(n) : 0),
    y: n.y + (n.collapsed ? HEADER / 2 : HEADER + PAD + before + self / 2),
    parked,
  };
}
export function cablePoints(a: XY, b: XY, aFree = false, bFree = false): [XY, XY, XY, XY] {
  if (settings().cables === 'Straight') return [a, a, b, b];
  const d = clamp(Math.abs(b.x - a.x) * 0.5 + (a.x > b.x ? 60 : 0), 32, 230);
  let c1 = { x: a.x + d, y: a.y };
  let c2 = { x: b.x - d, y: b.y };
  if (aFree || bFree) {
    // A reroute dot has no fixed facing: its handle leaves/arrives along
    // the wire direction, so cables reach it from any angle (360°).
    const dist = Math.hypot(b.x - a.x, b.y - a.y),
      len = clamp(dist * 0.35, 26, 130),
      ux = dist > 0.001 ? (b.x - a.x) / dist : 1,
      uy = dist > 0.001 ? (b.y - a.y) / dist : 0;
    if (aFree) c1 = { x: a.x + ux * len, y: a.y + uy * len };
    if (bFree) c2 = { x: b.x - ux * len, y: b.y - uy * len };
  }
  return [a, c1, c2, b];
}
export function cable(a: XY, b: XY, aFree = false, bFree = false) {
  if (settings().cables === 'Straight') return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
  if (!aFree && !bFree && a.x - b.x > 155 && b.y - a.y > 155) {
    const y = a.y + (b.y - a.y) * 0.51;
    return `M${a.x} ${a.y} C${a.x + 36} ${a.y},${a.x + 39} ${y},${a.x} ${y} H${b.x} C${b.x - 36} ${y},${b.x - 36} ${b.y},${b.x} ${b.y}`;
  }
  const [p0, c1, c2, p1] = cablePoints(a, b, aFree, bFree);
  return `M ${p0.x} ${p0.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p1.x} ${p1.y}`;
}
export function fit(nodes: GraphNode[], width: number, height: number, exact = false, pages?: PageMap): View {
  if (!nodes.length) return { x: width / 2 - WIDTH / 2, y: height / 2 - 80, zoom: 1 };
  const x = Math.min(...nodes.map((n) => n.x)),
    y = Math.min(...nodes.map((n) => n.y));
  const w = Math.max(...nodes.map((n) => n.x + cardWidth(n))) - x,
    h = Math.max(...nodes.map((n) => n.y + cardHeight(n, pages))) - y;
  const padding = height < 205 ? 12 : height < 310 ? 26 : 36;
  const zoom = clamp(
    Math.min((width - (width < 570 ? 62 : 54)) / w, (height - padding) / h),
    exact ? 0.08 : 0.35,
    1.12
  );
  return {
    zoom,
    x: Math.round(width / 2 - (x + w / 2) * zoom),
    y: Math.round(height / 2 - (y + h / 2) * zoom),
  };
}
export function worldPoint(view: View, px: number, py: number) {
  return { x: (px - view.x) / view.zoom, y: (py - view.y) / view.zoom };
}
export function placeNode(g: NodeGraph, n: GraphNode, at: XY, pages?: PageMap) {
  const w = WIDTH + 54,
    h = cardHeight(n, pages) + 28;
  const candidates: XY[] = [];
  for (let y = -5; y <= 5; y++)
    for (let x = -5; x <= 5; x++)
      candidates.push({ x: Math.round(at.x + x * w), y: Math.round(at.y + y * h) });
  const score = (p: XY) => Math.hypot(p.x - at.x, (p.y - at.y) * 1.25) + (p.x < at.x ? 4 : 0);
  const free = candidates
    .sort((a, b) => score(a) - score(b))
    .find(
      (p) =>
        !g.nodes.some(
          (o) => Math.abs(o.x - p.x) < WIDTH + 23 && o.y < p.y + h && o.y + cardHeight(o, pages) + 25 > p.y
        )
    );
  Object.assign(n, free ?? at);
}

/** A legacy card or an As is output may have been placed above another
 * node before it had extra paint rows. Open room down that column in the
 * view only. Deliberate overlaps (including duplicated nodes) stay in place. */
export function spacePaintCards(nodes: GraphNode[], pages?: PageMap) {
  const grows = (n: GraphNode) =>
    hasPaint(n) ||
    isDrawing(n.kind) ||
    n.kind === 'pbrSurface' ||
    specFor(n).inputs.some((p) => p.optional || p.type === 'collider');
  if (!nodes.some(grows)) return nodes;
  const stacks: { x: number; minY: number; bottom: number }[] = [];
  const display = new Map<string, GraphNode>();
  for (const node of [...nodes].sort((a, b) => a.y - b.y)) {
    let y = node.y;
    for (const above of stacks)
      if (node.y >= above.minY && Math.abs(node.x - above.x) < WIDTH && y < above.bottom + 18)
        y = above.bottom + 18;
    const displaced = y !== node.y;
    if (displaced) display.set(node.id, { ...node, y });
    if (displaced || (grows(node) && !node.collapsed)) {
      const height = cardHeight(node, pages);
      const compact = grows(node) ? HEADER + PAD * 2 + ROW * (hasPaint(node) ? 3 : 5) : height;
      stacks.push({ x: node.x, minY: node.y + compact, bottom: y + height });
    }
  }
  return display.size ? nodes.map((n) => display.get(n.id) ?? n) : nodes;
}

/** Rearrange the untouched starter on narrow phones, without changing the project. */
export function narrowStarter(nodes: GraphNode[]) {
  if (
    nodes.length !== 3 ||
    nodes[0].kind !== 'ref' ||
    nodes[1].kind !== 'math' ||
    nodes[2].kind !== 'set' ||
    nodes[0].x !== 0 ||
    nodes[0].y !== 0 ||
    nodes[1].x !== 290 ||
    nodes[1].y !== 102 ||
    nodes[2].x !== 580 ||
    nodes[2].y !== 0
  )
    return nodes;
  return [nodes[0], { ...nodes[1], x: 0, y: 244 }, { ...nodes[2], x: 264, y: 63 }];
}
