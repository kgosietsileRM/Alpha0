import { magnetKey } from '@/puppet/types';
import { boneTrack, channel } from '@/flat/rig';
import { sceneFrame } from '@/nodes/runtime';
import { ownerOf } from '@/nodes/graph';
import { $, q } from '@/app/dom';
import { syncVertical } from '@/app/workspace';
import { inGroup, paintPreview } from '@/engine/compositor';
import { updateMeter } from '@/engine/transport';
import { defVal, modes } from '@/model/constants';
import { clamp, pad, rnd } from '@/model/math';
import { animated, groupChannels } from '@/model/tracks';
import { type Layer, type Mode } from '@/model/types';
import { fixF, scene } from '@/state/access';
import { editor, patchUI, readUI } from '@/state/editor';
import { timelineVisible } from '@/state/view';
import { create } from 'zustand';

export interface Row {
  id: string;
  p?: string;
  expanded?: boolean;
  wave?: boolean;
  ht: number;
  top: number;
}
export interface Axis {
  pad: number;
  tail: number;
  resizing?: boolean;
  px: number;
  width: number;
  avail: number;
  height: number;
  rh: number;
  step: number;
  rows: Row[];
  rowsHeight: number;
  start: number;
  end: number;
  manyKeys: boolean;
  windowLeft: number;
  windowRight: number;
  drawFrom: number;
  drawTo: number;
}
export const useViewport = create<Axis>(() => ({
  pad: 12,
  tail: 68,
  px: 7,
  width: 920,
  avail: 920,
  height: 300,
  rh: 32,
  step: 12,
  rows: [],
  rowsHeight: 0,
  start: 0,
  end: 0,
  manyKeys: false,
  windowLeft: -420,
  windowRight: 1340,
  drawFrom: 0,
  drawTo: 0,
}));
export const viewport = useViewport.getState;
export const pxAt = (f: number, metrics = viewport()) => metrics.pad + f * metrics.px;
const frameAt = (x: number) => (x - viewport().pad) / viewport().px;
const pointerX = (e: MouseEvent) =>
  e.clientX - $('lanes').getBoundingClientRect().left + $('lanes').scrollLeft;
export const pointerFrame = (e: MouseEvent, round = true) =>
  round ? fixF(frameAt(pointerX(e))) : frameAt(pointerX(e));
export function layerMatches(l: Layer) {
  if (readUI().hideShy && l.shy) return false;
  if (readUI().isolate && !readUI().isolate!.includes(l.id)) return false;
  if (!readUI().layerQ && inGroup(l, scene(), (o) => !o.open)) return false;
  if (readUI().layerQ && !l.name.toLowerCase().includes(readUI().layerQ.toLowerCase())) return false;
  switch (readUI().layerFilter) {
    case 'animated':
      return animated(l).length || l.cels;
    case 'selected':
      return readUI().sel.includes(l.id);
    case 'unlocked':
      return !l.lock;
    case 'draw':
      return !!l.cels;
    case 'fx':
      return l.fx.length;
    case 'audio':
      return l.type === 'audio';
    case 'solo':
      return !!l.solo;
    case 'visible':
      return !l.hidden;
  }
  return true;
}

