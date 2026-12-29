/**
 * Smallest-unit geometry evidence: single-point paths survive the geometry
 * constructor (with attributes sliced alongside points), Shred breaks
 * geometry into Points/Edges/Shapes with a unit stamp, Point/Edge/Shape At
 * reference one unit, To Particles turns points into discs, and node-level
 * point-field operations (direct/indirect/delete) write attributes onto any
 * geometry-carrying node's output.
 */
import { describe, expect, it } from 'vitest';
import { applyFieldOps } from '@/nodes/element';
import type { Volume } from '@/nodes/fields';
import { geometry } from '@/nodes/geometry';
import { fixture } from './nodeFixture';
import type { Geometry, GraphNode } from '@/nodes/types';

const geoOf = (v: unknown) => v as Geometry;

describe('geometry constructor', () => {
  it('keeps single-point paths and drops only empty ones', () => {
    const g = geometry([
      { points: [[3, 4]], closed: false },
      { points: [], closed: false },
      { points: [[0, 0], [1, 1]], closed: false },
    ]);
    expect(g.paths).toHaveLength(2);
    expect(g.paths[0]!.points).toEqual([[3, 4]]);
  });

  it('slices attributes alongside points over the point budget', () => {
    const points = Array.from({ length: 9000 }, (_, i) => [i, 0] as [number, number]);
    const attributes = points.map((_, i) => new Map([['w', i]]));
    const g = geometry([{ points, closed: false, attributes }]);
    expect(g.paths[0]!.points).toHaveLength(8192);
    expect(g.paths[0]!.attributes).toHaveLength(8192);
    expect(g.paths[0]!.attributes![8191]!.get('w')).toBe(8191);
  });
});

describe('smallest-unit nodes', () => {
  const lineFx = () => {
    const fx = fixture();
    const line = fx.node('line', { x: 0, y: 0, endX: 200, endY: 0 });
    line.x = -400;
    return { fx, line };
  };

  it('Shred Points makes one path per point with unit stamps', () => {
    const { fx, line } = lineFx();
    const shred = fx.node('shredGeometry', { domain: 'Points' });
    fx.wire(line, 'geometry', shred, 'geometry');
    const values = fx.at(0).values.get(shred.id);
    const g = geoOf(values?.geometry);
    expect(values?.count).toBe(2);
    expect(g.paths).toHaveLength(2);
    expect(g.paths.map((p) => p.points)).toEqual([[[0, 0]], [[200, 0]]]);
    expect(g.paths.map((p) => p.attributes?.[0].get('unit'))).toEqual([0, 1]);
  });

  it('Shred Edges makes one two-point path per edge', () => {
    const { fx, line } = lineFx();
    const shred = fx.node('shredGeometry', { domain: 'Edges' });
    fx.wire(line, 'geometry', shred, 'geometry');
    const values = fx.at(0).values.get(shred.id);
    const g = geoOf(values?.geometry);
    expect(values?.count).toBe(1);
    expect(g.paths[0]!.points).toEqual([
      [0, 0],
      [200, 0],
    ]);
  });

  it('Shred Shapes stamps each path with its shape index', () => {
    const fx = fixture();
    const a = fx.node('line', { x: 0, y: 0, endX: 10, endY: 0 });
    a.x = -600;
    const b = fx.node('line', { x: 20, y: 0, endX: 30, endY: 0 });
    b.x = -600;
    b.y = 200;
    const join = fx.node('join');
    join.x = -400;
    fx.wire(a, 'geometry', join, 'a');
    fx.wire(b, 'geometry', join, 'b');
    const shred = fx.node('shredGeometry', { domain: 'Shapes' });
    fx.wire(join, 'geometry', shred, 'geometry');
    const values = fx.at(0).values.get(shred.id);
    const g = geoOf(values?.geometry);
    expect(values?.count).toBe(2);
    expect(g.paths.map((p) => p.attributes?.[0].get('unit'))).toEqual([0, 1]);
  });

  it('Point At references one point by index (clamped or looped)', () => {
    const { fx, line } = lineFx();
    const at = fx.node('pointAt', { index: 1 });
    fx.wire(line, 'geometry', at, 'geometry');
    const values = fx.at(0).values.get(at.id);
    expect(values?.x).toBe(200);
    expect(values?.count).toBe(2);
    expect(values?.position).toMatchObject({ type: 'vec3', x: 200, y: 0 });
    expect(geoOf(values?.geometry).paths[0]!.points).toEqual([[200, 0]]);
    at.values.index = 5;
    at.values.mode = 'Loop';
    // Loop: 5 mod 2 = 1 (same point again, via the Loop option).
    expect(fx.at(0).values.get(at.id)?.index).toBe(1);
  });

  it('Edge At exposes length and midpoint of one edge', () => {
    const { fx, line } = lineFx();
    const at = fx.node('edgeAt', { index: 0 });
    fx.wire(line, 'geometry', at, 'geometry');
    const values = fx.at(0).values.get(at.id);
    expect(values?.length).toBe(200);
    expect(values?.x).toBe(100);
    expect(values?.count).toBe(1);
  });

  it('Shape At isolates one path', () => {
    const { fx, line } = lineFx();
    const at = fx.node('shapeAt', { index: 0 });
    fx.wire(line, 'geometry', at, 'geometry');
    const values = fx.at(0).values.get(at.id);
    expect(values?.points).toBe(2);
    expect(values?.count).toBe(1);
    expect(geoOf(values?.geometry).paths).toHaveLength(1);
  });

  it('To Particles turns points into discs carrying their fields', () => {
    const { fx, line } = lineFx();
    const emit = fx.node('toParticles', { radius: 5 });
    fx.wire(line, 'geometry', emit, 'geometry');
    const values = fx.at(0).values.get(emit.id);
    const g = geoOf(values?.geometry);
    expect(values?.count).toBe(2);
    expect(g.paths).toHaveLength(2);
    expect(g.paths[0]!.closed).toBe(true);
    expect(g.paths[0]!.points[0]).toEqual([5, 0]);
    expect(g.paths[1]!.points[0]).toEqual([205, 0]);
  });
});

