/**
 * Geometry texturing evidence: stored per-point UVs (generation modes,
 * stickiness under transforms, slicing at budgets, shred/separate carry),
 * Texture Coordinate reading stored UVs over the bounds fallback, the
 * Generate UVs and Texture Fill nodes, the renderer's pure UV affine fit,
 * and SVG gradient conversion to pigments.
 */
import { describe, expect, it } from 'vitest';
import { applyFieldOps, pointDomain } from '@/nodes/element';
import { geometry, transformGeometry } from '@/nodes/geometry';
import { applyUV, boundsAffine, generateUVs, mapUV, uvAffine, wrapUVValue } from '@/nodes/uv';
import {
  applyMat,
  gradientPigment,
  parseTransformList,
  svgGradientLength,
  svgUrlRef,
} from '@/ink/svgImport';
import { fixture } from './nodeFixture';
import type { Geometry, GraphNode } from '@/nodes/types';

const geoOf = (v: unknown) => v as Geometry;
const rect = (x = 0, y = 0, w = 200, h = 100) =>
  geometry([
    {
      points: [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
      closed: true,
    },
  ]);

describe('Generate UVs modes', () => {
  it('Per Shape normalizes each path into 0–1', () => {
    const g = rect();
    const out = generateUVs(g, 'Per Shape', 1, false);
    expect(out.paths[0]!.uv).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
  });

  it('Whole Geometry normalizes over the stream, not per path', () => {
    const g = geometry([
      { points: [[0, 0], [100, 0]], closed: false },
      { points: [[100, 100], [200, 100]], closed: false },
    ]);
    const out = generateUVs(g, 'Whole Geometry', 1, false);
    expect(out.paths[0]!.uv).toEqual([
      [0, 0],
      [0.5, 0],
    ]);
    expect(out.paths[1]!.uv).toEqual([
      [0.5, 1],
      [1, 1],
    ]);
  });

  it('World Planar uses 100 units per tile and Flip V negates V', () => {
    const g = rect(0, 0, 300, 200);
    const out = generateUVs(g, 'World Planar', 1, true);
    expect(out.paths[0]!.uv).toEqual([
      [0, 0],
      [3, 0],
      [3, -2],
      [0, -2],
    ]);
  });

  it('Flip V mirrors normalized V and Scale repeats', () => {
    const out = generateUVs(rect(), 'Per Shape', 2, true);
    expect(out.paths[0]!.uv).toEqual([
      [0, 2],
      [2, 2],
      [2, 0],
      [0, 0],
    ]);
  });

  it('degenerate bounds collapse to the centre instead of NaN', () => {
    const g = geometry([{ points: [[5, 5]], closed: false }]);
    const out = generateUVs(g, 'Per Shape', 1, false);
    expect(out.paths[0]!.uv).toEqual([[0.5, 0.5]]);
  });
});

describe('stored UV plumbing', () => {
  it('geometry() slices UVs with points over the budget', () => {
    const points = Array.from({ length: 9000 }, (_, i) => [i, 0] as [number, number]);
    const uv = points.map((_, i) => [i / 9000, 0] as [number, number]);
    const g = geometry([{ points, closed: false, uv }]);
    expect(g.paths[0]!.points).toHaveLength(8192);
    expect(g.paths[0]!.uv).toHaveLength(8192);
    expect(g.paths[0]!.uv![8191]).toEqual([8191 / 9000, 0]);
  });

  it('geometry() drops misaligned UVs instead of trusting them', () => {
    const g = geometry([{ points: [[0, 0], [1, 1]], closed: false, uv: [[0, 0]] }]);
    expect(g.paths[0]!.uv).toBeUndefined();
  });

  it('UVs stick to points under transforms while points move', () => {
    const withUv = generateUVs(rect(), 'Per Shape', 1, false);
    const moved = transformGeometry(withUv, 40, -10, 0, 1);
    expect(moved.paths[0]!.points[0]).toEqual([40, -10]);
    expect(moved.paths[0]!.uv).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
  });

  it('pointDomain reads stored UVs and falls back to global bounds without them', () => {
    const withUv = generateUVs(rect(100, 50), 'Per Shape', 3, false);
    const samples = pointDomain(withUv)[0]!;
    expect(samples.map((p) => [p.u, p.v])).toEqual([
      [0, 0],
      [3, 0],
      [3, 3],
      [0, 3],
    ]);
    const plain = pointDomain(rect(100, 50))[0]!;
    expect(plain.map((p) => [p.u, p.v])).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
  });

  it('direct field ops read stored UVs (u/v expressions)', () => {
    const withUv = generateUVs(rect(), 'Per Shape', 1, false);
    const node = { fieldOps: [{ name: 'uu', mode: 'direct', expr: 'u' }] } as unknown as GraphNode;
    const out = applyFieldOps(node, { geometry: withUv }) as { geometry: Geometry };
    expect(out.geometry.paths[0]!.attributes?.map((a) => a.get('uu'))).toEqual([0, 1, 1, 0]);
  });

  it('edge and shape samples derive UVs from stored endpoint UVs', () => {
    const withUv = generateUVs(rect(), 'Per Shape', 1, false);
    const node = {
      fieldOps: [
        { name: 'eu', domain: 'edges', mode: 'direct', expr: 'u' },
        { name: 'su', domain: 'shapes', mode: 'direct', expr: 'u' },
      ],
    } as unknown as GraphNode;
    const out = applyFieldOps(node, { geometry: withUv }) as { geometry: Geometry };
    expect(out.geometry.paths[0]!.edgeAttributes?.map((a) => a.get('eu'))).toEqual([0.5, 1, 0.5, 0]);
    expect(out.geometry.paths[0]!.shapeAttributes?.get('su')).toBe(0.5);
  });
});

describe('Generate UVs / Texture Fill / capture chain', () => {
  it('Texture Coordinate reads stored UVs after Generate UVs (capture round-trip)', () => {
    const fx = fixture();
    const rectNode = fx.node('rectangle', { width: 200, height: 100 });
    rectNode.x = -400;
    const uv = fx.node('generateUV', { projection: 'Per Shape', scale: 1 });
    uv.x = -200;
    const tex = fx.node('uvField');
    tex.x = -200;
    tex.y = 150;
    const capture = fx.node('captureField', { name: 'uu', domain: 'Points' });
    capture.x = 0;
    fx.wire(rectNode, 'geometry', uv, 'geometry');
    fx.wire(uv, 'geometry', capture, 'geometry');
    fx.wire(tex, 'u', capture, 'field');
    const g = geoOf(fx.at(0).values.get(capture.id)?.geometry);
    expect(g.paths[0]!.attributes?.map((a) => a.get('uu'))).toEqual([0, 1, 1, 0]);
  });

  it('Shred Points carries UVs; Separate Geometry filters them with kept points', () => {
    const fx = fixture();
    const rectNode = fx.node('rectangle', { width: 200, height: 100 });
    rectNode.x = -400;
    const uv = fx.node('generateUV', { projection: 'Per Shape' });
    uv.x = -200;
    fx.wire(rectNode, 'geometry', uv, 'geometry');

    const shred = fx.node('shredGeometry', { domain: 'Points' });
    shred.x = 0;
    shred.y = 200;
    fx.wire(uv, 'geometry', shred, 'geometry');

    const number = fx.node('numberField');
    number.x = -200;
    number.y = -200;
    const compare = fx.node('compareField', { op: 'Greater than' });
    compare.x = 0;
    compare.y = -200;
    const index = fx.node('indexField');
    index.x = -400;
    index.y = -200;
    fx.wire(index, 'index', compare, 'a');
    fx.wire(number, 'field', compare, 'b');
    const separate = fx.node('separateField', { domain: 'Points' });
    separate.x = 200;
    separate.y = 200;
    fx.wire(uv, 'geometry', separate, 'geometry');
    fx.wire(compare, 'selection', separate, 'selection');
    const values = fx.at(0).values;
    const shredded = geoOf(values.get(shred.id)?.geometry);
    expect(shredded.paths.map((p) => p.uv)).toEqual([[[0, 0]], [[1, 0]], [[1, 1]], [[0, 1]]]);
    const kept = geoOf(values.get(separate.id)?.geometry);
    // Index > 1 keeps points 2..3 of the rectangle, UVs filtered with them.
    expect(kept.paths[0]!.points).toEqual([
      [100, 50],
      [-100, 50],
    ]);
    expect(kept.paths[0]!.uv).toEqual([
      [1, 1],
      [0, 1],
    ]);
  });

  it('Texture Fill attaches a procedural UV texture descriptor to every path', () => {
    const fx = fixture();
    const rectNode = fx.node('rectangle', { width: 200, height: 100 });
    rectNode.x = -400;
    const fill = fx.node('textureFill', { pattern: 'Radial', on: 'Both', scale: 2, rotation: 45, wrap: 'Mirror' });
    fill.x = -200;
    fx.wire(rectNode, 'geometry', fill, 'geometry');
    const g = geoOf(fx.at(0).values.get(fill.id)?.geometry);
    const tex = g.paths[0]!.paint?.texture;
    expect(tex).toMatchObject({
      on: 'Both',
      projection: 'UV',
      scale: 2,
      rotation: 45,
      wrap: 'Mirror',
      flipV: false,
    });
    expect(tex?.source).toMatchObject({ type: 'Radial', first: '#1aaea7', last: '#ff8f56' });
    expect(g.paths[0]!.paint?.fill).toBeDefined();
    expect(g.paths[0]!.paint?.stroke).toBeDefined();
  });

  it('Texture Fill prefers a wired image picture over the procedural pattern', () => {
    const fx = fixture();
    const rectNode = fx.node('rectangle', { width: 200, height: 100 });
    rectNode.x = -600;
    const mono = fx.node('monoMap');
    mono.x = -400;
    mono.y = 200;
    const fill = fx.node('textureFill', { pattern: 'Checks', on: 'Fill' });
    fill.x = -200;
    fx.wire(rectNode, 'geometry', fill, 'geometry');
    fx.wire(mono, 'image', fill, 'image');
    const g = geoOf(fx.at(0).values.get(fill.id)?.geometry);
    const tex = g.paths[0]!.paint?.texture;
    expect(tex?.source).toMatchObject({ type: 'image' });
    expect(g.paths[0]!.paint?.fill).toBe('#ffffff');
  });
});

describe('UV affine fitting and mapping math', () => {
  it('uvAffine recovers an exact affine mapping from stored UVs', () => {
    const points: [number, number][] = [
      [0, 0],
      [200, 0],
      [200, 100],
      [0, 100],
    ];
    const uv: [number, number][] = points.map(([x, y]) => [0.25 + x / 200, 0.75 - y / 100]);
    const affine = uvAffine(points, uv)!;
    expect(affine).toBeDefined();
    for (const [x, y] of points) {
      const [u, v] = applyUV(affine, x, y);
      expect(u).toBeCloseTo(0.25 + x / 200, 9);
      expect(v).toBeCloseTo(0.75 - y / 100, 9);
    }
  });

  it('uvAffine is undefined for degenerate or misaligned input', () => {
    expect(uvAffine([[0, 0], [1, 1]], [[0, 0], [1, 1]])).toBeUndefined();
    expect(
      uvAffine(
        [
          [0, 0],
          [1, 0],
          [2, 0],
        ],
        [
          [0, 0],
          [0.5, 0],
          [1, 0],
        ]
      )
    ).toBeUndefined();
    expect(
      uvAffine(
        [
          [0, 0],
          [1, 0],
          [0, 1],
        ],
        [
          [0, 0],
          [1, 0],
        ]
      )
    ).toBeUndefined();
    expect(uvAffine([[0, 0], [1, 0], [0, 1]], undefined)).toBeUndefined();
  });

  it('boundsAffine maps degenerate points to the centre', () => {
    expect(applyUV(boundsAffine([[5, 5]]), 5, 5)).toEqual([0.5, 0.5]);
    expect(applyUV(boundsAffine([[0, 0], [10, 20]]), 10, 20)).toEqual([1, 1]);
  });

  it('wrapUVValue implements Repeat, Mirror and Clamp', () => {
    expect(wrapUVValue(1.25, 'Repeat')).toBeCloseTo(0.25);
    expect(wrapUVValue(-0.25, 'Repeat')).toBeCloseTo(0.75);
    expect(wrapUVValue(1.25, 'Mirror')).toBeCloseTo(0.75);
    expect(wrapUVValue(2.25, 'Mirror')).toBeCloseTo(0.25);
    expect(wrapUVValue(1.25, 'Clamp')).toBe(1);
    expect(wrapUVValue(-1, 'Clamp')).toBe(0);
  });

  it('mapUV flips, scales about the centre, rotates and offsets', () => {
    const base = { scale: 1, rotation: 0, offsetU: 0, offsetV: 0, flipV: false };
    expect(mapUV(0.2, 0.7, base)).toEqual([0.2, 0.7]);
    expect(mapUV(0.2, 0.7, { ...base, flipV: true })).toEqual([0.2, 0.30000000000000004]);
    expect(mapUV(1, 0.5, { ...base, scale: 2 })).toEqual([1.5, 0.5]);
    const [ru, rv] = mapUV(1, 0.5, { ...base, rotation: 90 });
    expect(ru).toBeCloseTo(0.5, 12);
    expect(rv).toBeCloseTo(1, 12);
    expect(mapUV(0.5, 0.5, { ...base, offsetU: 0.25, offsetV: -0.5 })).toEqual([0.75, 0]);
  });
});

describe('SVG gradient conversion', () => {
  it('svgUrlRef parses url(#id) with and without fallback colour', () => {
    expect(svgUrlRef('url(#g1)')).toEqual({ id: 'g1' });
    expect(svgUrlRef('url( "#g-2" ) #ff0000')).toEqual({ id: 'g-2', fallback: '#ff0000' });
    expect(svgUrlRef('#ff0000')).toBeUndefined();
    expect(svgUrlRef(undefined)).toBeUndefined();
    expect(svgUrlRef('url(http://x/y.png)')).toBeUndefined();
  });

  it('svgGradientLength handles fractions, percents and fallbacks', () => {
    expect(svgGradientLength('0.25', 0, 'objectBoundingBox')).toBe(0.25);
    expect(svgGradientLength('25%', 0, 'objectBoundingBox')).toBe(0.25);
    expect(svgGradientLength(undefined, 0.5, 'objectBoundingBox')).toBe(0.5);
    expect(svgGradientLength('120', 0, 'userSpaceOnUse')).toBe(120);
    expect(() => svgGradientLength('50%', 0, 'userSpaceOnUse')).toThrow();
    expect(() => svgGradientLength('bogus', 0, 'objectBoundingBox')).toThrow();
  });

  it('gradientPigment remaps endpoints to first/last stop offsets', () => {
    const { pigment, approximated, opacity } = gradientPigment('Linear', [0, 0], [200, 0], [
      { offset: 0.25, color: '#ff0000', opacity: 1 },
      { offset: 0.75, color: '#0000ff', opacity: 0.5 },
    ]);
    expect(pigment.type).toBe('Linear');
    expect(pigment.a).toEqual([50, 0]);
    expect(pigment.b).toEqual([150, 0]);
    expect(pigment.first).toBe('#ff0000');
    expect(pigment.last).toBe('#0000ff');
    expect(opacity).toBe(0.5);
    expect(approximated).toBe(true);
  });

  it('gradientPigment folds interior stops into nodes and flags approximation', () => {
    const { pigment, approximated } = gradientPigment('Radial', [10, 10], [110, 10], [
      { offset: 0, color: '#000000', opacity: 1 },
      { offset: 0.5, color: '#00ff00', opacity: 1 },
      { offset: 1, color: '#ffffff', opacity: 1 },
    ]);
    expect(pigment.a).toEqual([10, 10]);
    expect(pigment.b).toEqual([110, 10]);
    expect(pigment.nodes).toEqual([{ p: [60, 10], color: '#00ff00' }]);
    expect(approximated).toBe(true);
  });

  it('gradientPigment keeps a clean two-stop gradient exact', () => {
    const { pigment, approximated, opacity } = gradientPigment('Linear', [0, 0], [0, 100], [
      { offset: 0, color: '#111111', opacity: 1 },
      { offset: 1, color: '#222222', opacity: 1 },
    ]);
    expect(approximated).toBe(false);
    expect(opacity).toBe(1);
    expect(pigment.nodes).toBeUndefined();
  });

  it('applyMat composes with parseTransformList output', () => {
    const rotate = parseTransformList('rotate(90)')!;
    const rotated = applyMat(rotate, [1, 0]);
    expect(rotated[0]).toBeCloseTo(0, 12);
    expect(rotated[1]).toBeCloseTo(1, 12);
    const shifted = applyMat(parseTransformList('translate(10 20) scale(2)')!, [1, 1]);
    expect(shifted).toEqual([12, 22]);
  });
});