function buildRows() {
  let result: Row[] = [],
    sc = scene();
  // Live, unkeyed channels belong on the timeline too. Use the graph's
  // bindings so a bypass or trim does not make the row disappear.
  const bindings = new Map<string, Set<string>>();
  for (const g of sceneFrame(sc, readUI().frame).graphs.values())
    for (const { layer, key } of g.drivers) {
      let keys = bindings.get(layer);
      if (!keys) bindings.set(layer, (keys = new Set()));
      keys.add(key);
    }
  for (let l of sc.layers) {
    if (!layerMatches(l)) continue;
    let dope = readUI().mode === 'dope',
      expanded = dope && l.type !== 'group' ? !l.dopeClosed : l.open;
    result.push({ id: l.id, ht: 0, top: 0, expanded, wave: l.type === 'audio' });
    if (expanded && l.skeleton && readUI().rigLayer === l.id) {
      const tracks = animated(l).filter(boneTrack);
      const contacts = (l.skeleton.magnets ?? []).filter((m) => m.span).map((m) => magnetKey(m, 'gain'));
      for (const p of new Set([
        ...contacts,
        ...(tracks.length ? tracks : l.skeleton.bones.map((b) => channel(b))),
        ...[...(bindings.get(l.id) ?? [])].filter(boneTrack),
      ]))
        result.push({ id: l.id, ht: 0, top: 0, p });
      continue;
    }
    if (expanded && (l.type !== 'group' || animated(l).length || bindings.has(l.id))) {
      let common = l.space
        ? l.space.role === 'World'
          ? ['ambient3', 'fog3', 'exposure3']
          : [
              'x',
              'z',
              'rx',
              'ry',
              'rot',
              ...(l.space.role === 'Camera'
                ? ['lens', 'zoom']
                : l.space.role === 'Light'
                  ? ['power3']
                  : ['sx', 'sz']),
            ]
        : l.type === 'audio'
          ? ['level', 'pan']
          : l.type === 'camera'
            ? ['x', 'zoom', 'rot', 'shake']
            : ['x', 'sx', 'rot', 'opacity'];
      let channels =
        l.show?.length && readUI().mode === 'timeline'
          ? l.show
          : dope
            ? animated(l)
            : readUI().mode === 'comp'
              ? [...new Set([...common, ...animated(l)])]
              : animated(l).length
                ? animated(l)
                : common;
      if (!dope) {
        if (l.reveal === 'modified')
          channels = Object.keys(l.props).filter(
            (p) => l.props[p].v !== (defVal[p] || 0) || l.props[p].keys.length
          );
        if (l.reveal === 'all')
          channels = [...new Set([...common, 'ax', 'skew', 'z', ...Object.keys(l.props)])];
        if (l.reveal === 'animated') channels = animated(l);
      }
      channels = groupChannels(l, [...(l.favs || []), ...channels, ...(bindings.get(l.id) ?? [])]);
      channels = channels.filter((p) => !boneTrack(p) && l.props[p]?.control !== 'fixed');
      if (l.skeleton && l.type !== 'group' && !channels.length && !dope && l.reveal !== 'animated')
        channels = common;
      for (let p of channels) result.push({ id: l.id, ht: 0, top: 0, p });
    }
  }
  return result;
}

export function measureRows() {
  const lanes = $('lanes');
  const rows = buildRows();
  const rh = readUI().height || clamp(Math.floor((lanes.clientHeight - 2) / 9.1), 25, 46);
  let rowsHeight = 0;
  for (const row of rows) {
    row.top = rowsHeight;
    row.ht = row.p
      ? Math.max(23, rh - 3)
      : readUI().layerHeights[row.id] || (row.wave ? Math.round(rh * 1.18) : rh);
    rowsHeight += row.ht;
  }
  const manyKeys = scene().layers.some(
    (l) => (l.cels?.length ?? 0) > 600 || Object.values(l.props).some((t) => t.keys.length > 600)
  );
  const next = { ...viewport(), rows, rh, rowsHeight, manyKeys };
  useViewport.setState({ ...next, ...rowWindow(next, true) });
}
/** Overscan both axes to keep scrubbing responsive on long scenes. */
function rowWindow(metrics: Axis, force = false) {
  const { rows } = metrics;
  const { scrollLeft: x, scrollTop: y, clientWidth: w, clientHeight: h } = $('lanes');
  if (!rows.length) return force ? { start: 0, end: 0 } : undefined;
  if (
    !force &&
    (!metrics.manyKeys || (x > metrics.windowLeft + 40 && x + w < metrics.windowRight - 40)) &&
    (rows.length < 56 || (y > metrics.drawFrom + 60 && y + h < metrics.drawTo - 60))
  )
    return;
  const virtual = rows.length >= 56;
  const start = virtual
    ? Math.max(
        0,
        rows.findIndex((t) => t.top + t.ht > y - 320)
      )
    : 0;
  const after = virtual ? rows.findIndex((t) => t.top > y + h + 320) : -1;
  const end = after < 0 ? rows.length : after;
  return {
    start,
    end,
    windowLeft: x - 420,
    windowRight: x + w + 420,
    drawFrom: start ? rows[start].top : -999,
    drawTo: end < rows.length ? rows[end].top : Infinity,
  };
}

