import { placeVideo } from '@/reel/Place';
import { canvasCoordinates } from './canvasCoordinates';
import { radiusAt } from '@/puppet/handles';
import { surfaceFor } from '@/puppet/performance';
import { reflections } from '@/draw/symmetry';
import { axes } from '@/ink/targets';
import { writable } from '@/state/channels';
import { snapScene, moveTargets, clearCue } from '@/draw/snap';
import { shiftOn, altOn, targetSize, constrainedBox, snapPointer } from '@/draw/contact';
import { holdContact, meter, scrollZoom } from '@/draw/devices';
import { Trail, widthProfile, widthFor } from '@/draw/trail';
import { isArt } from '@/art/catalog';
import { artDown } from '@/art/input';
import { frameDialog, chartDialog } from '@/art/objects';
import { currentDrawing } from '@/art/layers';
import { rotateView } from '@/art/utility';
import { areaDialog } from '@/art/boards';
import { inPolygon } from '@/art/geometry';
import { hitInk } from '@/ink/render';
import { visibleDrawing, zoom } from '@/ink/targets';
import { cancelInk, inkDown } from '@/ink/input';
import { freehand } from '@/ink/curves';
import { isInk } from '@/ink/tools';
import { startBoneGesture } from '@/flat/rigGesture';
import { canBind } from '@/flat/rig';
import { drawingOwner, lockedArt } from '@/flat/context';
import { inkMode, makeDrawGroup, paintLayer, paintTarget, addArt, centerInk } from '@/flat/draw';
import { scrollToLayer } from '@/timeline/viewport';
import { cardProjection, stagePose } from '@/space/pose';
import { ancestors, dropLayers, layerDropZone, ownerOf } from '@/nodes/graph';
import { $, eventTarget, qa } from '@/app/dom';
import { dragging, gesture } from '@/app/gesture';
import { closePop, hideTip, say } from '@/app/overlays';
import { refresh } from '@/app/workspace';
import { addLayer, insertAsset, layerFromMedia } from '@/commands/edit';
import { createMask } from '@/commands/forms';
import { run } from '@/commands/registry';
import { inputDialog } from '@/components/Fields';
import {
  selectionBounds,
  dragBasis,
  live,
  objectMatrix,
  rigPlane,
  paintOverlay,
  paintPreview,
  sceneSize,
  spaceItems,
  setParent,
} from '@/engine/compositor';
import { importFiles } from '@/engine/io';
import { findExternalAsset, insertExternalAsset } from '@/studio/assetFolders';
import { setMorph } from '@/engine/shapes';
import { pause } from '@/engine/transport';
import { FX } from '@/model/constants';
import { transformGrip } from '@/draw/transform';
import { baseValue } from '@/model/interpolate';
import { rnd } from '@/model/math';
import { drawn, newDrawing, prop, putCel } from '@/model/tracks';
import { type Layer, type Point, type Stroke } from '@/model/types';
import { L, celAt, cur, editable, frameMax, media, put, scene, setValue } from '@/state/access';
import { editor, patchUI, readUI, selectLayer } from '@/state/editor';
import { assertEditable, begin, commit, mutate } from '@/state/history';
import { measureTimeline, pointerFrame } from '@/timeline/viewport';

export function stagePoint(e: PointerEvent) {
  const r = $('preview').getBoundingClientRect(),
    sc = scene(),
    [x, y] = canvasCoordinates(e.clientX, e.clientY, r, sc.w, sc.h, readUI().viewAngle);
  return new DOMPoint(x, y);
}

