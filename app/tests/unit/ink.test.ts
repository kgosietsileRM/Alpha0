import { describe, it, expect } from 'vitest';
import { validateDoc } from '@/engine/io';
import { hotList, keyName } from '@/commands/shortcuts';
import { makeLayer, newProject } from '@/model/factory';
import { copy, last } from '@/model/math';
import { insertKey } from '@/model/tracks';
import { addArt, makeDrawGroup, strokeBounds } from '@/flat/draw';
import { fromLayer } from '@/nodes/geometry';
import { createEditorStore } from '@/state/editor';
import type { Point, Stroke } from '@/model/types';
import {
  drawingKeys,
  initial,
  liveKinds,
  railTool,
  rememberTool,
  sections,
  toolIds,
  tools,
  type Figure,
  type ToolPicks,
} from '@/ink/tools';
import {
  addAnchor,
  bendEdge,
  bezier,
  bounds,
  connect,
  dist,
  edge,
  flatten,
  flow,
  freehand,
  identity,
  line,
  mag,
  mapPath,
  moveHandle,
  onCubic,
  point,
  removeAnchor,
  rotate,
  setSmooth,
  upgradeStroke,
} from '@/ink/curves';
import { box, ellipse, formAt, generate, measures, options, pathsFor, recognize } from '@/ink/figures';
import { brushOutline } from '@/ink/render';
import { erasePath, smoothPath } from '@/ink/sweep';
import { combine, outline } from '@/ink/blob';
import { disposable } from '@/ink/targets';
import type { Art, Form, Path } from '@/ink/types';
import { validInk } from '@/ink/validate';

const near = (a: Point, b: Point, epsilon = 1e-6) => expect(dist(a, b)).toBeLessThan(epsilon);
const art = (type: Figure): Art => ({
  kind: type,
  live: formAt(type, [0, 0], [80, 35], initial).form,
  paths: [],
});
const stroke = (a: Art): Stroke => ({ color: '#dce3ef', alpha: 0.9, w: 2, pts: [], art: a });
const curve = (): Path => ({
  closed: false,
  knots: [
    { p: [0, 0], o: [0, 100] },
    { p: [100, 0], i: [0, 100] },
  ],
});
const size = (paths: Path[]) =>
  Math.abs(
    paths.reduce((sum, p) => {
      const pts = flatten(p);
      return (
        sum +
        pts.reduce((s, [x, y], j) => {
          const [u, v] = pts[(j + 1) % pts.length];
          return s + (x * v - u * y) / 2;
        }, 0)
      );
    }, 0)
  );
const project = () => {
  const p = newProject(),
    sc = p.scenes.main,
    g = makeDrawGroup(sc, 'vector', 0),
    l = addArt(sc, g, 'vector', 0);
  return { p, sc, l, d: l.drawings![1] };
};

