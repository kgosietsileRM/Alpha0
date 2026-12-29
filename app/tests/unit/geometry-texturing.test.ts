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
import {
  applyUV,
  barycentricWeights,
  boundsAffine,
  conformingUVField,
  generateUVs,
  mapUV,
  triangulatePath,
  uvAffine,
  uvAtDistance,
  wrapUVValue,
} from '@/nodes/uv';
import {
  bendGeometry,
  breakPathsGeometry,
  chamferGeometry,
  clipBoxGeometry,
  dashSplit,
  delaunayMesh,
  explodeGeometry,
  joinPathsGeometry,
  meshEdgesGeometry,
  noiseDisplace,
  pointsToPath,
  polygonTriangulateGeometry,
  resampleGeometry,
  reverseGeometry,
  roundCorners,
  simplifyGeometry,
  sliceGeometry,
  smoothGeometry,
  splineThroughGeometry,
  splitCornersGeometry,
  scalePaths,
  subdivideMeshGeometry,
  triangulate,
  twistGeometry,
} from '@/nodes/vectorFx';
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


describe('conforming UV field (deformation)', () => {
  const avgUV = (tri: [number, number, number], uv: [number, number][]) => {
    const pts = tri.map((i) => uv[i]!);
    return [pts.reduce((s2, q) => s2 + q[0], 0) / 3, pts.reduce((s2, q) => s2 + q[1], 0) / 3];
  };
  const centroidOf = (pts: [number, number][]) => [
    pts.reduce((s2, q) => s2 + q[0], 0) / pts.length,
    pts.reduce((s2, q) => s2 + q[1], 0) / pts.length,
  ];

  it('triangulates concave rings and samples inside barycentrically', () => {
    // L-shape ring with per-point UVs.
    const points: [number, number][] = [
      [0, 0],
      [100, 0],
      [100, 50],
      [50, 50],
      [50, 100],
      [0, 100],
    ];
    const uv: [number, number][] = points.map(([x, y]) => [x / 100, y / 100]);
    const tri = triangulatePath(points, uv)!;
    expect(tri).toBeDefined();
    expect(tri.triangles.length).toBeGreaterThanOrEqual(4);
    const field = conformingUVField(points, uv, true)!;
    expect(field).toBeDefined();
    // A point in the missing notch corner is outside the shape.
    expect(field.sample(75, 75)).toBeUndefined();
    // Triangle centroids sample to the average of their corner UVs.
    for (const t of tri.triangles) {
      const c = centroidOf(t.map((i) => tri.points[i]!));
      const got = field.sample(c[0]!, c[1]!);
      const want = avgUV(t, tri.uv!);
      expect(got?.[0]).toBeCloseTo(want[0]!, 6);
      expect(got?.[1]).toBeCloseTo(want[1]!, 6);
    }
    expect(barycentricWeights(0, 0, [0, 0], [0, 0], [1, 1])).toBeNull();
  });

  it('bent geometry: interior texture follows the bend, not one affine', () => {
    const src = generateUVs(rect(0, 0, 200, 100), 'Per Shape', 1, false);
    const bent = bendGeometry(src, 90, 0, 0);
    // UVs are untouched by the bend (material coordinates).
    expect(bent.paths[0]!.uv).toEqual(src.paths[0]!.uv);
    const field = conformingUVField(bent.paths[0]!.points, bent.paths[0]!.uv, true)!;
    const tri = triangulatePath(bent.paths[0]!.points, bent.paths[0]!.uv)!;
    const affine = uvAffine(bent.paths[0]!.points, bent.paths[0]!.uv!)!;
    let maxDeviation = 0;
    for (const t of tri.triangles) {
      const c = centroidOf(t.map((i) => tri.points[i]!));
      const want = avgUV(t, tri.uv!);
      const got = field.sample(c[0]!, c[1]!);
      expect(got?.[0]).toBeCloseTo(want[0]!, 6);
      expect(got?.[1]).toBeCloseTo(want[1]!, 6);
      const [au, av] = applyUV(affine, c[0]!, c[1]!);
      maxDeviation = Math.max(maxDeviation, Math.hypot(au - want[0]!, av - want[1]!));
    }
    // The old single-affine sampling demonstrably misses on a bent shape.
    expect(maxDeviation).toBeGreaterThan(0.02);
  });

  it('melted (noise-displaced) geometry: texture conforms piecewise', () => {
    // Edge midpoints included so the melt displacement varies *within* the
    // boundary — a corner-only rectangle melts almost affinely.
    const edgePts: [number, number][] = [
      [0, 0],
      [100, 0],
      [200, 0],
      [200, 50],
      [200, 100],
      [100, 100],
      [0, 100],
      [0, 50],
    ];
    const src = geometry([
      { points: edgePts, closed: true, uv: edgePts.map(([x, y]) => [x / 200, y / 100]) },
    ]);
    const melted = noiseDisplace(src, 40, 5, 7);
    expect(melted.paths[0]!.uv).toEqual(src.paths[0]!.uv);
    const field = conformingUVField(melted.paths[0]!.points, melted.paths[0]!.uv, true)!;
    const tri = triangulatePath(melted.paths[0]!.points, melted.paths[0]!.uv)!;
    const affine = uvAffine(melted.paths[0]!.points, melted.paths[0]!.uv!)!;
    let maxDeviation = 0;
    for (const t of tri.triangles) {
      const c = centroidOf(t.map((i) => tri.points[i]!));
      const want = avgUV(t, tri.uv!);
      const got = field.sample(c[0]!, c[1]!);
      expect(got?.[0]).toBeCloseTo(want[0]!, 6);
      expect(got?.[1]).toBeCloseTo(want[1]!, 6);
      const [au, av] = applyUV(affine, c[0]!, c[1]!);
      maxDeviation = Math.max(maxDeviation, Math.hypot(au - want[0]!, av - want[1]!));
    }
    expect(maxDeviation).toBeGreaterThan(0.01);
  });

  it('twisted and stretched geometry keeps material UVs registered', () => {
    const src = generateUVs(rect(0, 0, 200, 100), 'Per Shape', 1, false);
    const twisted = twistGeometry(src, 120, 100, 50, 150);
    expect(twisted.paths[0]!.points).not.toEqual(src.paths[0]!.points);
    expect(twisted.paths[0]!.uv).toEqual(src.paths[0]!.uv);
    const field = conformingUVField(twisted.paths[0]!.points, twisted.paths[0]!.uv, true)!;
    const tri = triangulatePath(twisted.paths[0]!.points, twisted.paths[0]!.uv)!;
    for (const t of tri.triangles) {
      const c = centroidOf(t.map((i) => tri.points[i]!));
      const want = avgUV(t, tri.uv!);
      const got = field.sample(c[0]!, c[1]!);
      expect(got?.[0]).toBeCloseTo(want[0]!, 6);
      expect(got?.[1]).toBeCloseTo(want[1]!, 6);
    }
    // Stretch ×2 about each path centroid: same material UVs, doubled span.
    const stretched = scalePaths(src, 200, 0, 0);
    expect(stretched.paths[0]!.uv).toEqual(src.paths[0]!.uv);
    const span = (pts: [number, number][]) => Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
    expect(span(stretched.paths[0]!.points as [number, number][])).toBeCloseTo(400, 6);
    const sfield = conformingUVField(stretched.paths[0]!.points, stretched.paths[0]!.uv, true)!;
    const stri = triangulatePath(stretched.paths[0]!.points, stretched.paths[0]!.uv)!;
    const t0 = stri.triangles[0]!;
    const c0 = centroidOf(t0.map((i) => stri.points[i]!));
    const want0 = avgUV(t0, stri.uv!);
    const got0 = sfield.sample(c0[0]!, c0[1]!);
    expect(got0?.[0]).toBeCloseTo(want0[0]!, 6);
    expect(got0?.[1]).toBeCloseTo(want0[1]!, 6);
  });

  it('tearing apart (explode / break / split corners) keeps per-piece UVs', () => {
    const two = geometry([
      { points: [[0, 0], [100, 0], [100, 100], [0, 100]], closed: true, uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
      { points: [[200, 0], [300, 0], [300, 100], [200, 100]], closed: true, uv: [[0, 0], [1, 0], [1, 1], [0, 1]] },
    ]);
    const exploded = explodeGeometry(two, 30);
    expect(exploded.paths[0]!.uv).toEqual(two.paths[0]!.uv);
    expect(exploded.paths[0]!.points).not.toEqual(two.paths[0]!.points);
    const pieces = breakPathsGeometry(geometry([two.paths[0]!]));
    expect(pieces.paths).toHaveLength(4);
    expect(pieces.paths[0]!.uv).toEqual([
      [0, 0],
      [1, 0],
    ]);
    expect(pieces.paths[3]!.uv).toEqual([
      [0, 1],
      [0, 0],
    ]);
    // Split at corners tears the ring into open pieces with matching UVs.
    const torn = splitCornersGeometry(geometry([two.paths[0]!]), 45);
    expect(torn.paths.length).toBeGreaterThanOrEqual(4);
    for (const piece of torn.paths) {
      expect(piece.uv).toHaveLength(piece.points.length);
      expect(piece.closed).toBe(false);
    }
    expect(torn.paths[0]!.uv).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });

  it('open paths sample UV along the nearest segment after bending', () => {
    const src = geometry([
      {
        points: [
          [0, 0],
          [100, 0],
          [100, 100],
        ],
        closed: false,
        uv: [
          [0, 0],
          [0.5, 0],
          [0.5, 1],
        ],
      },
    ]);
    const bent = bendGeometry(src, 90, 0, 0);
    const pts = bent.paths[0]!.points;
    const field = conformingUVField(pts, bent.paths[0]!.uv, false)!;
    const mid: [number, number] = [(pts[1]![0] + pts[2]![0]) / 2, (pts[1]![1] + pts[2]![1]) / 2];
    const got = field.sample(mid[0], mid[1]);
    expect(got?.[0]).toBeCloseTo(0.5, 6);
    expect(got?.[1]).toBeCloseTo(0.5, 6);
  });

  it('uvAtDistance interpolates, wraps closed paths and clamps open ones', () => {
    const pts: [number, number][] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    const uv: [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
    ];
    expect(uvAtDistance(pts, uv, false, 50)).toEqual([0.5, 0]);
    expect(uvAtDistance(pts, uv, false, 999)).toEqual([1, 1]);
    const wrapped = uvAtDistance(pts, uv, true, 250)!;
    const diagT = 50 / Math.hypot(100, 100);
    expect(wrapped[0]).toBeCloseTo(1 - diagT, 12);
    expect(wrapped[1]).toBeCloseTo(1 - diagT, 12);
    expect(uvAtDistance(pts, undefined, false, 10)).toBeUndefined();
  });
});

describe('UV preservation through point-rewriting ops', () => {
  const line = (pts: [number, number][], uv: [number, number][], closed = false) =>
    geometry([{ points: pts, closed, uv }]);

  it('Chaikin smoothing interpolates UVs at quarter points', () => {
    const src = line(
      [
        [0, 0],
        [100, 0],
        [200, 0],
      ],
      [
        [0, 0],
        [0.5, 0],
        [1, 0],
      ]
    );
    const out = smoothGeometry(src, 1);
    expect(out.paths[0]!.points).toHaveLength(6);
    expect(out.paths[0]!.uv).toEqual([
      [0, 0],
      [0.125, 0],
      [0.375, 0],
      [0.625, 0],
      [0.875, 0],
      [1, 0],
    ]);
  });

  it('simplify keeps UVs only for kept points; reverse reverses them', () => {
    const src = line(
      [
        [0, 0],
        [50, 1],
        [100, 0],
      ],
      [
        [0, 0],
        [0.5, 0.9],
        [1, 0],
      ]
    );
    const simplified = simplifyGeometry(src, 5);
    expect(simplified.paths[0]!.points).toEqual([
      [0, 0],
      [100, 0],
    ]);
    expect(simplified.paths[0]!.uv).toEqual([
      [0, 0],
      [1, 0],
    ]);
    const reversed = reverseGeometry(src);
    expect(reversed.paths[0]!.uv).toEqual([
      [1, 0],
      [0.5, 0.9],
      [0, 0],
    ]);
  });

  it('resample and slice place UVs at their arc-length positions', () => {
    const src = line(
      [
        [0, 0],
        [100, 0],
        [200, 0],
      ],
      [
        [0, 0],
        [0.5, 0],
        [1, 0],
      ]
    );
    const resampled = resampleGeometry(src, 5);
    expect(resampled.paths[0]!.uv).toEqual([
      [0, 0],
      [0.25, 0],
      [0.5, 0],
      [0.75, 0],
      [1, 0],
    ]);
    const sliced = sliceGeometry(src, 0.25, 0.75);
    expect(sliced.paths[0]!.points).toEqual([
      [50, 0],
      [100, 0],
      [150, 0],
    ]);
    expect(sliced.paths[0]!.uv).toEqual([
      [0.25, 0],
      [0.5, 0],
      [0.75, 0],
    ]);
  });

  it('chamfer and round-corners interpolate UVs across the cut', () => {
    const src = line(
      [
        [0, 0],
        [200, 0],
        [200, 100],
        [0, 100],
      ],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      true
    );
    const chamfered = chamferGeometry(src, 10);
    expect(chamfered.paths[0]!.points[0]).toEqual([0, 10]);
    expect(chamfered.paths[0]!.uv![0]![0]).toBe(0);
    expect(chamfered.paths[0]!.uv![0]![1]).toBeCloseTo(0.1, 12);
    expect(chamfered.paths[0]!.points[1]).toEqual([10, 0]);
    expect(chamfered.paths[0]!.uv![1]).toEqual([0.05, 0]);
    expect(chamfered.paths[0]!.uv).toHaveLength(chamfered.paths[0]!.points.length);

    const rounded = roundCorners(src, 10, 2);
    expect(rounded.paths[0]!.uv![0]![0]).toBe(0);
    expect(rounded.paths[0]!.uv![0]![1]).toBeCloseTo(0.1, 12);
    expect(rounded.paths[0]!.uv![1]).toEqual([0, 0]);
    expect(rounded.paths[0]!.uv![2]).toEqual([0.05, 0]);
    expect(rounded.paths[0]!.uv).toHaveLength(rounded.paths[0]!.points.length);
  });

  it('dash-split and box-clip interpolate UVs at cut boundaries', () => {
    const src = line(
      [
        [0, 0],
        [100, 0],
        [100, 100],
      ],
      [
        [0, 0],
        [0.5, 0],
        [0.5, 1],
      ]
    );
    const dashes = dashSplit(src, 60, 20, 0);
    expect(dashes.paths[0]!.points).toEqual([
      [0, 0],
      [60, 0],
    ]);
    expect(dashes.paths[0]!.uv).toEqual([
      [0, 0],
      [0.3, 0],
    ]);
    expect(dashes.paths[1]!.uv).toEqual([
      [0.4, 0],
      [0.5, 0],
      [0.5, 0.4],
    ]);

    const clipped = clipBoxGeometry(
      line(
        [
          [-50, 50],
          [150, 50],
        ],
        [
          [0, 0],
          [1, 0],
        ]
      ),
      0,
      0,
      100,
      100
    );
    expect(clipped.paths[0]!.points).toEqual([
      [0, 50],
      [100, 50],
    ]);
    expect(clipped.paths[0]!.uv).toEqual([
      [0.25, 0],
      [0.75, 0],
    ]);
  });

  it('spline-through samples interpolate UV along each span', () => {
    const src = line(
      [
        [0, 0],
        [100, 0],
        [200, 0],
      ],
      [
        [0, 0],
        [0.5, 0],
        [1, 0],
      ]
    );
    const out = splineThroughGeometry(src, 2);
    expect(out.paths[0]!.uv).toEqual([
      [0, 0],
      [0.25, 0],
      [0.5, 0],
      [0.75, 0],
      [1, 0],
    ]);
    expect(out.paths[0]!.uv).toHaveLength(out.paths[0]!.points.length);
  });

  it('join and points-to-path carry concatenated UVs', () => {
    const src = geometry([
      { points: [[0, 0], [50, 0]], closed: false, uv: [[0, 0], [0.5, 0]] },
      { points: [[50, 0], [100, 0]], closed: false, uv: [[0.5, 0], [1, 0]] },
    ]);
    const joined = joinPathsGeometry(src, 1);
    expect(joined.paths[0]!.points).toEqual([
      [0, 0],
      [50, 0],
      [100, 0],
    ]);
    expect(joined.paths[0]!.uv).toEqual([
      [0, 0],
      [0.5, 0],
      [1, 0],
    ]);
    const flattened = pointsToPath(src);
    expect(flattened.paths[0]!.uv).toEqual([
      [0, 0],
      [0.5, 0],
      [1, 0],
    ]);
  });

  it('mesh ops carry corner and midpoint UVs', () => {
    const tri = geometry([
      {
        points: [
          [0, 0],
          [100, 0],
          [0, 100],
        ],
        closed: true,
        uv: [
          [0, 0],
          [1, 0],
          [0, 1],
        ],
      },
    ]);
    const fan = triangulate(generateUVs(rect(0, 0, 200, 100), 'Per Shape', 1, false));
    expect(fan.paths).toHaveLength(4);
    // Fan centre UV is the corner average; every triangle carries 3 UVs.
    for (const p of fan.paths) {
      expect(p.uv).toHaveLength(3);
      expect(p.uv![0]).toEqual([0.5, 0.5]);
    }

    const subdivided = subdivideMeshGeometry(tri, 1);
    expect(subdivided.paths).toHaveLength(4);
    // First sub-triangle [a, ab, ca]: ab UV is the a–b midpoint.
    expect(subdivided.paths[0]!.uv).toEqual([
      [0, 0],
      [0.5, 0],
      [0, 0.5],
    ]);
    const edges = meshEdgesGeometry(tri);
    expect(edges.paths[0]!.uv).toEqual([
      [0, 0],
      [1, 0],
    ]);

    const ring = geometry([
      {
        points: [
          [0, 0],
          [200, 0],
          [200, 100],
          [0, 100],
        ],
        closed: true,
        uv: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      },
    ]);
    const delaunay = delaunayMesh(ring);
    expect(delaunay.paths.length).toBeGreaterThanOrEqual(2);
    for (const p of delaunay.paths) {
      expect(p.uv).toHaveLength(3);
      for (const corner of p.uv!) expect(corner).toMatchObject(expect.anything());
    }
    const poly = polygonTriangulateGeometry(ring);
    expect(poly.paths.length).toBeGreaterThanOrEqual(2);
    for (const p of poly.paths) expect(p.uv).toHaveLength(3);
  });
});
