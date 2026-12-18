import { describe, it, expect } from 'vitest';
import { copy, seedRand } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import type { Point } from '@/model/types';
import { bakeRange, bakeTargets, restoreChannel } from '@/nodes/bake';
import { catalog } from '@/nodes/catalog';
import { atPin, pinAt } from '@/nodes/clothMesh';
import { canPin, contourBounds, covers, inside, contact, contourCollider } from '@/nodes/contours';
import { asPicture } from '@/nodes/evaluate';
import { objectSignal } from '@/nodes/fields';
import { flowAt, flowGrid } from '@/nodes/flowSolver';
import { connect, loadGraph, validateGraph, MAX_PINS } from '@/nodes/graph';
import { clearNodeCache } from '@/nodes/runtime';
import { line, radial } from '@/nodes/geometry';
import { densityAt } from '@/nodes/volume';
import type { ClothSurface, GraphNode, GraphResult } from '@/nodes/types';
import { fixture } from './nodeFixture';

const signal = (r: GraphResult, n: GraphNode) => r.values.get(n.id)!;
const paths = (r: GraphResult, n: GraphNode, key = 'geometry') =>
  objectSignal(signal(r, n)[key], 'geometry')!;
const flow = (r: GraphResult, n: GraphNode) => objectSignal(signal(r, n).fluid, 'fluid')!;
const volume = (r: GraphResult, n: GraphNode) => objectSignal(signal(r, n).volume, 'volume')!;
const mesh = (r: GraphResult, n: GraphNode) => {
  expect(r.cloth.has(n.id), r.issues.get(n.id)).toBe(true);
  return r.cloth.get(n.id)!;
};
function area({ rest, faces, contour }: ClothSurface) {
  let sum = 0;
  for (let i = 0; i < faces.length; i += 3) {
    const [x, y] = rest[faces[i]],
      [a, b] = rest[faces[i + 1]],
      [c, d] = rest[faces[i + 2]];
    expect(inside(contour, (x + a + c) / 3, (y + b + d) / 3)).toBe(true);
    sum += Math.abs((a - x) * (d - y) - (c - x) * (b - y)) / 2;
  }
  return sum;
}

