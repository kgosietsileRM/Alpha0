import { settings } from '@/studio/settings';
import { say } from '@/app/overlays';
import { companions } from '@/reel/ops';
import { fitContact } from '@/puppet/time';
import { cancelPose } from '@/puppet/edit';
import { $, eventTarget, qa } from '@/app/dom';
import { gesture } from '@/app/gesture';
import { revealSection } from '@/app/inspector';
import { closePop } from '@/app/overlays';
import {
  canSplit,
  cleanTimes,
  selectedKeys,
  moveClip,
  split,
  stretchLayer,
  toggleKey,
  trim,
} from '@/commands/edit';
import { run } from '@/commands/registry';
import { paintOverlay, paintPreview, setParent } from '@/engine/compositor';
import { go, pause } from '@/engine/transport';
import { curve } from '@/model/interpolate';
import { clamp, copy, rnd } from '@/model/math';
import { celEnd, isCel, newDrawing, putCel } from '@/model/tracks';
import { type DrawingLayer, type Layer } from '@/model/types';
import { L, celAt, clock, cur, editable, fixF, scene } from '@/state/access';
import { editor, patchUI, readUI, resetSelection, selectLayer } from '@/state/editor';
import { assertEditable, begin, commit, mutate } from '@/state/history';
import { dragTangent, graphDrag } from '@/timeline/geometry';
import { growScene, heldFrames, includeTime, MAX_FRAMES, resizeScene } from './duration';
import { timeDrag } from './timeDrag';
import {
  maxZoom,
  measureTimeline,
  pointerFrame,
  pxAt,
  snapPoint,
  syncScroll,
  viewport,
  zoomTo,
} from '@/timeline/viewport';

export function quickSelection() {
  measureTimeline();
  paintOverlay();
}

function keyDownOnLane(e: PointerEvent, el: HTMLElement, l?: Layer) {
  if (!l) return;
  if (l.lock) {
    if (!editor().playing) go(Number(el.dataset.key), false);
    return;
  }
  let f = Number(el.dataset.key),
    ks = el.dataset.props!.split(','),
    hit = readUI().keys.some((x) => x.l === l.id && x.f === f && ks.includes(x.p)),
    add = e.shiftKey || e.ctrlKey || e.metaKey;
  if (hit && !add && readUI().mode === 'graph' && readUI().keys.some((t) => !ks.includes(t.p))) {
    hit = false;
  }
  if (!hit && !add) resetSelection('key');
  patchUI({ focus: 'key', sel: [l.id, ...(add ? readUI().sel.filter((x) => x !== l.id) : [])], prop: ks[0] });
  if (!hit) {
    patchUI({ keys: [...readUI().keys, ...ks.map((p) => ({ l: l.id, p, f }))] });
  } else if (add)
    patchUI({ keys: readUI().keys.filter((x) => x.l !== l.id || x.f !== f || !ks.includes(x.p)) });
  const sc = scene(),
    a = selectedKeys().map((t) => ({ ...t, layer: L(t.l)! })),
    before = a.map((t) => t.key.v),
    graph = readUI().mode === 'graph';
  if (!a.length) {
    quickSelection();
    return;
  }
  const min = Math.min(...a.map((t) => t.f)),
    max = Math.max(...a.map((t) => t.f)),
    ends = new Map(a.map(({ layer }) => [layer, layer.out] as const)),
    g = graphDrag.geometry!;
  timeDrag(
    e,
    (delta, dy, ev) => {
      const df = clamp(
        (ev.altKey ? Math.round(f + delta) : snapPoint(f + delta, readUI().sel)) - f,
        -min,
        MAX_FRAMES - 1 - max
      );
      for (const [layer, out] of ends) layer.out = out;
      for (let [i, t] of a.entries()) {
        t.key.f = t.f + df;
        if (df > 0) includeTime(sc, t.layer, t.key.f + 1);
        if (graph && !ev.shiftKey && !readUI().graph.speed) {
          let geo = g.domains[t.p];
          if (geo) t.key.v = rnd(geo.v(geo.y(before[i]) + dy));
        } else if (graph && readUI().graph.speed && !ev.shiftKey) {
          let old = t.key,
            bez = curve(old).slice();
          bez[1] = clamp(-dy / 70, -2, 2);
          old.b = bez;
          old.e = 'Custom';
        }
      }
      patchUI({ keys: a.map(({ l, p, key }) => ({ l, p, f: key.f })) });
      for (const layer of ends.keys())
        for (const t of Object.values(layer.props)) t.keys.sort((a, b) => a.f - b.f);
    },
    (did) => {
      if (did) {
        for (let t of a) {
          const ks = t.layer.props[t.p];
          ks.keys = ks.keys.filter((k) => k === t.key || k.f !== t.key.f);
        }
      } else {
        if (!add && !editor().playing) go(f, false);
        quickSelection();
        if (e.detail === 2 || doubleHit('key' + l.id + f)) run('edit-key');
      }
    },
    'move'
  );
}
let lastHit = '',
  lastHitTime = 0;