function calcStep(px: number) {
  let fps = Math.round(scene().fps),
    req = 61 / px;
  if (readUI().units !== 'frames') {
    return (
      [1, 2, 3, 4, 5, 6, 8, 10, 12, 15]
        .filter((a) => fps % a === 0 && a < fps)
        .concat([1, 2, 3, 5, 10, 15, 20, 30, 60, 120, 300, 600, 1200, 3600].map((m) => m * fps))
        .find((v) => v >= req) || 3600 * fps
    );
  }
  return (
    [1, 2, 5, 10, 12, 15, 20, 25, 30, 40, 50, 60, 100, 150, 200, 300, 500, 1000, 2000, 5000, 10000].find(
      (v) => v >= req
    ) || 20000
  );
}

export function rulerText(f: number) {
  let v = f + (scene().start || 0),
    fps = Math.round(scene().fps);
  return readUI().units === 'frames'
    ? v + ''
    : readUI().units === 'seconds'
      ? rnd(v / scene().fps, 2) + 's'
      : pad(Math.floor(v / fps)) + ':' + pad(v % fps);
}

export function zToSlider() {
  return readUI().mode === 'sheet'
    ? Math.round(((readUI().xZoom - 0.7) / 1.6) * 100)
    : Math.round((100 * Math.log(readUI().zoom)) / Math.log(maxZoom()));
}

export function sliderToZ(a: number) {
  return readUI().mode === 'sheet' ? 0.7 + (a / 100) * 1.6 : maxZoom() ** (a / 100);
}

export function maxZoom(avail = viewport().avail) {
  return Math.max(2, Math.min(48, (scene().n * 96) / Math.max(1, avail)));
}

export function syncOverview() {
  if ($('overview-window')) {
    let el = $('overview-window');
    el.style.width = (100 * viewport().avail) / viewport().width + '%';
    el.style.left = ($('lanes').scrollLeft / viewport().width) * 100 + '%';
    $('overview-now').style.left = (readUI().frame / scene().n) * 100 + '%';
  }
}

export function syncScroll() {
  const { scrollLeft: x, scrollTop: y } = $('lanes');
  if (readUI().mode !== 'graph' && readUI().mode !== 'sheet') {
    const window = rowWindow(viewport());
    if (window) useViewport.setState(window);
  }
  syncVertical();
  $('ruler-inner').style.transform = `translateX(${-x}px)`;
  if (readUI().mode !== 'graph') $('layer-list').style.transform = `translateY(${-y}px)`;
  $('playline').style.setProperty('--scroll', x + 'px');
  $('needle').style.transform = `translateX(${pxAt(readUI().frame) - x}px)`;
  syncOverview();
}

export function scrollToLayer(id: string) {
  let a = viewport().rows.find((r) => r.id === id);
  if (!a) return;
  if (a.top < $('lanes').scrollTop) $('lanes').scrollTop = a.top;
  else if (a.top + a.ht > $('lanes').scrollTop + $('lanes').clientHeight)
    $('lanes').scrollTop = a.top + a.ht - $('lanes').clientHeight;
}

export function updateNeedle(follow = false) {
  if (!timelineVisible(readUI())) return;
  let x = pxAt(readUI().frame),
    s = $('lanes').scrollLeft,
    w = $('lanes').clientWidth;
  if (follow && (!editor().playing || readUI().autoScroll) && (x - s > w - 6 || x - s < 5)) {
    $('lanes').scrollLeft = x - w * (editor().playing ? (editor().direction === 1 ? 0.12 : 0.85) : 0.5);
    s = $('lanes').scrollLeft;
  }
  $('needle').style.transform = `translateX(${x - s}px)`;
  let prev = $('ruler-inner').querySelector('.beside-head');
  if (prev) prev.classList.remove('beside-head');
  let f = Math.round(readUI().frame / viewport().step) * viewport().step;
  if (Math.abs(f - readUI().frame) * viewport().px < 5)
    q(`[data-label="${f}"]`, $('ruler-inner'))?.classList.add('beside-head');
  syncOverview();
}

export function updateTime(follow = false) {
  if (editor().playing) updateMeter();
  paintPreview();
  if (readUI().mode === 'sheet') updateSheetFrame(follow);
  else if (!['nodes', 'edit'].includes(readUI().mode)) updateNeedle(follow);
}