export function drawingPoint(e: PointerEvent): Point {
  const p = stagePoint(e);
  const t = readUI().tool;
  return snapPointer(t) ? snapScene([p.x, p.y], e) : [p.x, p.y];
}
function drawingPlane(l?: Layer) {
  if (l?.space?.role !== 'Card') return;
  const sc = scene(),
    f = readUI().frame;
  return cardProjection(sc, stagePose(sc, spaceItems(sc, f), f), l.id);
}
function localPoint(l: Layer, e: PointerEvent, plane?: ReturnType<typeof cardProjection>): Point {
  if (plane) {
    const { x, y } = stagePoint(e),
      [a, b] = plane.local(x, y);
    return [rnd(a, 1), rnd(b, 1)];
  }
  let m = objectMatrix(l).inverse(),
    p = stagePoint(e).matrixTransform(m);
  return [rnd(p.x, 1), rnd(p.y, 1)];
}

function pickLayer(pt: DOMPoint, skip?: Layer, drill = false) {
  let s = scene();
  let inBox = (l: Layer | undefined) => {
    if (
      !l ||
      l.space ||
      (!drawn(l) && l !== cur()) ||
      l.type === 'adjust' ||
      lockedArt(s, l) ||
      !live(l, readUI().frame, s)
    )
      return false;
    if (skip && !canBind(s, skip, l)) return false;
    const [x, y, w, ht] = selectionBounds(l),
      matrix = objectMatrix(l),
      p = pt.matrixTransform(matrix.inverse());
    if (l.plane && !inPolygon([p.x, p.y], l.plane.corners)) return false;
    if (l.cut && !l.cut.some((q) => inPolygon([p.x, p.y], q))) return false;
    if (!skip && !l.plane && l.inkPath && !l.skeleton && !l.pins.length) {
      const lines = l.drawings?.[visibleDrawing(l, readUI().frame, s)]?.strokes;
      if (lines?.length && lines.every((line) => line.art)) {
        const r = targetSize(5) / Math.max(0.0001, zoom() * Math.hypot(matrix.a, matrix.b));
        if (p.x < x - r || p.x > x + w + r || p.y < y - r || p.y > y + ht + r) return false;
        const ctx = $('preview').getContext('2d')!;
        return lines.some((line) => hitInk(ctx, line, [p.x, p.y], r));
      }
    }
    return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + ht;
  };
  const current = cur();
  // Rig binding may prefer the active item, but normal selection must test
  // artwork in stacking order instead of trapping clicks on its group.
  if (skip && !drill && current && inBox(current)) return current;
  const hit = s.layers.find((l) => drawn(l) && inBox(l));
  return hit;
}

/** A stroke and its hover ring must agree on the destination, even when a
 * shape is selected or the last paint target sits in a transformed group. */
function planStroke() {
  const active = cur(),
    ui = readUI(),
    sc = scene(),
    group = drawingOwner(sc, active);
  const erase = ui.tool === 'eraser',
    mode = inkMode(active, group, ui.drawAs);
  const legacy =
    !group &&
    active?.cels &&
    (!ui.drawAs ||
      (active.space && ui.tool !== 'paintbrush') ||
      active.type === (mode === 'pixel' ? 'drawing' : 'vector'));
  // Seed a newly inserted vector exposure in its existing layer. Its
  // transform belongs to all exposures; don't center it a second time.
  const emptyCel =
    ui.tool === 'brush' &&
    mode === 'vector' &&
    active?.inkPath &&
    ui.focus === 'cel' &&
    ui.cels.some((c) => c.l === active.id && c.f === ui.frame) &&
    currentDrawing(active)?.strokes.length === 0;
  const layer =
    legacy || emptyCel || (erase && active?.cels)
      ? active
      : group && (erase || mode === 'pixel')
        ? paintTarget(sc, group, active)
        : undefined;
  return { sc, active, mode, erase, group, layer };
}

/** Preview the document-space brush diameter, including zoom and perspective.
 * This SVG lives outside both output canvases; a move needs no frame repaint. */