export function doubleHit(k: string) {
  let now = performance.now(),
    ok = k === lastHit && now - lastHitTime < 320;
  lastHitTime = now;
  lastHit = k;
  return ok;
}

function celDown(e: PointerEvent, el: HTMLElement, l: DrawingLayer) {
  let f = Number(el.dataset.cel),
    hit = readUI().cels.find((k) => k.l === l.id && k.f === f),
    trim = !!eventTarget(e).closest<HTMLElement>('[data-trim]');
  const c = l.cels.find((c) => c.f === f);
  if (!c) return;
  if (l.lock) {
    go(f, false);
    return;
  }
  const sc = scene(),
    n = sc.n,
    out = l.out,
    end = Math.min(celEnd(l, c), out, n),
    orig = l.cels.map((c) => ({ c, f: c.f }));
  if (!hit) {
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey) resetSelection('cel');
    patchUI({ cels: [...readUI().cels, { l: l.id, f }] });
  } else if (e.shiftKey) patchUI({ cels: readUI().cels.filter((k) => k !== hit) });
  patchUI({ focus: 'cel', sel: [l.id] });
  const group = readUI().cels.flatMap((t) => {
    const layer = L(t.l);
    if (!isCel(layer) || layer.lock) return [];
    const cell = layer.cels.find((cell) => cell.f === t.f);
    if (!cell) return [];
    const hold = heldFrames(sc, layer, cell);
    return [{ layer, cell, f: t.f, hold, start: layer.in, out: layer.out }];
  });
  const layers = new Set(group.map((a) => a.layer));
  const min = Math.min(...group.map((a) => a.f)),
    max = Math.max(...group.map((a) => a.f + a.hold));
  timeDrag(
    e,
    (delta) => {
      const df = Math.round(delta);
      if (trim) {
        if (end === Math.min(out, n)) {
          // The visible tail may be a previously hidden portion of the layer.
          l.out = df ? clamp(end + df, Math.max(f, l.in) + 1, MAX_FRAMES) : out;
        } else {
          // An interior edge ripples all the following drawings with their holds.
          const d = clamp(df, f - end + 1, MAX_FRAMES - out);
          for (const t of orig) if (t.f >= end) t.c.f = t.f + d;
          l.out = out + d;
        }
        if (df > 0) growScene(sc, l.out);
        return;
      }
      const shift = clamp(df, -min, MAX_FRAMES - max);
      for (const a of group) {
        a.layer.in = a.start;
        a.layer.out = a.out;
      }
      for (const { layer, cell, f, hold } of group) {
        cell.f = f + shift;
        layer.in = Math.min(layer.in, cell.f);
        if (shift > 0) includeTime(sc, layer, cell.f + hold);
      }
      for (const layer of layers) layer.cels.sort((a, b) => a.f - b.f);
      patchUI({ cels: group.map(({ layer, cell }) => ({ l: layer.id, f: cell.f })) });
    },
    (did, ev) => {
      if (did) {
        const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.lane')
          ?.dataset.l;
        const dest = L(target);
        if (!trim && dest?.cels && dest !== l && !dest.lock) {
          const moved = group.find((a) => a.cell === c);
          if (moved && group.length === 1) {
            l.in = moved.start;
            l.out = moved.out;
          }
          l.cels = l.cels.filter((a) => a !== c);
          const id = c.d ? newDrawing(dest, { src: l.src, ...l.drawings[c.d] }) : 0;
          dest.in = Math.min(dest.in, c.f);
          includeTime(sc, dest, c.f + (moved?.hold ?? 1));
          putCel(dest, c.f, id);
          selectLayer(dest.id);
        }
        if (!trim)
          for (const { layer, cell } of group)
            layer.cels = layer.cels.filter((k) => k === cell || k.f !== cell.f);
        for (const layer of layers) cleanTimes(layer);
      } else {
        go(f, false);
        quickSelection();
        if (doubleHit('cel' + l.id + f)) run('substitute');
      }
    },
    trim ? 'ew-resize' : 'grabbing'
  );
}

