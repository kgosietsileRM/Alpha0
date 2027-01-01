import type { Pass, Settings } from '@/reel/types';
import { maximized } from '@/timeline/maximized';
import { surfacePaint } from '@/surface/shade';
import type { Maps3 } from '@/surface/model';
import { settings as userSettings } from '@/studio/settings';
import { proofState, isolateChannel } from '@/desk/proof';
import { timelineVisible } from '@/state/view';
import { asPicture } from '@/nodes/evaluate';
import { pathPaint } from '@/nodes/appearance';
import { previewSample } from '@/reel/players';
import { lensFor, pictureTools } from '@/fx/catalog';
import { applyBackdrop, isBackdropKind, type BackdropKind } from '@/fx/pixels';
import { chain, pass } from '@/reel/specs';
import { mediaActive, cutsFor } from '@/reel/timing';
import { colorPass, reveal, processPixels } from '@/reel/grade';
import { showBoard } from '@/flat/rigCursor';
import { warpInk } from '@/puppet/warp';
import { surfaceFor } from '@/puppet/performance';
import { applyLocalMotion } from '@/puppet/instances';
import { proofSkin } from '@/puppet/session';
import { registerPart, releasePart } from '@/puppet/author';
import { partDesign } from '@/puppet/performance';
import { packMask } from '@/puppet/coverage';
import { prepareDrawing, type Surfaces } from './drawingPass';
import { hex as colorHex } from '@/art/color';
import { drawDesk } from '@/art/overlay';
import { extent, walk } from '@/art/geometry';
import { pathsFor } from '@/ink/figures';
import { flatten } from '@/ink/curves';
import { typeBounds, paintType } from '@/art/letters';
import { fontStack } from '@/model/fonts';
import { paintLegend } from '@/art/charts';
import { paintFrame, planeMesh } from '@/art/plane';
import { isInk } from '@/ink/tools';
import { drawGuides } from '@/ink/guide';
import { paintArt } from '@/ink/render';
import { applyControls, assetValuesFor } from '@/flat/assets';
import { fieldFor, skinOwners, jointBasis, unionBounds } from '@/flat/skin';
import { rigGuides, type Plane2 } from '@/flat/guide';
import { pointBounds } from '@/nodes/contours';
import { cardProjection } from '@/space/pose';
import { strokeBounds } from '@/flat/draw';
import { paintPixels } from '@/flat/raster';
import { graphCameraName } from '@/space/stageLink';
import { withStageLinks, type RenderPass } from '@/space/stageLink';
import { angles, stagePose } from '@/space/pose';
import { Vector3, Quaternion } from 'three';
import { setValue } from '@/state/access';
import { applySurface, entry, layerEntry, settings, isVisual3, type Entry, type Set3 } from '@/space/data';
import { buildStage, type Stage } from '@/space/scene';
import { finish, paintStage } from '@/space/paint';
import { motionAt } from '@/nodes/geometry';
import { ancestors, isGraph, members } from '@/nodes/graph';
import {
  clearNodeCache,
  groupResult,
  isVisible,
  layerAt,
  liveNumber,
  paintDraft,
  sceneFrame,
} from '@/nodes/runtime';
import type { ImageOperation, Picture } from '@/nodes/types';
import { $, makeCanvas } from '@/app/dom';
import { say } from '@/app/overlays';
import { fillMonitor } from '@/engine/audio';
import { drawCache } from '@/engine/cache';
import { workCache } from '@/engine/footage';
import { commonPaint, drawGeometry } from './geometryPaint';
import { surface, displace, bendArtwork } from './fieldImages';
import { tweenVertices } from '@/engine/shapes';
import { type Ctx, type PaintOptions, type Source } from '@/engine/types';
import { blends } from '@/model/constants';
import { val } from '@/model/interpolate';
import { fxKey, stylize, matteLevels, effectBlends } from '@/model/finishing';
import { clamp, last, mix, mod, rgb } from '@/model/math';
import { animated, drawn, isCel, isIn, prop } from '@/model/tracks';
import {
  type AssetControl,
  type Box,
  type Effect,
  type Layer,
  type Scene,
  type Stroke,
  type Point,
} from '@/model/types';
import { L, celAt, cur, media, scene } from '@/state/access';
import { editor, patchUI, readUI, useEditor, workingProject } from '@/state/editor';

/* Canvas compositing. Media files, decoded sources and previews are not part of undo snapshots. */
export const sources: Record<string, Source> = Object.create(null);
export const fileData: Record<string, string> = Object.create(null);
export const rendered = new Map<number, HTMLCanvasElement>();
let cachedMax = 45,
  lastCachePaint = 0;
export function invalidate() {
  clearNodeCache();
  workCache.clear();
  rendered.clear();
  lastCachePaint = 0;
  let ch = $('cache');
  if (ch) ch.getContext('2d')!.clearRect(0, 0, ch.width, ch.height);
}

export async function loadImg(url: string) {
  let a = new Image();
  a.src = url;
  await a.decode();
  return a;
}

export async function engineReady() {
  useEditor.setState({ ready: true });
}

export function mat(x = 0, y = 0) {
  return new DOMMatrix().translate(x, y);
}

/** Follow the guide's live drawing, not a frozen preview. This same basis
 * converts pointer deltas for copies placed along a rotated path. */
function guideBasis(l: Layer, sc: Scene, f: number, visited: string[]) {
  const marker = l.placement;
  if (!marker) return;
  const guide = L(marker.guide, sc);
  if (!guide || visited.includes(guide.id) || guide.type !== 'vector') return;
  const n = liveNumber(guide, 'nodeDrawing', f, sc) ?? celAt(guide, guide.in + localTime(guide, f, sc))?.d;
  const line = guide.drawings?.[n || 0]?.strokes[marker.stroke || 0];
  const path = line?.art ? pathsFor(line.art)[marker.path || 0] : undefined;
  const points = path ? flatten(path) : line?.pts;
  if (!points || points.length < 2) return;
  const track = walk(points, path?.closed),
    sample = track.at(marker.t * track.length);
  return world(guide, f, sc, visited)
    .translate(...sample.p)
    .rotate(marker.align ? (sample.angle * 180) / Math.PI : 0);
}

export function world(l: Layer, f: number, sc = scene(), visited: string[] = []): DOMMatrix {
  if (!l || visited.includes(l.id) || visited.length > 24) return mat();
  l = layerAt(l, sc, f);
  let next = [...visited, l.id];
  let get = (k: string) => val(l, k, f, sc);
  let x = get('x'),
    y = get('y'),
    sx = get('sx') * 0.01,
    sy = get('sy') * 0.01,
    angle = get('rot');
  const parentLayer = L(l.parent, sc);
  let parent = parentLayer ? layerAt(parentLayer, sc, f) : undefined,
    basis = parentBasis(l, parent, f, sc, next);
  if (l.path?.length || l.props.motionX || l.props.motionY || l.props.motionAngle) {
    const offset = motionAt(l.path, get('path'), l.orient);
    x += liveNumber(l, 'motionX', f, sc) ?? offset.motionX;
    y += liveNumber(l, 'motionY', f, sc) ?? offset.motionY;
    angle += liveNumber(l, 'motionAngle', f, sc) ?? offset.motionAngle;
  }
  if (l.constraint && l.target) {
    let t = L(l.target, sc);
    if (t && !next.includes(t.id)) {
      const base = { x, y, sx, sy, angle };
      const m = basis.inverse().multiply(world(t, f, sc, next)),
        dx = m.e + get('followX') - x,
        dy = m.f + get('followY') - y;
      if (l.constraint === 'Look at') angle += (Math.atan2(dy, dx) * 180) / Math.PI;
      if (l.constraint === 'Position') {
        x = m.e + get('followX');
        y = m.f + get('followY');
      }
      if (l.constraint === 'Scale') {
        const factor = get('followScale') / 100;
        sx = Math.hypot(m.a, m.b) * factor;
        sy = Math.hypot(m.c, m.d) * factor;
      }
      if (l.constraint === 'Rotation') angle = (Math.atan2(m.b, m.a) * 180) / Math.PI;
      if (l.constraint === 'IK') {
        let a = Math.max(1, get('tip')),
          b = l.ikLength || a,
          d = clamp(Math.hypot(dx, dy), 0.001, a + b);
        angle =
          ((Math.atan2(dy, dx) -
            (l.flipIK ? -1 : 1) * Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1))) *
            180) /
          Math.PI;
      }
      if (['Look at', 'Rotation', 'IK'].includes(l.constraint)) angle += get('followAngle');
      const strength = clamp(get('follow') / 100, 0, 1);
      if (strength < 1) {
        x = mix(base.x, x, strength);
        y = mix(base.y, y, strength);
        sx = mix(base.sx, sx, strength);
        sy = mix(base.sy, sy, strength);
        angle = base.angle + (mod(angle - base.angle + 180, 360) - 180) * strength;
      }
    }
  }
  if (parent?.constraint === 'IK' && l.type === 'bone' && parent.target) {
    let t = L(parent.target, sc);
    if (t && !next.includes(parent.target)) {
      let m = basis.inverse().multiply(world(t, f, sc, next));
      const target =
        (Math.atan2(m.f + val(parent, 'followY', f, sc) - y, m.e + val(parent, 'followX', f, sc) - x) * 180) /
        Math.PI;
      const strength = clamp(val(parent, 'follow', f, sc) / 100, 0, 1);
      angle = strength === 1 ? target : angle + (mod(target - angle + 180, 360) - 180) * strength;
    }
  }
  basis = guideBasis(l, sc, f, next) ?? basis;
  return basis
    .translate(x, y)
    .rotate(angle)
    .skewX(get('skew'))
    .skewY(clamp(get('skewY'), -89, 89))
    .scale(sx, sy)
    .translate(-get('ax'), -get('ay'));
}

function parentBasis(l: Layer, parent: Layer | undefined, f: number, sc: Scene, next: string[]) {
  let basis = parent ? world(parent, f, sc, next) : mat();
  const container = l.folder && L(l.folder, sc);
  if (container && !parent) basis = world(container, f, sc, next).translate(-sc.w / 2, -sc.h / 2);
  if (parent && l.socket2 && parent.skeleton) basis = basis.multiply(jointBasis(parent, l.socket2, sc, f));
  if (parent && l.inherit && l.inherit !== 'All') {
    let pos = mat(basis.e, basis.f);
    if (l.inherit === 'Position + rotation') pos = pos.rotate((Math.atan2(basis.b, basis.a) * 180) / Math.PI);
    if (l.inherit === 'Position + scale')
      pos = pos.scale(Math.hypot(basis.a, basis.b), Math.hypot(basis.c, basis.d));
    basis = pos;
  }
  if (parent && l.offsetMatrix) basis = basis.multiply(new DOMMatrix(l.offsetMatrix));
  if (!parent && l.flatOffset) basis = basis.multiply(new DOMMatrix(l.flatOffset));
  return basis;
}
/** Bind without a jump, including when the part was already under a transformed
 * folder. The compensation is a constant rest offset; its animation is intact. */
export function attachJoint(l: Layer, p?: Layer, socket2?: string, preserve = true) {
  const f = readUI().frame,
    sc = scene(),
    next = [l.id];
  const old = parentBasis(l, L(l.parent), f, sc, next);
  const change = {
    parent: p?.id || '',
    socket2,
    offsetMatrix: undefined,
    flatOffset: undefined,
    inherit: 'All',
  };
  const offset = parentBasis({ ...l, ...change }, p, f, sc, next)
    .inverse()
    .multiply(old);
  const values = [offset.a, offset.b, offset.c, offset.d, offset.e, offset.f];
  if (preserve && !values.every(Number.isFinite)) return false;
  if ((l.socket2 && l.parent !== p?.id) || (l.socket2 && !socket2)) {
    const r = L(l.parent)?.skeleton;
    if (r) releasePart(r, l.id);
  }
  if (p?.skeleton && socket2) registerPart(p, l, socket2, 'Cutout');
  Object.assign(l, change);
  if (preserve) {
    if (p) l.offsetMatrix = values;
    else l.flatOffset = values;
  }
  return true;
}

export function setParent(l: Layer, id: string, preserve = true, socket?: number) {
  let p = L(id),
    a = p,
    seen = new Set([l.id]);
  while (a) {
    if (seen.has(a.id)) {
      say('Parenting would create a cycle', 'CircleAlert');
      return;
    }
    seen.add(a.id);
    a = L(a.parent);
  }
  if (l.space) {
    if (p && (!p.space || p.space.role === 'World')) {
      say('Choose a 3D parent or controller', 'Info');
      return;
    }
    const sc = scene(),
      f = readUI().frame;
    const before = preserve
      ? stagePose(sc, spaceItems(sc, f), f).actors.get(l.id)?.pivot.matrixWorld.clone()
      : undefined;
    l.parent = id || '';
    l.space.socket = socket;
    l.space.linked = true;
    delete l.offsetMatrix;
    if (l.space.role === 'Card') l.space.keepSize = false;
    if (before) {
      const actor = stagePose(sc, spaceItems(sc, f), f).actors.get(l.id);
      if (actor) {
        const pos = new Vector3(),
          q = new Quaternion(),
          scale = new Vector3();
        const relative = actor.pivot.parent!.matrixWorld.clone().invert().multiply(before);
        relative.decompose(pos, q, scale);
        const values = {
          x: pos.x + (p ? 0 : sc.w / 2),
          y: -pos.y + (p ? 0 : sc.h / 2),
          z: -pos.z,
          ...angles(q),
          sx: scale.x * 100,
          sy: scale.y * 100,
          sz: scale.z * 100,
        };
        for (const [k, v] of Object.entries(values)) setValue(l, k, v);
      }
    }
    return;
  }
  if (l.socket2 || l.flatOffset) {
    attachJoint(l, p, undefined, preserve);
    return;
  }
  let old = l.parent && L(l.parent);
  let basis = old ? world(old, readUI().frame) : mat();
  if (old && l.offsetMatrix) basis = basis.multiply(new DOMMatrix(l.offsetMatrix));
  l.parent = id || '';
  delete l.offsetMatrix;
  if (!preserve) return;
  if (p) {
    let target = world(p, readUI().frame).inverse().multiply(basis);
    if (!isFinite(target.a)) {
      l.parent = '';
      return;
    }
    l.offsetMatrix = [target.a, target.b, target.c, target.d, target.e, target.f];
  } else if (old) {
    let b = basis;
    let ox = val(l, 'x'),
      oy = val(l, 'y');
    for (let [k, v] of Object.entries({
      x: b.a * ox + b.c * oy + b.e - ox,
      y: b.b * ox + b.d * oy + b.f - oy,
      rot: (Math.atan2(b.b, b.a) * 180) / Math.PI,
    })) {
      let t = prop(l, k);
      t.v += v;
      t.keys.forEach((a) => (a.v += v));
    }
    for (let [k, s] of [
      ['sx', Math.hypot(b.a, b.b)],
      ['sy', Math.hypot(b.c, b.d)],
    ] as const) {
      let t = prop(l, k);
      t.v *= s;
      t.keys.forEach((a) => (a.v *= s));
    }
  }
}

