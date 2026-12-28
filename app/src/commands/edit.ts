import { isClip, pair, sourceAt } from '@/reel/timing';
import { companions, splitMedia, closeRemoved } from '@/reel/ops';
import { placeVideo } from '@/reel/Place';
import { isSvgMedia, placeSvgMedia } from '@/engine/io';
import { remapArt } from '@/puppet/author';
import { poseTime, retimePuppet } from '@/puppet/time';
import { syncInstance } from '@/flat/assets';
import { drawingOwner } from '@/flat/context';
import { makeDrawGroup, addArt } from '@/flat/draw';
import { assets } from '@/space/assets';
import { installSpace } from '@/space/data';
import { bindFirstMember, isGraph, ownerOf, moveLayers, withDescendants, ancestors } from '@/nodes/graph';
import { controllingKey } from '@/app/inspector';
import { say } from '@/app/overlays';
import { closeDrawer, refresh } from '@/app/workspace';
import { setParent, registerArtwork } from '@/engine/compositor';
import { inChildTree } from '@/engine/shapes';
import { types } from '@/model/constants';
import { makeLayer } from '@/model/factory';
import { baseValue, val } from '@/model/interpolate';
import { clamp, copy, last, mix, mod, pad, rnd, seedRand, uid } from '@/model/math';
import {
  animated,
  celEnd,
  groupKeys,
  isCel,
  newDrawing,
  prop,
  putCel,
  removeKey,
  retimeBake,
} from '@/model/tracks';
import type { Cel, CelRef, Curve, EditorClipboard, KeyRef, Layer, LayerType, MediaItem } from '@/model/types';
import { L, celAt, chosen, cur, editable, keyAt, media, put, scene } from '@/state/access';
import { editor, patchUI, readUI, resetSelection, selectLayer, useEditor } from '@/state/editor';
import { assertEditable, mutate } from '@/state/history';
import { layerMatches, scrollToLayer } from '@/timeline/viewport';
import { editFrame, growScene, heldFrames, includeTime, MAX_FRAMES } from '@/timeline/duration';
/* Document operations. All drag updates are based on the original coordinates,
   never on the previous mouse event. A gesture is one history entry. */