function clipDown(e: PointerEvent, l: Layer, trimEdge?: string) {
  const selected = readUI().sel.includes(l.id),
    additive = (e.shiftKey && !trimEdge) || e.metaKey || e.ctrlKey;
  if (!selected || additive) selectLayer(l.id, additive);
  else {
    resetSelection();
    patchUI({ sel: [l.id, ...readUI().sel.filter((i) => i !== l.id)] });
  }
  const fx = pointerFrame(e);
  if (l.lock) {
    if (!editor().playing) go(fx, false);
    quickSelection();
    return;
  }
  const sc = scene(),
    n = sc.n,
    arr = editable().filter((layer) => !trimEdge || layer.in < n);
  for (const a of companions(sc, arr)) {
    if (a.lock) return say('Unlock linked picture and sound first', 'Lock');
    if (!arr.includes(a)) arr.push(a);
  }
  if (l.timeLink && !trimEdge) {
    for (const a of sc.layers) if (!a.lock && a.timeLink === l.timeLink && !arr.includes(a)) arr.push(a);
  }
  if (!arr.length) return;
  const ids = arr.map((a) => a.id);
  const scoped = sc.markers.filter((m) => m.layer && ids.includes(m.layer)).map((m) => [m, m.f] as const);
  const saved = arr.map((o) => copy(o)),
    mx = Math.max(0, MAX_FRAMES - Math.max(...arr.map((l) => l.out))),
    mn = Math.max(...arr.map((l) => 1 - l.out));
  timeDrag(
    e,
    (delta, _dy, ev) => {
      const slip = ev.altKey && !trimEdge;
      const d = trimEdge || slip ? 0 : clamp(snapPoint(saved[0].in + delta, ids) - saved[0].in, mn, mx);
      for (const [i, a] of arr.entries()) {
        const orig = saved[i];
        Object.assign(a, copy(orig));
        if (slip) a.offset = (orig.offset || 0) - Math.round(delta);
        else if (trimEdge) {
          const t = trimEdge === 'l' ? a.in : Math.min(a.out, n);
          const f = ev.altKey ? Math.round(t + delta) : snapPoint(t + delta, ids);
          if (f === t) continue;
          if (ev.shiftKey && trimEdge === 'r') stretchLayer(a, f - a.in);
          else trim(a, trimEdge, f);
        } else moveClip(a, d);
      }
      for (const [marker, at] of scoped) marker.f = at + d;
    },
    (did) => {
      if (!did) {
        if (!editor().playing) go(fx, false);
        quickSelection();
        if (doubleHit('clip' + l.id))
          run(l.nodeGraph ? 'open-nodes' : l.type === 'comp' ? 'open-comp' : 'timing', l.id);
      }
    },
    trimEdge ? 'ew-resize' : 'grabbing'
  );
}