function activeCam(sc: Scene, f: number) {
  return sc.layers.find(
    (l) =>
      l.type === 'camera' &&
      !l.space &&
      !partDesign(l, sc, f)?.hidden &&
      isVisible(l, sc, f) &&
      !inGroup(l, sc, (a) => !isVisible(a, sc, f)) &&
      isIn(l, f)
  );
}

function cameraMatrix(sc: Scene, l: Layer, f: number) {
  let c = activeCam(sc, f);
  if (!c || l.guide) return mat();
  let a = (k: string) => val(c, k, f, sc),
    j = a('shake'),
    z = val(l, 'z', f, sc),
    m = world(c, f, sc),
    zoom = Math.max(0.01, a('zoom') * 0.01) * clamp(1200 / (1200 + z), 0.04, 8);
  return mat(sc.w / 2 + Math.sin(f * 6.58) * j, sc.h / 2 + Math.cos(f * 14.2) * j)
    .scale(zoom)
    .rotate(-a('rot'))
    .translate(-m.e, -m.f);
}

export function objectMatrix(l: Layer, f = readUI().frame, sc = scene()) {
  l = layerAt(l, sc, f);
  return cameraMatrix(sc, l, f).multiply(world(l, f, sc));
}

/** Convert a direct manipulation back into the parent's axes, not the child's
 * scale and rotation. A rigid cutout can itself be in a transformed folder. */
export function dragBasis(l: Layer, sc = scene(), f = readUI().frame) {
  const basis = guideBasis(l, sc, f, [l.id]) ?? parentBasis(l, L(l.parent, sc), f, sc, [l.id]);
  const inverse = cameraMatrix(sc, l, f).multiply(basis).inverse();
  return Number.isFinite(inverse.a) ? inverse : mat();
}

export function localTime(l: Layer, f: number, sc = scene()) {
  l = layerAt(l, sc, f);
  let m = media(l.src),
    nested = workingProject().scenes[l.child || ''];
  let n = (m?.duration || 0) * sc.fps || (nested?.n * sc.fps) / nested?.fps || l.srcLength || l.out - l.in;
  const source = liveNumber(l, 'source', f, sc);
  let t =
    source ??
    (l.remap
      ? val(l, 'source', f, sc)
      : (l.freeze ??
        (f - l.in) * (liveNumber(l, 'nodeRate', f, sc) ?? l.rate ?? 1) +
          (liveNumber(l, 'nodeOffset', f, sc) ?? l.offset ?? 0)));
  if (l.reverse) t = n - 1 - t;
  if (l.cycle === 'Loop') t = mod(t, n);
  else if (l.cycle === 'Ping-pong') t = Math.max(0, n - 1 - Math.abs(mod(t, (n - 1 || 1) * 2) - (n - 1)));
  return t;
}

export function inGroup(
  l: Layer,
  sc = scene(),
  predicate: (a: Layer) => boolean | undefined = (a) => a.hidden
) {
  let a = l.folder && L(l.folder, sc),
    d = 0;
  while (a && d++ < 25) {
    if (predicate(a)) return true;
    a = a.folder && L(a.folder, sc);
  }
  return false;
}

export function live(l: Layer, f: number, sc: Scene, solo = false, output = false) {
  return (
    !partDesign(l, sc, f)?.hidden &&
    isVisible(l, sc, f) &&
    mediaActive(l, f, sc) &&
    !inGroup(l, sc, (a) => !isVisible(a, sc, f)) &&
    (!solo || l.solo || inGroup(l, sc, (o) => o.solo)) &&
    (!output || (!layerAt(l, sc, f).guide && !l.reel?.reference))
  );
}

function drawStroke(c: Ctx, s: Stroke) {
  if (!s.pts?.length && !s.art) return;
  c.save();
  c.globalAlpha *= s.alpha ?? 1;
  c.globalCompositeOperation = s.eraser ? 'destination-out' : 'source-over';
  if (s.art) {
    paintArt(c, s);
    c.restore();
    return;
  }
  c.strokeStyle = s.color;
  c.fillStyle = s.color;
  c.lineJoin = c.lineCap = 'round';
  c.lineWidth = s.w;
  let a = s.pts;
  c.beginPath();
  c.moveTo(...a[0]);
  if (a.length < 2) {
    c.arc(a[0][0], a[0][1], s.w / 2, 0, Math.PI * 2);
    c.fill();
  } else {
    for (let i = 1; i < a.length - 1; i++) {
      let nxt = a[i + 1];
      c.quadraticCurveTo(a[i][0], a[i][1], (a[i][0] + nxt[0]) / 2, (a[i][1] + nxt[1]) / 2);
    }
    c.lineTo(...last(a));
    c.stroke();
  }
  c.restore();
}

export function boxFor(l: Layer, f = readUI().frame, sc = scene()): Box {
  l = layerAt(l, sc, f);
  let v = (k: string) => val(l, k, f, sc);
  if (l.plane) return extent(l.plane.corners);
  if (l.photo) {
    const w = Math.max(1, v('width')),
      h = Math.max(1, v('height'));
    return [-w / 2, -h / 2, w, h];
  }
  if (l.type === 'text') {
    const size = Math.max(1, v('size'));
    const c = makeCanvas(1, 1).getContext('2d')!;
    const pad = Math.max(0, v('stroke')) / 2;
    if (l.layout) {
      const [x, y, w, h] = typeBounds(c, l, size);
      return [x - pad, y - pad, w + pad * 2, h + pad * 2];
    }
    c.font = `${l.italic ? 'italic ' : ''}${l.bold ? '750' : '500'} ${size}px ${fontStack(l.font)}`;
    c.textAlign = l.align || 'center';
    c.textBaseline = 'middle';
    const lines = (l.text || '').split('\n');
    const pts: Point[] = [];
    lines.forEach((line, i) => {
      const m = c.measureText(line);
      const y = (i - (lines.length - 1) / 2) * size * 1.14;
      pts.push([-m.actualBoundingBoxLeft - pad, y - m.actualBoundingBoxAscent - pad]);
      pts.push([m.actualBoundingBoxRight + pad, y + m.actualBoundingBoxDescent + pad]);
    });
    return extent(pts);
  }
  if (l.inkPath || l.pixelPlane) {
    const index = liveNumber(l, 'nodeDrawing', f, sc) ?? celAt(l, l.in + localTime(l, f, sc))?.d;
    const box = strokeBounds(l.drawings?.[index || 0]);
    if (box) return box;
  }
  if (l.type === 'shape' || l.type === 'guide') {
    const w = Math.max(0.1, v('width')),
      h = Math.max(0.1, v('height'));
    const contour =
      l.shape === 'Path' && l.points?.length
        ? tweenVertices(l, v('morph') / 100).map(([x, y]): Point => [x * w, y * h])
        : undefined;
    const [x, y, bw, bh] = contour?.length ? extent(contour) : [-w / 2, -h / 2, w, h];
    // Canvas uses miter joins for polygonal shapes, which can extend well
    // beyond half the line width at acute corners.
    const stroke = l.guide ? v('stroke') || 3 : Math.max(0, v('stroke'));
    const pad = stroke * (contour || l.shape === 'Star' || l.shape === 'Triangle' ? 5 : 0.5);
    return [x - pad, y - pad, bw + 2 * pad, bh + 2 * pad];
  }
  let m = media(l.src),
    nest = workingProject().scenes[l.child || ''];
  if ((m && !m.builtin) || nest) {
    let w = nest?.w || m?.w || sc.w,
      he = nest?.h || m?.h || sc.h;
    return [-w / 2, -he / 2, w, he];
  }
  if (l.type === 'bone') return [0, -10, v('tip'), 20];
  if (l.type === 'null') return [-32, -32, 64, 64];
  return [-sc.w * 0.5, -sc.h * 0.5, sc.w, sc.h];
}

/** Instance overrides form a frame-local scene. Two copies of the same
 * composition may feed their child's graph different inputs at the same time. */
export function instanceScene(l: Layer, sc: Scene, f: number, child: Scene) {
  const read = (d: AssetControl) => (l.props[d.key] ? val(l, d.key, f, sc) : d.initial);
  const base = applyControls(child, read);
  const viewed = applyLocalMotion(base, l, f, sc);
  // Node Asset Properties sockets read this instance's values, not the
  // defaults shared by every linked copy.
  const assetValues = assetValuesFor(child, read);
  if (!l.overrides?.length) return { ...viewed, assetValues };
  const layers = viewed.layers.map((layer) => {
    const overrides = l.overrides!.filter((x) => x.id === layer.id);
    if (!overrides.length) return layer;
    const props = { ...layer.props };
    for (const x of overrides) props[x.k] = { v: val(l, x.key, f, sc), keys: [] };
    return { ...layer, props };
  });
  return { ...child, layers, assetValues };
}

/** Graph pictures can contain transformed member layers as well as generated
 * paths and rasters. Measure them in the same scene and group coordinates as
 * paintParts rather than assuming every graph fills a centered scene canvas. */
function graphSelectionBounds(group: Layer, sc: Scene, f: number): Box | undefined {
  const inverse = objectMatrix(group, f, sc).inverse();
  if (!Number.isFinite(inverse.a)) return;
  const points: Point[] = [];
  let effectPad = 0;
  const add = (box: Box, matrix: DOMMatrix) => {
    const [x, y, w, h] = box;
    for (const a of [x, x + w])
      for (const b of [y, y + h]) {
        const q: Point = [matrix.a * a + matrix.c * b + matrix.e, matrix.b * a + matrix.d * b + matrix.f];
        if (q.every(Number.isFinite)) {
          const px = effectPad * (Math.abs(inverse.a) + Math.abs(inverse.c));
          const py = effectPad * (Math.abs(inverse.b) + Math.abs(inverse.d));
          points.push([q[0] - px, q[1] - py], [q[0] + px, q[1] + py]);
        }
      }
  };
  for (const picture of groupResult(group, sc, f)?.images ?? [])
    for (const part of picture.parts) {
      if (part.opacity === 0) continue;
      // Image operators apply to the rendered scene-sized intermediate, around
      // the scene center, after its source has been placed.
      const post = mat(sc.w / 2 + (part.x || 0), sc.h / 2 + (part.y || 0))
        .rotate(part.rotation || 0)
        .scale(clamp(part.scale ?? 1, -1e4, 1e4))
        .translate(-sc.w / 2, -sc.h / 2);
      effectPad = Math.max(
        0,
        ...(part.filters ?? [])
          .filter((filter) => filter.name === 'Blur (px)')
          .map((filter) => filter.amount * 3)
      );
      if (part.warps?.length) {
        // Displacement can move any pixel in the scene-sized intermediate.
        add([0, 0, sc.w, sc.h], inverse.multiply(post));
        continue;
      }
      const src = part.id ? L(part.id, sc) : undefined;
      if (src) {
        if (!drawn(src) || !live(src, f, sc)) continue;
        const mesh = src.skeleton?.skin ? fieldFor(src, sc, f, skinBox(src, sc, f)) : undefined;
        add(
          mesh ? pointBounds(mesh.vertices) : boxFor(src, f, sc),
          inverse.multiply(post).multiply(objectMatrix(src, f, sc))
        );
      } else {
        if (part.geometry) {
          const m = inverse.multiply(post).multiply(objectMatrix(group, f, sc));
          for (const path of part.geometry.paths) {
            if (!path.points.length) continue;
            const paint = pathPaint(path);
            const pad = paint.stroke
              ? (Math.max(0, paint.width ?? 2) * (paint.join === 'miter' ? (paint.miter ?? 10) : 1)) / 2
              : 0;
            const [x, y, w, h] = pointBounds(path.points);
            add([x - pad, y - pad, w + 2 * pad, h + 2 * pad], m);
          }
        }
        if (part.raster) {
          const r = part.raster;
          add(
            [r.x - r.width / 2, r.y - r.height / 2, r.width, r.height],
            inverse.multiply(post).multiply(objectMatrix(group, f, sc))
          );
        }
        if (part.drawing || part.space) {
          add(
            [-sc.w / 2, -sc.h / 2, sc.w, sc.h],
            inverse.multiply(post).multiply(objectMatrix(group, f, sc))
          );
        }
      }
    }
  const box = pointBounds(points);
  return points.length && box.every(Number.isFinite) && box[2] > 0.1 && box[3] > 0.1 ? box : undefined;
}

/** Character compositions retain a full, transparent source canvas. Use the
 * actual posed artwork for picking and handles, never that transparent margin.
 * This is also the reference span when seeding a rig on a draw group. */