export function brushFootprint(e: PointerEvent, el: SVGPathElement) {
  const { sc, group, active, layer, erase } = planStroke(),
    ui = readUI();
  const weights =
    active?.id === ui.rigLayer && !!active?.skeleton && ui.rigTool === 'weights' && ui.tool === 'select';
  const target = weights ? active : layer || group;
  const k = zoom(),
    sy = k;
  const r = weights ? ui.brushRadius : (ui.pen * widthFor(e, ui.art)) / 2;
  const plane = target ? rigPlane(target, sc, ui.frame) : undefined;
  const point = weights ? stagePoint(e) : undefined;
  const [cx, cy] = point ? [point.x, point.y] : drawingPoint(e);
  const [x, y] = plane?.local(cx, cy) || [cx, cy];
  if (weights && plane && surfaceFor(active, sc, ui.frame, ui.puppet.layer)) {
    const u = ui.puppet;
    if (u.meshTool !== 'Paint') {
      el.removeAttribute('d');
      return;
    }
    const a = radiusAt(plane, [x, y], ui.brushRadius);
    const circle = (r: number) =>
      `M${(cx - r) * k} ${cy * sy}a${r * k} ${r * sy} 0 1 1 ${2 * r * k} 0a${r * k} ${r * sy} 0 1 1 ${-2 * r * k} 0Z`;
    const inner = u.hardness > 0.02 && u.hardness < 0.96 ? circle(u.hardness * a) : '';
    el.setAttribute('d', e.altKey ? circle(5 / k) : circle(a) + inner);
    el.setAttribute(
      'stroke',
      e.altKey
        ? '#ffec9c'
        : e.shiftKey || u.operation === 'Subtract'
          ? '#ff9779'
          : u.operation === 'Smooth'
            ? '#cde2ff'
            : '#fffde7'
    );
    return;
  }
  const at = (dx: number, dy: number) => (plane ? plane.screen(x + dx, y + dy) : [x + dx, y + dy]);
  const p = at(r, 0),
    q = at(0, r);
  if (!weights && Math.max(Math.hypot(p[0] - cx, p[1] - cy), Math.hypot(q[0] - cx, q[1] - cy)) * k < 3.5) {
    el.removeAttribute('d');
    return;
  }
  let path = '';
  for (let i = 0; i < 32; i++) {
    const t = (Math.PI * 2 * i) / 32,
      [u, v] = at(Math.cos(t) * r, Math.sin(t) * r);
    if (!Number.isFinite(u + v)) {
      el.removeAttribute('d');
      return;
    }
    path += (i ? ' L' : 'M') + rnd(u * k, 2) + ' ' + rnd(v * sy, 2);
  }
  el.setAttribute('d', path + 'Z');
  el.setAttribute('stroke', erase || (weights && e.shiftKey) ? '#ff936f' : '#fffbeb');
}
function dragStroke(e: PointerEvent) {
  const plan = planStroke(),
    { active, sc, mode, erase } = plan,
    f = readUI().frame;
  let { group, layer: l } = plan;
  if ((group && lockedArt(sc, group)) || (l && lockedArt(sc, l)))
    return say('Unlock this layer or its group to draw', 'Lock');
  if (!l && erase) return say('Select a paint layer or stroke to erase', 'Eraser');
  const plane = l ? rigPlane(l, sc, f) : undefined;
  if ((l && !plane) || (!l && group && !rigPlane(group, sc, f)))
    return say(
      l?.space ? 'Turn the card toward the camera to draw' : 'Increase the artwork scale to draw',
      'Info'
    );
  begin();
  const fresh = !l && mode === 'vector';
  if (!l) {
    group ??= makeDrawGroup(sc, mode, f, active);
    l = mode === 'vector' ? addArt(sc, group, 'vector', f) : paintLayer(sc, group, f, active);
  } else if (group && l.type === 'drawing') paintLayer(sc, group, f, l);
  if (l !== active) selectLayer(l.id);
  patchUI({ section: 'drawing', drawAs: mode });
  let c = celAt(l);
  if (!c?.d) {
    l.in = Math.min(l.in, readUI().frame);
    l.out = Math.max(l.out, readUI().frame + 1);
    c = putCel(l, readUI().frame, newDrawing(l));
  }
  const at = (ev: PointerEvent) => localPoint(l!, ev, plane);
  const viewScale = zoom() * (axes(l, sc)?.k || 1);
  const stream = new Trail(e, at(e), readUI().art, viewScale);
  const d = l.drawings![c.d],
    a: Stroke = {
      w: readUI().pen,
      color: readUI().ink,
      eraser: readUI().tool === 'eraser',
      alpha: readUI().brushOpacity / 100,
      pts: stream.points,
    };
  const settings = readUI().options2;
  const profiled = readUI().tool === 'paintbrush' || readUI().tool === 'pencil';
  const modeMirror = profiled || erase ? readUI().art.mirror : 'Off',
    trans = modeMirror !== 'Off' ? axes(l, sc) : undefined;
  const style = (ev: PointerEvent = e) => {
    const sample = stream.stroke(shiftOn(ev));
    a.pts = sample.points;
    const widths = widthProfile(a.pts, sample.widths);
    if (profiled || widths || trans) {
      const tracks = trans
        ? reflections(a.pts.map(trans.to), modeMirror, sc.w, sc.h).map((line) => line.map(trans.from))
        : [a.pts];
      a.art = {
        kind: 'paintbrush',
        widths,
        profile: profiled ? settings.profile : 'Round',
        paths: tracks.map((line) => freehand(line, settings.smoothing, viewScale)),
      };
    }
  };
  style();
  d.strokes.push(a);
  paintPreview(true);
  gesture(
    e,
    (_dx, _dy, ev) => {
      stream.take(ev, at);
      style(ev);
      paintPreview(true);
    },
    (moved, ev) => {
      if (moved) {
        stream.take(ev, at, true);
        style(ev);
      }
      if (fresh) centerInk(l, a);
      commit();
      if (l !== active) scrollToLayer(l.id);
    },
    profiled ? 'ink-paintbrush' : erase ? 'eraser' : mode === 'vector' ? 'vector' : 'brush',
    1,
    cancelInk
  );
}

