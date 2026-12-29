import { beforeEach, describe, expect, it } from 'vitest';
import { clearFlowState } from '@/nodes/evaluate';
import { createNode } from '@/nodes/graph';
import { cardRows, rowHeights } from '@/nodes/layout';
import { drawingNodes, drawKind } from '@/nodes/draw/catalog';
import { drawingNode } from '@/nodes/draw/evaluate';
import {
  curveSamples,
  formatCurve,
  formatPairs,
  formatStrokes,
  normalizeCurve,
  parseCurve,
  parsePairs,
  parseStrokes,
  sampleCurve,
  SKETCH_HEIGHTS,
  strokesToGeometry,
} from '@/nodes/draw/sketch';
import type { Geometry } from '@/nodes/types';
import { fixture } from './nodeFixture';

beforeEach(() => clearFlowState());

describe('sketch string forms', () => {
  it('parses point pairs tolerantly and round-trips', () => {
    expect(parsePairs('-170,50 -83,-75 38,42')).toEqual([
      [-170, 50],
      [-83, -75],
      [38, 42],
    ]);
    expect(parsePairs('1;2|3 4,abc,5')).toEqual([
      [1, 2],
      [3, 4],
    ]);
    expect(parsePairs('')).toEqual([]);
    expect(formatPairs(parsePairs('10,20 30.04,40'))).toBe('10,20 30,40');
  });

  it('round-trips canvas strokes and clamps to the unit square', () => {
    const raw = '0,0 0.5,0.5 1,1|0.25,0.75 0.75,0.25';
    expect(formatStrokes(parseStrokes(raw))).toBe(raw);
    expect(parseStrokes('0,0|1,1 2,2')).toEqual([[[1, 1], [2, 2]]]);
    expect(formatStrokes([[[1.5, -0.5], [0.5, 0.5]]])).toBe('1,0 0.5,0.5');
  });

  it('scales strokes to width/height around the origin', () => {
    const paths = strokesToGeometry(
      [
        [
          [0, 0],
          [1, 1],
        ],
        [
          [0.25, 0.75],
          [0.75, 0.25],
          [0.5, 0.5],
        ],
      ],
      320,
      220,
      true,
      { stroke: '#ff8356', width: 4 }
    );
    // Normalized v is y-up; geometry is y-down, so (0,0) lands bottom-left.
    expect(paths[0]).toEqual({
      points: [
        [-160, 110],
        [160, -110],
      ],
      closed: false,
      paint: { stroke: '#ff8356', width: 4 },
    });
    expect(paths[1]!.closed).toBe(true);
    expect(paths[1]!.points[0]).toEqual([-80, -55]);
  });

  it('normalizes curves: sorts, clamps, merges duplicates, falls back', () => {
    expect(normalizeCurve([{ x: 1, y: 2 }, { x: 0, y: -1 }, { x: 0.5, y: 0.5 }])).toEqual([
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
    ]);
    // Duplicates merge into one point; a single point falls back to the default curve.
    expect(normalizeCurve([{ x: 0.5, y: 0 }, { x: 0.5, y: 1 }])).toEqual([
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
    ]);
    expect(parseCurve('nonsense')).toEqual([
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
    ]);
    expect(formatCurve([{ x: 1, y: 1 }, { x: 0, y: 0 }])).toBe('0,0 1,1');
  });

  it('samples the monotone curve through its points without overshoot', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.9 },
      { x: 1, y: 1 },
    ];
    expect(sampleCurve(pts, 0)).toBe(0);
    expect(sampleCurve(pts, 1)).toBe(1);
    expect(sampleCurve(pts, 0.5)).toBeCloseTo(0.9, 6);
    expect(sampleCurve(pts, -1)).toBe(0);
    expect(sampleCurve(pts, 2)).toBe(1);
    const samples = curveSamples(pts, 48);
    expect(samples).toHaveLength(48);
    for (const [, y] of samples) expect(y).toBeGreaterThanOrEqual(-1e-9);
    for (const [, y] of samples) expect(y).toBeLessThanOrEqual(1 + 1e-9);
    // monotone non-decreasing for this shape
    for (let i = 1; i < samples.length; i++) expect(samples[i]![1]).toBeGreaterThanOrEqual(samples[i - 1]![1] - 1e-9);
  });
});