describe('cloth topology and project schema', () => {
  it('replaces size controls with geometry, art and independent force/collider sockets; checks persisted UVs', () => {
    const { graph, node, wire } = fixture();
    const cloth = node('cloth');
    const inputs = catalog.cloth.inputs.map((p) => p.id);
    expect(inputs).toEqual(
      expect.arrayContaining([
        'geometry',
        'layer',
        'image',
        'collider',
        'force',
        'columns',
        'rows',
        'iterations',
        'shear',
      ])
    );
    expect(inputs).not.toContain('width');
    expect(inputs).not.toContain('height');
    expect(catalog.cloth.outputs.map((p) => p.id)).toContain('image');
    wire(node('wind'), 'force', cloth, 'force');
    wire(node('collider'), 'force', cloth, 'collider');
    const time = node('time');
    expect(connect(graph, { from: time.id, output: 'frame', to: cloth.id, input: 'collider' })).toMatch(
      /cannot/i
    );
    cloth.pins = [
      [0, 0],
      [1, 1],
      [0.35, 0.37],
    ];
    expect(() => validateGraph(copy(graph))).not.toThrow();
    for (const invalid of [
      [[-1, 0]],
      [[1.1, 0]],
      [[NaN, 1]],
      [[0, 'x']],
      [[0]],
      Array(MAX_PINS + 1).fill([0.4, 0.4]),
    ]) {
      cloth.pins = invalid as Point[];
      expect(() => validateGraph(graph)).toThrow();
    }
    cloth.pins = [];
    time.pins = [[0, 0]];
    expect(() => validateGraph(graph)).toThrow();
  });
  it('keeps old dimensions and linked animated widths as an upstream Rectangle on project or preset load', () => {
    const { node, graph, at } = fixture();
    const cloth = node('cloth', { width: 590, height: 260 }),
      clock = node('time');
    graph.links.push({ from: clock.id, output: 'frame', to: cloth.id, input: 'width' });
    loadGraph(graph);
    loadGraph(graph);
    expect(graph.nodes).toHaveLength(3);
    expect(cloth.values).not.toHaveProperty('width');
    expect(cloth.values).not.toHaveProperty('height');
    expect(graph.nodes.at(-1)).toMatchObject({ kind: 'rectangle', values: { width: 590, height: 260 } });
    expect(mesh(at(65), cloth).box).toEqual([-32.5, -130, 65, 260]);
    expect(mesh(at(34), cloth).box).toEqual([-17, -130, 34, 260]);
    expect(paths(at(34), cloth).paths).toHaveLength(21);
  });
  it('changes actual mesh density and constraint passes on a rectangular input, not its cut dimensions', () => {
    const { node, at, wire } = fixture();
    const cloth = node('cloth', { columns: 6, rows: 4, iterations: 2, pin: 'Left edge' });
    const rect = node('rectangle', { width: 330, height: 202 });
    wire(rect, 'geometry', cloth, 'geometry');
    const first = mesh(at(16), cloth);
    expect(first.rest).toHaveLength(24);
    expect(first.faces).toHaveLength(90);
    expect(first.fixed).toEqual([0, 6, 12, 18]);
    expect(area(first)).toBeCloseTo(330 * 202);
    expect(paths(at(16), cloth).paths).toHaveLength(10);
    cloth.values.iterations = 9;
    clearNodeCache();
    const stiff = mesh(at(16), cloth);
    expect(stiff.vertices).not.toEqual(first.vertices);
    expect(stiff.rest).toEqual(first.rest);
    cloth.values.columns = 100;
    cloth.values.rows = 0;
    clearNodeCache();
    expect(mesh(at(0), cloth).rest).toHaveLength(64);
  });
  it('cuts concave closed garments, inserts exact interior and edge pins, and never bridges the cutout', () => {
    const { node, l, wire, at } = fixture('shape');
    l.shape = 'Path';
    prop(l, 'width').v = 240;
    prop(l, 'height').v = 240;
    l.points = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0],
      [0, 0],
      [0, 0.5],
      [-0.5, 0.5],
    ];
    const path = node('layerPath', { layer: l.id, source: 'Shape' }),
      cloth = node('cloth', { pin: 'Custom' });
    cloth.pins = [
      [0.231, 0.618],
      [0.502, 0],
      [0.92, 0.98],
    ];
    wire(path, 'geometry', cloth, 'geometry');
    const q = at(28),
      mesh1 = mesh(q, cloth);
    expect(mesh1.ignored).toEqual([2]);
    expect(q.issues.get(cloth.id)).toMatch(/outside/);
    expect(mesh1.fixed).toHaveLength(2);
    for (const [i, k] of mesh1.fixed.entries()) {
      expect(mesh1.rest[k]).toEqual(atPin(mesh1.box, cloth.pins[i]));
      expect(mesh1.vertices[k]).toEqual(mesh1.rest[k]);
      expect(mesh1.faces).toContain(k);
    }
    expect(area(mesh1)).toBeCloseTo(43200);
    expect(pinAt(mesh1.contour, 85, 65)).toBeUndefined();
    expect(pinAt(mesh1.contour, -120, 120)).toEqual([0, 1]);
    expect(canPin(mesh1.contour, 1, 1)).toBe(false);
    expect(pinAt(mesh1.contour, 80, -80)?.[0]).toBeCloseTo(5 / 6);
    expect(mesh1.vertices).not.toEqual(mesh1.rest);
    clearNodeCache();
    at(72);
    at(0);
    expect(mesh(at(28), cloth)).toEqual(mesh1);
  });
  it('removes even-odd holes from both picker and triangles and rejects open source paths', () => {
    const { node, wire, at } = fixture();
    const rect = node('rectangle', { width: 320, height: 260 }),
      hole = node('rectangle', { width: 80, height: 72 });
    const join = node('join'),
      color = node('paint', { rule: 'Even-odd' }),
      cloth = node('cloth');
    wire(rect, 'geometry', join, 'a');
    wire(hole, 'geometry', join, 'b');
    wire(join, 'geometry', color, 'geometry');
    wire(color, 'geometry', cloth, 'geometry');
    const m = mesh(at(0), cloth);
    expect(area(m)).toBeCloseTo(320 * 260 - 80 * 72);
    expect(paths(at(0), cloth, 'outline').paths).toHaveLength(2);
    expect(pinAt(m.contour, 0, 0)).toBeUndefined();
    expect(canPin(m.contour, 90, 0)).toBe(true);
    expect(canPin(m.contour, 0, -36)).toBe(true);
    wire(node('line'), 'geometry', cloth, 'geometry');
    clearNodeCache();
    expect(at(0).issues.get(cloth.id)).toMatch(/closed/);
    expect(at(0).cloth.has(cloth.id)).toBe(false);
  });
  it('keeps off-grid anchors at normalized positions when the cut is animated or retessellated', () => {
    const { node, at, wire } = fixture();
    const section = node('rectangle', { width: 220, height: 210 }),
      move = node('transform', { x: 20, y: 40, scale: 2 });
    wire(section, 'geometry', move, 'geometry');
    wire(node('time'), 'frame', move, 'x');
    const cloth = node('cloth', { pin: 'Custom' });
    cloth.pins = [
      [0.117, 0.096],
      [0.874, 0.17],
    ];
    wire(move, 'geometry', cloth, 'geometry');
    const a = mesh(at(11), cloth),
      b = mesh(at(26), cloth);
    expect(b.vertices[b.fixed[0]][0] - a.vertices[a.fixed[0]][0]).toBeCloseTo(15);
    cloth.values.columns = 19;
    clearNodeCache();
    const c = mesh(at(26), cloth);
    expect(c.faces.length).toBeGreaterThan(b.faces.length);
    expect(c.fixed.map((i) => c.vertices[i])).toEqual(b.fixed.map((i) => b.vertices[i]));
    expect(area(c)).toBeCloseTo(440 * 420);
  });
  it('tracks member keyframes in group space and deforms art via Layer or Image without duplicate routing', () => {
    const { node, l, at, group, wire, graph } = fixture('shape');
    l.shape = 'Ellipse';
    prop(l, 'width').v = 110;
    prop(l, 'height').v = 60;
    prop(l, 'rot').v = 90;
    prop(l, 'sx').v = 200;
    insertKey(l, 'x', 0, 430, 'Linear');
    insertKey(l, 'x', 20, 480, 'Linear');
    const ref = node('ref', { layer: l.id }),
      cloth = node('cloth'),
      output = node('imageOut');
    const link = wire(ref, 'layer', cloth, 'layer');
    wire(cloth, 'image', output, 'image');
    const r = at(10),
      m = mesh(r, cloth);
    expect(m.box[0]).toBeCloseTo(25);
    expect(m.box[1]).toBeCloseTo(-110);
    expect(m.box[2]).toBeCloseTo(60);
    expect(m.box[3]).toBeCloseTo(220);
    expect(canPin(m.contour, 25, -110)).toBe(false);
    expect(r.images[0].parts[0].id).toBe(l.id);
    expect(r.images[0].parts[0].warps?.[0]).toMatchObject({ cloth: m, uv: m.rest });
    expect(r.replaceImage).toEqual(new Set([l.id]));
    expect(JSON.stringify(group.nodeGraph)).not.toMatch(/faces|vertices|warps/);
    graph.links.splice(graph.links.indexOf(link), 1);
    wire(ref, 'image', cloth, 'image');
    clearNodeCache();
    expect(mesh(at(10), cloth)).toEqual(m);
    wire(node('rectangle', { width: 336, height: 246 }), 'geometry', cloth, 'geometry');
    clearNodeCache();
    const mapped = asPicture(signal(at(10), cloth).image)!.parts[0].warps![0];
    if (!('cloth' in mapped)) throw Error();
    expect(mapped.cloth.box).toEqual([-168, -123, 336, 246]);
    expect(mapped.uv[0][0]).toBeCloseTo(25);
    expect(mapped.uv[0][1]).toBeCloseTo(-110);
    expect(mapped.uv).not.toEqual(mapped.cloth.vertices);
  });
  it('bakes deformed probes through live outputs and restores animation without touching the rest mesh', () => {
    const { sc, group, l, at, node, wire } = fixture('shape');
    const cloth = node('cloth', { pin: 'Custom', layer: l.id });
    cloth.pins = [
      [0.21, 0.09],
      [0.79, 0.1],
    ];
    wire(cloth, 'y', node('set', { layer: l.id, key: 'y', mode: 'Add' }), 'value');
    const before = copy(l.props.y),
      surf = mesh(at(12), cloth),
      values = [9, 10, 11, 12].map((i) => at(i).drivers[0].value);
    expect(bakeRange(sc, bakeTargets(sc, group, 12), 9, 12)).toBe(4);
    expect(l.props.y.keys.map((k) => k.v)).toEqual(values);
    expect(mesh(at(12), cloth)).toEqual(surf);
    restoreChannel(l, 'y');
    expect(l.props.y).toEqual(before);
  });
});