function rangeDown(e: PointerEvent, force = false) {
  let a = pointerFrame(e),
    y0 = e.clientY,
    x0 = e.clientX,
    r = $('lanes').getBoundingClientRect(),
    sy = $('lanes').scrollTop;
  let ids: string[], box: { x1: number; x2: number; y1: number; y2: number };
  if (!e.shiftKey) resetSelection();

  gesture(
    e,
    (dx, dy, ev) => {
      let b = pointerFrame(ev);
      let start = Math.min(y0, ev.clientY),
        end = Math.max(y0, ev.clientY);
      ids = viewport()
        .rows.filter((row) => row.top + row.ht >= start - r.top + sy && row.top <= end - r.top + sy)
        .map((row) => row.id);
      box = { x1: Math.min(x0, ev.clientX), x2: Math.max(x0, ev.clientX), y1: start, y2: end };
      Object.assign($('marquee').style, {
        display: 'block',
        left: box.x1 + 'px',
        top: start + 'px',
        width: Math.abs(dx) + 'px',
        height: Math.max(10, Math.abs(dy)) + 'px',
      });
      patchUI({ range: { a: Math.min(a, b), b: Math.max(a, b) + 1, ids: [...new Set(ids)] } });
    },
    (did, _ev) => {
      $('marquee').style.display = 'none';
      if (did) {
        if (!force) {
          // Summary diamonds can cover the same keys as an expanded property row.
          // Resolve the marquee once, then publish a single combined selection.
          const { keys: prevKeys, cels: prevCels, prop } = readUI();
          const keys = prevKeys.slice(),
            cels = prevCels.slice();
          const knownKeys = new Set(keys.map((k) => `${k.l}:${k.p}:${k.f}`));
          const knownCels = new Set(cels.map((c) => `${c.l}:${c.f}`));
          for (const el of qa('[data-key],[data-cel]', $('tracks'))) {
            const r = el.getBoundingClientRect();
            if (r.right < box.x1 || r.left > box.x2 || r.bottom < box.y1 || r.top > box.y2) continue;
            const id = el.closest<HTMLElement>('[data-l]')?.dataset.l;
            if (!id) continue;
            if (el.dataset.key !== undefined) {
              const f = Number(el.dataset.key);
              for (const p of el.dataset.props!.split(',')) {
                const ref = `${id}:${p}:${f}`;
                if (knownKeys.has(ref)) continue;
                knownKeys.add(ref);
                keys.push({ l: id, p, f });
              }
            } else {
              const f = Number(el.dataset.cel),
                ref = `${id}:${f}`;
              if (knownCels.has(ref)) continue;
              knownCels.add(ref);
              cels.push({ l: id, f });
            }
          }
          if (keys.length || cels.length) {
            patchUI({
              keys,
              cels,
              range: null,
              focus: keys.length ? 'key' : 'cel',
              prop: keys[0]?.p ?? prop,
              sel: [...new Set([...keys, ...cels].map((t) => t.l))],
            });
          }
        }
        if (readUI().range) patchUI({ focus: 'range' });
        quickSelection();
      } else {
        go(a, false, true);
        quickSelection();
      }
    },
    'crosshair'
  );
}