describe('Drawing tool catalog and keyboard surface', () => {
  it('has 23 distinct accessible tools and the 12 requested bindings, with no collisions', () => {
    expect(toolIds).toHaveLength(23);
    expect(sections.flatMap(({ ids }) => ids)).toEqual(toolIds);
    expect(new Set(toolIds.map((k) => tools[k].glyph)).size).toBe(23);
    expect(
      Object.fromEntries(
        drawingKeys()
          .filter((q) => q[1])
          .map((q) => [q[3], q[1]])
      )
    ).toEqual({
      pen: 'P',
      pencil: 'N',
      curvature: 'Shift+~',
      anchor: 'Shift+C',
      insert: '+',
      remove: '-',
      line: '\\',
      rectangle: 'M',
      ellipse: 'L',
      paintbrush: 'B',
      blob: 'Shift+B',
      shaper: 'Shift+N',
    });
    const hot = hotList()
      .map((a) => a[1])
      .filter(Boolean);
    expect(new Set(hot).size).toBe(hot.length);
  });
  it('keeps one last choice per group, falling back safely when a stored tool no longer belongs', () => {
    const display = (choices: ToolPicks) => sections.map((section) => railTool(section, choices));
    const defaults = ['pen', 'line', 'rectangle', 'paintbrush'];
    expect(display({})).toEqual(defaults);
    expect(display({ paths: 'grid', brushes: 'star' })).toEqual(defaults);
    let picks: ToolPicks = {};
    for (const t of toolIds) {
      const index = sections.findIndex((section) => section.ids.includes(t));
      const wanted = display(picks);
      wanted[index] = t;
      picks = rememberTool(picks, t);
      expect(display(picks)).toEqual(wanted);
      expect(rememberTool(picks, t)).toBe(picks);
    }
    expect(display(picks)).toEqual(['remove', 'polar', 'flare', 'shaper']);
  });
  it('retains tool choices across undo and opening projects without saving them into artwork', () => {
    const state = createEditorStore(newProject());
    const picks = { shapes: 'ellipse' } as const;
    const { patchUI, beginEdit, commitEdit, travel, workingProject, replace } = state.getState();
    beginEdit();
    workingProject().name = 'Pose';
    commitEdit();
    patchUI({ inkPicks: picks });
    expect(travel(true)).toBe(true);
    expect(state.getState().ui.inkPicks).toEqual(picks);
    replace(newProject());
    expect(state.getState().ui.inkPicks).toEqual(picks);
    expect(workingProject()).not.toHaveProperty('inkPicks');
    expect(state.getState().dirty).toBe(false);
    expect(state.getState().undoStack).toHaveLength(0);
  });
  it('distinguishes physical equal, plus, minus, and modified backquote keys', () => {
    const read = (key: string, shiftKey = false, altKey = false) =>
      keyName({ key, shiftKey, altKey } as KeyboardEvent);
    expect([
      read('='),
      read('+'),
      read('=', true),
      read('-', false, true),
      read('-'),
      read('`', true),
      read('~', true),
      read('`'),
    ]).toEqual(['=', '+', '+', 'Alt+-', '-', 'Shift+~', 'Shift+~', '`']);
  });
});