export function selectionBounds(l: Layer, sc = scene(), f = readUI().frame): Box {
  const child = workingProject().scenes[l.child || ''];
  const character = child?.character;
  const bounds = (o: Layer, time: number, view: Scene) => {
    const mesh = o.skeleton?.skin ? fieldFor(o, view, time, skinBox(o, view, time)) : undefined;
    return mesh ? pointBounds(mesh.vertices) : boxFor(o, time, view);
  };
  if (l.nodeGraph && !l.nodeGraph.disabled) return graphSelectionBounds(l, sc, f) ?? bounds(l, f, sc);
  if (!character && l.type !== 'group') {
    let box = bounds(l, f, sc);
    const inverse = objectMatrix(l, f, sc).inverse();
    if (!Number.isFinite(inverse.a)) return box;
    for (const owner of skinOwners(l, sc, f)) {
      const mesh = fieldFor(owner, sc, f, skinBox(owner, sc, f), false, l.id);
      if (!mesh) continue;
      const m = inverse.multiply(objectMatrix(owner, f, sc));
      const pts: Point[] = mesh.vertices.map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]);
      if (pts.length && pts.every(([x, y]) => Number.isFinite(x + y)))
        box = unionBounds(box, pointBounds(pts));
    }
    return box;
  }
  const view = character ? instanceScene(l, sc, f, child) : sc;
  const frame = character ? Math.floor((localTime(l, f, sc) * child.fps) / sc.fps) : f;
  const toLocal = character ? mat(-child.w / 2, -child.h / 2) : objectMatrix(l, f, sc).inverse();
  const points: Point[] = [];
  const parts = character ? view.layers : members(sc, l.id);
  for (const part of parts) {
    if (part.nodeGraph && !part.nodeGraph.disabled && live(part, frame, view)) {
      const box = graphSelectionBounds(part, view, frame);
      if (box) {
        const m = toLocal.multiply(objectMatrix(part, frame, view));
        const [x, y, w, h] = box;
        for (const a of [x, x + w])
          for (const b of [y, y + h]) points.push([m.a * a + m.c * b + m.e, m.b * a + m.d * b + m.f]);
      }
      continue;
    }
    if (!drawn(part) || part.space || part.guide || part.type === 'adjust' || !live(part, frame, view))
      continue;
    if (part.inkPath || part.pixelPlane) {
      const index =
        liveNumber(part, 'nodeDrawing', frame, view) ??
        celAt(part, part.in + localTime(part, frame, view))?.d;
      const drawing = index ? part.drawings?.[index] : undefined;
      if (
        !drawing ||
        (!drawing.strokes?.length &&
          !drawing.pixels &&
          !drawing.chart &&
          !drawing.src &&
          !(drawing.variant && part.src))
      )
        continue;
    }
    const m = toLocal.multiply(objectMatrix(part, frame, view));
    if (!Number.isFinite(m.a)) continue;
    const [x, y, w, h] = bounds(part, frame, view);
    if (!character && l.skeleton?.skin && skinOwners(part, view, frame).some((owner) => owner.id === l.id)) {
      const mesh = fieldFor(l, view, frame, skinBox(l, view, frame), false, part.id);
      if (mesh) points.push(...mesh.vertices);
    }
    for (const i of [x, x + w])
      for (const j of [y, y + h]) points.push([m.a * i + m.c * j + m.e, m.b * i + m.d * j + m.f]);
  }
  if (points.length) {
    const box = pointBounds(points);
    if (box.every(Number.isFinite) && box[2] > 0.1 && box[3] > 0.1) return box;
  }
  return boxFor(l, f, sc);
}

/** Set the pivot only at creation, never while syncing shared controls. Offset
 * Position by the same scaled amount, so the image doesn't jump on conversion. */
export function registerArtwork(l: Layer, sc: Scene, f = l.in) {
  const [x, y, w, h] = selectionBounds(l, sc, clamp(f, l.in, l.out - 1));
  const ax = Math.round(x + w / 2),
    ay = Math.round(y + h / 2);
  if (!ax && !ay) return;
  prop(l, 'ax').v = ax;
  prop(l, 'ay').v = ay;
  prop(l, 'x').v += (ax * prop(l, 'sx').v) / 100;
  prop(l, 'y').v += (ay * prop(l, 'sy').v) / 100;
}

export function paintObject(c: Ctx, l: Layer, f: number, sc: Scene, opt: PaintOptions, raw = false) {
  if (l.surface || opt.surf?.target === l.id)
    return surfacePaint(c, l, sc, f, opt, (g) => paintOriginal(g, l, f, sc, opt, raw));
  return paintOriginal(c, l, f, sc, opt, raw);
}
function paintOriginal(c: Ctx, l: Layer, f: number, sc: Scene, opt: PaintOptions, raw: boolean) {
  const binding = partDesign(l, sc, f);
  if (!binding) return paintSource(c, l, f, sc, opt, raw);
  if (binding.hidden) return;
  const { slot, art } = binding,
    source = (art && L(art.layer, sc)) || l;
  c.save();
  c.globalAlpha *= slot.opacity ?? 1;
  // Texture belongs to the original design. A view-specific symbol must
  // replace that design, including its alpha at bind time.
  if (!art && slot.texture && sources[slot.texture.asset]?.img) {
    const {
      bounds: [x, y, w, h],
      rotation,
      asset,
    } = slot.texture;
    c.translate(x + w / 2, y + h / 2);
    c.rotate((rotation * Math.PI) / 180);
    c.drawImage(sources[asset].img!, -w / 2, -h / 2, w, h);
  } else {
    if (art)
      c.translate(slot.registration[0] - art.registration[0], slot.registration[1] - art.registration[1]);
    paintSource(
      c,
      slot.fill ? { ...source, fill: slot.fill } : source,
      art?.frame ?? f,
      sc,
      opt,
      raw,
      slot.fill
    );
  }
  c.restore();
}
function paintSource(
  c: Ctx,
  l: Layer,
  f: number,
  sc: Scene,
  opt: PaintOptions,
  raw = false,
  inkFill?: string
) {
  let v = (k: string) => val(l, k, f, sc),
    t = localTime(l, f, sc),
    src = sources[l.src];
  const index = l.cels ? (liveNumber(l, 'nodeDrawing', f, sc) ?? celAt(l, l.in + t)?.d) : undefined;
  const drawing = index ? l.drawings?.[index] : undefined;
  if (isCel(l) && !drawing) return;
  let fill = l.fill || '#ff784a';
  if (l.cut) {
    c.beginPath();
    for (const path of l.cut) {
      c.moveTo(...path[0]);
      for (const p of path.slice(1)) c.lineTo(...p);
      c.closePath();
    }
    c.clip('evenodd');
  }
  if (!raw && v('hue')) c.filter = `hue-rotate(${v('hue')}deg)`;
  if (l.photo)
    return paintFrame(
      c,
      { ...l.photo, w: Math.max(1, v('width')), h: Math.max(1, v('height')) },
      sources[l.photo.asset || '']?.img
    );
  if (l.type === 'solid') {
    c.fillStyle = fill;
    c.fillRect(-sc.w / 2, -sc.h / 2, sc.w, sc.h);
  } else if (l.type === 'text') {
    if (l.layout) return paintType(c, l, Math.max(1, v('size')), v('stroke'));
    c.font = `${l.italic ? 'italic ' : ''}${l.bold ? '750' : '500'} ${Math.max(1, v('size'))}px ${fontStack(l.font)}`;
    c.fillStyle = fill;
    c.textAlign = l.align || 'center';
    c.textBaseline = 'middle';
    let lines = (l.text || '').split('\n');
    lines.forEach((s, i) => {
      let y = (i - (lines.length - 1) / 2) * v('size') * 1.14;
      if (v('stroke') > 0) {
        c.strokeStyle = l.strokeColor || '#151520';
        c.lineWidth = v('stroke');
        c.strokeText(s, 0, y);
      }
      c.fillText(s, 0, y);
    });
  } else if (l.type === 'shape' || l.type === 'guide') {
    let w = Math.max(0.1, v('width')),
      he = Math.max(0.1, v('height'));
    c.fillStyle = fill;
    c.beginPath();
    if (l.shape === 'Path' && l.points) {
      for (let p of tweenVertices(l, v('morph') / 100)) c.lineTo(p[0] * w, p[1] * he);
      c.closePath();
    } else if (l.shape === 'Ellipse') c.ellipse(0, 0, w / 2, he / 2, 0, 0, 2 * Math.PI);
    else if (l.shape === 'Star' || l.shape === 'Triangle') {
      let n = l.shape === 'Star' ? 10 : 3;
      for (let i = 0; i < n; i++) {
        let a = (i * 2 * Math.PI) / n,
          r = n === 3 || !(i % 2) ? 0.5 : 0.22;
        c.lineTo(Math.sin(a) * w * r, -Math.cos(a) * he * r);
      }
      c.closePath();
    } else c.roundRect(-w / 2, -he / 2, w, he, clamp(v('round'), 0, Math.min(w, he) / 2));
    if (!l.guide && !l.noFill) c.fill();
    if (l.guide || v('stroke') > 0) {
      if (l.guide) c.setLineDash([12, 8]);
      c.strokeStyle = l.guide ? fill : l.strokeColor || '#100e20';
      c.lineWidth = v('stroke') || 3;
      c.stroke();
    }
  } else if (l.type === 'comp' && workingProject().scenes[l.child || ''] && (opt.depth || 0) < 6) {
    let child = workingProject().scenes[l.child || ''];
    let factor = l.collapse ? 1 : Math.min(1, c.canvas.width / sc.w);
    let b = makeCanvas(child.w * factor, child.h * factor);
    let sf = Math.floor((t * child.fps) / sc.fps);
    if (sf >= 0 && sf < child.n) {
      renderScene(b, instanceScene(l, sc, f, child), sf, {
        ...opt,
        monitorPath: (opt.monitorPath ?? '') + l.id + '/',
        depth: (opt.depth || 0) + 1,
        only: null,
      });
      c.drawImage(b, -child.w / 2, -child.h / 2, child.w, child.h);
    }
  } else if (src?.video || src?.img) {
    let m = media(l.src)!,
      proxy = !opt.output && m.proxy ? sources[m.proxy] : undefined,
      sample = opt.videoFrames?.get(sc.id + '/' + l.id + '/' + f),
      el = sample || proxy?.video || proxy?.img || src.video || src.img;
    if (el instanceof HTMLVideoElement && !sample && !opt.proof && !opt.output) {
      el = previewSample(el, (opt.monitorPath ?? '') + sc.id + '/' + l.id, t / sc.fps, m.fps || sc.fps, () =>
        paintPreview(true)
      );
    }
    if (el && m.w && m.h && (!(el instanceof HTMLVideoElement) || el.readyState >= 2))
      c.drawImage(el, -m.w / 2, -m.h / 2, m.w, m.h);
  }
  if (l.pixelPlane && drawing && (drawing.pixels || !drawing.strokes.some((s) => s.art && !s.pts.length)))
    paintPixels(c, drawing, drawStroke);
  else if (drawing?.strokes)
    for (const stroke of drawing.strokes) {
      if (!inkFill || stroke.eraser) drawStroke(c, stroke);
      else if (stroke.art?.fill)
        drawStroke(c, { ...stroke, art: { ...stroke.art, fill: inkFill, paint: undefined } });
      else drawStroke(c, { ...stroke, color: inkFill });
    }
  if (drawing?.chart) paintLegend(c, drawing.chart);
}

/** Supply a bounded screen-space translation to the same processor used by
 * layer effects, clip inserts and image nodes. Other processors stay untouched. */
function motionPasses(passes: Pass[], layer: Layer, sc: Scene, f: number): Pass[] {
  if (!passes.some((p) => p.kind === 'avSmartSmear' && p.values.autoMotion)) return passes;
  const now = objectMatrix(layer, f, sc),
    before = objectMatrix(layer, Math.max(0, f - 1), sc);
  const x = now.e - before.e,
    y = now.f - before.f;
  const motionX = Number.isFinite(x) ? clamp(x, -4096, 4096) : 0;
  const motionY = Number.isFinite(y) ? clamp(y, -4096, 4096) : 0;
  return passes.map((p) =>
    p.kind === 'avSmartSmear' ? { ...p, values: { ...p.values, motionX, motionY } } : p
  );
}

// Skip offscreen compositing for a fully dry stack. Even a no-op second
// pass can change antialiasing at the edges of translucent artwork.
function hasWetEffect(l: Layer, f: number, sc: Scene) {
  return !l.bypass && l.fx.some((fx) => !fx.off && val(l, fxKey(fx.id, 'mix'), f, sc) > 0);
}
function filterCanvas(
  src: HTMLCanvasElement,
  fx: Effect,
  l: Layer,
  f: number,
  sc: Scene,
  skipBackdrop = false
) {
  // Backdrop kinds refract the composite beneath the layer in the caller
  // (refractBackdrop). Rendering them here would blur the layer against
  // itself: invisible on solid shapes, and a wasted full-frame pass.
  if (skipBackdrop && backdropKindOf(fx)) return src;
  const param = (k: string) => val(l, fxKey(fx.id, k), f, sc),
    amount = clamp(param('mix') / 100, 0, 1);
  if (!amount) return src;
  const wet = renderEffect(src, fx, l, f, sc, param);
  return combineEffect(src, wet, amount, fx.blend);
}
/** Values for a backdrop-capable picture tool, whether it came from a layer
 * FX stack (tracked channels via `get`) or a graph operation (socket values
 * already carry catalog defaults, so `get` may return undefined). */
function backdropValues(kind: string, get: (k: string) => number | undefined): Settings {
  const spec = pictureTools[kind as keyof typeof pictureTools],
    v: Settings = {};
  if (!spec) return v;
  for (const [k, dial] of Object.entries(spec.params)) {
    if (k === 'mix') continue;
    v[k] = get(k) ?? dial[3];
  }
  return v;
}
function backdropKindOf(fx: Effect): BackdropKind | undefined {
  const kind = lensFor(fx.type) ?? fx.type;
  return isBackdropKind(kind) ? kind : undefined;
}
function backdropFxActive(l: Layer, f: number, sc: Scene) {
  return (
    !l.bypass &&
    l.fx.some((fx) => !fx.off && backdropKindOf(fx) && val(l, fxKey(fx.id, 'mix'), f, sc) > 0)
  );
}
interface BackdropOp {
  kind: BackdropKind;
  v: Settings;
  mix: number;
  blend?: string;
}
/** The widest stroke the layer itself paints at this frame, in scene px:
 * the `stroke` channel for shapes and text, and for ink/drawing layers the
 * widest visible stroke of the current drawing (their widths live on the
 * strokes, mirroring paintSource's drawing selection). Zero when the layer
 * paints no stroke. */
function layerStrokeWidth(l: Layer, f: number, sc: Scene): number {
  let w = Math.max(0, val(l, 'stroke', f, sc));
  const t = localTime(l, f, sc),
    index = l.cels ? (liveNumber(l, 'nodeDrawing', f, sc) ?? celAt(l, l.in + t)?.d) : undefined,
    drawing = index ? l.drawings?.[index] : undefined;
  if (drawing?.strokes)
    for (const s of drawing.strokes) if (!s.eraser) w = Math.max(w, s.w || 0);
  return w;
}
/** The layer's stroke width travels with each op's settings (transport,
 * not a dial): backdrop effects keep the object's own outline out of the
 * treatment. Ops are copied rather than mutated — rack ops share the
 * node's values object. */
function withStrokeWidthValue(ops: BackdropOp[], strokeWidth: number): BackdropOp[] {
  if (!strokeWidth) return ops;
  return ops.map((op) =>
    op.v.strokeWidth === undefined ? { ...op, v: { ...op.v, strokeWidth } } : op
  );
}
function withStrokeWidth(ops: BackdropOp[], l: Layer, f: number, sc: Scene): BackdropOp[] {
  return withStrokeWidthValue(ops, layerStrokeWidth(l, f, sc));
}
/** Widest stroke anywhere in a subtree: group-level backdrop effects keep
 * every member's outline out of the treatment at the union silhouette. */