export function laneDown(e: PointerEvent) {
  if (eventTarget(e).closest('[data-act=open-nodes],[data-act=asset-create],[data-act=source-control]'))
    return;
  if (e.button !== 0) return;
  closePop();
  e.preventDefault();
  let el = eventTarget(e),
    l = L(el.closest<HTMLElement>('[data-l]')?.dataset.l),
    key = el.closest<HTMLElement>('[data-key]'),
    cel = el.closest<HTMLElement>('[data-cel]'),
    clip = el.closest<HTMLElement>('.lane [data-clip]'),
    trim = el.closest<HTMLElement>('[data-trim]'),
    f = pointerFrame(e);
  // A key, tangent or clip is an edit, not a seek. Empty lane scrubs,
  // drawing exposures, range selection and the blade still target time.
  if ((!key && !clip && !el.dataset.tangent) || cel || readUI().clipTool !== 'select') pause();
  if (readUI().clipTool === 'range') {
    rangeDown(e, true);
    return;
  }
  if (readUI().clipTool === 'razor' && l) {
    if (!assertEditable(l) || !canSplit(l)) return;
    mutate(
      () => {
        if (cel) putCel(l, f, celAt(l, f)?.d || 0);
        else split(l, f);
      },
      'Split at ' + clock(f)
    );
    return;
  }
  const mark = el.closest<HTMLElement>('[data-rig-marker]'),
    bar = el.closest<HTMLElement>('[data-magnet-bar]');
  if (mark) {
    go(Number(mark.dataset.rigMarker), false);
    return;
  }
  if (l && bar) {
    if (!assertEditable(l)) return;
    const magnet = l.skeleton?.magnets?.find((m) => m.id === bar.dataset.magnetBar);
    if (!magnet?.span) return;
    const edge = el.dataset.contactEdge,
      original = magnet.span,
      { start, end } = original,
      px = viewport().px;
    gesture(
      e,
      (dx, _dy, _ev, first) => {
        if (first) begin();
        const d = Math.round(dx / px),
          shift = clamp(d, -start, scene().n - 1 - end);
        const a = edge === 'start' ? clamp(start + d, 0, end) : edge ? start : start + shift;
        const b = edge === 'end' ? clamp(end + d, start, scene().n - 1) : edge ? end : end + shift;
        magnet.span = fitContact(original, a, b);
        paintPreview(true);
      },
      (did) => {
        if (did) commit('Contact timing updated');
        else {
          run('rig-pick', magnet.bone);
          go(f, false);
        }
      },
      edge ? 'ew-resize' : 'move',
      2,
      cancelPose
    );
    return;
  }
  if (el.dataset.tangent) {
    dragTangent(e, el);
    return;
  }
  if (key) {
    keyDownOnLane(e, key, l);
    return;
  }
  if (cel && isCel(l)) {
    celDown(e, cel, l);
    return;
  }
  if (clip && l) {
    clipDown(e, l, trim?.dataset.trim);
    return;
  }
  let p = el.closest<HTMLElement>('[data-p]')?.dataset.p || el.dataset.curve;
  if (l && p) {
    patchUI({ prop: p });
    if (doubleHit('lane' + l.id + p)) {
      toggleKey(l, p, f, true);
      return;
    }
  }
  rangeDown(e);
}

export function rulerDown(e: PointerEvent) {
  if (e.button !== 0) return;
  e.preventDefault();
  pause();
  closePop();
  let el = eventTarget(e).closest<HTMLElement>('[data-marker]'),
    work = eventTarget(e).dataset.work,
    sc = scene(),
    f = pointerFrame(e),
    old = copy(sc.work),
    m = el && sc.markers.find((m) => m.id === el.dataset.marker);
  if (eventTarget(e).closest('#scene-end')) {
    const original = sc.n;
    timeDrag(
      e,
      (delta) => resizeScene(sc, clamp(original + Math.round(delta), 1, MAX_FRAMES)),
      () => {},
      'ew-resize'
    );
    return;
  }
  if (elOnion(e)) return;
  if (work) {
    gesture(
      e,
      (dx, _dy, _ev, first) => {
        if (first) begin();
        let delta = Math.round(dx / viewport().px);
        if (work === 'a') sc.work[0] = clamp(old[0] + delta, 0, old[1] - 1);
        else if (work === 'b') sc.work[1] = clamp(old[1] + delta, old[0] + 1, sc.n);
        else {
          let d = clamp(delta, -old[0], sc.n - old[1]);
          sc.work = [old[0] + d, old[1] + d];
        }
        syncScroll();
      },
      (did) => {
        if (did) commit();
        else if (doubleHit('work')) run('work-reset');
        else go(f);
      },
      work === 'move' ? 'move' : 'ew-resize'
    );
    return;
  }
  if (m) {
    resetSelection('marker');
    patchUI({ mark: m.id });
    let old = m.f;
    go(old, false);
    gesture(
      e,
      (dx, _dy, _ev, first) => {
        if (first) begin();
        m.f = fixF(old + dx / viewport().px);
        syncScroll();
      },
      (did) => {
        if (did) commit();
        else {
          syncScroll();
          if (doubleHit('m' + m.id)) run('edit-marker', m.id);
        }
      },
      'ew-resize'
    );
    return;
  }
  resetSelection('scrub');
  go(f, false, true);
  measureTimeline();
  gesture(
    e,
    (_dx, _dy, ev) => {
      let x = ev.clientX - $('lanes').getBoundingClientRect().left;
      if (x < 3) $('lanes').scrollLeft -= 12;
      if (x > viewport().avail - 3) $('lanes').scrollLeft += 12;
      go(pointerFrame(ev), false, true);
    },
    (did) => {
      if (!did && doubleHit('ruler')) run('marker');
    },
    'ew-resize',
    1
  );
}