export function stageDown(e: PointerEvent) {
  if (eventTarget(e).closest('#space-panel')) return;
  if (e.button > 1 || eventTarget(e).closest<HTMLElement>('.float-tools') || !editor().ready) return;
  closePop();
  e.preventDefault();
  const t = readUI().tool;
  // Drawing and rig strokes belong to an individual exposure. Ordinary
  // transforms, selection and viewer navigation can follow the transport.
  if (!['select', 'hand', 'zoom'].includes(t) || (t === 'select' && readUI().rigLayer)) pause();
  if (
    e.pointerType === 'touch' &&
    !['brush', 'eraser', 'paintbrush', 'pencil', 'pxBrush', 'pxPencil', 'blob', 'hand'].includes(t)
  )
    return holdContact(e, () => startStageGesture(e));
  startStageGesture(e);
}
function startStageGesture(e: PointerEvent) {
  if (!editor().ready || !eventTarget(e).isConnected) return;
  let a = stagePoint(e),
    mode = readUI().tool;
  if (mode === 'hand' || e.button === 1) {
    let x = readUI().panX,
      y = readUI().panY;
    gesture(
      e,
      (dx, dy, ev) => {
        patchUI({ panX: x + dx, panY: y + dy });
        if (readUI().art.feedback && ev.type !== 'pointerup')
          meter(`Pan X ${Math.round(x + dx)}  Y ${Math.round(y + dy)} px`);
        sceneSize();
      },
      () => {},
      'grabbing',
      3,
      () => {
        patchUI({ panX: x, panY: y });
        sceneSize();
        meter();
      }
    );
    return;
  }
  if (!eventTarget(e).closest<HTMLElement>('#paper') && mode !== 'shape') return;
  const rig = cur();
  if (mode === 'select' && rig?.skeleton && rig.id === readUI().rigLayer) {
    startBoneGesture(rig, e, stagePoint, pickLayer);
    return;
  }
  if (isInk(mode) || isArt(mode)) $('stage').focus({ preventScroll: true });
  const grip = eventTarget(e).closest<HTMLElement>('[data-transform-handle]');
  if (mode === 'select' && grip) return transformGrip(e, Number(grip.dataset.transformHandle), stagePoint);
  if (artDown(mode, e, drawingPoint)) return;
  if (mode === 'brush' || mode === 'eraser' || (mode === 'paintbrush' && readUI().drawAs === 'pixel')) {
    dragStroke(e);
    return;
  }
  if (isInk(mode)) return inkDown(e, drawingPoint, mode);
  const group = drawingOwner(scene(), cur());
  if ((mode === 'shape' || mode === 'text') && group && lockedArt(scene(), group))
    return say('Unlock this group to add artwork', 'Lock');
  if (mode === 'shape' || mode === 'roi') a = new DOMPoint(...drawingPoint(e));
  const intoGroup = (p: DOMPoint) =>
    group
      ? p.matrixTransform(
          objectMatrix(group)
            .translate(-scene().w / 2, -scene().h / 2)
            .inverse()
        )
      : p;
  if ((mode === 'shape' || mode === 'text') && group) {
    a = intoGroup(a);
    if (!Number.isFinite(a.x + a.y)) return say('Increase the group scale to draw', 'Info');
  }
  if (mode === 'text') {
    inputDialog('New text', 'Text', 'Title', (v) =>
      mutate(() => {
        let l = addLayer('text');
        l.fill = readUI().ink;
        l.text = v;
        l.name = v.slice(0, 40);
        prop(l, 'x').v = a.x;
        prop(l, 'y').v = a.y;
        patchUI({ tool: 'select' });
      })
    );
    return;
  }
  if (mode === 'mask' || mode === 'path' || mode === 'morph') {
    let l = cur();
    if (!assertEditable(l)) return;
    const plane = drawingPlane(l);
    if (l.space && !plane) return say('Choose a visible artwork card first', 'Info');
    const at = (ev: PointerEvent) => localPoint(l, ev, plane),
      stream = new Trail(e, at(e), readUI().art, zoom()),
      pts = stream.points;
    gesture(
      e,
      (_dx, _dy, ev) => {
        stream.take(ev, at);
        let c = $('overlay'),
          ctx = c.getContext('2d')!;
        paintOverlay();
        ctx.save();
        ctx.scale(c.width / scene().w, c.height / scene().h);
        if (!plane) {
          const m = objectMatrix(l);
          ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
        }
        ctx.strokeStyle = '#ff764d';
        ctx.lineWidth = (2 * scene().w) / c.width;
        ctx.beginPath();
        for (const point of pts) ctx.lineTo(...(plane ? plane.screen(...point) : point));
        ctx.stroke();
        ctx.restore();
      },
      (moved, ev) => {
        if (moved) stream.take(ev, at, true);
        patchUI({ tool: 'select' });
        if (!moved || pts.length <= 2) {
          refresh();
          return;
        }
        mutate(() => {
          if (mode === 'mask') createMask(l, 'Path', pts);
          else if (mode === 'morph') setMorph(l, pts);
          else {
            l.path = pts;
            put(l, 'path', readUI().frame, 0);
            put(l, 'path', Math.min(frameMax(), readUI().frame + Math.round(scene().fps * 2)), 100);
            l.open = true;
            l.show = [...new Set([...(l.show || []), 'path'])];
          }
        });
      },
      'crosshair',
      2,
      cancelInk
    );
    return;
  }
  if (mode === 'shape' || mode === 'roi') {
    let l: Layer;
    const roi = readUI().roi;
    gesture(
      e,
      (_dx, _dy, ev, first) => {
        const end = new DOMPoint(...drawingPoint(ev)),
          b = mode === 'shape' ? intoGroup(end) : end;
        const [start, finish] = constrainedBox(
          [a.x, a.y],
          [b.x, b.y],
          readUI().art.aspect,
          shiftOn(ev),
          altOn(ev)
        );
        const x = Math.min(start[0], finish[0]),
          y = Math.min(start[1], finish[1]),
          w = Math.abs(start[0] - finish[0]),
          he = Math.abs(start[1] - finish[1]);
        if (readUI().art.feedback && ev.type !== 'pointerup') meter(`${rnd(w, 1)} × ${rnd(he, 1)} px`);
        if (mode === 'roi') {
          patchUI({ roi: [x, y, w, he] });
          paintOverlay();
          return;
        }
        if (first) {
          begin();
          l = addLayer('shape');
          l.shape = readUI().shape || 'Rectangle';
          l.fill = readUI().ink;
        }
        prop(l, 'x').v = x + w / 2;
        prop(l, 'y').v = y + he / 2;
        prop(l, 'width').v = w;
        prop(l, 'height').v = he;
        paintPreview(true);
      },
      (moved) => {
        if (!group || mode === 'roi') patchUI({ tool: 'select' });
        if (mode === 'roi') {
          refresh();
          return;
        }
        if (!moved) {
          begin();
          l = addLayer('shape');
          l.shape = readUI().shape || 'Rectangle';
          l.fill = readUI().ink;
          prop(l, 'x').v = a.x;
          prop(l, 'y').v = a.y;
        }
        commit();
        if (group) scrollToLayer(l.id);
      },
      mode === 'shape' ? 'shape' : 'crosshair',
      3,
      () => {
        if (mode === 'roi') patchUI({ roi });
        cancelInk();
      }
    );
    return;
  }
  // Unhandled drawing or specialized tools must never fall through to moving artwork.
  if (mode !== 'select') return;
  let l = pickLayer(a);
  if (!l) {
    if (!shiftOn(e)) {
      editor().clearSelection();
      patchUI({ sel: [] });
      paintOverlay();
    }
    return;
  }
  if (lockedArt(scene(), l)) return;
  if (!readUI().sel.includes(l.id) || shiftOn(e)) {
    selectLayer(l.id, shiftOn(e));
    measureTimeline();
    paintOverlay();
  }
  const sc = scene();
  const { roots, align } = moveTargets(
    editable().filter(
      (l) => !l.space && !lockedArt(sc, l) && !['camera', 'audio', 'adjust'].includes(l.type)
    ),
    sc
  );
  const scaling = altOn(e);
  if (!roots.length || !roots.every((l) => writable(l, scaling ? ['sx', 'sy'] : ['x', 'y'], true))) return;
  const start = roots.map((l) => ({
    l,
    inverse: dragBasis(l),
    x: baseValue(l, 'x', readUI().frame, scene()),
    y: baseValue(l, 'y', readUI().frame, scene()),
    sx: baseValue(l, 'sx', readUI().frame, scene()),
    sy: baseValue(l, 'sy', readUI().frame, scene()),
  }));
  gesture(
    e,
    (dx, _dy, ev, first) => {
      if (first) begin();
      const b = stagePoint(ev);
      let mx = Math.round(b.x - a.x),
        my = Math.round(b.y - a.y);
      const axis = shiftOn(ev) ? (Math.abs(mx) > Math.abs(my) ? 1 : 0) : undefined;
      if (axis === 0) mx = 0;
      if (axis === 1) my = 0;
      if (scaling) clearCue();
      else if (align) [mx, my] = align([mx, my], ev, axis);
      for (let { l, x, y, sx, sy, inverse } of start) {
        if (scaling) {
          let v = Math.max(0.002, 1 + dx / 180);
          setValue(l, 'sx', sx * v);
          setValue(l, 'sy', sy * v);
        } else {
          setValue(l, 'x', x + inverse.a * mx + inverse.c * my);
          setValue(l, 'y', y + inverse.b * mx + inverse.d * my);
        }
      }
      paintPreview(true);
    },
    (moved) => {
      if (moved) commit();
    },
    'move',
    3,
    cancelInk
  );
}