function runPen(values: Record<string, string | number>) {
  const kind = drawKind('pen'),
    node = createNode(kind);
  Object.assign(node.values, values);
  return drawingNode(drawingNodes[kind], node, { ...node.values }, 800, 600);
}
const penPath = (values: Record<string, string | number>) =>
  (runPen(values).geometry as Geometry).paths[0]!;

describe('pen point list', () => {
  it('draws a smooth shape through the listed points', () => {
    const path = penPath({ points: '-100,0 0,80 100,0' });
    expect(path.closed).toBe(false);
    expect(path.points.length).toBeGreaterThan(8);
    const near = (pt: readonly [number, number]) =>
      path.points.some(([x, y]) => Math.hypot(x - pt[0], y - pt[1]) < 30);
    expect(near([-100, 0])).toBe(true);
    expect(near([0, 80])).toBe(true);
    expect(near([100, 0])).toBe(true);
  });

  it('closes the shape when Close path is on', () => {
    expect(penPath({ points: '-100,0 0,80 100,0', closed: 1 }).closed).toBe(true);
  });

  it('keeps the classic Bézier when the list is empty or a single point', () => {
    const bezier = penPath({});
    expect(penPath({ points: '' }).points).toEqual(bezier.points);
    expect(penPath({ points: '10,10' }).points).toEqual(bezier.points);
  });
});

describe('drawable canvas and curve graph nodes', () => {
  it('drawCanvas turns strokes into sized geometry with paint', () => {
    const { node, at } = fixture();
    const n = node('drawCanvas', {
      strokes: '0,0 1,1|0.25,0.75 0.75,0.25 0.5,0.5',
      width: 320,
      height: 220,
      stroke: '#ff8356',
      weight: 4,
      opacity: 100,
      smooth: 0,
    });
    const g = at(0).values.get(n.id)?.geometry as Geometry;
    expect(g.paths).toHaveLength(2);
    expect(g.paths[0]!.points[0]).toEqual([-160, 110]);
    expect(g.paths[0]!.points[1]).toEqual([160, -110]);
    expect(g.paths[0]!.paint).toMatchObject({ stroke: '#ff8356', width: 4 });
  });

  it('drawCanvas explains itself before anything is drawn', () => {
    const { node, at } = fixture();
    const n = node('drawCanvas');
    expect(at(0).issues.get(n.id)).toContain('Draw on the sketch pad');
  });

  it('curveGraph remaps input through the drawn curve', () => {
    const { node, at } = fixture();
    const n = node('curveGraph', {
      curve: '0,0 1,1',
      input: 15,
      inMin: 10,
      inMax: 20,
      outMin: 100,
      outMax: 200,
    });
    const out = at(0).values.get(n.id)!;
    expect(out.value).toBeCloseTo(150, 6);
    const g = out.geometry as Geometry;
    expect(g.paths).toHaveLength(1);
    expect(g.paths[0]!.points).toHaveLength(48);
    expect(g.paths[0]!.points[0]).toEqual([-160, 110]);
  });

  it('curveGraph defaults to the identity curve', () => {
    const { node, at } = fixture();
    const n = node('curveGraph', { input: 0.25 });
    expect(at(0).values.get(n.id)?.value).toBeCloseTo(0.25, 6);
  });
});

describe('sketch rows on cards', () => {
  it('pen, pencil, curvature, canvas and curve cards carry a sketch row at the shared height', () => {
    for (const kind of ['drawPen', 'drawPencil', 'drawCurvature', 'drawCanvas', 'curveGraph'] as const) {
      const n = createNode(kind),
        rows = cardRows(n),
        heights = rowHeights(n),
        at = rows.findIndex((r) => r.part === 'sketch');
      expect(at, kind).toBeGreaterThanOrEqual(0);
      expect(heights[at], kind).toBe(SKETCH_HEIGHTS[kind]);
    }
    // The sketch row is not double-counted as a page field on drawing cards.
    const pen = createNode('drawPen');
    expect(
      cardRows(pen).flatMap((r) =>
        r.part === 'field' ? [r.field.id] : r.part === 'input' ? [r.port.id] : []
      )
    ).not.toContain('sketch');
  });
});