export function addLayer(type: LayerType, label = '', src = '', at = readUI().sel[0]) {
  const g = drawingOwner(scene(), L(at));
  if (g && !g.lock && (type === 'shape' || type === 'text')) {
    const item = addArt(scene(), g, type, readUI().frame);
    if (label) item.name = label;
    selectLayer(item.id);
    patchUI({ section: 'content' });
    return item;
  }
  let sc = scene(),
    index = Math.max(
      0,
      sc.layers.findIndex((l) => l.id === at)
    ),
    kind = types[type];
  if (!kind) throw Error('Unknown layer type');
  let n = sc.layers.filter((l) => l.type === type).length + 1,
    name = label || `${kind[0]} ${pad(n)}`;
  while (!label && sc.layers.some((l) => l.name === name)) name = `${kind[0]} ${pad(++n)}`;
  let l = makeLayer(type, name, src, sc);
  const folder = L(at)?.folder;
  if (folder) l.folder = folder;
  if (type === 'group') l.open = true;
  if (type === 'camera' && !folder) index = 0;
  sc.layers.splice(index, 0, l);
  const owner = ownerOf(sc, l.folder);
  if (owner) bindFirstMember(sc, owner);
  selectLayer(l.id);
  if (type === 'audio' || type === 'video') patchUI({ section: 'sound', rightOpen: true });
  if (['text', 'shape', 'guide', 'solid'].includes(type)) patchUI({ section: 'content', rightOpen: true });
  return l;
}
export function layerFromMedia(m: MediaItem, f = 0, at?: string) {
  let sc = scene(),
    l = addLayer(m.type, m.name, m.id, at);
  if (m.type === 'model') {
    const asset = assets.get(m.id);
    installSpace(
      l,
      sc,
      { role: 'Model', shading: 'Original', clip: asset?.clips.length ? 0 : -1, loop: 'Loop' },
      {},
      '#eeeeee'
    );
    patchUI({
      spaceOpen: true,
      tool: 'select',
      section: 'spatial',
      rightOpen: true,
    });
  }
  const folder =
    L(at) ||
    (!at && cur()?.drawGroup && !cur()?.lock && m.type !== 'model' && m.type !== 'audio' ? cur() : undefined);
  if (isGraph(folder) || folder?.drawGroup) moveLayers(sc, [l.id], folder);
  l.in = editFrame(f);
  if (m.duration && Number.isFinite(m.duration)) {
    // Keep the final partial frame of real footage, not an arbitrary trim at
    // the old composition end. Importing to the library alone changes no time.
    l.srcLength = Math.max(1, Math.ceil(m.duration * sc.fps - 1e-6));
    l.out = Math.min(l.in + l.srcLength, MAX_FRAMES);
  } else l.out = Math.max(l.out, l.in + 1);
  growScene(sc, l.out);
  if (m.w && m.h && !m.builtin) {
    let scale = Math.min(1, sc.w / m.w, sc.h / m.h) * 100;
    prop(l, 'sx').v = prop(l, 'sy').v = rnd(scale);
  }
  if (m.id === 'rider') {
    prop(l, 'x').v = sc.w * 0.48;
    prop(l, 'y').v = sc.h * 0.555;
  }
  if (m.scene) {
    l.child = m.scene;
    const source = editor().workingProject().scenes[m.scene];
    if (source?.character) {
      syncInstance(l, source);
      registerArtwork(l, sc);
      l.color = '#9f8bf1';
      patchUI({ section: 'character', rightOpen: true, tool: 'select' });
    }
    l.cycle = 'Loop';
  }
  if (m.count && l.drawings) {
    l.cels = [];
    for (let i = 1; i <= m.count; i++) l.drawings[i] = { variant: i, strokes: [] };
    for (let i = 0; l.in + i * readUI().exposure < sc.n; i++)
      putCel(l, l.in + i * readUI().exposure, (i % m.count) + 1);
  }
  return l;
}
export function insertAsset(id: string, f = readUI().frame, at?: string) {
  let m = media(id);
  if (!m) return;
  if (m.scene && inChildTree(m.scene, readUI().scene)) {
    say('A scene cannot contain itself', 'CircleAlert');
    return;
  }
  if (m.type === 'video') return placeVideo({ frame: f, at, asset: m.id });
  if (isSvgMedia(m)) {
    // SVG media (stock art, library imports) lands as editable vectors;
    // only an unparseable file falls back to a picture layer.
    void placeSvgMedia(m, f, at).then((placed) => {
      if (!placed) mutate(() => layerFromMedia(m, f, at), 'Added ' + m.name);
      const selected = cur();
      if (selected) scrollToLayer(selected.id);
      closeDrawer();
    });
    return;
  }
  mutate(() => layerFromMedia(m, f, at), 'Added ' + m.name);
  const selected = cur();
  if (selected) scrollToLayer(selected.id);
  closeDrawer();
}
// A card's parked 2D depth belongs to the clip and follows timing edits too.
function clipTracks(l: Layer) {
  const tracks = Object.values(l.props);
  if (l.space?.flatDepth) tracks.push(l.space.flatDepth);
  return tracks;
}
export function shiftLayer(l: Layer, d: number) {
  retimePuppet(l, (f) => f + d);
  l.in += d;
  l.out += d;
  for (const t of clipTracks(l)) {
    for (const a of t.keys) a.f += d;
    retimeBake(t, (f) => f + d);
  }
  if (l.cels) for (let a of l.cels) a.f += d;
}
/** shiftLayer is also used when building a nested source. Grow the active
 * scene only for an actual move on its own timeline. */
