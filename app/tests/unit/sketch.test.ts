import { beforeEach, describe, expect, it } from 'vitest';
import { clearFlowState } from '@/nodes/evaluate';
import { compatible, createNode } from '@/nodes/graph';
import { cardRows, rowHeights } from '@/nodes/layout';
import { catalog, subcategoryFor } from '@/nodes/catalog';
import { rectangle } from '@/nodes/geometry';
import { uvSample } from '@/nodes/element';
import { drawingNodes, drawKind, type DrawTool } from '@/nodes/draw/catalog';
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
  pointsOf,
  sampleCurve,
  SKETCH_HEIGHTS,
  strokesToGeometry,
} from '@/nodes/draw/sketch';
import type { Geometry, Signals } from '@/nodes/types';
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

  it('drawCanvas smoothing blends toward the neighbour midpoint (never scales)', () => {
    const { node, at } = fixture();
    const raw = node('drawCanvas', { strokes: '0.25,0.25 0.75,0.75', smooth: 0 }),
      soft = node('drawCanvas', {
        strokes: '0,0.5 0.4,0.5 1,0.5',
        smooth: 100,
      });
    const graph = at(0);
    expect((graph.values.get(raw.id)?.geometry as Geometry).paths[0]!.points).toEqual([
      [-80, 55],
      [80, -55],
    ]);
    const pts = (graph.values.get(soft.id)?.geometry as Geometry).paths[0]!.points;
    // Middle point pulled halfway (max blend 0.5) toward avg(0, 1) = 0.5 → 0.45.
    expect(pts[1]![0]).toBeCloseTo(-16, 6);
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

describe('points and table socket types', () => {
  it('pointsOf coerces signals without inventing data', () => {
    expect(pointsOf('-1,2 3,4')).toEqual([[[-1, 2], [3, 4]]]);
    expect(pointsOf('-1,2 3,4|5,6 7,8')).toEqual([
      [
        [-1, 2],
        [3, 4],
      ],
      [
        [5, 6],
        [7, 8],
      ],
    ]);
    expect(pointsOf({ type: 'points', strokes: [[[-1, 2]]] })).toEqual([[[-1, 2]]]);
    expect(pointsOf({ type: 'vec2', x: 3, y: 4 })).toEqual([[[3, 4]]]);
    expect(pointsOf({ type: 'geometry', paths: [] })).toEqual([]);
    expect(pointsOf({ type: 'table', rows: [] })).toEqual([]);
    expect(pointsOf(42)).toEqual([]);
    expect(pointsOf(undefined)).toEqual([]);
  });

  it('compatibility is purposeful: text parses, vec2 wraps, geometry never flattens', () => {
    expect(compatible('text', 'points')).toBe(true);
    expect(compatible('points', 'text')).toBe(true);
    expect(compatible('vec2', 'points')).toBe(true);
    expect(compatible('points', 'vec2')).toBe(false);
    expect(compatible('geometry', 'points')).toBe(false);
    expect(compatible('points', 'geometry')).toBe(false);
    expect(compatible('enum', 'points')).toBe(false);
    expect(compatible('text', 'table')).toBe(true);
    expect(compatible('table', 'text')).toBe(true);
    expect(compatible('points', 'table')).toBe(false);
  });

  it('the structured sockets are typed points/table in the catalog', () => {
    const t = (kind: string, id: string) =>
      catalog[kind as keyof typeof catalog].inputs.find((p) => p.id === id)?.type;
    expect(t('drawPen', 'points')).toBe('points');
    expect(t('drawPencil', 'points')).toBe('points');
    expect(t('drawCurvature', 'points')).toBe('points');
    expect(t('drawLasso', 'points')).toBe('points');
    expect(t('drawPolyLasso', 'points')).toBe('points');
    expect(t('drawMagnet', 'points')).toBe('points');
    expect(t('drawCropPlane', 'points')).toBe('points');
    expect(t('drawCanvas', 'strokes')).toBe('points');
    expect(t('curveGraph', 'curve')).toBe('points');
    expect(t('drawBars', 'table')).toBe('table');
    expect(t('drawScatter', 'table')).toBe('table');
    const curveOut = catalog.curveGraph.outputs.find((p) => p.id === 'points');
    expect(curveOut?.type).toBe('points');
  });
});

function runTool(tool: DrawTool, inputs: Signals = {}, values: Record<string, string | number> = {}) {
  const kind = drawKind(tool),
    node = createNode(kind);
  Object.assign(node.values, values);
  return drawingNode(drawingNodes[kind], node, { ...node.values, ...inputs }, 800, 600);
}

describe('wired structured signals', () => {
  it('pen draws every wired stroke', () => {
    const one = runTool('pen', {
      points: { type: 'points', strokes: [[[-100, 0], [0, 80], [100, 0]]] },
    });
    const path = (one.geometry as Geometry).paths[0]!;
    expect(path.points.some(([x, y]) => Math.hypot(x, y - 80) < 30)).toBe(true);
    const two = runTool('pen', {
      points: {
        type: 'points',
        strokes: [
          [
            [-100, 0],
            [100, 0],
          ],
          [
            [-100, 50],
            [100, 50],
          ],
        ],
      },
    });
    expect((two.geometry as Geometry).paths).toHaveLength(2);
  });

  it('pencil passes wired strokes through as separate paths', () => {
    const out = runTool('pencil', {
      points: {
        type: 'points',
        strokes: [
          [
            [-100, 0],
            [100, 0],
          ],
          [
            [-100, 50],
            [100, 50],
          ],
        ],
      },
    });
    expect((out.geometry as Geometry).paths).toHaveLength(2);
  });

  it('a vec2 wraps as a single pen point and falls back to the Bézier', () => {
    const wired = runTool('pen', { points: { type: 'vec2', x: 5, y: 6 } });
    const plain = runPen({});
    expect((wired.geometry as Geometry).paths[0]!.points).toEqual(
      (plain.geometry as Geometry).paths[0]!.points
    );
  });

  it('charts accept wired table rows and legacy CSV text alike', () => {
    const wired = runTool('bars', {
      table: { type: 'table', rows: [{ name: 'A', v: [20, 36] }, { name: 'B', v: [49, 24] }] },
    });
    expect(wired.rows).toBe(2);
    expect((wired.geometry as Geometry).paths.length).toBeGreaterThan(0);
    const legacy = runTool('bars', {}, { table: 'A,20,36 | B,49,24' });
    expect(legacy.rows).toBe(2);
  });

  it('curveGraph points feed drawCanvas strokes across a wire', () => {
    const { node, wire, at } = fixture();
    const g = node('curveGraph', { input: 0 }),
      c = node('drawCanvas', { width: 320, height: 220, smooth: 0 });
    wire(g, 'points', c, 'strokes');
    const geo = at(0).values.get(c.id)?.geometry as Geometry;
    // CurveGraph emits samples in scene pixels; Drawable Canvas reads its
    // input as normalized strokes, so the first sample maps (-160,110) by
    // (u-0.5)*width, (0.5-v)*height.
    expect(geo.paths[0]!.points[0]).toEqual([-51360, -24090]);
  });

  it('curveGraph also outputs its samples as a points signal', () => {
    const { node, at } = fixture();
    const n = node('curveGraph', { input: 0.5 });
    const out = at(0).values.get(n.id)!;
    const pts = out.points as { type: 'points'; strokes: [number, number][][] };
    expect(pts.type).toBe('points');
    expect(pts.strokes[0]).toHaveLength(48);
    expect(pts.strokes[0]![0]).toEqual([-160, 110]);
  });
});

describe('redesigned readers and dedicated sketch nodes', () => {
  it('geometry readers expose vec2/points outputs alongside legacy values', () => {
    const { node, wire, at } = fixture();
    const r = node('rectangle'),
      sample = node('sample', { factor: 0.5 }),
      bounds = node('boundsOf'),
      area = node('areaOf'),
      points = node('pointsOfGeometry'),
      edge = node('edgeAt');
    wire(r, 'geometry', sample, 'geometry');
    wire(r, 'geometry', bounds, 'geometry');
    wire(r, 'geometry', area, 'geometry');
    wire(r, 'geometry', points, 'geometry');
    wire(r, 'geometry', edge, 'geometry');
    const g = at(0);
    expect(g.values.get(sample.id)?.position).toEqual({ type: 'vec2', x: 120, y: 60 });
    expect(g.values.get(bounds.id)?.center).toEqual({ type: 'vec2', x: 0, y: 0 });
    expect(g.values.get(bounds.id)?.min).toEqual({ type: 'vec2', x: -120, y: -60 });
    expect(g.values.get(area.id)?.centroid).toEqual({ type: 'vec2', x: 0, y: 0 });
    const pt = g.values.get(points.id)!;
    expect(pt.position).toEqual({ type: 'vec2', x: -120, y: -60 });
    const all = pt.points as { type: 'points'; strokes: [number, number][][] };
    expect(all.strokes[0]![0]).toEqual([-120, -60]);
    expect(g.values.get(edge.id)?.midpoint).toEqual({ type: 'vec2', x: 0, y: -60 });
  });

  it('layerPath and sample specs carry the new outputs without losing legacy ones', () => {
    expect(catalog.layerPath.outputs.map((p) => p.id)).toEqual(['geometry', 'points']);
    expect(catalog.sample.outputs.map((p) => p.id)).toContain('position');
    expect(catalog.sample.outputs.map((p) => p.id)).toContain('x');
  });

  it('Measure outputs start/end positions as vec2', () => {
    const out = runTool('measure', { geometry: rectangle(172, 146) });
    expect(out.position).toEqual({ type: 'vec2', x: -86, y: -73 });
    expect(out.end).toEqual({ type: 'vec2', x: -86, y: 73 });
  });

  it('curveGraph emits a U-ramp field for any geometry domain', () => {
    const { node, at } = fixture();
    const n = node('curveGraph', { curve: '0,0 0.5,0.25 1,1', outMin: 10, outMax: 20 });
    const field = at(0).values.get(n.id)?.field as { type: string; read: (s: never) => number };
    expect(field.type).toBe('field');
    expect(field.read(uvSample(0, 0) as never)).toBeCloseTo(10, 6);
    expect(field.read(uvSample(0.5, 0) as never)).toBeCloseTo(12.5, 6);
    expect(field.read(uvSample(1, 0) as never)).toBeCloseTo(20, 6);
  });

  it('Drawable Canvas outputs its strokes as points (normalized) first', () => {
    const { node, at } = fixture();
    const n = node('drawCanvas', { strokes: '0,0 1,1', smooth: 0 });
    const out = at(0).values.get(n.id)!;
    expect(out.points).toEqual({ type: 'points', strokes: [[[0, 0], [1, 1]]] });
    expect(catalog.drawCanvas.outputs.map((p) => p.id)).toEqual(['points', 'geometry']);
  });

  it('sketch nodes sit in their own Sketch subcategory', () => {
    expect(subcategoryFor('drawCanvas')).toBe('Sketch');
    expect(subcategoryFor('curveGraph')).toBe('Sketch');
  });

  it('charts output their animated table as structured rows', () => {
    const out = runTool(
      'bars',
      { table: { type: 'table', rows: [{ name: 'A', v: [20] }] } },
      { delta: 5 }
    );
    const table = out.table as { type: string; rows: { name: string; v: number[] }[] };
    expect(table.type).toBe('table');
    expect(table.rows).toEqual([{ name: 'A', v: [25] }]);
  });
});

describe('points and table reader nodes', () => {
  it('reads one point from wired Drawable Canvas strokes', () => {
    const { node, wire, at } = fixture();
    const canvas = node('drawCanvas', { strokes: '0,0 0.5,0.5 1,1', smooth: 0 }),
      read = node('pointFromStrokes', { stroke: 1, index: 2 });
    wire(canvas, 'points', read, 'strokes');
    const out = at(0).values.get(read.id)!;
    expect(out.position).toEqual({ type: 'vec2', x: 1, y: 1 });
    expect(out.x).toBe(1);
    expect(out.count).toBe(3);
  });

  it('clamps the index by default and loops on request', () => {
    const { node, at } = fixture();
    const clamped = node('pointFromStrokes', { strokes: '0.25,0.75 0.5,0.5', index: 99 }),
      looped = node('pointFromStrokes', { strokes: '0.25,0.75 0.5,0.5', index: 3, mode: 'Loop' });
    const r = at(0);
    expect(r.values.get(clamped.id)?.position).toEqual({ type: 'vec2', x: 0.5, y: 0.5 });
    expect(r.values.get(looped.id)?.position).toEqual({ type: 'vec2', x: 0.5, y: 0.5 });
  });

  it('reads one cell from a chart table with its row label', () => {
    const { node, wire, at } = fixture();
    const bars = node('drawBars', {
        table: {
          type: 'table',
          rows: [
            { name: 'A', v: [20, 36] },
            { name: 'B', v: [49, 24] },
          ],
        } as never,
      }),
      cell = node('tableCell', { row: 2, series: 1 });
    wire(bars, 'table', cell, 'table');
    const out = at(0).values.get(cell.id)!;
    expect(out.value).toBe(49);
    expect(out.name).toBe('B');
  });

  it('reader specs sit in the Sketch and Drawing Tools subcategories', () => {
    expect(subcategoryFor('pointFromStrokes')).toBe('Sketch');
    expect(subcategoryFor('tableCell')).toBe('Drawing Tools');
    expect(catalog.pointFromStrokes.inputs.map((p) => p.type)).toEqual(['points', 'value', 'value']);
    expect(catalog.tableCell.inputs.map((p) => p.type)).toEqual(['table', 'value', 'value']);
  });
});