function subtreeStrokeWidth(owner: Layer, sc: Scene, f: number): number {
  let w = layerStrokeWidth(owner, f, sc);
  for (const m of members(sc, owner.id)) w = Math.max(w, layerStrokeWidth(m, f, sc));
  return w;
}
/** Backdrop effects pending on one picture part, in paint order: the source
 * layer's own FX stack first, then graph operations / rack passes. */
function pendingBackdropOps(
  part: { operations?: readonly ImageOperation[]; rack?: readonly Pass[] },
  src: Layer | undefined,
  f: number,
  sc: Scene
): BackdropOp[] {
  const ops: BackdropOp[] = src ? fxStackBackdropOps(src, f, sc) : [];
  const passes: Pass[] = [];
  if (part.operations?.length) {
    for (const op of part.operations) if (op.kind === 'processor') passes.push(op.pass);
  } else if (part.rack) passes.push(...part.rack);
  ops.push(...rackBackdropOps(passes));
  if (part.operations?.length)
    for (const op of part.operations) {
      if (op.kind !== 'layerEffect') continue;
      const kind = backdropKindOf(op.effect);
      if (!kind) continue;
      ops.push({
        kind,
        v: backdropValues(kind, (k) =>
          k === pictureTools[kind].primary ? op.amount : op.details[k]
        ),
        mix: op.mix,
      });
    }
  return src ? withStrokeWidth(ops, src, f, sc) : ops;
}
/** Active backdrop effects from a layer's own FX stack, in stack order. */
function fxStackBackdropOps(l: Layer, f: number, sc: Scene): BackdropOp[] {
  const ops: BackdropOp[] = [];
  if (l.bypass) return ops;
  for (const fx of l.fx) {
    if (fx.off) continue;
    const kind = backdropKindOf(fx);
    if (!kind) continue;
    const param = (k: string) => val(l, fxKey(fx.id, k), f, sc),
      mixAmt = clamp(param('mix') / 100, 0, 1);
    if (!mixAmt) continue;
    ops.push({
      kind,
      v: backdropValues(kind, (k) =>
        k === pictureTools[kind].primary ? val(l, fx.id, f, sc) : param(k)
      ),
      mix: mixAmt,
      blend: fx.blend,
    });
  }
  return ops;
}
function rackBackdropOps(passes: readonly Pass[]): BackdropOp[] {
  const ops: BackdropOp[] = [];
  for (const pass of passes) {
    if (!isBackdropKind(pass.kind)) continue;
    ops.push({
      kind: pass.kind,
      v: pass.values,
      mix: clamp((pass.values.mix ?? 100) / 100, 0, 1),
    });
  }
  return ops;
}
function canvasOf(data: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
  const c = makeCanvas(w, h),
    ctx = c.getContext('2d')!,
    img = ctx.createImageData(w, h);
  img.data.set(data);
  ctx.putImageData(img, 0, 0);
  return c;
}
/** Pixels of backdrop needed around the shape so blur/displacement at its
 * edge reads real background instead of the crop boundary. */
function backdropPad(kind: BackdropKind, v: Settings, scale: number): number {
  const r = (x: number) => Math.max(0, (x || 0) * scale);
  switch (kind) {
    case 'avBackdropBlur':
    case 'avBackdropSoften':
    case 'avGlassPane':
    case 'avFrostGlass':
      return Math.ceil(r(v.radius) * 2 + 2);
    case 'avBackdropTint':
      return Math.ceil(r(v.tintRadius) * 2 + 2);
    case 'avBackdropPixel':
      return Math.ceil(Math.max(r(v.pixelSoften) * 2, r(v.cells)) + 2);
    case 'avBackdropMono':
      return Math.ceil(r(v.monoRadius) * 2 + 2);
    case 'avBackdropWave':
      return Math.ceil(r(v.amount) + r(v.waveSoften) * 2 + 2);
    case 'avBackdropSharpen':
      return Math.ceil(r(v.bgDetail) * 2 + 2);
  }
}
/** Refract the destination's current content (everything beneath the layer)
 * through `layerC`'s alpha, in place, for each pending backdrop op. The
 * snapshot and every kernel run cropped to the shape's alpha bounds plus
 * the blur pad, so a small rectangle on a large canvas stays cheap. */
function refractBackdrop(
  dest: HTMLCanvasElement,
  layerC: HTMLCanvasElement,
  ops: readonly BackdropOp[],
  f: number,
  scale: number
) {
  if (!ops.length) return;
  const w = Math.min(dest.width, layerC.width),
    h = Math.min(dest.height, layerC.height),
    lctx = layerC.getContext('2d')!,
    full = lctx.getImageData(0, 0, layerC.width, layerC.height).data;
  let x0 = layerC.width,
    y0 = layerC.height,
    x1 = -1,
    y1 = -1;
  for (let i = 3; i < full.length; i += 4) {
    if (!full[i]) continue;
    const px = (i >> 2) % layerC.width,
      py = ((i >> 2) / layerC.width) | 0;
    if (px < x0) x0 = px;
    if (px > x1) x1 = px;
    if (py < y0) y0 = py;
    if (py > y1) y1 = py;
  }
  if (x1 < 0) return;
  const pad = Math.max(2, ...ops.map((op) => backdropPad(op.kind, op.v, scale))),
    rx = Math.max(0, x0 - pad),
    ry = Math.max(0, y0 - pad),
    rw = Math.min(w, x1 + 1 + pad) - rx,
    rh = Math.min(h, y1 + 1 + pad) - ry;
  if (rw <= 0 || rh <= 0) return;
  const back = dest.getContext('2d')!.getImageData(rx, ry, rw, rh).data;
  let shape: Uint8ClampedArray = new Uint8ClampedArray(rw * rh * 4);
  for (let y = 0; y < rh; y++)
    shape.set(
      full.subarray(
        ((ry + y) * layerC.width + rx) * 4,
        ((ry + y) * layerC.width + rx + rw) * 4
      ),
      y * rw * 4
    );
  for (const op of ops) {
    const wet = applyBackdrop(op.kind, back, shape, rw, rh, op.v, f, scale);
    shape =
      op.mix >= 1 && (!op.blend || op.blend === 'Normal')
        ? wet
        : combineEffect(canvasOf(shape, rw, rh), canvasOf(wet, rw, rh), op.mix, op.blend)
            .getContext('2d')!
            .getImageData(0, 0, rw, rh).data;
  }
  // Replace (not composite over) the cropped rect: feathered masks lower
  // the alpha near the silhouette edge, which source-over would undo.
  lctx.save();
  lctx.resetTransform();
  lctx.clearRect(rx, ry, rw, rh);
  lctx.drawImage(canvasOf(shape, rw, rh), rx, ry);
  lctx.restore();
}
export function combineEffect(
  src: HTMLCanvasElement,
  wet: HTMLCanvasElement,
  amount: number,
  blend?: string
) {
  const mode = blend && effectBlends.includes(blend) ? blend : 'Normal';
  if (mode === 'Normal' && amount === 1) return wet;
  const out = makeCanvas(src.width, src.height),
    ctx = out.getContext('2d')!;
  // Crossfade premultiplied RGBA, not source-over: half-mixing with the
  // original must not thicken semitransparent ink or mattes.
  if (mode === 'Normal') ctx.globalAlpha = 1 - amount;
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = mode === 'Normal' ? 'lighter' : blends[mode];
  ctx.globalAlpha = amount;
  ctx.drawImage(wet, 0, 0);
  return out;
}
function renderEffect(
  src: HTMLCanvasElement,
  fx: Effect,
  l: Layer,
  f: number,
  sc: Scene,
  param: (k: string) => number,
  overrideAmount?: number
) {
  let w = src.width,
    he = src.height,
    c = makeCanvas(w, he),
    ctx = c.getContext('2d')!,
    a = overrideAmount ?? val(l, fx.id, f, sc),
    s = w / sc.w;
  const kind = lensFor(fx.type);
  const backdrop = kind && isBackdropKind(kind) ? kind : backdropKindOf(fx);
  if (backdrop) {
    // No composite beneath this buffer on this path (rack, thumbnail, local
    // group): the picture stands in for the backdrop. The main composite
    // re-runs the effect against the layers below in paintParts.
    const image = src.getContext('2d')!.getImageData(0, 0, w, he);
    const v = backdropValues(backdrop, (k) =>
      k === pictureTools[backdrop].primary ? a : param(k)
    );
    v.strokeWidth = layerStrokeWidth(l, f, sc);
    image.data.set(applyBackdrop(backdrop, image.data, image.data, w, he, v, f, s));
    ctx.putImageData(image, 0, 0);
    return c;
  }
  if (kind) {
    const image = src.getContext('2d')!.getImageData(0, 0, w, he);
    const unit = pass(fx.id, kind, (k) =>
      k === 'mix' ? 100 : k === pictureTools[kind].primary ? a : param(k)
    );
    processPixels(image.data, w, he, motionPasses([unit], l, sc, f)[0], f, s);
    ctx.putImageData(image, 0, 0);
    return c;
  }
  let filters: Record<string, string> = {
    blur: `blur(${Math.max(0, a * s)}px)`,
    brightness: `brightness(${a}%)`,
    exposure: `brightness(${2 ** clamp(a, -10, 10)})`,
    contrast: `contrast(${a}%)`,
    saturation: `saturate(${a}%)`,
    hue: `hue-rotate(${a}deg)`,
    sepia: `sepia(${a}%)`,
    mono: `grayscale(${a}%)`,
    invert: `invert(${a}%)`,
  };
  if (filters[fx.type]) ctx.filter = filters[fx.type];
  else if (fx.type === 'poster' || fx.type === 'duo') {
    ctx.drawImage(src, 0, 0);
    const pic = ctx.getImageData(0, 0, w, he);
    stylize(pic.data, fx, a);
    ctx.putImageData(pic, 0, 0);
    return c;
  } else if (fx.type === 'glow' || fx.type === 'shadow') {
    ctx.shadowColor = fx.color || (fx.type === 'glow' ? '#ffb975' : '#090717');
    ctx.shadowBlur = Math.abs(a * s);
    if (fx.type === 'shadow') {
      const angle = param('direction');
      ctx.shadowBlur *= clamp(param('softness') / 100, 0, 3);
      // Preserve the original 45-degree diagonal and distance semantics.
      if (angle === 45) ctx.shadowOffsetX = ctx.shadowOffsetY = a * s;
      else {
        const radius = a * s * Math.SQRT2,
          rad = (angle * Math.PI) / 180;
        ctx.shadowOffsetX = radius * Math.cos(rad);
        ctx.shadowOffsetY = radius * Math.sin(rad);
      }
    }
  } else if (fx.type === 'wave') {
    const period = s * 63 * clamp(param('period') / 100, 0.05, 10),
      time = f * 0.25 * (param('frequency') / 100) + (param('phase') * Math.PI) / 180;
    for (let y = 0; y < he; y += 2)
      ctx.drawImage(src, 0, y, w, 2, Math.sin(y / period + time) * a * s, y, w, 2);
    return c;
  } else if (fx.type === 'pixel') {
    let k = Math.max(1, Math.round(a * s)),
      tmp = makeCanvas(w / k, he / k);
    tmp.getContext('2d')!.drawImage(src, 0, 0, tmp.width, tmp.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, 0, 0, w, he);
    return c;
  } else if (fx.type === 'mirror') {
    ctx.drawImage(src, 0, 0);
    if (fx.vertical) {
      ctx.translate(0, he);
      ctx.scale(1, -1);
    } else {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.globalAlpha = clamp(a / 100, 0, 1);
  } else if (fx.type === 'tint') {
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = fx.color || '#fa7952';
    ctx.globalAlpha = a / 100;
    ctx.fillRect(0, 0, w, he);
    return c;
  } else if (fx.type === 'vignette') {
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    const x = w * (param('centerX') / 100),
      y = he * (param('centerY') / 100),
      r = w * clamp(param('radius') / 100, 0.05, 4);
    let g = ctx.createRadialGradient(x, y, r * 0.16, x, y, r * 0.54);
    g.addColorStop(0, '#00000000');
    g.addColorStop(1, rgb(fx.color || '#0d081d', a * 0.01));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, he);
    return c;
  } else if (fx.type === 'shake') {
    const t = f * (param('frequency') / 100);
    ctx.translate(s * Math.sin(t * 6.913) * a, s * Math.cos(t * 1.913) * a * (param('axisY') / 100));
  }
  ctx.drawImage(src, 0, 0);
  return c;
}

function applyMasks(c: HTMLCanvasElement, l: Layer, m: DOMMatrix, f: number, sc: Scene) {
  let buf = makeCanvas(c.width, c.height),
    b = buf.getContext('2d')!,
    s = c.width / sc.w,
    first = true;
  for (let mask of l.masks.filter((x) => !x.off)) {
    let tmp = makeCanvas(c.width, c.height),
      ctx = tmp.getContext('2d')!,
      a = (k: string) => val(l, mask.id + k, f, sc),
      ew = a('ex');
    let w = Math.max(0, a('w') + ew * 2),
      ht = Math.max(0, a('h') + ew * 2);
    if (mask.inverse) {
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.globalCompositeOperation = 'destination-out';
    }
    ctx.scale(s, c.height / sc.h);
    ctx.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    ctx.translate(a('x'), a('y'));
    ctx.rotate((a('rot') * Math.PI) / 180);
    ctx.filter = `blur(${Math.max(0, a('soft') * s)}px)`;
    ctx.globalAlpha = clamp(a('op') / 100, 0, 1);
    ctx.beginPath();
    if (mask.kind === 'Ellipse') ctx.ellipse(0, 0, w * 0.5, ht * 0.5, 0, 0, Math.PI * 2);
    else if (mask.points) {
      for (let p of tweenVertices(mask, a('morph') / 100)) ctx.lineTo(p[0] * w, p[1] * ht);
      ctx.closePath();
    } else if (a('round') > 0) ctx.roundRect(-w / 2, -ht / 2, w, ht, Math.min(w * 0.5, ht * 0.5, a('round')));
    else ctx.rect(-w / 2, -ht / 2, w, ht);
    ctx.fill();
    if (first && mask.mode === 'Subtract') b.fillRect(0, 0, c.width, c.height);
    b.globalCompositeOperation =
      mask.mode === 'Subtract'
        ? 'destination-out'
        : mask.mode === 'Intersect' && !first
          ? 'destination-in'
          : mask.mode === 'Difference'
            ? 'xor'
            : 'source-over';
    b.drawImage(tmp, 0, 0);
    first = false;
  }
  if (!first) {
    let ctx = c.getContext('2d')!;
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(buf, 0, 0);
    ctx.restore();
  }
}

/** Capture actual, undeformed layer alpha in the rig's rest plane. Hidden
 * areas, even-odd vector holes and imported image alpha come from paintObject. */