describe('geometry and members as collision fields and emitters', () => {
  it('samples seeded particle origins inside a triangle or along an open path instead of its bounding box', () => {
    const { node, l, wire, at } = fixture('shape');
    l.shape = 'Triangle';
    prop(l, 'x').v = 520;
    prop(l, 'width').v = 100;
    prop(l, 'height').v = 180;
    const src = node('ref', { layer: l.id }),
      emitter = node('particles', { count: 80, mode: 'Burst' });
    wire(src, 'layer', emitter, 'layer');
    const collider = node('collider', { layer: l.id });
    const line = node('line', { x: -105, y: 52, endX: 87, endY: 52 }),
      other = node('particles', { mode: 'Burst', count: 20 });
    wire(line, 'geometry', other, 'geometry');
    const r = at(1),
      shape = paths(r, collider),
      trail = paths(r, emitter, 'trails');
    expect(trail.paths).toHaveLength(80);
    for (const path of trail.paths) expect(inside(shape, ...path.points[0])).toBe(true);
    expect(new Set(trail.paths.map((p) => p.points[0][0])).size).toBe(80);
    for (const path of paths(r, other, 'trails').paths) expect(path.points[0][1]).toBe(52);
    clearNodeCache();
    expect(paths(at(1), emitter, 'trails')).toEqual(trail);
  });
  it('sweeps bodies through thin obstacles, resolves member boundaries, and samples collider contacts', () => {
    const { l, node, wire, at } = fixture('shape');
    prop(l, 'width').v = 140;
    prop(l, 'height').v = 140;
    const line = node('line', { x: -150, y: 0, endX: 150, endY: 0 });
    const fast = node('rigid', { x: 10, y: -15, vx: 0, vy: 4700, radius: 1, gravity: 0 });
    wire(line, 'geometry', fast, 'collider');
    const body = node('rigid', { x: 0, y: 0, vx: 300, vy: 0, radius: 8, gravity: 0, collision: 'Boundary' });
    const ref = node('ref', { layer: l.id });
    wire(ref, 'layer', body, 'collider');
    const field = node('collider', { shape: 'Bounds', layer: l.id });
    const outside = node('sampleForce', { x: 74 }),
      center = node('sampleForce', { x: 20 });
    wire(field, 'force', outside, 'force');
    wire(field, 'force', center, 'force');
    expect(signal(at(1), fast).vy).toBeLessThan(0);
    expect(signal(at(1), fast).y).toBeLessThan(0);
    expect(signal(at(7), body).vx).toBeLessThan(0);
    expect(signal(at(7), body).x).toBeLessThan(63);
    expect(signal(at(7), outside).hit).toBe(1);
    expect(signal(at(7), center).hit).toBe(0);
    expect(at(7).issues.size).toBe(0);
  });
  it('runs a separate collider alongside wind and stops free cloth vertices at a geometry floor', () => {
    const { node, wire, at } = fixture();
    const cloth = node('cloth', { pin: 'Free', columns: 8, rows: 5 }),
      wind = node('wind', { strength: 12, gust: 0 });
    const floor = node('line', { x: -800, y: 140, endX: 800, endY: 140 });
    wire(floor, 'geometry', cloth, 'collider');
    wire(wind, 'force', cloth, 'force');
    const m = mesh(at(32), cloth);
    expect(Math.max(...m.vertices.map((p) => p[1]))).toBeLessThanOrEqual(139.01);
    expect(m.vertices[0][0]).not.toBe(m.rest[0][0]);
    expect(m.vertices.some(([, y]) => y >= 130)).toBe(true);
    wire(wind, 'force', cloth, 'collider');
    clearNodeCache();
    expect(at(0).issues.get(cloth.id)).toMatch(/Collider force/);
  });
  it('accepts rest paths on rope, rigid and soft bodies and preserves closed shapes in rigid motion', () => {
    const { node, wire, at } = fixture();
    const shape = node('polygon', { sides: 4, inner: 100, radius: 90 }),
      offset = node('transform', { x: 60, y: -50 });
    wire(shape, 'geometry', offset, 'geometry');
    const rigid = node('rigid', { vx: 24, vy: 0, gravity: 0 }),
      soft = node('softBody'),
      rope = node('rope', { count: 6 });
    wire(offset, 'geometry', rigid, 'geometry');
    wire(offset, 'geometry', soft, 'geometry');
    wire(node('line', { x: 27, y: -160, endX: 54, endY: 82 }), 'geometry', rope, 'geometry');
    expect(contourBounds(paths(at(24), rigid))).toEqual([-6, -140, 180, 180]);
    expect(paths(at(0), soft).paths[0].points[0]).toEqual([60, -140]);
    expect(paths(at(9), rope).paths[0].points[0]).toEqual([27, -160]);
    expect(paths(at(0), rope).paths[0].points.at(-1)).toEqual([54, 82]);
  });
  it('emits at member XY, drains on a path and changes the flow around independent geometry or layer walls', () => {
    const { node, l, wire, at } = fixture('shape');
    prop(l, 'width').v = 95;
    prop(l, 'height').v = 60;
    prop(l, 'x').v = 301;
    const ref = node('ref', { layer: l.id }),
      jet = node('inflow', { vx: 170, vy: 0, rate: 12 }),
      wall = node('rectangle', { width: 35, height: 185 }),
      obstacle = node('fluidObstacle');
    wire(ref, 'layer', jet, 'layer');
    wire(wall, 'geometry', obstacle, 'geometry');
    wire(jet, 'fluid', obstacle, 'fluid');
    const solve = node('fluidSolver');
    wire(jet, 'fluid', solve, 'fluid');
    wire(ref, 'layer', solve, 'collider');
    const drain = node('inflow', { layer: l.id, mode: 'Drain', rate: 80 });
    wire(jet, 'fluid', drain, 'fluid');
    const r = at(0);
    expect(flowAt(flow(r, jet), -99, 0).density).toBeGreaterThan(0.1);
    expect(flowAt(flow(r, jet), 0, 0).density).toBe(0);
    expect(flowAt(flow(r, solve), -99, 0).density).toBe(0);
    expect(flowAt(flow(r, drain), -99, 0).density).toBe(0);
    const later = at(21);
    expect(flowAt(flow(later, jet), 0, 0).density).toBeGreaterThan(0);
    expect(flowAt(flow(later, obstacle), 0, 0).density).toBe(0);
    expect(paths(later, obstacle)).toEqual(paths(later, wall));
    expect(flow(r, jet).recipe.fields).toHaveLength(0);
  });
  it('confines a fluid grid to a closed domain and distinguishes shaped outline and filled inlets', () => {
    const { node, wire, at } = fixture();
    const bowl = node('ellipse', { rx: 101, ry: 90 }),
      domain = node('fluidDomain', { resolution: 64 }),
      shape = node('rectangle', { width: 550, height: 280 });
    const spray = node('inflow', { vx: 0, vy: 0 }),
      outline = node('inflow', { emitFrom: 'Outline' });
    wire(bowl, 'geometry', domain, 'geometry');
    wire(domain, 'fluid', spray, 'fluid');
    wire(shape, 'geometry', spray, 'geometry');
    wire(bowl, 'geometry', outline, 'geometry');
    const r = at(0);
    expect(flowAt(flow(r, spray), 0, 0).density).toBeGreaterThan(0);
    expect(flowAt(flow(r, spray), 104, 84).density).toBe(0);
    expect(flowAt(flow(r, outline), 0, 0).density).toBe(0);
    expect(flowAt(flow(r, outline), 100, 0).density).toBeGreaterThan(0);
    expect(flowGrid(flow(at(14), spray)).dye.some((v) => v > 0)).toBe(true);
    wire(node('line'), 'geometry', domain, 'geometry');
    clearNodeCache();
    expect(at(0).issues.get(domain.id)).toMatch(/closed/);
  });
  it('uses a layer as smoke source and an independent obstacle in procedural and lifted volumes', () => {
    const { l, node, wire, at } = fixture('shape');
    prop(l, 'width').v = 194;
    prop(l, 'height').v = 132;
    const c = node('cloud', { mode: 'Smoke plume', detail: 29, layer: l.id }),
      cut = node('cloud', { mode: 'Smoke plume', detail: 29, layer: l.id });
    const obstacle = node('ellipse', { rx: 39, ry: 36 });
    wire(obstacle, 'geometry', cut, 'collider');
    const jet = node('inflow', { layer: l.id }),
      smoke = node('fluidVolume', { detail: 27 });
    wire(jet, 'fluid', smoke, 'fluid');
    wire(obstacle, 'geometry', smoke, 'collider');
    const r = at(0);
    expect(densityAt(volume(r, c), 0, 0, 0)).toBeGreaterThan(0);
    expect(densityAt(volume(r, cut), 0, 0, 0)).toBe(0);
    expect(densityAt(volume(r, smoke), 0, 0, 0)).toBe(0);
    expect(densityAt(volume(r, smoke), 65, 0, 0)).toBeGreaterThan(0);
    expect(volume(at(12), c).grid()).not.toEqual(volume(r, c).grid());
    expect(covers(paths(r, obstacle), 36, 0)).toBe(true);
  });
  it('does not require optional layer sockets, but rejects bogus references and empty sources', () => {
    const { at, node, l, wire } = fixture('audio');
    const good = node('particles'),
      bad = node('cloud', { layer: l.id }),
      bad2 = node('cloth', { layer: 'missing' });
    const invalid = node('fluidDomain');
    wire(node('join'), 'geometry', invalid, 'geometry');
    const r = at(1);
    expect(r.issues.has(good.id)).toBe(false);
    expect(r.issues.get(bad.id)).toMatch(/visual layer/);
    expect(r.issues.get(bad2.id)).toMatch(/group/);
    expect(r.issues.get(invalid.id)).toMatch(/geometry/);
  });
});