export function layersDown(e: PointerEvent) {
  let whip = eventTarget(e).closest<HTMLElement>('[data-whip]');
  if (whip) {
    parentWhip(e, whip.dataset.whip!);
    return;
  }
  let r = eventTarget(e).dataset.resize;
  if (!r) return;
  e.preventDefault();
  let he = readUI().layerHeights[r] || viewport().rh;
  gesture(
    e,
    (_dx, dy) => {
      patchUI({ layerHeights: { ...readUI().layerHeights, [r]: clamp(he + dy, 23, 130) } });
      measureTimeline();
    },
    () => {},
    'ns-resize'
  );
}

export function overviewDown(e: PointerEvent) {
  if (!eventTarget(e).closest<HTMLElement>('#overview')) return;
  let r = $('overview').getBoundingClientRect();
  let x = $('lanes').scrollLeft;
  gesture(
    e,
    (dx, _dy) => {
      $('lanes').scrollLeft = x + (dx / r.width) * viewport().width;
    },
    (did) => {
      if (!did) {
        let f = fixF(((e.clientX - r.left) / r.width) * scene().n);
        go(f);
        $('lanes').scrollLeft = pxAt(f) - viewport().avail / 2;
      }
    },
    'grabbing'
  );
}

/*
 * Pinch streams arrive far faster than the timeline can re-measure:
 * accumulate the target zoom and apply it once per animation frame,
 * anchored at the latest pointer position. This coalesces the storm
 * of ctrl-wheel deltas into a single smooth zoomTo per frame instead
 * of thrashing measureTimeline on every event.
 */
let pinchRaf = 0,
  pinchTarget: number | null = null,
  pinchX: number | null = null;
function clampZoom(z: number) {
  return readUI().mode === 'sheet' ? clamp(z, 0.7, 2.3) : clamp(z, 1, maxZoom());
}
function schedulePinch() {
  if (pinchRaf) return;
  pinchRaf = requestAnimationFrame(() => {
    pinchRaf = 0;
    const z = pinchTarget;
    pinchTarget = null;
    if (z !== null) zoomTo(z, pinchX);
  });
}
function pinchBy(factor: number, x: number | null) {
  pinchTarget = clampZoom((pinchTarget ?? readUI().zoom) * factor);
  pinchX = x;
  schedulePinch();
}
function pinchTo(z: number, x: number | null) {
  pinchTarget = clampZoom(z);
  pinchX = x;
  schedulePinch();
}
function flushPinch() {
  if (pinchRaf) cancelAnimationFrame(pinchRaf);
  pinchRaf = 0;
  const z = pinchTarget;
  pinchTarget = null;
  if (z !== null) zoomTo(z, pinchX);
}

export function wheelTimeline(e: WheelEvent) {
  if (
    settings().wheel ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    eventTarget(e).closest<HTMLElement>('#ruler')
  ) {
    e.preventDefault();
    let x = e.clientX - $('lanes').getBoundingClientRect().left;
    // Trackpad pinch arrives as a stream of small ctrl+wheel deltas:
    // zoom proportionally to the delta (normalized for line/page modes)
    // instead of a fixed step per event, which slams to the limit.
    const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1);
    pinchBy(clamp(Math.exp(-dy * 0.0016), 0.72, 1.4), x >= 0 ? x : null);
    return;
  }
  if (eventTarget(e).closest<HTMLElement>('#layers') && readUI().mode === 'graph') return;
  if (e.shiftKey || Math.abs(e.deltaX) > 0 || $('lanes').scrollHeight <= $('lanes').clientHeight) {
    e.preventDefault();
    $('lanes').scrollLeft += e.deltaX || e.deltaY;
  } else if (!eventTarget(e).closest<HTMLElement>('#lanes')) {
    e.preventDefault();
    $('lanes').scrollTop += e.deltaY;
  }
}
let timelinePinch: { zoom: number; scale: number } | null = null;
/** Safari reports trackpad pinch as gesture events, never as wheel events,
 * so the timeline needs its own pinch path anchored at the pointer. */