export function moveClip(l: Layer, delta: number) {
  const d = clamp(Math.round(delta), 1 - l.out, Math.max(0, MAX_FRAMES - l.out));
  if (!d) return;
  shiftLayer(l, d);
  if (d > 0) growScene(scene(), l.out);
}
export function cleanTimes(l: Layer) {
  const sorted = <T extends { f: number }>(a: T[]) =>
    Array.from(new Map(a.map((x) => [x.f, x])).values()).sort((a, b) => a.f - b.f);
  for (const track of clipTracks(l)) track.keys = sorted(track.keys);
  if (l.cels) l.cels = sorted(l.cels);
}
export function mapLayer(l: Layer, fn: (frame: number) => number, bounds = false) {
  retimePuppet(l, fn);
  for (const t of clipTracks(l)) {
    t.keys.forEach((k) => (k.f = Math.round(fn(k.f))));
    retimeBake(t, fn);
  }
  l.cels?.forEach((c) => (c.f = Math.round(fn(c.f))));
  if (bounds) {
    l.in = Math.round(fn(l.in));
    l.out = Math.round(fn(l.out));
  }
  cleanTimes(l);
}
// Rates, offsets, holds and remap curves use source frames, *before* the
// common reverse/repeat stage. Both the Inspector and Trim menu edit them.
export function enableRemap(l: Layer, on: boolean) {
  l.remap = on;
  if (on) {
    l.freeze = null;
    if (!l.props.source?.keys.length) {
      put(l, 'source', l.in, sourceAt(l, l.in), 'Linear');
      put(l, 'source', l.out - 1, sourceAt(l, l.out - 1), 'Linear');
    }
    l.open = true;
    l.show = [...new Set([...(l.show || []), 'source'])];
  } else {
    if (l.show) l.show = l.show.filter((k) => k !== 'source');
    if (cur() === l && readUI().prop === 'source') {
      resetSelection('key');
      patchUI({ prop: l.type === 'audio' ? 'level' : l.type === 'adjust' ? 'opacity' : 'x' });
    }
  }
}
export function toggleFreeze(l: Layer, frame: number) {
  if (l.freeze != null) {
    l.freeze = null;
    return;
  }
  const hold = l.remap ? val(l, 'source', frame) : sourceAt(l, frame);
  if (l.remap) enableRemap(l, false);
  l.freeze = hold;
}
export function trim(l: Layer, edge: string, f: number) {
  if (edge === 'l') {
    f = clamp(f, 0, Math.min(scene().n, l.out) - 1);
    l.offset = (l.offset || 0) + (f - l.in) * (l.rate || 1);
    l.in = f;
  } else {
    l.out = clamp(Math.round(f), Math.max(1, l.in + 1), MAX_FRAMES);
    growScene(scene(), l.out);
  }
}
// A graph cannot be copied to a clip with an empty subtree: every binding
// would be invalid. Keep the group intact, like a regular timeline folder.
export function canSplit(l: Layer) {
  if (l.type !== 'group' || !scene().layers.some((m) => m.folder === l.id)) return true;
  say('Trim a group or split its individual clips', 'Info');
  return false;
}
export function split(l: Layer, f: number): Layer | undefined {
  if (l.lock || f <= l.in || f >= l.out) return;
  return isClip(l) ? splitMedia(l, f, splitSingle) : splitSingle(l, f);
}
function splitSingle(l: Layer, f: number) {
  if (l.lock || !(f > l.in && f < l.out)) return;
  let b = copy(l);
  b.id = uid();
  b.name += ' · 2';
  trim(b, 'l', f);
  trim(l, 'r', f);
  scene().layers.splice(scene().layers.indexOf(l), 0, b);
  selectLayer(b.id);
  return b;
}
export function stretchLayer(l: Layer, newN: number) {
  let oldN = l.out - l.in,
    n = clamp(Math.round(newN), Math.max(1, 1 - l.in), MAX_FRAMES - l.in);
  let r = n / oldN;
  mapLayer(l, (x) => l.in + (x - l.in) * r);
  l.out = l.in + n;
  growScene(scene(), l.out);
  l.rate = l.cels ? 1 : (l.rate ?? 1) / r;
}
export function ripple(l: Layer, start: number, d: number) {
  const old = l.out;
  if (d > 0) d = Math.max(0, Math.min(d, MAX_FRAMES - old));
  if (!d) return;
  let cut = start - d;
  for (const t of clipTracks(l))
    if (t.bake) {
      if (d < 0) {
        if (t.bake.original)
          t.bake.original.keys = t.bake.original.keys.filter((k) => k.f < start || k.f >= cut);
        t.bake.ranges = t.bake.ranges.filter(([a, b]) => a < start || b >= cut);
      }
      retimeBake(t, (f) => (f < start ? f : Math.max(start, f + d)));
    }
  if (d < 0)
    for (const s of [...(l.skeleton?.surfaces ?? []), ...(l.localMotion ?? []).flatMap((m) => m.weights)])
      s.keys = s.keys.filter((k) => k.f < start || k.f >= cut);
  retimePuppet(l, (f) => (f < start ? f : Math.max(start, f + d)));
  for (let a of [...clipTracks(l).map((t) => t.keys), ...(l.cels ? [l.cels] : [])]) {
    if (d < 0) {
      for (let i = a.length - 1; i >= 0; i--) if (a[i].f >= start && a[i].f < cut) a.splice(i, 1);
    }
    for (let k of a) if (k.f >= start) k.f += d;
  }
  if (l.in > start) l.in = clamp(l.in + d, start, MAX_FRAMES - 1);
  if (l.out > start) l.out = clamp(l.out + d, l.in + 1, MAX_FRAMES);
  if (l.out > old) growScene(scene(), l.out);
  cleanTimes(l);
}
export function copySelection(cut = false) {
  let clipboard: EditorClipboard;
  let a = selectedKeys();
  if (readUI().range) {
    let { a, b } = readUI().range!;
    clipboard = {
      type: 'range',
      data: chosenRangeLayers().map((l) => ({
        id: l.id,
        keys: Object.fromEntries(
          animated(l).map((k) => [k, l.props[k].keys.filter((x) => x.f >= a && x.f < b)])
        ),
        cels: l.cels?.filter((x) => x.f >= a && x.f < b),
        drawings: l.drawings,
      })),
      first: a,
      d: b - a,
    };
  } else if (readUI().focus === 'key' && a.length)
    clipboard = {
      type: 'keys',
      data: a.map((t) => ({ l: t.l, p: t.p, k: t.key })),
      first: Math.min(...a.map((x) => x.f)),
    };
  else if (readUI().focus === 'cel' && readUI().cels.length)
    clipboard = {
      type: 'cels',
      data: readUI().cels.flatMap((k) => {
        const l = L(k.l);
        if (!isCel(l)) return [];
        const c = l.cels.find((c) => c.f === k.f);
        if (!c) return [];
        return {
          ...k,
          c,
          drawing: l.drawings[c.d] ? { src: l.src, ...l.drawings[c.d] } : null,
          dur: heldFrames(scene(), l, c),
        };
      }),
      first: Math.min(...readUI().cels.map((k) => k.f)),
    };
  else if (cur()) {
    const data = companions(scene(), withDescendants(scene(), readUI().sel));
    if (cut && data.some((l) => l.lock))
      return say('Unlock all selected layers and members before cutting', 'Lock');
    clipboard = { type: 'layers', data };
  } else return;
  useEditor.setState({ clipboard: copy(clipboard) });
  if (cut) deleteSelection(clipboard.type === 'layers' ? clipboard.data.map((l) => l.id) : undefined);
  else say('Copied ' + clipboard.type, 'Copy');
}
export function pasteClipboard(offset = readUI().frame, duplicate = false) {
  let c = editor().clipboard;
  if (!c) {
    say('Copy layers, keys or drawings first', 'Info');
    return;
  }
  let activeL = cur();
  if (c.type === 'layers' && c.data.some((l) => l.child && inChildTree(l.child, readUI().scene)))
    return say('A scene cannot contain itself', 'CircleAlert');
  mutate(
    () => {
      resetSelection();
      let sc = scene();
      if (c.type === 'layers') {
        let idmap = Object.fromEntries(c.data.map((l) => [l.id, uid()])),
          arr = copy(c.data);
        const links = new Map<string, string>();
        for (let l of arr) {
          if (l.timeLink) {
            if (!links.has(l.timeLink)) links.set(l.timeLink, uid());
            l.timeLink = links.get(l.timeLink);
          }
          l.id = idmap[l.id];
          if (l.reel) {
            if (l.reel.pair) l.reel.pair = idmap[l.reel.pair];
            if (l.reel.cut) {
              const dest = idmap[l.reel.cut.from];
              if (dest) l.reel.cut.from = dest;
              else delete l.reel.cut;
            }
            if (l.reel.react) l.reel.react.source = idmap[l.reel.react.source] ?? l.reel.react.source;
          }
          for (const n of l.nodeGraph?.nodes ?? []) {
            if (n.av) n.av.clip = idmap[n.av.clip] ?? n.av.clip;
            if (n.clipFx) n.clipFx.layer = idmap[n.clipFx.layer] ?? n.clipFx.layer;
          }
          if (l.skeleton) remapArt(l.skeleton, (id) => idmap[id]);
          if (l.child) {
            const source = editor().workingProject().scenes[l.child];
            if (source?.character) syncInstance(l, source, offset);
          }
          if (l.drawGroup?.paint) l.drawGroup.paint = idmap[l.drawGroup.paint];
          if (l.placement && idmap[l.placement.guide]) l.placement.guide = idmap[l.placement.guide];
          l.name += ' copy';
          if (l.nodeGraph)
            for (const node of l.nodeGraph.nodes) {
              for (const p of node.component?.inputs ?? [])
                if (p.type === 'layer') {
                  const ref = String(node.values[p.id] ?? p.initial ?? '');
                  if (ref && Object.hasOwn(idmap, ref)) node.values[p.id] = idmap[ref];
                }
              const ref = String(node.values.layer ?? '');
              if (ref && Object.hasOwn(idmap, ref)) node.values.layer = idmap[ref];
            }
          for (const t of clipTracks(l))
            for (const track of [t, t.bake?.original]) {
              if (track?.link && idmap[track.link.id]) track.link.id = idmap[track.link.id];
            }
          if (l.space) {
            for (const k of ['target', 'ikTarget', 'pole', 'focusTarget'] as const) {
              const ref = l.space[k];
              if (ref && idmap[ref]) l.space[k] = idmap[ref];
            }
            for (const c of l.space.chains || []) {
              if (idmap[c.target]) c.target = idmap[c.target];
              if (c.pole && idmap[c.pole]) c.pole = idmap[c.pole];
            }
          }
          for (const k of ['parent', 'matte', 'folder', 'target'] as const) {
            const id = l[k];
            if (id && idmap[id]) l[k] = idmap[id];
          }
        }
        const branch = new Set(arr.map((l) => l.id));
        const roots = arr.filter((l) => !l.folder || !branch.has(l.folder));
        // Duplicates stay next to their originals. A paste enters the selected
        // graph or the current sibling stack, even after a switch of scenes.
        const dest =
          !duplicate &&
          (isGraph(activeL) || activeL?.drawGroup) &&
          !activeL.lock &&
          !Object.hasOwn(idmap, activeL.id)
            ? activeL
            : undefined;
        if (!duplicate) for (const root of roots) root.folder = dest?.id ?? activeL?.folder;
        const index = Math.max(0, activeL ? sc.layers.indexOf(activeL) : 0);
        sc.layers.splice(index + Number(!!dest), 0, ...arr);
        if (!duplicate) for (const l of arr) growScene(sc, l.out);
        if (dest) dest.open = true;
        const rootIds = roots.map((l) => l.id);
        const graph = ownerOf(sc, roots[0]?.folder);
        if (graph) bindFirstMember(sc, graph);
        patchUI({ sel: rootIds });
        return;
      }
      if (c.type === 'keys') {
        let single = c.data.every((o) => o.l === c.data[0].l);
        const keys: KeyRef[] = [];
        for (let o of c.data) {
          let l = (single ? activeL : L(o.l)) || activeL;
          if (!l || l.lock) continue;
          let f = o.k.f - c.first + offset;
          if (f >= MAX_FRAMES) continue;
          includeTime(sc, l, f + 1);
          let a = put(l, o.p, f, o.k.v);
          Object.assign(a, copy(o.k), { f });
          keys.push({ l: l.id, p: o.p, f });
          l.open = true;
          if (l.show && !l.show.includes(o.p)) l.show.push(o.p);
        }
        patchUI({ focus: 'key', keys });
        return;
      }
      if (c.type === 'cels') {
        const cels: CelRef[] = [];
        if (!isCel(activeL)) activeL = addLayer('drawing');
        if (!isCel(activeL) || activeL.lock) return;
        const l = activeL;
        for (let o of c.data) {
          const f = o.f - c.first + offset;
          if (f >= MAX_FRAMES) continue;
          const idx = o.l === l.id && !duplicate ? o.c.d : o.drawing ? newDrawing(l, o.drawing) : 0;
          l.in = Math.min(f, l.in);
          includeTime(sc, l, f + o.dur);
          let tail = celAt(l, f + o.dur);
          l.cels = l.cels.filter((k) => k.f < f || k.f >= f + o.dur);
          putCel(l, f, idx);
          if (tail && tail.f < f + o.dur) putCel(l, f + o.dur, tail.d);
          cels.push({ l: l.id, f });
        }
        patchUI({ focus: 'cel', cels });
        return;
      }
      if (c.type === 'range') {
        for (let d of c.data) {
          let l = L(d.id) || activeL;
          if (!l || l.lock) continue;
          if (readUI().ripple) ripple(l, offset, c.d);
          includeTime(sc, l, offset + c.d);
          for (let [k, ks] of Object.entries(d.keys))
            for (let v of ks) {
              let f = v.f - c.first + offset;
              if (f < sc.n) Object.assign(put(l, k, f, v.v), copy(v), { f });
            }
          if (d.cels && l.cels)
            for (let o of d.cels) {
              let f = o.f - c.first + offset;
              if (f < sc.n) putCel(l, f, o.d);
            }
        }
      }
    },
    duplicate ? 'Duplicated' : 'Pasted'
  );
}
export function deleteSelection(cutLayers?: string[]) {
  let l = cur();
  if (!l && !readUI().mark) return;
  if (
    !readUI().range &&
    !readUI().mark &&
    !readUI().cels.length &&
    !readUI().keys.length &&
    ['key', 'cel'].includes(readUI().focus)
  ) {
    say('Select a ' + (readUI().focus === 'key' ? 'keyframe' : 'drawing') + ' first', 'Info');
    return;
  }
  if (readUI().focus === 'layers' && readUI().sel.length && !editable().length) {
    say('Selection is locked', 'Lock');
    return;
  }
  mutate(() => {
    if (readUI().mark) scene().markers = scene().markers.filter((m) => m.id !== readUI().mark);
    else if (readUI().range) {
      let { a, b } = readUI().range!;
      for (let l of chosenRangeLayers()) {
        if (readUI().ripple) {
          ripple(l, a, a - b);
          continue;
        }
        for (let t of Object.values(l.props)) t.keys = t.keys.filter((k) => k.f < a || k.f >= b);
        if (l.cels) {
          let c = celAt(l, b);
          l.cels = l.cels.filter((k) => k.f < a || k.f >= b);
          putCel(l, a, 0);
          if (c) putCel(l, b, c.d);
        }
      }
    } else if (readUI().keys.length) {
      for (let k of readUI().keys) {
        let l = L(k.l);
        if (l && !l.lock) removeKey(l, k.p, k.f);
      }
    } else if (readUI().cels.length) {
      for (let k of readUI().cels) {
        let l = L(k.l);
        if (l?.cels && !l.lock) l.cels = l.cels.filter((c) => c.f !== k.f);
      }
    } else {
      const candidates = companions(scene(), editable());
      if (candidates.some((t) => t.lock && pair(t, scene())))
        return say('Unlock linked picture and sound first', 'Lock');
      let ids = cutLayers ?? candidates.map((l) => l.id);
      if (readUI().ripple) closeRemoved(scene(), ids);
      let ix = scene().layers.indexOf(cur()!);
      for (let l of scene().layers) {
        if (ids.includes(l.id)) continue;
        if (l.skeleton) remapArt(l.skeleton, (id) => (ids.includes(id) ? undefined : id));
        if (l.parent && ids.includes(l.parent)) setParent(l, '');
        if (l.space) {
          for (const k of ['target', 'ikTarget', 'pole', 'focusTarget'] as const)
            if (ids.includes(l.space[k] || '')) delete l.space[k];
          if (l.space.chains) {
            l.space.chains = l.space.chains.filter((c) => !ids.includes(c.target));
            for (const c of l.space.chains) if (ids.includes(c.pole || '')) delete c.pole;
          }
        }
        if (l.folder && ids.includes(l.folder))
          l.folder = ancestors(l, scene()).find((a) => !ids.includes(a.id))?.id;
      }
      scene().layers = scene().layers.filter((l) => !ids.includes(l.id));
      patchUI({ sel: [] });
      let next = scene().layers[Math.min(ix, scene().layers.length - 1)];
      if (next) selectLayer(next.id);
    }
    resetSelection();
  });
}
export function selectedKeys() {
  return readUI().keys.flatMap((r) => {
    const layer = L(r.l);
    if (!layer || layer.lock) return [];
    const key = keyAt(layer, r.p, r.f);
    return key ? [{ ...r, key }] : [];
  });
}
export function primaryProperty(l = cur()) {
  let p = readUI().prop;
  if (l?.type === 'audio' && !['level', 'pan'].includes(p)) return 'level';
  return p || 'x';
}
export function toggleKey(l: Layer | undefined, p: string, f = readUI().frame, force = false) {
  if (!assertEditable(l)) return;
  if (l.skeleton && p.startsWith('j2_')) f = poseTime(l.skeleton.loop, f);
  if (l.props[p]?.control === 'fixed') return say('Enable animation on this asset property first', 'Info');
  let ks = groupKeys(l, p),
    exists = ks.every((k) => keyAt(l, k, f)),
    remove = !force && ks.some((k) => keyAt(l, k, f));
  mutate(
    () => {
      if (!readUI().sel.includes(l.id)) selectLayer(l.id);
      resetSelection('key');
      const keys: KeyRef[] = [];
      for (let k of ks) {
        if (remove) removeKey(l, k, f);
        else {
          put(l, k, f, baseValue(l, k, f, scene()));
          keys.push({ l: l.id, p: k, f });
        }
      }
      patchUI({ prop: p, keys });
      if (!remove) {
        if (l.show && !l.show.includes(p)) l.show.push(p);
        l.open = true;
      }
      if (readUI().mode === 'graph' && !readUI().graph.channels.includes(p))
        patchUI({ graph: { ...readUI().graph, channels: [p] } });
    },
    remove ? 'Keyframe removed' : exists ? 'Keyframe selected' : 'Keyframe added'
  );
}
export function setEase(e: string, b?: Curve) {
  let keys = selectedKeys().map((t) => t.key);
  const l = cur();
  if (!keys.length && l && !l.lock) {
    for (let k of groupKeys(l, readUI().prop)) {
      let key = controllingKey(l, k);
      if (key) keys.push(key);
    }
  }
  patchUI({ ease: e, customCurve: b });
  for (let k of keys) {
    k.e = e;
    if (b) k.b = b.slice();
    else delete k.b;
  }
}
export function editCels(which: string) {
  const current = cur(),
    f = readUI().frame;
  if (!current?.cels && !['new', 'blank', 'copy'].includes(which)) {
    say('Select a drawing layer', 'Pencil');
    return;
  }
  if (current?.cels && !assertEditable(current)) return;
  const group = drawingOwner(scene(), current);
  if (group && !assertEditable(group)) return;
  mutate(
    () => {
      const l = isCel(current)
        ? current
        : addArt(
            scene(),
            drawingOwner(scene(), current) || makeDrawGroup(scene(), 'pixel', f, current),
            'drawing',
            f
          );
      if (!isCel(l)) return;
      if (l !== current) {
        selectLayer(l.id);
        patchUI({ drawAs: 'pixel', section: 'drawing' });
        l.cels = [];
        l.drawings = {};
        l.in = f;
      }
      let cs = readUI()
          .cels.filter((o) => o.l === l.id)
          .map((o) => l.cels.find((c) => c.f === o.f))
          .filter((c): c is Cel => !!c),
        a = cs[0] || celAt(l, f),
        old = celAt(l, Math.max(l.in, f - 1));
      l.in = Math.min(l.in, f);
      l.out = Math.max(l.out, f + 1);
      let d = a?.d || old?.d || 0,
        dr = l.drawings[d];
      let c: Cel | undefined = a;
      if (['new', 'blank', 'copy', 'hold', 'link'].includes(which)) {
        const end = f + readUI().exposure;
        if (readUI().ripple) ripple(l, f, readUI().exposure);
        else if (end > Math.min(l.out, scene().n)) {
          // A new last drawing should have its default hold, even when it
          // starts on the final frame. Never overwrite the next exposure.
          const next = l.cels.find((c) => c.f > f);
          includeTime(scene(), l, Math.min(end, next?.f ?? end));
        }
        let idx =
          which === 'blank'
            ? 0
            : which === 'new'
              ? newDrawing(l)
              : which === 'copy'
                ? newDrawing(l, dr)
                : d || 0;
        const tail = celAt(l, end);
        c = putCel(l, f, idx);
        if (readUI().ripple && end < l.out && !l.cels.some((x) => x.f === end)) putCel(l, end, tail?.d || 0);
        if (which === 'new') {
          // F7 targets this track, even if the previously active toolbox or
          // quick brush belonged to the other drawing mode.
          const mode = l.type === 'vector' ? 'vector' : 'pixel';
          patchUI({ tool: 'brush', spaceOpen: false, artMode: mode, drawAs: mode });
        }
      } else if (which === 'unique' && a) a.d = newDrawing(l, dr);
      else if (which === 'clear' && a) a.d = 0;
      else if (which === 'remove' && a) {
        for (let o of l.cels) if (o.d === d) o.d = 0;
        delete l.drawings[d];
        c = undefined;
      } else if (['more', 'less'].includes(which) && a) {
        const end = Math.min(l.out, celEnd(l, a)),
          delta = which === 'more' ? 1 : -1;
        if ((delta > 0 && l.out < MAX_FRAMES) || (delta < 0 && end > Math.max(l.in, a.f) + 1)) {
          if (end < l.out) for (const k of l.cels) if (k.f >= end) k.f += delta;
          l.out += delta;
          if (delta > 0) growScene(scene(), l.out);
        }
      } else if (which === 'reverse') {
        let selected = cs.length > 1 ? cs : l.cels.slice(),
          ids = selected.map((c) => c.d).reverse();
        selected.forEach((c, i) => (c.d = ids[i]));
      } else if (which === 'loop') {
        let chosen = cs.length ? cs.slice().sort((a, b) => a.f - b.f) : l.cels.filter((c) => c.f <= f),
          start = chosen[0]?.f;
        if (chosen.length) {
          let end = celEnd(l, last(chosen)),
            len = end - start;
          if (len > 0)
            for (let i = end; i < l.out; i += len)
              for (let d of chosen) if (i + d.f - start < l.out) putCel(l, i + d.f - start, d.d);
        }
      } else if (which === 'prev' || which === 'next') {
        let arr = Object.keys(l.drawings).map(Number);
        if (a && arr.length) a.d = arr[mod(arr.indexOf(d) + (which === 'prev' ? -1 : 1), arr.length)];
      }
      resetSelection('cel');
      if (c) patchUI({ cels: [{ l: l.id, f: c.f }] });
    },
    which === 'new' ? 'New drawing · brush active' : undefined
  );
}
export function chosenRangeLayers() {
  return readUI().range?.ids
    ? readUI()
        .range!.ids.map((id) => L(id))
        .filter((l): l is Layer => !!l && !l.lock)
    : editable();
}
export function selectAll(what: string) {
  if (
    what === 'layers' ||
    (what === 'auto' &&
      !['cel', 'key'].includes(readUI().focus) &&
      !['graph', 'dope'].includes(readUI().mode))
  ) {
    resetSelection();
    patchUI({
      sel: scene()
        .layers.filter(layerMatches)
        .map((l) => l.id),
    });
  } else if (what === 'cels' || (what === 'auto' && readUI().focus === 'cel')) {
    resetSelection('cel');
    patchUI({
      cels: chosen().flatMap(
        (l) => l.cels?.filter((c) => c.f >= 0 && c.f < scene().n).map((c) => ({ l: l.id, f: c.f })) || []
      ),
    });
  } else {
    resetSelection('key');
    patchUI({
      keys: (readUI().mode === 'dope' ? scene().layers : chosen()).flatMap((l) =>
        animated(l)
          .filter((k) => readUI().mode !== 'graph' || readUI().graph.channels.includes(k))
          .flatMap((p) =>
            l.props[p].keys.filter((c) => c.f >= 0 && c.f < scene().n).map((c) => ({ l: l.id, p, f: c.f }))
          )
      ),
    });
  }
  refresh();
}
export function nudge(d: number) {
  let a = selectedKeys();
  if (!a.length && !readUI().cels.length) {
    if (editable().length) {
      mutate(() => {
        for (const l of editable()) moveClip(l, d);
      });
    }
    return;
  }
  mutate(() => {
    const sc = scene();
    const pairs = readUI().cels.flatMap((ref) => {
      const l = L(ref.l),
        c = l?.cels?.find((cell) => cell.f === ref.f);
      if (!l || l.lock || !c) return [];
      return [{ l, c, hold: heldFrames(sc, l, c) }];
    });
    const edited = new Set<Layer>();
    for (const k of a) {
      const layer = L(k.l)!;
      k.key.f = editFrame(k.f + d);
      if (k.key.f > k.f) includeTime(sc, layer, k.key.f + 1);
      edited.add(layer);
    }
    for (const { l, c, hold } of pairs) {
      c.f = clamp(c.f + d, 0, MAX_FRAMES - hold);
      l.in = Math.min(l.in, c.f);
      if (d > 0) includeTime(sc, l, c.f + hold);
      edited.add(l);
    }
    patchUI({
      keys: a.map(({ l, p, key }) => ({ l, p, f: key.f })),
      cels: pairs.map(({ l, c }) => ({ l: l.id, f: c.f })),
    });
    for (const layer of edited) cleanTimes(layer);
  });
}
export function transformKeys(mode: string, amount = 0) {
  let a = selectedKeys().sort((a, b) => a.f - b.f);
  const current = cur();
  if (!a.length && current && !current.lock) {
    let k = primaryProperty();
    a = (current.props[k]?.keys || [])
      .filter((key) => key.f >= 0 && key.f < scene().n)
      .map((t) => ({ l: current.id, p: k, f: t.f, key: t }));
  }
  if (!a.length) {
    say('Select keyframes first', 'Info');
    return;
  }
  mutate(() => {
    let frames = [...new Set(a.map((x) => x.f))],
      start = frames[0],
      end = last(frames),
      r = seedRand(Date.now());
    for (let o of a) {
      let i = frames.indexOf(o.f),
        v = o.f;
      if (mode === 'reverse') v = end + start - v;
      else if (mode === 'scale') v = start + ((v - start) * amount) / 100;
      else if (mode === 'stagger') v += i * amount;
      else if (mode === 'distribute') v = mix(start, end, i / (frames.length - 1 || 1));
      else if (mode === 'random') v += amount * (r() * 2 - 1);
      else if (mode === 'align') v = readUI().frame;
      else if (mode === 'quantize') v = Math.round(v / amount) * amount;
      else if (mode === 'mirror') o.key.v *= -1;
      else if (mode === 'rove') {
        let ar = a.filter((y) => o.l === y.l && o.p === y.p),
          sum = 0,
          d = 0;
        for (let j = 1; j < ar.length; j++) {
          sum += Math.abs(ar[j].key.v - ar[j - 1].key.v);
          if (ar[j].f <= o.f) d = sum;
        }
        v = ar[0].f + (last(ar).f - ar[0].f) * (d / (sum || 1));
      }
      o.key.f = editFrame(v);
      if (o.key.f > o.f) includeTime(scene(), L(o.l)!, o.key.f + 1);
    }
    patchUI({ keys: a.map((t) => ({ l: t.l, p: t.p, f: t.key.f })) });
    for (let l of scene().layers) cleanTimes(l);
  });
}