export function artworkAlpha(l: Layer, sc: Scene, f: number, slot?: string) {
  const toRig = objectMatrix(l, f, sc).inverse();
  const art =
    l.type === 'group'
      ? members(sc, l.id).filter(
          (a) =>
            drawn(a) &&
            !a.space &&
            (!slot || slot === a.id) &&
            !(a.socket2 && a.parent === l.id) &&
            live(a, f, sc)
        )
      : [l];
  const transforms = art.map((a) => (a === l ? mat() : toRig.multiply(objectMatrix(a, f, sc))));
  const pts: Point[] = [];
  for (const [i, a] of art.entries()) {
    const m = transforms[i];
    let bounds = skinBox(a, sc, f);
    const ref = partDesign(a, sc, f);
    if (ref?.art) {
      const original = L(ref.art.layer, sc);
      if (original) {
        bounds = skinBox(original, sc, ref.art.frame);
        bounds[0] += ref.slot.registration[0] - ref.art.registration[0];
        bounds[1] += ref.slot.registration[1] - ref.art.registration[1];
      }
    }
    if (!ref?.art && ref?.slot.texture) {
      const t = ref.slot.texture.bounds,
        r = Math.hypot(t[2], t[3]);
      bounds = [t[0] + t[2] / 2 - r / 2, t[1] + t[3] / 2 - r / 2, r, r];
    }
    const [x, y, w, h] = bounds;
    for (const u of [x, x + w])
      for (const v of [y, y + h]) pts.push([u * m.a + v * m.c + m.e, u * m.b + v * m.d + m.f]);
  }
  if (!pts.length) throw Error('No visible artwork to bind');
  const box = pointBounds(pts);
  const [x, y, w, h] = box;
  if (!box.every(Number.isFinite) || Math.min(w, h) <= 0.001) throw Error('Check artwork scale');
  const scale = 448 / Math.max(w, h),
    W = Math.ceil(w * scale),
    H = Math.ceil(h * scale);
  const result = makeCanvas(W, H),
    ctx = result.getContext('2d')!;
  for (const [i, a] of art.entries()) {
    const buffer = makeCanvas(W, H),
      c = buffer.getContext('2d')!,
      m = mat()
        .scale(W / w, H / h)
        .translate(-x, -y)
        .multiply(transforms[i]);
    c.setTransform(m);
    c.globalAlpha = clamp(val(a, 'opacity', f, sc) / 100, 0, 1);
    paintObject(c, a, f, sc, { proof: true });
    c.resetTransform();
    if (a.masks.length) applyMasks(buffer, a, m, f, { ...sc, w: W, h: H });
    ctx.drawImage(buffer, 0, 0);
  }
  return { box, width: W, height: H, pixels: ctx.getImageData(0, 0, W, H).data };
}
export function artworkMask(l: Layer, sc: Scene, f: number, slot?: string) {
  const { box, width, height, pixels } = artworkAlpha(l, sc, f, slot);
  return { box, mask: packMask(width, height, pixels, 4) };
}

/** Bounds include overdraw on built-in sources. The same local skin serves
 * flat composition, camera cards, graph image sockets and the weight overlay. */
export function skinBox(l: Layer, sc: Scene, f: number): Box {
  let [x, y, w, h] = boxFor(l, f, sc);
  if (l.type === 'text' && !l.layout) {
    const n = val(l, 'size', f, sc),
      lines = (l.text || '').split('\n');
    w = Math.max(2, ...lines.map((s) => s.length)) * n * 1.25;
    h = n * (lines.length * 1.3 + 0.5);
    x = l.align === 'left' ? 0 : l.align === 'right' ? -w : -w * 0.5;
    y = -h / 2;
  }
  const pad = Math.max(3, val(l, 'stroke', f, sc)) + 2;
  return [x - pad, y - pad, w + 2 * pad, h + 2 * pad];
}
export function paintSkinned(ctx: Ctx, l: Layer, f: number, sc: Scene, opt: PaintOptions) {
  const mesh = l.plane
    ? planeMesh(l.plane)
    : l.skeleton?.skin
      ? fieldFor(l, sc, f, skinBox(l, sc, f))
      : undefined;
  if (!mesh) return paintObject(ctx, l, f, sc, opt);
  // Authored ink stays vector to the final monitor or export resolution.
  // Never flatten source cels, change live primitives or write posed strokes.
  const skin =
    !l.plane && l.inkPath && !l.src && !l.cut && !partDesign(l, sc, f) ? surfaceFor(l, sc, f) : undefined;
  if (skin && l.drawings && !l.surface && opt.surf?.target !== l.id) {
    const index = liveNumber(l, 'nodeDrawing', f, sc) ?? celAt(l, l.in + localTime(l, f, sc))?.d;
    const drawing = index ? l.drawings[index] : undefined;
    if (index && drawing?.strokes && !drawing.chart && !drawing.src) {
      const strokes = warpInk(drawing.strokes, skin, mesh);
      if (strokes)
        return paintObject(ctx, { ...l, drawings: { [index]: { ...drawing, strokes } } }, f, sc, opt);
    }
  }
  // Warp in local space so a part rotating into the shot isn't sampled from
  // an already clipped frame. Cap temporary memory for very large sources.
  const [x, y, w, h] = unionBounds(pointBounds(mesh.rest), pointBounds(mesh.vertices));
  const m = ctx.getTransform(),
    k = Math.min(
      2,
      Math.max(0.12, Math.hypot(m.a, m.b), Math.hypot(m.c, m.d)),
      4096 / Math.max(w, h),
      Math.sqrt(5500000 / (w * h))
    );
  const b = makeCanvas(Math.ceil(w * k), Math.ceil(h * k)),
    c = b.getContext('2d')!;
  const transform = mat().scale(k).translate(-x, -y);
  c.setTransform(transform);
  c.save();
  paintObject(c, l, f, sc, opt);
  c.restore();
  c.resetTransform();
  bendArtwork(b, mesh, mesh.rest, transform);
  ctx.drawImage(b, x, y, b.width / k, b.height / k);
}
function bendGroup(layer: HTMLCanvasElement, g: Layer, sc: Scene, f: number, part?: string) {
  const mesh = fieldFor(g, sc, f, skinBox(g, sc, f), false, part);
  if (mesh)
    bendArtwork(
      layer,
      mesh,
      mesh.rest,
      mat()
        .scale(layer.width / sc.w, layer.height / sc.h)
        .multiply(objectMatrix(g, f, sc))
    );
}