export function gestureTimeline(e: Event) {
  const scale = (e as Event & { scale?: number }).scale;
  if (e.type === 'gesturestart') {
    e.preventDefault();
    timelinePinch = { zoom: readUI().zoom, scale: scale || 1 };
    return;
  }
  if (e.type === 'gestureend') {
    flushPinch();
    timelinePinch = null;
    return;
  }
  e.preventDefault();
  if (!timelinePinch || !scale) return;
  const x = (e as MouseEvent).clientX - $('lanes').getBoundingClientRect().left;
  pinchTo(timelinePinch.zoom * (scale / timelinePinch.scale), x >= 0 ? x : null);
}

function parentWhip(e: PointerEvent, id: string) {
  let l = L(id);
  if (!assertEditable(l)) return;
  e.preventDefault();
  let svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'link-overlay');
  const path = document.createElementNS(svg.namespaceURI!, 'path');
  const dot = document.createElementNS(svg.namespaceURI!, 'circle');
  path.setAttribute('stroke', '#ff9661');
  path.setAttribute('stroke-width', '2');
  path.setAttribute('fill', 'none');
  dot.setAttribute('r', '4');
  dot.setAttribute('fill', '#ff9661');
  svg.append(path, dot);
  document.body.appendChild(svg);
  let highlight: HTMLElement | null | undefined;
  gesture(
    e,
    (dx, dy, ev) => {
      let x = ev.clientX,
        y = ev.clientY,
        d = clamp(Math.hypot(dx, dy) * 0.36, 47, 130);
      path.setAttribute(
        'd',
        `M${e.clientX} ${e.clientY} C${e.clientX + d} ${e.clientY}, ${x + d} ${y}, ${x} ${y}`
      );
      dot.setAttribute('cx', String(x));
      dot.setAttribute('cy', String(y));
      let row = document.elementFromPoint(x, y)?.closest<HTMLElement>('.label-row[data-l]');
      highlight?.classList.remove('drop');
      highlight = row?.dataset.l === id ? null : row;
      highlight?.classList.add('drop');
    },
    (did, _ev) => {
      highlight?.classList.remove('drop');
      svg.remove();
      if (did) {
        mutate(() => setParent(l, highlight?.dataset.l || ''));
      } else {
        selectLayer(l.id);
        quickSelection();
        revealSection('rig');
      }
    },
    'crosshair'
  );
}

export function skinBound(dir: number, l = cur(), byDrawing = readUI().byDrawing) {
  const n = dir < 0 ? readUI().before : readUI().after;
  if (l?.cels && byDrawing) {
    let c = celAt(l);
    if (c && n) return l.cels[clamp(l.cels.indexOf(c) + dir * n, 0, l.cels.length - 1)].f;
  }
  return fixF(readUI().frame + n * dir);
}

function elOnion(e: PointerEvent) {
  let k = eventTarget(e).dataset.skin;
  if (k !== 'before' && k !== 'after') return false;
  let d = k === 'before' ? -1 : 1,
    start = readUI()[k],
    l = cur();
  gesture(
    e,
    (dx, _dy, ev) => {
      if (readUI().byDrawing && l?.cels) {
        let dt = pointerFrame(ev),
          arr = l.cels.map((c) => c.f);
        let best = arr.reduce((a, f, i) => (Math.abs(dt - f) < Math.abs(dt - arr[a]) ? i : a), 0);
        patchUI({ [k]: clamp(d * (best - l.cels.indexOf(celAt(l)!)), 0, 12) });
      } else patchUI({ [k]: clamp(start + d * Math.round(dx / viewport().px), 0, 12) });
      paintPreview();
    },
    () => {},
    'ew-resize'
  );
  return true;
}