describe('node point-field operations', () => {
  it('direct ops write computed fields, indirect copies, delete removes', () => {
    const fx = fixture();
    const line = fx.node('line', { x: 10, y: 0, endX: 30, endY: 0 });
    line.fieldOps = [
      { name: 'weight', mode: 'direct', expr: 'index' },
      { name: 'double', mode: 'indirect', source: 'weight' },
      { name: 'cx', mode: 'direct', expr: 'constant', value: 7 },
      { name: 'px', mode: 'direct', expr: 'x' },
      { name: 'gone', mode: 'direct', expr: 'constant', value: 1 },
      { name: 'gone', mode: 'delete' },
    ];
    const g = geoOf(fx.at(0).values.get(line.id)?.geometry);
    const attrs = g.paths[0]!.attributes!;
    expect(attrs[0]!.get('weight')).toBe(0);
    expect(attrs[1]!.get('weight')).toBe(1);
    expect(attrs[1]!.get('double')).toBe(1);
    expect(attrs[0]!.get('cx')).toBe(7);
    expect(attrs[0]!.get('px')).toBe(10);
    expect(attrs[1]!.get('px')).toBe(30);
    expect(attrs[0]!.has('gone')).toBe(false);
  });

  it('indirect ops rename fields captured upstream', () => {
    const fx = fixture();
    const line = fx.node('line', { x: 0, y: 0, endX: 200, endY: 0 });
    line.x = -600;
    const three = fx.node('numberField', { number: 3 });
    three.x = -600;
    three.y = 200;
    const capture = fx.node('captureField', { name: 'orig' });
    capture.x = -400;
    fx.wire(line, 'geometry', capture, 'geometry');
    fx.wire(three, 'field', capture, 'field');
    const move = fx.node('transform');
    move.x = -200;
    move.fieldOps = [{ name: 'copy', mode: 'indirect', source: 'orig' }];
    fx.wire(capture, 'geometry', move, 'geometry');
    const g = geoOf(fx.at(0).values.get(move.id)?.geometry);
    const attrs = g.paths[0]!.attributes!;
    expect(attrs[0]!.get('copy')).toBe(3);
    expect(attrs[1]!.get('copy')).toBe(3);
    // The captured field itself survives the transform.
    expect(attrs[0]!.get('orig')).toBe(3);
  });
});