describe('deterministic spatial acceleration', () => {
  it('matches cold cloth evaluation after forward, fractional, reverse and out-of-order seeks', () => {
    const { at, node, wire } = fixture();
    const cloth = node('cloth', { columns: 10, rows: 7, gravity: 361, pin: 'Custom' });
    cloth.pins = [
      [0.225, 0.129],
      [0.685, 0.098],
    ];
    const cut = node('ellipse', { rx: 225, ry: 128 });
    const stop = node('transform', { y: 141 });
    wire(cut, 'geometry', cloth, 'geometry');
    wire(node('ellipse', { rx: 77, ry: 48 }), 'geometry', stop, 'geometry');
    wire(stop, 'geometry', cloth, 'collider');
    wire(node('wind'), 'force', cloth, 'force');
    const cold = mesh(at(63.81), cloth);
    const initial = copy(cold);
    // Five different parameter sets are enough to evict the first recipe.
    for (let i = 0; i < 5; i++) {
      cloth.values.gravity = 330 + i;
      clearNodeCache();
      expect(mesh(at(8), cloth).vertices).not.toEqual(cold.vertices);
    }
    cloth.values.gravity = 361;
    clearNodeCache();
    for (const f of [0, 2, 2.3, 45.77, 46, 47, 50, 50.88, 56, 63.4, 84, 60, 54.2]) at(f);
    expect(mesh(at(63.81), cloth)).toEqual(initial);
    expect(cold).toEqual(initial);
    stop.values.y = 37;
    clearNodeCache();
    expect(mesh(at(63.81), cloth).vertices).not.toEqual(initial.vertices);
  });
  it('keeps caches distinct for compound holes and filled rings with the same paints and coordinates', () => {
    const { at, node, wire } = fixture();
    const a = node('rectangle', { width: 220, height: 180 }),
      b = node('rectangle', { width: 95, height: 81 });
    const joined = node('join'),
      painted = node('paint', { rule: 'Even-odd' });
    wire(a, 'geometry', joined, 'a');
    wire(b, 'geometry', joined, 'b');
    wire(joined, 'geometry', painted, 'geometry');
    const separate = node('join');
    for (const [shape, socket] of [
      [a, 'a'],
      [b, 'b'],
    ] as const) {
      const part = node('paint', { rule: 'Even-odd' });
      wire(shape, 'geometry', part, 'geometry');
      wire(part, 'geometry', separate, socket);
    }
    const donut = node('inflow', { vx: 0, vy: 0 }),
      full = node('inflow', { vx: 0, vy: 0 });
    wire(separate, 'geometry', full, 'geometry');
    wire(painted, 'geometry', donut, 'geometry');
    const r = at(0);
    expect(JSON.stringify(paths(r, painted))).toEqual(JSON.stringify(paths(r, separate)));
    expect(flowAt(flow(r, donut), 0, 0).density).toBe(0);
    expect(flowAt(flow(r, full), 0, 0).density).toBeGreaterThan(0);
  });
  it('returns the same nearby edges as a full scan for thin open paths and dense curved masks', () => {
    const random = seedRand(22);
    for (const g of [
      radial('ellipse', 460, 168, 512),
      line(
        Array.from({ length: 257 }, (_, i): Point => [-450 + i * 3, 50 * Math.sin(i * 0.132)]),
        false
      ),
    ]) {
      const c = contourCollider(g, false);
      for (let j = 0; j < 110; j++) {
        const path = g.paths[0],
          points = path.points;
        const start = points[Math.floor(random() * points.length)];
        const x = start[0] + (random() - 0.5) * 63,
          y = start[1] + (random() - 0.5) * 63;
        let dist = Infinity;
        for (let i = 1; i <= points.length - Number(!path.closed); i++) {
          const [a, b] = points[i - 1],
            [u, v] = points[i % points.length];
          const dx = u - a,
            dy = v - b;
          const t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)));
          dist = Math.min(dist, Math.hypot(x - a - t * dx, y - b - t * dy));
        }
        expect(covers(g, x, y, 4, true)).toBe(dist <= 4);
        const hit = contact(c, x, y, 3, x, y, () => true);
        expect(hit).toBe(inside(g, x, y) || dist <= (path.closed ? 3 : 4));
      }
    }
  });
});