function paintLayer(
  dest: HTMLCanvasElement,
  l: Layer,
  sc: Scene,
  f: number,
  opt: PaintOptions = {},
  matte = false,
  local?: Layer,
  dry = false,
  backdropByCaller = false
) {
  let ctx = dest.getContext('2d')!,
    w = dest.width,
    ht = dest.height,
    s = w / sc.w;
  l = layerAt(l, sc, f);
  const alpha = layerOpacity(l, sc, f, local ?? L(opt.groupOpacityStop, sc));
  if (!alpha) return;
  const basis = (time: number) => {
    const m = objectMatrix(l, time, sc);
    if (!local) return m;
    const inverse = objectMatrix(local, time, sc).inverse();
    return Number.isFinite(inverse.a)
      ? mat(sc.w / 2, sc.h / 2)
          .multiply(inverse)
          .multiply(m)
      : m;
  };
  let m = basis(f),
    isAdjust = l.type === 'adjust',
    target = !matte && l.matte && val(l, 'matteMix', f, sc) > 0 && L(l.matte, sc),
    effectiveMode = l.matteMode || 'Alpha';
  let cam = activeCam(sc, f),
    dof = cam ? (val(cam, 'dof', f, sc) * Math.abs(val(l, 'z', f, sc) - val(cam, 'focus', f, sc))) / 600 : 0;
  const skins = l.folder ? skinOwners(l, sc, f).filter((g) => !local || g.id !== local.id) : [];
  const input = opt.compareInput === l.id || opt.compareInput === '*';
  let rack = !input && !dry && l.reel?.rack ? chain(l, 'image', (key) => val(l, key, f, sc)) : [];
  if (opt.throughUnit && l.reel?.rack) {
    const units = l.reel.rack,
      index = units.findIndex((u) => u.id === opt.throughUnit);
    if (index >= 0) rack = rack.filter((p) => units.findIndex((u) => u.id === p.id) <= index);
  }
  const crosses = l.type === 'video' ? cutsFor(l, sc) : [];
  const samples =
    l.blur && l.motionSamples && l.type !== 'video' && !isAdjust
      ? clamp(Math.round(l.motionSamples), 2, 12)
      : 0;
  const inputStage = opt.inputStage?.layer === l.id ? opt.inputStage.unit : undefined;
  let isolate = !!(
    inputStage ||
    samples ||
    rack.length ||
    crosses.length ||
    isAdjust ||
    skins.length ||
    hasWetEffect(l, f, sc) ||
    l.masks.some((m) => !m.off) ||
    target ||
    val(l, 'bend', f, sc) ||
    l.cels ||
    dof ||
    l.pins?.length ||
    l.blend === 'Subtract'
  );
  let layer = isolate ? makeCanvas(w, ht) : dest;
  // Resolve each exposure first. Accumulating individual vector strokes with
  // additive blending would blow out self-overlaps even on a static pose.
  const exposure = samples ? makeCanvas(w, ht) : undefined;
  let drawAt = (time: number, a: number) => {
    let c = (exposure || layer).getContext('2d')!,
      tm = time === f ? m : basis(time);
    c.save();
    if (exposure) c.clearRect(0, 0, w, ht);
    else c.globalAlpha = a * (isolate ? 1 : alpha);
    c.imageSmoothingEnabled = !l.draft;
    if (!isolate) c.globalCompositeOperation = blends[l.blend] || 'source-over';
    c.scale(w / sc.w, ht / sc.h);
    c.transform(tm.a, tm.b, tm.c, tm.d, tm.e, tm.f);
    paintSkinned(c, l, time, sc, opt);
    c.restore();
    if (exposure) {
      const sum = layer.getContext('2d')!;
      sum.save();
      sum.globalAlpha = a;
      sum.globalCompositeOperation = 'lighter';
      sum.drawImage(exposure, 0, 0);
      sum.restore();
    }
  };
  if (isAdjust) layer.getContext('2d')!.drawImage(dest, 0, 0);
  else if (samples) {
    const width = clamp(val(l, 'shutter', f, sc), 0, 720) / 360,
      offset = clamp(val(l, 'phaseBlur', f, sc), -360, 360) / 360;
    if (!width) drawAt(f + offset, 1);
    else
      for (let j = 0; j < samples; j++) drawAt(f + offset + width * ((j + 0.5) / samples - 0.5), 1 / samples);
  } else if ((l.blur || l.blending) && l.type !== 'video') {
    drawAt(f - 0.5, 0.32);
    drawAt(f, 0.8);
    if (l.blur) drawAt(f + 0.32, 0.18);
  } else drawAt(f, 1);
  if (!isolate) return;
  if (l.pins?.length || val(l, 'bend', f, sc)) {
    let b = makeCanvas(w, ht),
      bc = b.getContext('2d')!;
    let amt = val(l, 'bend', f, sc) * s;
    let pins = l.pins.map((p) => ({
      x: (m.e + p.x) * s,
      y: (m.f + p.y) * s,
      r: p.r * s,
      dx: val(l, p.id + 'x', f, sc) * s,
      dy: val(l, p.id + 'y', f, sc) * s,
    }));
    for (let y = 0; y < ht; y += 8)
      for (let x = 0; x < w; x += 8) {
        let dx = Math.sin(((y - ht * 0.5) / ht) * 5) * amt,
          dy = 0;
        for (let p of pins) {
          let k = Math.max(0, 1 - Math.hypot(p.x - x, p.y - y) / p.r);
          dx += k * p.dx;
          dy += k * p.dy;
        }
        bc.drawImage(layer, x - dx, y - dy, 8, 8, x, y, 8, 8);
      }
    layer = b;
  }
  if (l.masks.length) applyMasks(layer, l, m, f, sc);
  for (const g of skins) bendGroup(layer, g, sc, f, l.id);
  for (let fx of l.fx) {
    if (inputStage === fx.id) {
      rack = [];
      break;
    }
    if (!fx.off && !l.bypass) layer = filterCanvas(layer, fx, l, f, sc, true);
  }
  if (inputStage) {
    const units = l.reel?.rack ?? [],
      stop = units.findIndex((u) => u.id === inputStage);
    colorPass(
      layer,
      motionPasses(
        rack.filter((p) => units.findIndex((u) => u.id === p.id) < stop),
        l,
        sc,
        f
      ),
      f,
      s
    );
    ctx.clearRect(0, 0, w, ht);
    ctx.drawImage(layer, 0, 0);
    return;
  }
  colorPass(
    layer,
    motionPasses(
      rack.filter((p) => !isBackdropKind(p.kind)),
      l,
      sc,
      f
    ),
    f,
    s
  );
  if (crosses.length) reveal(layer, crosses, l.id, f);
  if (dof > 0) {
    let b = makeCanvas(w, ht),
      bc = b.getContext('2d')!;
    bc.filter = `blur(${dof * s}px)`;
    bc.drawImage(layer, 0, 0);
    layer = b;
  }
  if (target && target !== l && drawn(target)) {
    let b = makeCanvas(w, ht);
    if (mediaActive(target, f, sc) && (!opt.output || !target.reel?.reference))
      paintLayer(b, target, sc, f, opt, true, local);
    const blur = clamp(val(l, 'matteSoft', f, sc), 0, 120) * s;
    if (blur > 0) {
      const soft = makeCanvas(w, ht),
        ctx = soft.getContext('2d')!;
      ctx.filter = `blur(${blur}px)`;
      ctx.drawImage(b, 0, 0);
      b = soft;
    }
    const amount = val(l, 'matteMix', f, sc),
      black = val(l, 'matteBlack', f, sc),
      white = val(l, 'matteWhite', f, sc);
    const adjust = amount !== 100 || black !== 0 || white !== 100;
    let bc = b.getContext('2d')!;
    if (adjust) {
      const pix = bc.getImageData(0, 0, w, ht);
      matteLevels(
        pix.data,
        effectiveMode.includes('Luma'),
        black,
        white,
        amount,
        effectiveMode.includes('Inverted')
      );
      bc.putImageData(pix, 0, 0);
    } else if (effectiveMode.includes('Luma')) {
      let pix = bc.getImageData(0, 0, w, ht);
      for (let a = pix.data, i = 0; i < a.length; i += 4)
        a[i + 3] *= (a[i] * 0.2126 + a[i + 1] * 0.7152 + a[i + 2] * 0.0722) / 255;
      bc.putImageData(pix, 0, 0);
    }
    let lc = layer.getContext('2d')!;
    lc.globalCompositeOperation =
      !adjust && effectiveMode.includes('Inverted') ? 'destination-out' : 'destination-in';
    lc.drawImage(b, 0, 0);
  }
  if (!backdropByCaller && !matte && !input) {
    // Everything already on dest is beneath this layer: refract it
    // through the finished layer buffer, then composite as usual.
    const ops = withStrokeWidth([...fxStackBackdropOps(l, f, sc), ...rackBackdropOps(rack)], l, f, sc);
    if (ops.length) refractBackdrop(dest, layer, ops, f, s);
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = blends[l.blend] || 'source-over';
  if (l.blend === 'Subtract') {
    let a = ctx.getImageData(0, 0, w, ht),
      b = layer.getContext('2d')!.getImageData(0, 0, w, ht);
    for (let i = 0; i < a.data.length; i += 4)
      for (let j = 0; j < 3; j++) a.data[i + j] -= (b.data[i + j] * alpha * b.data[i + 3]) / 255;
    ctx.putImageData(a, 0, 0);
  } else ctx.drawImage(layer, 0, 0);
  ctx.restore();
}

/** Render an image socket at the destination resolution, including procedural
 * paths in graph-local coordinates and sampled video from the export pipeline. */
export function paintPicture(
  dest: HTMLCanvasElement,
  picture: Picture,
  group: Layer,
  sc: Scene,
  f: number,
  opt: PaintOptions = {},
  local = false
) {
  const ready = picture.parts.some((p) => p.drawing)
    ? prepareDrawing(picture, sc.w, sc.h, dest.width, dest.height, (canvas, source, cache) =>
        paintParts(canvas, source, group, sc, f, opt, true, cache)
      )
    : undefined;
  paintParts(dest, picture, group, sc, f, opt, local, ready);
  if (ready) for (const image of ready.values()) image.width = 1;
}

function imageFilter(name: string, amount: number, scale: number) {
  if (name === 'Blur (px)') return `blur(${clamp(amount * scale, 0, 256)}px)`;
  if (name === 'Hue (°)') return `hue-rotate(${amount}deg)`;
  const filter = name.split(' ')[0].toLowerCase().replace('saturation', 'saturate');
  return `${filter}(${clamp(amount, 0, 1000)}%)`;
}

function paintParts(
  dest: HTMLCanvasElement,
  picture: Picture,
  group: Layer,
  sc: Scene,
  f: number,
  opt: PaintOptions,
  local: boolean,
  ready?: Surfaces
) {
  const matrix = () => (local ? mat(sc.w / 2, sc.h / 2) : objectMatrix(group, f, sc));
  const groupOpacity = () => (local ? 1 : layerOpacity(group, sc, f, L(opt.groupOpacityStop, sc)));
  const skin = !local && group.skeleton?.skin;
  const w = dest.width,
    h = dest.height,
    ctx = dest.getContext('2d')!,
    scale = w / sc.w;
  for (const part of picture.parts) {
    const layerOptions = part.surf ? { ...opt, surf: { ...part.surf, owner: group } } : opt;
    const shared = part.geometry && commonPaint(part.geometry);
    // Geometry is isolated before composing. Apply group and master opacity
    // once to the finished fill + stroke, not separately to overlapping edges.
    const opacity =
      clamp(part.opacity ?? 1, 0, 1) *
      (shared?.opacity ?? 1) *
      (part.geometry || part.drawing ? groupOpacity() : 1);
    if (!opacity) continue;
    const src = part.id ? L(part.id, sc) : undefined;
    if (src && (!drawn(src) || !live(src, f, sc, false, opt.output))) continue;
    // Preserve original pixels when a displacement is dialed back to zero.
    // A round trip through transparent canvas can introduce 8-bit rounding.
    const direct =
      !skin &&
      opacity === 1 &&
      !part.filters?.length &&
      !part.rack?.length &&
      !part.operations?.length &&
      !part.warps?.some((w) => 'cloth' in w || w.amount) &&
      !part.x &&
      !part.y &&
      !part.rotation &&
      (part.scale ?? 1) === 1 &&
      (!part.blend || part.blend === 'Normal') &&
      !(src && backdropFxActive(src, f, sc));
    if (src && direct && src.type !== 'adjust' && layerAt(src, sc, f).blend === 'Normal') {
      paintLayer(dest, src, sc, f, layerOptions, false, local ? group : undefined, part.dry);
      continue;
    }
    let frame = direct && (part.raster || part.drawing) ? dest : makeCanvas(w, h);
    if (part.space) {
      if ((opt.depth ?? 0) >= 6) continue;
      const pass = spatialPass(sc, f, opt, part.space, group),
        b = makeCanvas(w, h);
      paintStage(b, pass, pass.camera, undefined, !opt.noSky, opt.output);
      finish(pass);
      const g = frame.getContext('2d')!,
        m = matrix();
      g.save();
      g.scale(w / sc.w, h / sc.h);
      g.transform(m.a, m.b, m.c, m.d, m.e, m.f);
      g.globalAlpha = groupOpacity();
      g.drawImage(b, -sc.w / 2, -sc.h / 2, sc.w, sc.h);
      g.restore();
    } else if (src)
      paintLayer(frame, src, sc, f, layerOptions, false, local ? group : undefined, part.dry, true);
    else if (part.geometry || part.raster || part.drawing) {
      const c = frame.getContext('2d')!,
        m = matrix();
      c.save();
      c.scale(w / sc.w, h / sc.h);
      c.transform(m.a, m.b, m.c, m.d, m.e, m.f);
      if (part.drawing) {
        const pixels = ready?.get(part.drawing);
        if (pixels) c.drawImage(pixels, -sc.w / 2, -sc.h / 2, sc.w, sc.h);
      }
      if (part.raster) {
        c.globalAlpha = groupOpacity();
        const r = part.raster;
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = 'high';
        c.drawImage(surface(r), r.x - r.width / 2, r.y - r.height / 2, r.width, r.height);
      }
      if (part.geometry)
        drawGeometry(c, part.geometry, shared, (pic, w2, h2) => {
          // Image textures render the picture as a 0–1 unit texture, in
          // local (untransformed) coordinates. The shared depth budget caps
          // texture-in-texture recursion through nested geometry pictures.
          if ((opt.depth ?? 0) >= 6) return undefined;
          const cv = makeCanvas(w2, h2);
          paintPicture(cv, pic, group, sc, f, { ...opt, depth: (opt.depth ?? 0) + 1 }, true);
          return cv;
        });
      c.restore();
      if (frame === dest) continue;
    } else continue;
    const compare = opt.compareInput && (opt.compareInput === part.id || opt.compareInput === '*');
    if (part.operations?.length) {
      for (const op of part.operations) {
        if (op.kind === 'processor') {
          if (!compare && !isBackdropKind(op.pass.kind))
            colorPass(frame, motionPasses([op.pass], src ?? group, sc, f), f, w / sc.w);
        } else if (op.kind === 'layerEffect') {
          if (backdropKindOf(op.effect)) continue;
          const wet = renderEffect(
            frame,
            op.effect,
            src ?? group,
            f,
            sc,
            (key) => op.details[key] ?? 0,
            op.amount
          );
          frame = combineEffect(frame, wet, op.mix);
        } else {
          const surface = makeCanvas(w, h),
            context = surface.getContext('2d')!;
          context.filter = imageFilter(op.name, op.amount, scale);
          context.drawImage(frame, 0, 0);
          frame = surface;
        }
      }
    } else if (part.rack?.length && !compare) {
      const rack = part.rack.filter((p) => !isBackdropKind(p.kind));
      if (rack.length) colorPass(frame, motionPasses(rack, src ?? group, sc, f), f, w / sc.w);
    }
    if (!src && skin) bendGroup(frame, group, sc, f);
    if (part.warps) {
      const warpMatrix = new DOMMatrix().scale(w / sc.w, h / sc.h).multiply(matrix());
      for (const warp of part.warps) displace(frame, warp, warpMatrix);
    }
    const backdropOps = pendingBackdropOps(part, src, f, sc);
    if (backdropOps.length && !compare) {
      // Refract the composite painted so far through the part, like CSS
      // backdrop-filter. The draw below applies a translate/rotate/scale,
      // so snapshot the destination through the inverse transform to keep
      // the backdrop aligned with the part buffer.
      const k0 = clamp(part.scale ?? 1, -1e4, 1e4);
      let backCanvas = dest;
      if (k0 && (part.x || part.y || part.rotation || k0 !== 1)) {
        backCanvas = makeCanvas(w, h);
        const bc = backCanvas.getContext('2d')!;
        bc.translate(w * 0.5, h * 0.5);
        bc.scale(1 / k0, 1 / k0);
        bc.rotate(-(((part.rotation || 0) * Math.PI) / 180));
        bc.translate(
          -(w * 0.5 + (part.x || 0) * scale),
          -(h * 0.5 + ((part.y || 0) * h) / sc.h)
        );
        bc.drawImage(dest, 0, 0);
      }
      if (k0) refractBackdrop(backCanvas, frame, backdropOps, f, scale);
    }
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.globalCompositeOperation = blends[part.blend || 'Normal'] || 'source-over';
    if (part.filters?.length && !part.operations?.length)
      ctx.filter = part.filters.map(({ name, amount }) => imageFilter(name, amount, scale)).join(' ');
    ctx.translate(w * 0.5 + (part.x || 0) * scale, h * 0.5 + ((part.y || 0) * h) / sc.h);
    ctx.rotate(((part.rotation || 0) * Math.PI) / 180);
    const k = clamp(part.scale ?? 1, -1e4, 1e4);
    ctx.scale(k, k);
    ctx.drawImage(frame, -w * 0.5, -h * 0.5);
    ctx.restore();
  }
}

export function pictureAlpha(pic: Picture, [x, y, w, h]: Box, group: Layer, sc: Scene, f: number) {
  const scale = Math.min(1, 1024 / Math.max(sc.w, sc.h));
  const buffer = makeCanvas(sc.w * scale, sc.h * scale);
  paintPicture(buffer, pic, group, sc, f, { proof: true }, true);
  const k = 256 / Math.max(w, h),
    proof = makeCanvas(w * k, h * k),
    ctx = proof.getContext('2d')!;
  ctx.drawImage(
    buffer,
    (x / sc.w + 0.5) * buffer.width,
    (y / sc.h + 0.5) * buffer.height,
    (w / sc.w) * buffer.width,
    (h / sc.h) * buffer.height,
    0,
    0,
    proof.width,
    proof.height
  );
  buffer.width = 1;
  return packMask(proof.width, proof.height, ctx.getImageData(0, 0, proof.width, proof.height).data, 4);
}
/** Read a group-local color, including alpha, before any property writes.
 * Like the alpha proof, this read samples only the upstream branch. */
export function samplePicture(
  picture: Picture,
  [x, y]: Point,
  size: number,
  group: Layer,
  sc: Scene,
  f: number
) {
  const scale = Math.min(1, 4096 / Math.max(sc.w, sc.h), Math.sqrt(2600000 / (sc.w * sc.h)));
  const canvas = makeCanvas(sc.w * scale, sc.h * scale);
  paintPicture(canvas, picture, group, sc, f, { proof: true }, true);
  const d = Math.max(1, Math.round(size * scale)),
    a = Math.floor((0.5 + x / sc.w) * canvas.width) - Math.floor(d / 2),
    b = Math.floor((0.5 + y / sc.h) * canvas.height) - Math.floor(d / 2);
  const pixels = canvas.getContext('2d')!.getImageData(a, b, d, d).data;
  const rgb = [0, 0, 0];
  let alpha = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const weight = pixels[i + 3];
    alpha += weight;
    for (let j = 0; j < 3; j++) rgb[j] += pixels[i + j] * weight;
  }
  canvas.width = 1;
  return { color: colorHex(rgb.map((c) => c / (alpha || 1))), alpha: (alpha * 100) / (255 * d * d) };
}

function layerOpacity(l: Layer, sc: Scene, f: number, stop?: Layer) {
  let alpha = clamp(val(l, 'opacity', f, sc) / 100, 0, 1);
  if (l.folder)
    for (const parent of ancestors(l, sc)) {
      if (parent.id === stop?.id) break;
      alpha *= clamp(val(parent, 'opacity', f, sc) / 100, 0, 1);
    }
  return alpha;
}

/** Cards retain original cels, text, footage sampling and local masks. Cropping the
 * temporary canvas to the source bounds avoids a scene-size texture per small prop. */