function dropFile(x: DataTransfer, el: HTMLElement, e: DragEvent) {
  const row = el.closest<HTMLElement>('[data-l]')?.dataset.l,
    target = row ? L(row) : undefined,
    lane = el.closest('#lanes'),
    f = lane ? pointerFrame(e, false) : readUI().frame;
  if (x.files?.length) {
    const files = Array.from(x.files);
    if (lane && files.every((file) => /^(audio|video)\//.test(file.type))) {
      const sc = scene();
      importFiles(files, (items) => {
        if (scene() !== sc) return;
        for (const item of items) if (item.type !== 'video') layerFromMedia(item, f, row);
        const videos = items.filter((m) => m.type === 'video');
        if (videos.length)
          requestAnimationFrame(() =>
            placeVideo({ frame: f, at: row, asset: videos[0].id, next: videos.slice(1).map((m) => m.id) })
          );
      });
    } else importFiles(files);
    return;
  }
  let id = x.getData('kinetic/asset'),
    fx = x.getData('kinetic/effect'),
    src = x.getData('kinetic/layer');
  if (id && media(id)) {
    insertAsset(id, f, target?.id);
  }
  const external = x.getData('kinetic/external-asset');
  if (external) {
    const found = findExternalAsset(external);
    if (found) void insertExternalAsset(found, { frame: f, at: target?.id });
  }
  const assets = x.getData('kinetic/assets');
  if (assets) {
    try {
      (JSON.parse(assets) as string[]).forEach((id) => media(id) && insertAsset(id, f, target?.id));
    } catch {}
  }
  if (fx && FX[fx]) {
    if (target) selectLayer(target.id);
    run('fx-add', fx);
  }
  if (src && (target || lane)) {
    let l = L(src);
    if (!l) return;
    if (target?.id === src) return;
    if (target && e.altKey) {
      mutate(() => setParent(l, target.id));
      return;
    }
    const ids = readUI().sel.includes(src) ? readUI().sel : [src];
    if (target && (ids.includes(target.id) || ancestors(target, scene()).some((p) => ids.includes(p.id))))
      return say('Cannot drop a group into itself', 'Info');
    const dest = target ? ownerOf(scene(), target.id) : undefined;
    if (dest?.lock) return say('Unlock the graph to add layers', 'Lock');
    // The pointer's height over the row picks the exact slot: top edge
    // before the row, bottom edge after its subtree, a group row's middle
    // into the group. Dropping on empty lane space lands after the last
    // layer instead of doing nothing.
    const rowEl = el.closest<HTMLElement>('[data-l]');
    const rect = rowEl?.getBoundingClientRect();
    const zone = target
      ? layerDropZone(rect?.height ? (e.clientY - rect.top) / rect.height : 0, target.type === 'group')
      : 'after';
    const anchor = target ?? scene().layers[scene().layers.length - 1];
    if (!anchor) return;
    mutate(
      () => {
        dropLayers(scene(), ids, { kind: zone, id: anchor.id });
        if (dest) patchUI({ nodeOwner: dest.id });
        selectLayer(src);
      },
      dest ? `Added to ${dest.name}` : undefined
    );
  }
}

export function wheelStage(e: WheelEvent) {
  if (eventTarget(e).closest('#space-panel')) return;
  e.preventDefault();
  if (!dragging) scrollZoom(e);
}
let stagePinch: number | null = null;
/** Safari trackpad pinch on the stage, fed to scrollZoom as ctrl-wheel. */
export function gestureStage(e: Event) {
  const scale = (e as Event & { scale?: number }).scale;
  if (e.type === 'gesturestart') {
    e.preventDefault();
    stagePinch = scale || 1;
    return;
  }
  if (e.type === 'gestureend') {
    stagePinch = null;
    return;
  }
  e.preventDefault();
  if (!scale || !stagePinch) return;
  const ratio = scale / stagePinch;
  stagePinch = scale;
  if (ratio === 1 || dragging) return;
  const me = e as MouseEvent;
  scrollZoom({
    clientX: me.clientX,
    clientY: me.clientY,
    deltaY: -Math.log(ratio) * 110,
    deltaMode: 0,
    ctrlKey: true,
  } as WheelEvent);
}

export function stageDoubleClick(e: MouseEvent) {
  if (readUI().rigLayer && readUI().rigLayer === cur()?.id) return;
  if (eventTarget(e).closest('#space-panel')) return;
  if (readUI().tool === 'viewRotate') return rotateView(0);
  if (readUI().tool === 'sliceSelect' || readUI().tool === 'artboard') return areaDialog();
  if (readUI().tool === 'select' && !eventTarget(e).closest<HTMLElement>('button,[data-transform-handle]')) {
    if (cur()?.type === 'group') {
      const child = pickLayer(stagePoint(e as PointerEvent), undefined, true);
      if (child) {
        selectLayer(child.id);
        measureTimeline();
        paintOverlay();
      }
      return;
    }
    if (cur()?.photo) return frameDialog();
    if (currentDrawing()?.chart) return chartDialog();
    if (cur()?.type === 'comp') run('open-comp');
    else if (cur()?.type === 'text') run('edit-text');
    else {
      patchUI({ handles: !readUI().handles });
      paintOverlay();
    }
  } else if (readUI().tool === 'hand') run('view-fit');
}

export function wireDrop(signal: AbortSignal) {
  document.addEventListener(
    'dragstart',
    (e) => {
      if (e.defaultPrevented || eventTarget(e).closest('#node-editor')) return;
      let t = eventTarget(e).closest<HTMLElement>('[draggable=true]');
      if (!t) return;
      hideTip();
      let d = t.dataset;
      let kind = d.asset ? 'asset' : d.effect ? 'effect' : 'layer';
      e.dataTransfer!.setData('kinetic/' + kind, d.asset || d.effect || d.l || '');
      if (kind === 'asset') {
        const many = readUI().assetMany ?? [];
        if (many.length > 1 && many.includes(d.asset!))
          e.dataTransfer!.setData('kinetic/assets', JSON.stringify(many));
      }
      e.dataTransfer!.effectAllowed = 'copyMove';
    },
    { signal }
  );
  const clear = () => {
    qa('.drop').forEach((el) => el.classList.remove('drop'));
    qa('[data-drop]', $('#tracks') ?? document).forEach((el) => el.removeAttribute('data-drop'));
  };
  document.addEventListener(
    'dragover',
    (e) => {
      e.preventDefault();
      let el = eventTarget(e).closest<HTMLElement>('.lane,.label-row,#stage,#assets,#layer-list');
      if (el && !el.classList.contains('drop')) {
        clear();
        el.classList.add('drop');
      }
      // Layer drags over timeline rows show the exact landing slot
      // (before / into / after) on both the label and its lane.
      const row = eventTarget(e).closest<HTMLElement>('.label-row[data-l],.lane[data-l]');
      if (e.dataTransfer?.types.includes('kinetic/layer') && row && !row.hasAttribute('data-graph-layer')) {
        const layer = L(row.dataset.l);
        const rect = row.getBoundingClientRect();
        const zone = layerDropZone(
          rect.height ? (e.clientY - rect.top) / rect.height : 0,
          layer?.type === 'group'
        );
        qa('[data-drop]', $('#tracks') ?? document).forEach((n) => {
          if (n.dataset.l !== row.dataset.l) n.removeAttribute('data-drop');
        });
        qa(`[data-l="${row.dataset.l}"]`, $('#tracks') ?? document).forEach((n) =>
          n.setAttribute('data-drop', zone)
        );
        e.dataTransfer.dropEffect = 'move';
      }
    },
    { signal }
  );
  document.addEventListener('dragend', clear, { signal });
  document.addEventListener(
    'dragleave',
    (e) => {
      if (!e.relatedTarget) clear();
    },
    { signal }
  );
  document.addEventListener(
    'drop',
    (e) => {
      e.preventDefault();
      clear();
      if (e.dataTransfer) dropFile(e.dataTransfer, eventTarget(e), e);
    },
    { signal }
  );
}
