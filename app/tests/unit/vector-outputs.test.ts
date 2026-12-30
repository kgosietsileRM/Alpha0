import { describe, expect, it } from 'vitest';
import { insertKey } from '@/model/tracks';
import { catalog } from '@/nodes/catalog';
import { createNode } from '@/nodes/graph';
import { drawingNodes, drawKind, type DrawTool } from '@/nodes/draw/catalog';
import { geometry, rectangle } from '@/nodes/geometry';
import type { Geometry, Signals } from '@/nodes/types';
import { drawingNode } from '@/nodes/draw/evaluate';
import { fixture } from './nodeFixture';

type Vec2 = { type: 'vec2'; x: number; y: number };

describe('structured vector outputs on sim and sample readers', () => {
  it('specs carry vec outputs beside the legacy scalars', () => {
    const has = (kind: string, id: string, type: string) =>
      expect(
        (catalog as Record<string, { outputs: { id: string; type: string }[] }>)[kind].outputs.find(
          (p) => p.id === id
        )?.type,
        `${kind}.${id}`
      ).toBe(type);
    has('orbit', 'position', 'vec2');
    has('pendulum', 'position', 'vec2');
    has('rigid', 'position', 'vec2');
    has('rigid', 'velocity', 'vec2');
    has('rope', 'position', 'vec2');
    has('cloth', 'position', 'vec2');
    has('softBody', 'position', 'vec2');
    has('follow', 'position', 'vec2');
    has('follow', 'offset', 'vec2');
    has('velocity', 'velocity', 'vec2');
    has('velocity', 'acceleration', 'vec2');
    has('sampleForce', 'acceleration', 'vec2');
    has('flowSample', 'velocity', 'vec2');
    has('sampleVolume', 'gradient', 'vec3');
    has('measure3D', 'position', 'vec3');
    has('measure3D', 'rotation', 'vec3');
    has('measure3D', 'scale', 'vec3');
    has('meter3D', 'position', 'vec2');
    has('sampleField', 'position', 'vec2');
    has('rigRead2', 'position', 'vec2');
    has('rigRead2', 'anchor', 'vec2');
    has('drawHand', 'position', 'vec2');
    // Legacy scalar ports stay for saved graphs and per-axis wiring.
    has('rigid', 'x', 'value');
    has('velocity', 'vx', 'value');
    has('measure3D', 'sx', 'value');
    has('follow', 'dx', 'value');
  });

  it('orbit and pendulum positions mirror their X/Y outputs', () => {
    const { node, at } = fixture();
    const orbit = node('orbit', { radius: 100, frequency: 0, phase: 0, x: 10, y: 20 }),
      pendulum = node('pendulum');
    const r = at(0);
    expect(r.values.get(orbit.id)?.position).toEqual({ type: 'vec2', x: 110, y: 20 });
    const p = r.values.get(pendulum.id)!;
    expect(p.position).toEqual({ type: 'vec2', x: p.x, y: p.y });
    expect(Math.hypot(p.x as number, p.y as number)).toBeCloseTo(150, 6);
  });

  it('rigid body mirrors position and velocity as vec2', () => {
    const { node, at } = fixture();
    const body = node('rigid', { x: 10, y: 20, vx: 30, vy: -5, gravity: 0, time: 0 });
    const out = at(0).values.get(body.id)!;
    expect(out.position).toEqual({ type: 'vec2', x: 10, y: 20 });
    expect(out.velocity).toEqual({ type: 'vec2', x: 30, y: -5 });
  });

  it('meshes report their tracked point as a vec2 position', () => {
    const { node, at } = fixture();
    const rope = node('rope'),
      cloth = node('cloth'),
      ring = node('softBody');
    const r = at(0);
    for (const n of [rope, cloth, ring]) {
      const out = r.values.get(n.id)!;
      expect(out.position, n.kind).toEqual({ type: 'vec2', x: out.x, y: out.y });
    }
  });

  it('sampleForce acceleration mirrors Force X/Y', () => {
    const { node, wire, at } = fixture();
    const wind = node('wind', { strength: 100, gust: 0, angle: 0 }),
      sample = node('sampleForce');
    wire(wind, 'force', sample, 'force');
    const out = at(0).values.get(sample.id)!;
    expect(out.acceleration).toEqual({ type: 'vec2', x: out.ax, y: out.ay });
    expect((out.acceleration as Vec2).x).toBeGreaterThan(0);
  });

  it('velocity and follow mirror vectors beside scalars', () => {
    const { node, wire, at, l } = fixture();
    insertKey(l, 'x', 0, 5, 'Linear');
    insertKey(l, 'x', 90, 185, 'Linear');
    const ref = node('ref', { layer: l.id }),
      velocity = node('velocity'),
      follow = node('follow', { layer: l.id, delay: 5 });
    wire(ref, 'layer', velocity, 'layer');
    const r = at(41);
    const v = r.values.get(velocity.id)!;
    expect(v.velocity).toEqual({ type: 'vec2', x: 48, y: 0 });
    expect(v.acceleration).toEqual({ type: 'vec2', x: 0, y: 0 });
    const f = r.values.get(follow.id)!;
    expect(f.position).toEqual({ type: 'vec2', x: f.x, y: f.y });
    expect(f.offset).toEqual({ type: 'vec2', x: f.dx, y: f.dy });
  });

  it('fluid sample velocity mirrors VX/VY', () => {
    const { node, wire, at } = fixture();
    const box = node('fluidDomain', { resolution: 50, width: 500, height: 300 }),
      jet = node('inflow', { x: -130, y: 0, vx: 98, vy: 0, radius: 45 }),
      solve = node('fluidSolver'),
      sample = node('flowSample', { x: -130 });
    wire(box, 'fluid', jet, 'fluid');
    wire(jet, 'fluid', solve, 'fluid');
    wire(solve, 'fluid', sample, 'fluid');
    const out = at(32).values.get(sample.id)!;
    expect(out.velocity).toEqual({ type: 'vec2', x: out.vx, y: out.vy });
  });

  it('volume gradient is a vec3 beside dx/dy/dz', () => {
    const { node, wire, at } = fixture();
    const ball = node('volumeSphere', { detail: 25, radius: 70 }),
      probe = node('sampleVolume', { x: 30, y: 25, z: 10 });
    wire(ball, 'volume', probe, 'volume');
    const out = at(11).values.get(probe.id)!;
    expect(out.gradient).toEqual({ type: 'vec3', x: out.dx, y: out.dy, z: out.dz });
  });

  it('3D readers report position, rotation and scale', () => {
    const { node, wire, at } = fixture();
    const obj = node('object3D'),
      ring = node('radial3D', { count: 4, radius: 100, plane: 'XZ' }),
      measure = node('measure3D', { index: 1 });
    wire(obj, 'space', ring, 'space');
    wire(ring, 'space', measure, 'space');
    const out = at(6).values.get(measure.id)!;
    expect(out.position).toMatchObject({ type: 'vec3', z: 100 });
    expect((out.position as { z: number }).z).toBe(out.z);
    expect(out.rotation).toEqual({ type: 'vec3', x: out.rx, y: out.ry, z: out.rot });
    expect(out.scale).toEqual({ type: 'vec3', x: out.sx, y: out.sy, z: out.sz });
  });

  it('lens meter screen position is a vec2', () => {
    const { node, wire, at } = fixture();
    const cam = node('camera3D', { z: -800, lens: 36 }),
      target = node('object3D', { x: 40, y: -80, z: 0 }),
      meter = node('meter3D');
    wire(cam, 'space', meter, 'space');
    wire(target, 'space', meter, 'target');
    const out = at(0).values.get(meter.id)!;
    expect((out.position as Vec2).x).toBeCloseTo(440);
    expect((out.position as Vec2).y).toBeCloseTo(220);
    expect(out.position).toEqual({ type: 'vec2', x: out.x, y: out.y });
  });

  it('sampled field point is a vec2 position', () => {
    const { node, wire, at } = fixture();
    const rect = node('rectangle'),
      field = node('numberField', { number: 7 }),
      sample = node('sampleField', { index: 0 });
    wire(rect, 'geometry', sample, 'geometry');
    wire(field, 'field', sample, 'field');
    const out = at(0).values.get(sample.id)!;
    expect(out.value).toBe(7);
    expect(out.position).toEqual({ type: 'vec2', x: out.x, y: out.y });
  });

  it('hand pan is a vec2 beside Pan X/Y', () => {
    const kind = drawKind('hand');
    const n = createNode(kind);
    Object.assign(n.values, { dx: 12, dy: -5 });
    const out = drawingNode(drawingNodes[kind], n, { ...n.values }, 800, 600);
    expect(out.position).toEqual({ type: 'vec2', x: 12, y: -5 });
    expect(out.x).toBe(12);
    expect(out.y).toBe(-5);
  });
});