describe('Connected Bézier construction and editing', () => {
  it('splits a cubic in place without changing any point on its centerline', () => {
    const path = curve(),
      original = bezier(...edge(path, 0)),
      t = 0.37;
    expect(addAnchor(path, 0, t)).toBe(1);
    near(path.knots[1].p, point(original, t));
    for (let j = 0; j <= 100; j++) {
      const u = j / 100;
      near(
        point(original, u),
        point(bezier(...edge(path, u < t ? 0 : 1)), u < t ? u / t : (u - t) / (1 - t))
      );
    }
  });
  it('handles wrapping segments and refuses to reduce a line to a single anchor', () => {
    const p = box(25, 40);
    expect(addAnchor(p, 3, 0.5)).toBe(4);
    near(last(p.knots).p, [-25, 0]);
    for (let j = 0; j < 3; j++) expect(removeAnchor(p, 1)).toBe(true);
    expect(p.closed).toBe(false);
    expect(removeAnchor(p, 1)).toBe(false);
  });
  it('toggles points and keeps smooth handles aligned until broken independently', () => {
    const p = line([
      [0, 20],
      [20, 5],
      [60, 70],
    ]);
    setSmooth(p, 1);
    const k = p.knots[1];
    const len = mag(k.i!);
    moveHandle(k, 'o', [30, 0], false);
    near(k.i!, [-len, 0]);
    moveHandle(k, 'o', [4, 25], true);
    near(k.i!, [-len, 0]);
    expect(k.smooth).toBe(false);
    setSmooth(p, 1, false);
    expect(k.i).toBeUndefined();
    expect(k.o).toBeUndefined();
  });
  it('pulls a segment through a chosen point without moving its endpoints', () => {
    const p = line([
      [0, 0],
      [100, 0],
    ]);
    bendEdge(p, 0, 0.17, [13, -22]);
    near(point(bezier(...edge(p, 0)), 0.17), [30, -22]);
    expect(p.knots.map((k) => k.p)).toEqual([
      [0, 0],
      [100, 0],
    ]);
  });
  it('picks an actual curve under a nonuniform transform; preserves vector, not absolute, handles', () => {
    const map = ([x, y]: Point): Point => [4 * y + 5, 2 * x - 10];
    const p = curve(),
      c = bezier(...edge(p, 0)),
      q = map(point(c, 0.617));
    const hit = onCubic(q, c, map);
    expect(hit.d).toBeLessThan(0.01);
    expect(hit.t).toBeCloseTo(0.617, 4);
    const out = mapPath(p, map);
    near(out.knots[0].o!, [400, 0]);
    near(out.knots[1].i!, [400, 0]);
  });
  it('computes exact cubic extrema rather than using the handles as the artwork bounds', () => {
    const p = curve();
    expect(bounds([p])).toEqual([0, 0, 100, 75]);
    expect(strokeBounds({ strokes: [stroke({ kind: 'pen', paths: [p] })] })).toEqual([-2, -2, 104, 79]);
  });
  it('reproduces the earlier quadratic brush geometry after converting it to editable handles', () => {
    const p = upgradeStroke([
      [3, 0],
      [15, 90],
      [81, 45],
    ]);
    expect(p.knots).toHaveLength(3);
    near(point(bezier(...edge(p, 0)), 0.5), [(3 + 30 + 48) / 4, (180 + 67.5) / 4]);
  });
  it('joins any endpoint orientation, preserves the two outer curves and coalesces coincident ends', () => {
    const a = curve(),
      b = mapPath(curve(), ([x, y]) => [x - 100, y]);
    const c = connect(a, true, b, true);
    expect(c.knots).toHaveLength(3);
    expect(c.knots.map((k) => k.p)).toEqual([
      [100, 0],
      [0, 0],
      [-100, 0],
    ]);
    for (let i = 0; i < 2; i++) near(point(bezier(...edge(c, i)), 0.5), [i ? -50 : 50, 75]);
    expect(connect(a, false, b, false).knots).toHaveLength(4);
    expect(a).toEqual(curve());
  });
  it('simplifies dense samples, generates the closing segment once, and respects curvature corners', () => {
    const points: Point[] = Array.from({ length: 100 }, (_, j) => [j, Math.sin(j) * 0.35]);
    expect(freehand(points, 100).knots.length).toBeLessThan(freehand(points, 0).knots.length);
    const p = freehand(
      [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
        [1, 0],
      ],
      75,
      1,
      true
    );
    expect(p.knots).toHaveLength(4);
    expect(p.closed).toBe(true);
    expect(p.knots.every((k) => k.i && k.o)).toBe(true);
    setSmooth(p, 1, false);
    flow(p);
    expect(p.knots[1].o).toBeUndefined();
  });
});