export function updateSheetFrame(follow = false) {
  if (!follow || !timelineVisible(readUI())) return;
  const el = $('xsheet'),
    ht = Math.round(28 * readUI().xZoom),
    pos = readUI().frame * ht;
  if (pos < el.scrollTop || pos + ht + 40 > el.scrollTop + el.clientHeight)
    el.scrollTop = Math.max(0, pos - el.clientHeight * 0.4);
}
/** DOM geometry is measured only on layout changes. The renderer subscribes to the result. */
export function measureTimeline(drag?: Pick<Axis, 'px' | 'width'>) {
  if (!timelineVisible(readUI()) || ['sheet', 'nodes', 'edit'].includes(readUI().mode)) return;
  const lane = $('lanes');
  // A reveal command can run just before React commits the new grid.
  if (!lane.clientWidth) return;
  const avail = Math.max(70, lane.clientWidth);
  const zoom = clamp(readUI().zoom, 1, maxZoom(avail));
  if (!drag && zoom !== readUI().zoom) patchUI({ zoom });
  // Fit leaves a real drop zone beyond the end, even with no horizontal scroll.
  const pad = viewport().pad;
  const tail = Math.round(clamp(avail * 0.072, clamp(avail * 0.22, 27, 64), 100));
  const px = drag?.px ?? ((avail - pad - tail) * zoom) / scene().n;
  // While dragging keep both the scale and the original scroll extent stable.
  const width = Math.max(drag?.width ?? 0, Math.floor(pad + tail + px * scene().n + 0.001));
  const step = calcStep(px);
  useViewport.setState({ avail, tail, px, width, step, resizing: !!drag, height: lane.clientHeight });
  // Set the scroll extent before pivoting the zoom, without waiting for a commit.
  $('tracks').style.width = width + 'px';
  if (readUI().mode !== 'graph') measureRows();
  syncScroll();
  updateNeedle();
}

export function zoomTo(z: number, pivot: number | null = null) {
  if (readUI().mode === 'sheet') {
    patchUI({ xZoom: clamp(z, 0.7, 2.3) });
    updateSheetFrame(true);
  } else {
    let anchor = pivot ?? clamp(pxAt(readUI().frame) - $('lanes').scrollLeft, 0, viewport().avail),
      f = frameAt(anchor + $('lanes').scrollLeft);
    patchUI({ zoom: clamp(z, 1, maxZoom()) });
    measureTimeline();
    $('lanes').scrollLeft = pxAt(f) - anchor;
    syncScroll();
  }
}

export function snapPoint(f: number, ignore: string[] = [], excludePlay = false) {
  let ff = Math.round(f);
  if (!readUI().snap || f > scene().n + 0.5) return ff;
  let all = [];
  if (readUI().snapPlayhead && !excludePlay) all.push(readUI().frame);
  if (readUI().snapMarkers) for (let m of scene().markers) all.push(m.f);
  for (let l of scene().layers) {
    if (ignore.includes(l.id)) continue;
    if (readUI().snapKeys) {
      for (let k of animated(l)) for (let p of l.props[k].keys) all.push(p.f);
      if (l.cels) all.push(...l.cels.map((c) => c.f));
    }
    if (readUI().snapEdges) all.push(l.in, l.out);
  }
  let dist = 5.5 / viewport().px,
    found = ff;
  for (let n of all)
    if (n >= 0 && n <= scene().n && Math.abs(n - f) < dist) {
      found = n;
      dist = Math.abs(n - f);
    }
  return found;
}

export function setMode(name: string) {
  if (!Object.hasOwn(modes, name)) return;
  if (name === 'nodes') patchUI({ nodeOwner: ownerOf(scene(), readUI().sel[0])?.id ?? readUI().nodeOwner });
  if (name === 'edit') patchUI({ drawer: null, uiMode: 'studio', timelineOpen: true });
  editor().setMode(name as Mode);
  $('layer-list').style.transform = '';
  $('layers').scrollTop = 0;
  $('lanes').scrollTop = 0;
  if (name === 'sheet') updateSheetFrame(true);
  else if ($('lanes').clientWidth) {
    measureTimeline();
    updateNeedle(true);
  }
}