const runTool = (tool: DrawTool, inputs: Signals = {}, values: Record<string, string | number> = {}) => {
  const kind = drawKind(tool),
    node = createNode(kind);
  Object.assign(node.values, values);
  return drawingNode(drawingNodes[kind], node, { ...node.values, ...inputs }, 800, 600);
};

const pathBounds = (g: Geometry) => {
  const pts = g.paths.flatMap((p) => p.points);
  return {
    minX: Math.min(...pts.map((p) => p[0])),
    minY: Math.min(...pts.map((p) => p[1])),
    maxX: Math.max(...pts.map((p) => p[0])),
    maxY: Math.max(...pts.map((p) => p[1])),
  };
};

describe('vec2 position inputs override X/Y pairs', () => {
  it('specs carry position/step vector inputs', () => {
    const inputType = (kind: string, id: string) =>
      (catalog as Record<string, { inputs: { id: string; type: string }[] }>)[kind].inputs.find(
        (p) => p.id === id
      )?.type;
    expect(inputType('transform', 'position')).toBe('vec2');
    expect(inputType('array', 'step')).toBe('vec2');
    expect(inputType('orbit', 'position')).toBe('vec2');
    expect(inputType('rigid', 'position')).toBe('vec2');
    expect(inputType('sampleForce', 'position')).toBe('vec2');
    expect(inputType('flowSample', 'position')).toBe('vec2');
    expect(inputType('sampleVolume', 'position')).toBe('vec3');
    expect(inputType('drawSample', 'position')).toBe('vec2');
    expect(inputType('drawMeasure', 'position')).toBe('vec2');
    expect(inputType('drawMeasure', 'end')).toBe('vec2');
    expect(inputType('drawDimension', 'position')).toBe('vec2');
    expect(inputType('drawHand', 'position')).toBe('vec2');
  });

  it('transform moves geometry by a wired Position vector, X/Y as fallback', () => {
    const { node, wire, at } = fixture();
    const rect = node('rectangle'),
      vec = node('constVector', { x: 50, y: 30 }),
      moved = node('transform'),
      fallen = node('transform', { x: 5, y: 7 });
    wire(rect, 'geometry', moved, 'geometry');
    wire(rect, 'geometry', fallen, 'geometry');
    wire(vec, 'xy', moved, 'position');
    const r = at(0);
    expect(pathBounds(r.values.get(moved.id)!.geometry as Geometry)).toEqual({
      minX: -70,
      minY: -30,
      maxX: 170,
      maxY: 90,
    });
    expect(pathBounds(r.values.get(fallen.id)!.geometry as Geometry).minX).toBe(-115);
  });

  it('array steps by a wired Step vector', () => {
    const { node, wire, at } = fixture();
    const rect = node('rectangle'),
      vec = node('constVector', { x: 10, y: 0 }),
      array = node('array', { count: 3 });
    wire(rect, 'geometry', array, 'geometry');
    wire(vec, 'xy', array, 'step');
    const g = at(0).values.get(array.id)!.geometry as Geometry;
    expect(g.paths).toHaveLength(3);
    expect(Math.min(...g.paths[2]!.points.map((p) => p[0]))).toBe(-100);
  });

  it('orbit pivots and rigid starts accept a Position vector', () => {
    const { node, wire, at } = fixture();
    const vec = node('constVector', { x: 10, y: 20 }),
      orbit = node('orbit', { radius: 100, frequency: 0, phase: 0 }),
      body = node('rigid', { vx: 0, vy: 0, gravity: 0, time: 0 });
    wire(vec, 'xy', orbit, 'position');
    wire(vec, 'xy', body, 'position');
    const r = at(0);
    expect(r.values.get(orbit.id)?.position).toEqual({ type: 'vec2', x: 110, y: 20 });
    expect(r.values.get(body.id)?.position).toEqual({ type: 'vec2', x: 10, y: 20 });
  });

  it('sampleVolume reads a wired Vector XYZ position', () => {
    const { node, wire, at } = fixture();
    const ball = node('volumeSphere', { detail: 25, radius: 70 }),
      vec = node('constVector', { x: 30, y: 25, z: 10 }),
      probe = node('sampleVolume', { x: 9999, y: 9999, z: 9999 });
    wire(ball, 'volume', probe, 'volume');
    wire(vec, 'xyz', probe, 'position');
    const out = at(11).values.get(probe.id)!;
    expect(out.density as number).toBeGreaterThan(0);
    expect(out.gradient).toEqual({ type: 'vec3', x: out.dx, y: out.dy, z: out.dz });
  });

  it('draw sample, measure and dimension accept endpoint vectors', () => {
    const painted = geometry([
      { points: rectangle(172, 146).paths[0]!.points, closed: true, paint: { fill: '#ff0000' } },
    ]);
    const inside = runTool('sample', {
      geometry: painted,
      position: { type: 'vec2', x: 0, y: 0 },
    });
    expect(inside.color).toBe('#ff0000');
    const outside = runTool('sample', {
      geometry: painted,
      position: { type: 'vec2', x: 5000, y: 5000 },
    });
    expect(outside.alpha).toBe(0);

    const measured = runTool('measure', {
      position: { type: 'vec2', x: 0, y: 0 },
      end: { type: 'vec2', x: 30, y: 40 },
    });
    expect(measured.length).toBe(50);
    expect(measured.position).toEqual({ type: 'vec2', x: 0, y: 0 });
    expect(measured.end).toEqual({ type: 'vec2', x: 30, y: 40 });

    const dimension = runTool('dimension', {
      position: { type: 'vec2', x: 0, y: 0 },
      end: { type: 'vec2', x: 30, y: 40 },
    });
    expect(dimension.value).toBe(50);
  });

  it('hand pan vector replaces Move X/Y in signals and geometry', () => {
    const out = runTool('hand', { position: { type: 'vec2', x: 12, y: -5 } });
    expect(out.position).toEqual({ type: 'vec2', x: 12, y: -5 });
    expect(out.x).toBe(12);
    expect(out.y).toBe(-5);
  });
});