describe('Live drawing primitives and rough-shape recognition', () => {
  it.each(liveKinds)(
    'generates valid, finite, cached %s geometry at all supported maximum settings',
    (type) => {
      const a = art(type),
        f = a.live!;
      for (const k of options[type]) f[k] = measures[k][2];
      const p = pathsFor(a);
      expect(p).toBe(pathsFor(a));
      expect(validInk(stroke(a))).toBe(true);
      expect(
        p
          .flatMap((path) => flatten(path))
          .flat()
          .every(Number.isFinite)
      ).toBe(true);
      const changed = pathsFor({ ...a, live: { ...f, width: f.width * 2 } });
      expect(changed).not.toBe(p);
    }
  );
  it('supports 1,000 polygon sides and 1,000 outer star tips plus their inner vertices', () => {
    const p = generate({ ...art('polygon').live!, sides: 1000 })[0],
      star = generate({ ...art('star').live!, tips: 1000, inner: 30 })[0];
    expect(p.closed && flatten(p).length).toBe(1000);
    expect(star.closed && star.knots.length).toBe(2000);
    expect(mag(star.knots[1].p) / mag(star.knots[0].p)).toBeCloseTo(0.3, 6);
  });
  it('constrains box aspect, center placement, line direction and aimed spirals', () => {
    const a: Point = [40, 20],
      b: Point = [16, 65];
    const rect = formAt('rectangle', a, b, initial, true);
    near(rect.at, [17.5, 42.5]);
    expect(rect.form.width).toBe(45);
    const e = formAt('ellipse', a, b, initial, true, true);
    near(e.at, a);
    expect(e.form.width).toBe(e.form.height);
    expect(e.form.width).toBe(90);
    const l = formAt('line', a, b, initial, true);
    expect(l.form.angle).toBe(135);
    const s = formAt('spiral', a, b, initial);
    near(last(generate(s.form)[0].knots).p, [-24, 45], 0.001);
    const other = generate({ ...s.form, clockwise: false })[0];
    expect(other.knots[9].p).not.toEqual(generate(s.form)[0].knots[9].p);
  });
  it('constructs a signed arc from fixed endpoints with the requested sagitta', () => {
    for (const bend of [-75, -25, 0, 25, 75]) {
      const p = generate({ type: 'arc', width: 200, height: 200, bend, angle: 0 })[0];
      near(p.knots[0].p, [-100, 0]);
      near(last(p.knots).p, [100, 0]);
      const [, y, , h] = bounds([p]);
      expect(bend < 0 ? y + h : y).toBeCloseTo(-2 * bend, 1);
    }
  });
  it('uses row and column counts and independent radial divider and ring counts', () => {
    const grid = generate({ ...art('grid').live!, rows: 3, cols: 7 });
    expect(grid).toHaveLength(1 + 2 + 6);
    const radial = generate({ ...art('polar').live!, rings: 5, spokes: 17 });
    expect(radial.filter((p) => p.closed)).toHaveLength(5);
    expect(radial).toHaveLength(22);
    expect(generate({ ...art('polar').live!, rings: 1, spokes: 0 })).toHaveLength(1);
  });
  it('clamps corner radius without zero-length edges and preserves tangent continuity', () => {
    const p = box(60, 30, 300);
    expect(p.knots).toHaveLength(6);
    expect(bounds([p])).toEqual([-60, -30, 120, 60]);
    for (let j = 0; j < p.knots.length; j++) {
      const [a, b] = edge(p, j);
      expect(dist(a.p, b.p)).toBeGreaterThan(0);
    }
    expect(box(19, 19, 100).knots).toHaveLength(4);
  });
  it('distinguishes rough boxes, tilted boxes, ovals, triangles and straight lines', () => {
    const scrawl: Point[] = [
      [0, 0],
      [119, 1],
      [123, 69],
      [3, 68],
      [-1, 11],
    ];
    expect(recognize(scrawl, initial).form.type).toBe('rectangle');
    const tilted = recognize(
      scrawl.map((p) => rotate(p, Math.PI / 6)),
      initial
    ).form;
    expect(tilted.type).toBe('rectangle');
    expect(Math.abs(tilted.angle - 30)).toBeLessThan(3);
    const oval: Point[] = Array.from({ length: 43 }, (_, j) => [
      100 * Math.cos(j * 0.15) + Math.cos(2 * j),
      50 * Math.sin(j * 0.15),
    ]);
    expect(recognize(oval, initial).form.type).toBe('ellipse');
    expect(
      recognize(
        [
          [0, 0],
          [46, 90],
          [111, 0],
          [2, 1],
        ],
        initial
      ).form
    ).toMatchObject({ type: 'polygon', sides: 3 });
    expect(
      recognize(
        [
          [0, 0],
          [62, 9],
          [125, 23],
        ],
        initial,
        true
      ).form
    ).toMatchObject({ type: 'line', angle: 0 });
  });
});