function cardTexture(e: Entry, sc: Scene, f: number, opt: PaintOptions) {
  const l = e.layer && layerAt(e.layer, sc, f);
  if (!l) return;
  let [x, y, w, h] = boxFor(l, f, sc);
  if (l.src === 'city') [x, y, w, h] = [-980, -471, 2250, 767];
  else if (l.src === 'rider') [x, y, w, h] = [-740, -395, 1500, 790];
  else if (l.src === 'scarf') [x, y, w, h] = [-296, -128, 592, 256];
  else if (l.src === 'road' || l.src === 'lines' || (l.cels && !l.src && !l.surface))
    [x, y, w, h] = [-sc.w * 0.65, -sc.h * 0.66, sc.w * 1.3, sc.h * 1.32];
  else if (l.type === 'text') {
    const n = val(l, 'size', f, sc),
      lines = (l.text || '').split('\n');
    w = Math.max(2, ...lines.map((s) => s.length)) * n * 1.25;
    h = n * (lines.length * 1.3 + 0.5);
    x = l.align === 'left' ? 0 : l.align === 'right' ? -w : -w * 0.5;
    y = -h / 2;
  }
  if (l.skeleton?.skin) {
    const box = skinBox(l, sc, f),
      mesh = fieldFor(l, sc, f, box);
    if (mesh) [x, y, w, h] = unionBounds(box, pointBounds(mesh.vertices));
  }
  const border = Math.max(2, val(l, 'stroke', f, sc)) + (hasWetEffect(l, f, sc) ? sc.h * 0.15 : 0);
  x -= border;
  y -= border;
  w = Math.max(1, w + 2 * border);
  h = Math.max(1, h + 2 * border);
  const k = Math.min(opt.output ? 1.25 : 1, (opt.output ? 2304 : 1120) / Math.max(w, h));
  let c = makeCanvas(Math.max(1, w * k), Math.max(1, h * k));
  const ctx = c.getContext('2d')!;
  ctx.scale(c.width / w, c.height / h);
  ctx.translate(-x, -y);
  const maps: Maps3 = {};
  if (l.surface && l.space?.shading === 'Standard') {
    paintSkinned(ctx, l, f, sc, { ...opt, captureMap: { layer: l.id, map: 'albedo' } });
    for (const k of ['normal', 'orm', 'emit'] as const) {
      const target = makeCanvas(c.width, c.height),
        g = target.getContext('2d')!;
      g.setTransform(ctx.getTransform());
      paintSkinned(g, l, f, sc, { ...opt, captureMap: { layer: l.id, map: k } });
      maps[k] = target;
    }
  } else paintSkinned(ctx, l, f, sc, opt);
  ctx.resetTransform();
  const local = { ...sc, w, h };
  if (l.masks.length) applyMasks(c, l, mat(-x, -y), f, local);
  for (const fx of l.fx) if (!fx.off && !l.bypass) c = filterCanvas(c, fx, l, f, local, true);
  if (l.reel?.rack)
    colorPass(
      c,
      motionPasses(
        chain(l, 'image', (key) => val(l, key, f, sc)),
        l,
        sc,
        f
      ),
      f,
      c.width / w
    );
  return { canvas: c, w, h, cx: x + w / 2, cy: y + h / 2, maps };
}
export function spaceItems(sc: Scene, f: number, opt: PaintOptions = {}): Entry[] {
  const solo = sc.layers.some((l) => l.solo && !['audio', 'camera'].includes(l.type));
  const sampled = sceneFrame(sc, f),
    driven = sampled.images;
  return sc.layers
    .filter((l) => l.space)
    .map((src) => {
      const l = layerAt(src, sc, f),
        e = layerEntry(l, sc, f, (k) => val(l, k, f, sc));
      const visual = isVisual3(e);
      for (const k of sampled.channels.get(l.id)?.keys() ?? [])
        if (k.startsWith('bone')) e.v[k] = val(l, k, f, sc);
      e.hidden =
        !live(l, f, sc, visual && solo, opt.output) ||
        ((!opt.only || opt.groupEffects) && driven.has(l.id)) ||
        (visual && !!opt.only && !opt.only.includes(l.id));
      if (e.o.role === 'Model') e.v.clipTime = (localTime(l, f, sc) / sc.fps) * e.v.clipRate + e.v.clipOffset;
      if (visual) e.v.opacity = 100 * layerOpacity(l, sc, f, L(opt.groupOpacityStop, sc));
      applySurface(e, sampled.surfaces.get(l.id), true);
      if (e.o.role === 'Card' && !e.o.linked) {
        // Preserve original 2D animation, parenting and anchor positions, including
        // legacy parent offsets. Explicit 3D parenting changes to local XYZ space.
        const m = world(l, f, sc).translate(e.v.ax, e.v.ay);
        const sx = Math.hypot(m.a, m.b) || 0.00001;
        e.parent = undefined;
        Object.assign(e.v, {
          x: m.e - sc.w / 2,
          y: m.f - sc.h / 2,
          sx: sx * 100,
          sy: ((m.a * m.d - m.b * m.c) * 100) / sx,
          rot: (Math.atan2(m.b, m.a) * 180) / Math.PI,
        });
      }
      return e;
    });
}
export function spatialPass(sc: Scene, f: number, opt: PaintOptions = {}, recipe?: Set3, group?: Layer) {
  const quality = settings(sc),
    mode =
      opt.renderer3 ??
      recipe?.mode ??
      (opt.output && quality.output !== 'Match preview' ? quality.output : quality.mode);
  return buildStage(
    sc,
    recipe
      ? recipe.stage && recipe.stage !== 'Independent'
        ? withStageLinks(recipe, spaceItems(sc, f, opt))
        : recipe.items
      : spaceItems(sc, f, opt),
    f,
    (e, cutout) => {
      if (e.texture && (opt.depth ?? 0) < 6) {
        const factor = Math.min(1, (opt.output ? 4096 : 1536) / Math.max(sc.w, sc.h));
        const canvas = makeCanvas(sc.w * factor, sc.h * factor);
        const owner =
          (e.finish?.owner ? sc.layers.find((l) => l.id === e.finish!.owner) : undefined) ??
          group ??
          sc.layers.find((i) => i.nodeGraph);
        if (!owner) return;
        paintPicture(
          canvas,
          e.texture,
          owner,
          sc,
          f,
          { ...opt, depth: (opt.depth ?? 0) + 1 },
          !!e.finish?.maps
        );
        if (cutout) {
          // Retain a card's animated silhouette, mask, anchor and local crop.
          // Replacing it with a scene-sized UV tile would change its geometry.
          const pixels = cardTexture(e, sc, f, opt);
          if (pixels) {
            const { canvas: art } = pixels,
              ctx = art.getContext('2d')!;
            ctx.save();
            ctx.resetTransform();
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-in';
            ctx.drawImage(canvas, 0, 0, art.width, art.height);
            ctx.restore();
          }
          canvas.width = 1;
          return pixels;
        }
        return { canvas, w: sc.w, h: sc.h, cx: 0, cy: 0 };
      }
      return cardTexture(e, sc, f, opt);
    },
    mode,
    (id) => sources[id]?.img
  );
}
/** These are the actual Render 3D passes that reach the composite, in front
 * to back order. Disconnected, muted and image-only branches don't take over
 * the viewport. Keep this separate from drawing: editor guides never export. */
function* graphPasses(sc: Scene, f: number, output = false): Generator<RenderPass> {
  const solo = sc.layers.some((l) => l.solo && l.type !== 'audio' && l.type !== 'camera');
  for (const group of sc.layers) {
    if (!isGraph(group) || group.nodeGraph.disabled || !live(group, f, sc, false, output)) continue;
    const images = groupResult(group, sc, f)?.images ?? [];
    for (let i = images.length - 1; i >= 0; i--) {
      const parts = images[i].parts;
      for (let j = parts.length - 1; j >= 0; j--) {
        const { space: recipe, opacity } = parts[j];
        if (!recipe?.renderer || opacity === 0) continue;
        if (
          solo &&
          !group.solo &&
          !inGroup(group, sc, (a) => a.solo) &&
          !recipe.items.some((e) => e.layer?.solo)
        )
          continue;
        const renderer = group.nodeGraph.nodes.find((n) => n.id === recipe.renderer);
        if (renderer) yield { group, renderer, recipe, frame: f };
      }
    }
  }
}
export function foregroundPass(
  sc: Scene,
  f: number,
  output = false,
  pass = graphPasses(sc, f, output).next().value as RenderPass | undefined
) {
  if (!pass) return;
  const { images } = sceneFrame(sc, f);
  const solo = sc.layers.some((l) => l.solo && l.type !== 'audio' && l.type !== 'camera');
  // When a timeline object sits above a procedural image its camera wins.
  for (const l of sc.layers) {
    if (l === pass.group) break;
    if (
      l.space &&
      ['Model', 'Block', 'Card'].includes(l.space.role) &&
      !images.has(l.id) &&
      live(l, f, sc, solo, output)
    )
      return;
  }
  return pass;
}
export function workingSpace(sc: Scene, f: number) {
  const main = spaceItems(sc, f),
    passes = [...graphPasses(sc, f)];
  const top = passes.length ? foregroundPass(sc, f, false, passes[0]) : undefined;
  const items = main.filter((e) => !e.hidden);
  for (const pass of passes) {
    const { group, recipe, renderer } = pass;
    const nodes = group.nodeGraph.nodes,
      ids = new Set(recipe.items.map((e) => e.id));
    const resolved = withStageLinks(recipe, main);
    const branch: Entry[] = [];
    // A graph with no wired camera uses the very same default lens as its
    // render. It must not borrow a background timeline camera by accident.
    if (pass === top && !resolved.some((e) => e.o.role === 'Camera' && !e.hidden)) {
      const cam = entry(sc, renderer.id + '-framing', { role: 'Camera' });
      branch.push({
        ...cam,
        name: group.name + ' · Default',
        generated: { group: group.id, node: renderer.id, render: renderer.id },
      });
    }
    for (const e of resolved) {
      // Linked layers are already in main and must keep their editor handles.
      if (!ids.has(e.id)) continue;
      const src =
        nodes.find((n) => n.id === e.id || e.id.startsWith(n.id + '-')) ??
        nodes.find((n) => n.values.layer === e.layer?.id && !!e.layer);
      branch.push(
        src
          ? {
              ...e,
              name: e.o.role === 'Camera' && !e.layer ? graphCameraName(group, e) : e.name,
              generated: { group: group.id, node: src.id, render: renderer.id },
            }
          : e
      );
    }
    if (pass === top) items.unshift(...branch);
    else items.push(...branch);
  }
  // Routed layers can replace their originals. Unrouted hidden parents still
  // carry the transforms of live children; add them after replacements.
  const ids = new Set(items.map((e) => e.id));
  for (const e of main) if (e.hidden && !ids.has(e.id)) items.push(e);
  return spatialPass(sc, f, {}, { type: 'space', items, mode: top?.recipe.mode });
}
let repaint3: ((stage?: Stage) => void) | undefined;
export function watchPreview(paint: (stage?: Stage) => void) {
  repaint3 = paint;
  return () => {
    if (repaint3 === paint) repaint3 = undefined;
  };
}
export function renderScene(c: HTMLCanvasElement, sc: Scene, f: number, opt: PaintOptions = {}) {
  let ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  const routed = sceneFrame(sc, f).images;
  const stage: Stage | undefined = sc.layers.some((l) => l.space) ? spatialPass(sc, f, opt) : undefined;
  const batch = new Set<string>();
  let backdrop = !!stage?.sky && !opt.only && !opt.noSky;
  function flush() {
    if (!stage || (!batch.size && !backdrop)) return;
    paintStage(c, stage, stage.camera, batch, backdrop, opt.output);
    backdrop = false;
    batch.clear();
  }
  let solo = sc.layers.some(
    (l) => l.solo && l.type !== 'audio' && l.type !== 'camera' && (!opt.output || !l.reel?.reference)
  );
  // Isolate a wet group once, at its bottom-most member, then composite the
  // complete subtree in stack order. Nested groups are evaluated recursively.
  const candidates =
    !opt.only || opt.groupEffects
      ? sc.layers.filter(
          (layer) =>
            layer.type === 'group' &&
            !opt.skipGroups?.includes(layer.id) &&
            (hasWetEffect(layer, f, sc) ||
              layer.masks.some((m) => !m.off) ||
              (layer.blend && layer.blend !== 'Normal') ||
              val(layer, 'opacity', f, sc) < 100) &&
            live(layer, f, sc, false, opt.output)
        )
      : [];
  const groups = new Map(candidates.map((group) => [group.id, group]));
  const seenGroups = new Set<string>();
  for (let i = sc.layers.length - 1; i >= 0; i--) {
    let l = sc.layers[i];
    if (opt.only && !opt.only.includes(l.id)) continue;
    const owner = [...ancestors(l, sc).reverse(), l].find((item) => groups.has(item.id));
    if (owner) {
      if (!seenGroups.has(owner.id)) {
        seenGroups.add(owner.id);
        flush();
        const ids = [owner.id, ...members(sc, owner.id).map((member) => member.id)].filter(
          (id) => !opt.only || opt.only.includes(id)
        );
        let buffer = makeCanvas(c.width, c.height);
        renderScene(buffer, sc, f, {
          ...opt,
          only: ids,
          groupEffects: true,
          groupOpacityStop: owner.id,
          skipGroups: [...(opt.skipGroups ?? []), owner.id],
          noSky: true,
          capture3: undefined,
        });
        // Group masks and effects apply to the whole subtree, in the same
        // order as a layer's own masks-then-effects.
        if (owner.masks.length) applyMasks(buffer, owner, objectMatrix(owner, f, sc), f, sc);
        for (const fx of owner.fx)
          if (!fx.off && !owner.bypass) buffer = filterCanvas(buffer, fx, owner, f, sc, true);
        refractBackdrop(
          c,
          buffer,
          withStrokeWidthValue(fxStackBackdropOps(owner, f, sc), subtreeStrokeWidth(owner, sc, f)),
          f,
          c.width / sc.w
        );
        ctx.save();
        ctx.globalAlpha = layerOpacity(owner, sc, f, L(opt.groupOpacityStop, sc));
        ctx.globalCompositeOperation = blends[owner.blend] || 'source-over';
        ctx.drawImage(buffer, 0, 0);
        ctx.restore();
      }
      continue;
    }
    if (stage && l.space) {
      if (stage.drawables.has(l.id)) batch.add(l.id);
      continue;
    }
    if (l.nodeGraph && live(l, f, sc, false, opt.output)) {
      const soloGroup = solo && !l.solo && !inGroup(l, sc, (a) => a.solo);
      for (const picture of groupResult(l, sc, f)?.images ?? []) {
        const parts = soloGroup
          ? picture.parts.filter((p) => {
              if (p.space) return p.space.items.some((e) => e.layer?.solo);
              const source = p.id ? L(p.id, sc) : undefined;
              return source && (source.solo || inGroup(source, sc, (a) => a.solo));
            })
          : picture.parts;
        if (parts.length) {
          flush();
          paintPicture(c, { type: 'image', parts }, l, sc, f, opt);
        }
      }
    }
    if (
      !drawn(l) ||
      ((!opt.only || opt.groupEffects) && routed.has(l.id)) ||
      !live(l, f, sc, solo, opt.output)
    )
      continue;
    flush();
    paintLayer(c, l, sc, f, opt);
  }
  flush();
  if (stage) {
    finish(stage);
    if (
      !opt.depth &&
      opt.capture3 &&
      !sc.layers.some((l) => l.nodeGraph?.nodes.some((n) => n.kind === 'render3D'))
    )
      opt.capture3(stage);
  }
}

const onDesk = () => readUI().mode === 'edit' && timelineVisible(readUI());
/** Match the motion used for a single-source effect preview. Composite node
 * previews cannot represent several independent motions in one image. */
export function effectPreviewMotion(
  unit: Pass,
  sc: Scene,
  f: number,
  source: { layer: string; unit: string } | { group: string; node: string }
): Pass {
  if (unit.kind !== 'avSmartSmear') return unit;
  let layer: Layer | undefined;
  if ('layer' in source) layer = L(source.layer, sc);
  else {
    const group = L(source.group, sc);
    const picture = group && asPicture(groupResult(group, sc, f)?.inputs.get(source.node)?.image);
    if (picture?.parts.length === 1) layer = L(picture.parts[0].id, sc) ?? group;
  }
  return layer ? motionPasses([unit], layer, sc, f)[0] : unit;
}

/** Input to one artwork effect, clip insert or image socket. Never changes
 * project bypass flags or uses the final output / transport cache. */