describe('domain fields (edges and shapes)', () => {
  it('direct edge ops write per-edge fields (length)', () => {
    const fx = fixture();
    const line = fx.node('line', { x: 0, y: 0, endX: 200, endY: 0 });
    line.fieldOps = [
      { name: 'len', domain: 'edges', mode: 'direct', expr: 'length' },
      { name: 'len2', domain: 'edges', mode: 'indirect', source: 'len' },
      { name: 'len', domain: 'edges', mode: 'delete' },
    ];
    const g = geoOf(fx.at(0).values.get(line.id)?.geometry);
    const edges = g.paths[0]!.edgeAttributes!;
    expect(edges).toHaveLength(1);
    expect(edges[0]!.get('len2')).toBe(200);
    expect(edges[0]!.has('len')).toBe(false);
  });

  it('direct shape ops write per-shape fields (centroid)', () => {
    const fx = fixture();
    const line = fx.node('line', { x: 10, y: 0, endX: 30, endY: 0 });
    line.fieldOps = [{ name: 'cx', domain: 'shapes', mode: 'direct', expr: 'x' }];
    const g = geoOf(fx.at(0).values.get(line.id)?.geometry);
    expect(g.paths[0]!.shapeAttributes?.get('cx')).toBe(20);
  });

  it('Shred Edges materializes edge fields onto endpoint points', () => {
    const fx = fixture();
    const line = fx.node('line', { x: 0, y: 0, endX: 200, endY: 0 });
    line.x = -400;
    line.fieldOps = [{ name: 'len', domain: 'edges', mode: 'direct', expr: 'length' }];
    const shred = fx.node('shredGeometry', { domain: 'Edges' });
    fx.wire(line, 'geometry', shred, 'geometry');
    const g = geoOf(fx.at(0).values.get(shred.id)?.geometry);
    const attrs = g.paths[0]!.attributes!;
    expect(attrs[0]!.get('len')).toBe(200);
    expect(attrs[1]!.get('len')).toBe(200);
  });

  it('Shred Shapes materializes shape fields onto points', () => {
    const fx = fixture();
    const line = fx.node('line', { x: 10, y: 0, endX: 30, endY: 0 });
    line.x = -400;
    line.fieldOps = [{ name: 'cx', domain: 'shapes', mode: 'direct', expr: 'x' }];
    const shred = fx.node('shredGeometry', { domain: 'Shapes' });
    fx.wire(line, 'geometry', shred, 'geometry');
    const g = geoOf(fx.at(0).values.get(shred.id)?.geometry);
    expect(g.paths[0]!.attributes?.[0].get('cx')).toBe(20);
    expect(g.paths[0]!.attributes?.[1].get('cx')).toBe(20);
  });

  it('Capture Shapes + Named Attribute (Shapes) round-trips a shape field', () => {
    const fx = fixture();
    const line = fx.node('line', { x: 0, y: 0, endX: 200, endY: 0 });
    line.x = -600;
    const four = fx.node('numberField', { number: 4 });
    four.x = -600;
    four.y = 200;
    const capture = fx.node('captureField', { name: 'w', domain: 'Shapes' });
    capture.x = -400;
    fx.wire(line, 'geometry', capture, 'geometry');
    fx.wire(four, 'field', capture, 'field');
    const read = fx.node('attributeField', { name: 'w', domain: 'Shapes', fallback: 0 });
    read.x = -400;
    read.y = 200;
    fx.wire(capture, 'geometry', read, 'geometry');
    const stats = fx.node('statsField');
    stats.x = -200;
    fx.wire(capture, 'geometry', stats, 'geometry');
    fx.wire(read, 'field', stats, 'field');
    expect(fx.at(0).values.get(stats.id)?.mean).toBe(4);
    const g = geoOf(fx.at(0).values.get(capture.id)?.geometry);
    expect(g.paths[0]!.shapeAttributes?.get('w')).toBe(4);
  });

  it('geometry() slices edge attributes with points', () => {
    const points = Array.from({ length: 9000 }, (_, i) => [i, 0] as [number, number]);
    const edgeAttributes = points.slice(0, -1).map((_, i) => new Map([['e', i]]));
    const g = geometry([{ points, closed: false, edgeAttributes }]);
    expect(g.paths[0]!.points).toHaveLength(8192);
    expect(g.paths[0]!.edgeAttributes).toHaveLength(8191);
    expect(g.paths[0]!.edgeAttributes![8190]!.get('e')).toBe(8190);
  });
});

describe('volume field operations', () => {
  it('direct ops set voxel values from the voxel sample', () => {
    const side = 4;
    const vol = {
      type: 'volume',
      x: 0,
      y: 0,
      z: 0,
      width: 3,
      height: 3,
      depth: 3,
      size: side,
      material: {},
      grid: () => new Float32Array(side ** 3).fill(0.5),
    } as unknown as Volume;
    const n = {
      fieldOps: [{ name: 'd', mode: 'direct', expr: 'constant', value: 2 }],
    } as GraphNode;
    const out = applyFieldOps(n, { v: vol });
    const grid = (out.v as Volume).grid();
    expect(grid).toHaveLength(64);
    expect(grid[0]).toBe(2);
    expect(grid[63]).toBe(2);
  });

  it('direct x ops ramp density along the volume width', () => {
    const side = 4;
    const vol = {
      type: 'volume',
      x: 10,
      y: 0,
      z: 0,
      width: 30,
      height: 30,
      depth: 30,
      size: side,
      material: {},
      grid: () => new Float32Array(side ** 3),
    } as unknown as Volume;
    const n = { fieldOps: [{ name: 'd', mode: 'direct', expr: 'x' }] } as GraphNode;
    const out = applyFieldOps(n, { v: vol });
    const grid = (out.v as Volume).grid();
    // Voxel i=0 -> x=10, i=3 -> x=40 (index = i + j*side + k*side^2).
    expect(grid[0]).toBe(10);
    expect(grid[3]).toBe(40);
  });
});