describe('Brush profiles, silhouette operations and swept editing', () => {
  it('builds tapered, chisel and multi-bristle silhouettes from the same path', () => {
    const p = line([
        [0, 0],
        [100, 0],
      ]),
      t = brushOutline(p, 20, 'Taper')[0];
    expect(t[0][1]).toBeLessThan(1);
    expect(t[5][1]).toBeCloseTo(10);
    expect(brushOutline(p, 20, 'Chisel')[0]).not.toEqual(t);
    expect(brushOutline(p, 20, 'Bristle')).toHaveLength(6);
    const calligraphy = brushOutline(p, 20, 'Calligraphy')[0];
    expect(calligraphy).not.toEqual(t);
    expect(Math.abs(calligraphy[0][1])).toBeLessThan(2);
    const dry = brushOutline(p, 20, 'Dry Brush');
    expect(dry.length).toBeGreaterThan(6);
    expect(dry.every((ring) => ring.length >= 4)).toBe(true);
    expect(dry.some((ring) => ring.length < brushOutline(p, 20, 'Bristle')[0].length)).toBe(true);
    expect(brushOutline(p, 20, 'Grain')[0]).not.toEqual(brushOutline(p, 20, 'Round')[0]);
    const marker = brushOutline(p, 20, 'Marker')[0];
    expect(Math.abs(marker[0][1])).toBeLessThan(10);
    expect(Math.abs(marker[Math.floor(marker.length / 4)][1])).toBeCloseTo(10);
    const filbert = brushOutline(p, 20, 'Filbert')[0];
    expect(Math.abs(filbert[0][1])).toBeLessThan(6);
    expect(Math.abs(filbert[Math.floor(filbert.length / 4)][1])).toBeCloseTo(10);
    const flat = brushOutline(p, 20, 'Flat')[0];
    expect(Math.abs(flat[Math.floor(flat.length / 4)][1])).toBeCloseTo(8.5, 1);
    expect(flat).not.toEqual(brushOutline(p, 20, 'Chisel')[0]);
    const charcoal = brushOutline(p, 20, 'Charcoal')[0];
    expect(charcoal).not.toEqual(brushOutline(p, 20, 'Grain')[0]);
    expect(charcoal.some((point) => Math.abs(point[1]) < 5)).toBe(true);
    const sponge = brushOutline(p, 20, 'Sponge');
    expect(sponge.length).toBeGreaterThan(1);
    expect(sponge.every((ring) => ring.length === 10)).toBe(true);
    // Closed paths take brush styles too, with no pinch at the seam:
    // end tapers only apply to open strokes.
    const loop = box(60, 30),
      taperLoop = brushOutline(loop, 20, 'Taper')[0];
    expect(dist(taperLoop[0], [-60, -30])).toBeGreaterThan(8);
    expect(brushOutline(loop, 20, 'Calligraphy')[0]).not.toEqual(brushOutline(loop, 20, 'Round')[0]);
    expect(brushOutline(loop, 20, 'Sponge').length).toBeGreaterThan(1);
  });
  it('lays down pointed, wet, chalk, fan, twin, stipple and spray marks', () => {
    const p = line([
        [0, 0],
        [100, 0],
      ]),
      round = brushOutline(p, 20, 'Round')[0];
    expect(Math.abs(brushOutline(p, 20, 'Pointed')[0][0][1])).toBeLessThan(
      Math.abs(brushOutline(p, 20, 'Taper')[0][0][1]),
    );
    expect(brushOutline(p, 20, 'Wet Ink')[0]).not.toEqual(round);
    expect(brushOutline(p, 20, 'Chalk')[0]).not.toEqual(brushOutline(p, 20, 'Charcoal')[0]);
    expect(brushOutline(p, 20, 'Fan')).toHaveLength(5);
    expect(brushOutline(p, 20, 'Twin Line')).toHaveLength(2);
    const stipple = brushOutline(p, 20, 'Stipple');
    expect(stipple.length).toBeGreaterThan(3);
    expect(stipple.every((ring) => ring.length === 8)).toBe(true);
    const spray = brushOutline(p, 20, 'Airbrush');
    expect(spray.length).toBeGreaterThan(10);
    expect(spray.every((ring) => ring.length === 4)).toBe(true);
    const loop = box(60, 30);
    expect(dist(brushOutline(loop, 20, 'Pointed')[0][0], [-60, -30])).toBeGreaterThan(8);
    expect(brushOutline(loop, 20, 'Fan')).toHaveLength(5);
    expect(brushOutline(loop, 20, 'Wet Ink')[0]).not.toEqual(brushOutline(loop, 20, 'Round')[0]);
  });
  it('unions overlapping shapes just once, ignores separate strokes, and cuts real holes', () => {
    const a = [box(30, 20)],
      b = [mapPath(box(30, 20), ([x, y]) => [x + 15, y])];
    const united = combine(a, b)!;
    expect(united).toHaveLength(1);
    expect(size(united)).toBeCloseTo(75 * 40);
    expect(combine(united, [mapPath(box(2, 2), ([x, y]) => [x - 120, y])])).toBeUndefined();
    const hole = combine(a, [box(10, 5)], true)!;
    expect(hole).toHaveLength(2);
    expect(size(hole)).toBeCloseTo(2200);
    expect(combine(hole, [box(4, 4)])).toBeUndefined();
    expect(combine(hole, [box(100, 100)], true)).toEqual([]);
  });
  it('creates a circular dab, smooth round caps and closed self-intersecting outlines', () => {
    const dot = outline([[3, 2]], 5);
    expect(bounds(dot)).toEqual([-2, -3, 10, 10]);
    const capsule = outline(
      [
        [0, 0],
        [100, 0],
      ],
      10
    );
    expect(Math.abs(size(capsule) - 2000 - 100 * Math.PI)).toBeLessThan(10);
    expect(
      outline(
        [
          [0, 0],
          [70, 70],
          [0, 70],
          [70, 0],
        ],
        6
      ).every((p) => p.closed && p.knots.length >= 3)
    ).toBe(true);
  });
  it('finds a cut between sparse samples; preserves exact remaining endpoints in transformed view space', () => {
    const p = line([
      [0, 0],
      [300, 0],
    ]);
    const pieces = erasePath(
      p,
      [
        [200, -150],
        [200, 150],
      ],
      10,
      ([x, y]) => [2 * x, 3 * y]
    );
    expect(pieces.length).toBe(2);
    near(last(pieces[0].knots).p, [95, 0]);
    near(pieces[1].knots[0].p, [105, 0]);
    expect(erasePath(p, [[100, 80]], 9, identity)[0]).toBe(p);
    expect(
      erasePath(
        line([[0, 0]]),
        [
          [-10, -10],
          [10, 10],
        ],
        1,
        identity
      )
    ).toEqual([]);
  });
  it('retains cubic handles, joins the uncut wrapping edge and removes a whole contour when covered', () => {
    const cut = erasePath(curve(), [[50, 75]], 10, identity);
    expect(cut).toHaveLength(2);
    expect(cut[0].knots[0].o).toBeDefined();
    const ring = ellipse(50);
    const open = erasePath(ring, [[50, 0]], 9, identity);
    expect(open).toHaveLength(1);
    expect(open[0].closed).toBe(false);
    expect(erasePath(ring, [[0, 0]], 90, identity)).toEqual([]);
  });
  it('smooths only the affected region, retaining both endpoints and untouched handles', () => {
    const p = line([
      [0, 0],
      [30, 45],
      [60, 0],
      [80, 25],
      [100, 0],
    ]);
    setSmooth(p, 3);
    const after = smoothPath(
      p,
      [
        [27, 40],
        [31, 49],
      ],
      10,
      80,
      identity
    );
    expect(after.knots[1].p[1]).toBeLessThan(25);
    expect(after.knots[1].smooth).toBe(true);
    for (const i of [0, 2, 3, 4]) expect(after.knots[i]).toEqual(copy(p.knots[i]));
    expect(smoothPath(p, [[0, 0]], 12, 80, identity)).toBe(p);
  });
});