export function paintEffectInput(
  dest: HTMLCanvasElement,
  sc: Scene,
  f: number,
  source: { layer: string; unit: string } | { group: string; node: string }
) {
  if ('group' in source) {
    const owner = L(source.group, sc);
    if (!owner) return false;
    const input = asPicture(groupResult(owner, sc, f)?.inputs.get(source.node)?.image);
    if (!input?.parts.length) return false;
    paintPicture(dest, input, owner, sc, f);
    return true;
  }
  const target = L(source.layer, sc);
  if (!target || !mediaActive(target, f, sc)) return false;
  if (target.type === 'group') {
    const ids = [target.id, ...members(sc, target.id).map((member) => member.id)];
    renderScene(dest, sc, f, {
      only: ids,
      groupEffects: true,
      groupOpacityStop: target.id,
      skipGroups: [target.id],
      noSky: true,
    });
    let buffer = dest;
    for (const fx of target.fx) {
      if (fx.id === source.unit) break;
      if (!fx.off && !target.bypass) buffer = filterCanvas(buffer, fx, target, f, sc, true);
    }
    if (buffer !== dest) {
      const ctx = dest.getContext('2d')!;
      ctx.clearRect(0, 0, dest.width, dest.height);
      ctx.drawImage(buffer, 0, 0);
    }
    return true;
  }
  if (target.type === 'adjust')
    renderScene(dest, sc, f, { only: sc.layers.slice(sc.layers.indexOf(target) + 1).map((t) => t.id) });
  paintLayer(dest, target, sc, f, { inputStage: source });
  return true;
}
let fitFor = '';
let fitNonceSeen = -1;
const fitCenter = { x: 0, y: 0 };
export function sceneSize() {
  const stage = document.getElementById('stage');
  const paper = document.getElementById('paper');
  const preview = document.getElementById('preview') as HTMLCanvasElement | null;
  const overlay = document.getElementById('overlay') as HTMLCanvasElement | null;
  if (!stage || !paper || !preview || !overlay) return;
  const s = scene();
  const ui = readUI();
  const view = onDesk() ? proofState() : null;
  // The canvas fit is stable: it is computed on scene change and on an
  // explicit Fit (fitNonce), never merely because a panel opened, closed or
  // resized around the stage. Panel changes therefore cannot resize or
  // reposition the canvas; the paper is anchored where the fit put it and
  // only pan/zoom/Fit move it. The desk proof keeps its centred behaviour.
  const key = s.id + '|' + s.w + 'x' + s.h;
  const refit = !!view || key !== fitFor || ui.fitNonce !== fitNonceSeen;
  let fit = ui.fitScale;
  if (refit) {
    const padding = stage.clientWidth <= 540 ? 12 : 24;
    fit = Math.min(
      (stage.clientWidth - padding) / s.w,
      (stage.clientHeight - (stage.clientHeight < 270 ? 16 : 24)) / s.h
    );
    if (!Number.isFinite(fit) || fit <= 0) return;
    if (fit !== ui.fitScale) patchUI({ fitScale: fit });
    if (!view) {
      fitFor = key;
      fitNonceSeen = ui.fitNonce;
      fitCenter.x = stage.clientWidth / 2;
      fitCenter.y = stage.clientHeight / 2;
    }
  }
  const k = fit * (view?.zoom ?? ui.canvasZoom);
  paper.style.width = s.w * k + 'px';
  paper.style.height = s.h * k + 'px';
  if (view) {
    paper.style.position = '';
    paper.style.left = '';
    paper.style.top = '';
    paper.style.transform = `translate(${view.x}px,${view.y}px)`;
  } else {
    paper.style.position = 'absolute';
    paper.style.left = fitCenter.x - (s.w * k) / 2 + ui.panX + 'px';
    paper.style.top = fitCenter.y - (s.h * k) / 2 + ui.panY + 'px';
    paper.style.transform = `rotate(${ui.viewAngle}deg)`;
  }

  const quality = readUI().prevQuality === 'full' ? 1 : readUI().prevQuality === 'half' ? 0.5 : 0.25;
  for (const [id, canvas] of [
    ['preview', preview],
    ['overlay', overlay],
  ] as const) {
    const r =
      Math.min(id === 'preview' ? 1 : 1.5, k * Math.min(2, Math.max(devicePixelRatio, 1.3))) *
      (id === 'preview' ? quality : 1);
    const w = Math.max(1, Math.ceil(s.w * r));
    const ht = Math.max(1, Math.ceil(s.h * r));
    if (canvas.width !== w || canvas.height !== ht) {
      canvas.width = w;
      canvas.height = ht;
      invalidate();
    }
  }
  cachedMax = clamp(
    Math.floor((+userSettings().cacheMB * 1000000) / (preview.width * preview.height * 4)),
    5,
    192
  );
}

function onionPass(c: HTMLCanvasElement) {
  if (editor().playing || !readUI().onion || !cur()) return;
  let sc = scene(),
    l = cur()!,
    ctx = c.getContext('2d')!,
    ids =
      readUI().skinScope === 'current'
        ? l.drawGroup
          ? members(sc, l.id).map((o) => o.id)
          : [l.id]
        : readUI().skinScope === 'selected'
          ? readUI().sel
          : sc.layers.filter((x) => x.cels || animated(x).length).map((x) => x.id);
  let paint = (f: number, tint: string, a: number) => {
    if (f < 0 || f >= sc.n) return;
    let b = makeCanvas(c.width, c.height),
      bc = b.getContext('2d')!;
    renderScene(b, sc, f, { only: ids, monitorPath: 'onion:' + (f - readUI().frame) + '/' });
    bc.globalCompositeOperation = 'source-atop';
    bc.fillStyle = rgb(tint, 0.78);
    bc.fillRect(0, 0, b.width, b.height);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.drawImage(b, (readUI().traceX * c.width) / sc.w, (readUI().traceY * c.height) / sc.h);
    ctx.restore();
  };
  for (let j of [-1, 1])
    for (let i = j === -1 ? readUI().before : readUI().after; i > 0; i--) {
      let f = readUI().frame + j * i;
      if (l.cels && readUI().byDrawing) {
        let a = l.cels.indexOf(celAt(l)!);
        f = l.cels[a + j * i]?.f ?? -1;
      }
      paint(f, j === -1 ? readUI().past : readUI().future, readUI().fade / (readUI().falloff ? i : 1));
    }
  if (readUI().pinned != null) paint(readUI().pinned!, '#ffffff', readUI().fade);
}

export function rigPlane(l: Layer, sc: Scene, f: number): Plane2 | undefined {
  if (l.space?.role === 'Card') return cardProjection(sc, stagePose(sc, spaceItems(sc, f), f), l.id);
  const m = objectMatrix(l, f, sc),
    inverse = m.inverse();
  if (!Number.isFinite(inverse.a)) return;
  const map =
    (t: DOMMatrix): Plane2['screen'] =>
    (x, y) => [t.a * x + t.c * y + t.e, t.b * x + t.d * y + t.f];
  return { screen: map(m), local: map(inverse) };
}
export function paintOverlay() {
  showBoard();
  let s = scene(),
    c = $('overlay'),
    ctx = c.getContext('2d')!,
    l = cur();
  ctx.clearRect(0, 0, c.width, c.height);
  let k = c.width / s.w;
  ctx.save();
  ctx.scale(k, c.height / s.h);
  ctx.lineWidth = 1 / k;
  ctx.strokeStyle = '#fffee495';
  if (readUI().grid) {
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo((i * s.w) / 4, 0);
      ctx.lineTo((i * s.w) / 4, s.h);
      ctx.moveTo(0, (i * s.h) / 4);
      ctx.lineTo(s.w, (i * s.h) / 4);
      ctx.stroke();
    }
  }
  if (readUI().safe) {
    ctx.setLineDash([6 / k, 5 / k]);
    for (let u of [0.05, 0.1]) ctx.strokeRect(s.w * u, s.h * u, s.w * (1 - u * 2), s.h * (1 - u * 2));
    ctx.setLineDash([]);
  }
  if (readUI().roi) {
    ctx.fillStyle = '#03061296';
    ctx.beginPath();
    ctx.rect(0, 0, s.w, s.h);
    ctx.rect(...readUI().roi!);
    ctx.fill('evenodd');
    ctx.strokeRect(...readUI().roi!);
  }
  if (!editor().playing && drawDesk(ctx)) {
    ctx.restore();
    return;
  }
  if (!editor().playing && isInk(readUI().tool)) {
    drawGuides(ctx);
    ctx.restore();
    return;
  }
  if (!editor().playing && l?.skeleton && readUI().rigLayer === l.id) {
    const ui = readUI(),
      f = ui.frame,
      plane = rigPlane(l, s, f);
    if (plane)
      rigGuides(
        ctx,
        s,
        l,
        ui,
        readUI().fitScale * ui.canvasZoom,
        plane,
        ui.rigTool === 'weights' ? fieldFor(l, s, f, skinBox(l, s, f), true, ui.puppet.layer) : undefined
      );
    ctx.restore();
    return;
  }
  // Selection geometry is separate SVG chrome. Sampling up to 400 poses
  // only belongs to the optional motion trail, not ordinary selections.
  if (
    !editor().playing &&
    readUI().handles &&
    l &&
    !l.space &&
    live(l, readUI().frame, s) &&
    (l.props.x?.keys.length || l.props.y?.keys.length) &&
    !['camera', 'audio', 'adjust'].includes(l.type)
  ) {
    ctx.strokeStyle = '#ff835a';
    ctx.beginPath();
    for (let i = l.in; i < Math.min(l.out, s.n); i += Math.max(1, Math.ceil((l.out - l.in) / 400))) {
      const mm = objectMatrix(l, i),
        ax = val(l, 'ax', i, s),
        ay = val(l, 'ay', i, s);
      ctx.lineTo(mm.a * ax + mm.c * ay + mm.e, mm.b * ax + mm.d * ay + mm.f);
    }
    ctx.stroke();
  }
  ctx.restore();
}

let waitingPaint = 0;
/** Coalesce repeated pot motion with the next transport paint. At slow
 * frame rates (or a one-frame loop) still redraw at display cadence. */
export function monitorEdit() {
  if (!editor().ready) return;
  if (!editor().playing) return paintPreview(true);
  if (!waitingPaint)
    waitingPaint = requestAnimationFrame(() => {
      waitingPaint = 0;
      paintPreview(true);
    });
}
export function paintPreview(skipCache = false) {
  if (waitingPaint) {
    cancelAnimationFrame(waitingPaint);
    waitingPaint = 0;
  }
  if (!editor().ready) return;
  if (editor().playing) fillMonitor();
  const ui = readUI();
  if (maximized(ui)) {
    // The floating monitor is opt-in. No hidden canvas reads, stale copies
    // from the main monitor or calls into the main resolution's frame cache.
    const target = ui.timelinePreview && document.querySelector<HTMLCanvasElement>('#timeline-picture');
    if (target) paintDraft(() => renderScene(target, scene(), ui.frame));
    return;
  }
  const stage = document.getElementById('stage');
  if (!stage || stage.clientHeight === 0) return;
  if (
    !onDesk() &&
    (ui.puppet.draft || ui.puppet.factor) &&
    ui.rigLayer &&
    ui.rigTool === 'weights' &&
    !editor().playing
  )
    return proofSkin(() => paintDraft(() => drawPreview(true)));
  paintDraft(() => drawPreview(skipCache));
}
function drawPreview(skipCache: boolean) {
  let spatial: Stage | undefined;
  let c = $('preview'),
    f = readUI().frame,
    sc = scene(),
    ctx = c.getContext('2d')!,
    caching =
      !!userSettings().cacheEnabled &&
      !skipCache &&
      !editor().pending &&
      !editor().formula &&
      !sc.layers.some(
        (l) => l.type === 'video' || (l.child && workingProject().media.some((m) => m.type === 'video'))
      );
  if (caching && (rendered.has(f) || (!userSettings().safeCache && workCache.has(f)))) {
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(rendered.get(f) || workCache.get(f)!, 0, 0);
  } else {
    renderScene(c, sc, f, {
      capture3: repaint3 && !readUI().onion ? (stage) => (spatial = stage) : undefined,
    });
    if (caching) {
      let b = makeCanvas(c.width, c.height);
      b.getContext('2d')!.drawImage(c, 0, 0);
      rendered.set(f, b);
      if (rendered.size > cachedMax) rendered.delete(rendered.keys().next().value!);
      if (performance.now() - lastCachePaint > 125) {
        drawCache();
        lastCachePaint = performance.now();
      }
    }
  }
  if (onDesk()) {
    inspect(c, sc, f);
    return;
  }
  onionPass(c);
  paintOverlay();
  repaint3?.(spatial);
}

/** Read the selected image socket even when it isn't routed. Stack inspection
 * stops at the chosen insert. Final, comparison and export never share pixels. */
function inspect(c: HTMLCanvasElement, sc: Scene, f: number) {
  const v = proofState(),
    ctx = c.getContext('2d')!,
    { width: w, height: h } = c;
  const stage = (dest: HTMLCanvasElement) => {
    const target = v.clip && L(v.clip, sc),
      owner = v.group && L(v.group, sc);
    if (owner && v.node) {
      const values = groupResult(owner, sc, f)?.values.get(v.node);
      const pic = Object.values(values ?? {})
        .map(asPicture)
        .find(Boolean);
      if (pic) {
        paintPicture(dest, pic, owner, sc, f);
        return;
      }
    }
    if (!target) {
      renderScene(dest, sc, f, { compareInput: '*' });
      return;
    }
    if (!live(target, f, sc)) return;
    paintLayer(dest, target, sc, f, v.unit ? { throughUnit: v.unit } : { compareInput: target.id });
  };
  if (v.mode === 'Stage') {
    ctx.clearRect(0, 0, w, h);
    stage(c);
  } else if (v.mode !== 'Final') {
    const a = makeCanvas(w, h);
    if (v.useStage) stage(a);
    else renderScene(a, sc, f, { compareInput: v.clip ?? '*' });
    if (v.mode === 'Wipe') {
      const cut = Math.round(v.wipe * w);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, cut, h);
      ctx.clip();
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(a, 0, 0);
      ctx.restore();
    } else {
      const b = makeCanvas(w, h);
      b.getContext('2d')!.drawImage(c, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(a, 0, h / 4, w / 2, h / 2);
      ctx.drawImage(b, w / 2, h / 4, w / 2, h / 2);
      b.width = 1;
    }
    a.width = 1;
  }
  if (v.channel !== 'RGB') {
    const pixels = ctx.getImageData(0, 0, w, h);
    isolateChannel(pixels.data, v.channel);
    ctx.putImageData(pixels, 0, 0);
  }
}