describe('Project compatibility and animation safety', () => {
  it('keeps compact recipes and editable handles through serialization, exposes curves to the Drawing node', () => {
    const { l, d, p } = project();
    d.strokes.push(stroke({ ...art('ellipse'), fill: '#ff1133' }), stroke({ kind: 'pen', paths: [curve()] }));
    expect(() => validateDoc(JSON.parse(JSON.stringify(p)))).not.toThrow();
    const g = fromLayer(l, 'Drawing', 0, () => 100);
    expect(g.paths[0]).toMatchObject({
      closed: true,
      paint: { fill: '#ff1133', fillOpacity: 0.9, stroke: '#dce3ef' },
    });
    expect(g.paths[1].points.length).toBeGreaterThan(6);
    expect(d.strokes[0].art!.paths).toEqual([]);
  });
  it('builds valid editable artwork with keyframes', () => {
    const { p, l, d } = project();
    d.strokes.push(stroke(art('star')));
    insertKey(l, 'x', 0, 100, 'Linear');
    insertKey(l, 'x', 48, 220, 'Linear');
    expect(() => validateDoc(copy(p))).not.toThrow();
    expect(d.strokes[0].art).toBeDefined();
    expect(l.props.x.keys.length).toBeGreaterThan(1);
  });
  it('rejects unsafe recipes, invalid anchors, invalid colors and unknown brush tips', () => {
    const { d, p } = project();
    const a = art('star');
    d.strokes.push(stroke(a));
    const expectBad = (bad: Partial<Form>) => {
      d.strokes[0].art!.live = { ...a.live!, ...bad };
      expect(() => validateDoc(p)).toThrow();
    };
    for (const tips of [0, 2, 3.1, 1001, Infinity]) expectBad({ tips });
    for (const f of [art('grid'), art('spiral'), art('polar')]) {
      const bad = copy(f);
      delete bad.live![options[bad.live!.type][0]];
      expect(validInk(stroke(bad))).toBe(false);
    }
    const bad = stroke({ kind: 'pen', paths: [curve()] });
    bad.art!.paths[0].knots[0].i = [NaN, 0];
    expect(validInk(bad)).toBe(false);
    expect(validInk({ ...stroke(art('line')), color: 'url(anything)' })).toBe(false);
    expect(validInk(stroke({ ...art('ellipse'), profile: 'Bad' as 'Round' }))).toBe(false);
  });
  it('does not remove another layer containing dependencies, markers, a matte or animation when joining', () => {
    const { sc, l } = project(),
      other = makeLayer('text', 'Caption', '', sc);
    sc.layers.push(other);
    expect(disposable(l, sc)).toBe(true);
    other.parent = l.id;
    expect(disposable(l, sc)).toBe(false);
    delete other.parent;
    other.matte = l.id;
    expect(disposable(l, sc)).toBe(false);
    delete other.matte;
    sc.markers.push({ layer: l.id, id: 'm', f: 0, dur: 1, color: '#cceeaa', name: 'cut' });
    expect(disposable(l, sc)).toBe(false);
    sc.markers = [];
    insertKey(l, 'rot', 3, 65, 'Linear');
    expect(disposable(l, sc)).toBe(false);
  });
  it('clears gesture state when changing frame, selection or tool, keeping it out of the saved document', () => {
    const { p, l, sc } = project(),
      store = createEditorStore(p),
      s = store.getState();
    s.selectLayer(l.id);
    const mark = { id: l.id, drawing: 1, stroke: 0, path: 0, knot: 0 };
    for (const action of [
      () => s.setFrame(2),
      () => s.selectLayer(sc.layers[0].id),
      () => s.patchUI({ tool: 'ellipse' }),
    ]) {
      s.patchUI({ tool: 'pen', trace2: { layer: l.id, drawing: 1 }, anchor2: mark, join2: mark });
      action();
      const state = store.getState();
      expect([state.ui.trace2, state.ui.anchor2, state.ui.join2]).toEqual([undefined, undefined, undefined]);
      expect(JSON.stringify(s.workingProject())).not.toContain('trace2');
    }
  });
});
