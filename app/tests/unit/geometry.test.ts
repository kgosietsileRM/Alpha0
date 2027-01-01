import { describe, expect, it } from 'vitest';
import { spreadMatte } from '@/fx/pixels';
import { copy } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import { activePaintPort, pathPaint, upgradePaint, type PaintPage } from '@/nodes/appearance';
import { bakeRange, bakeTargets } from '@/nodes/bake';
import { catalog } from '@/nodes/catalog';
import { objectSignal } from '@/nodes/fields';
import { geometry, line, pointLimit, rectangle, samplePath } from '@/nodes/geometry';
import { editGeometry } from '@/nodes/geometryProperties';
import {
  chamferGeometry,
  contourGeometry,
  dropShadowGeometry,
  echoGeometry,
  explodeGeometry,
  glassGeometry,
  glowGeometry,
  gradientScaleGeometry,
  pixelateGeometry,
  pointsToPath,
  softenGeometry,
  sortGeometry,
  splitCornersGeometry,
  variableStrokeGeometry,
  weldGeometry,
  bevelGeometry,
  bulgeGeometry,
  convexHullGeometry,
  gradientStrokeGeometry,
  gradientTrailGeometry,
  halftoneGeometry,
  longShadowGeometry,
  motionBlurGeometry,
  rippleGeometry,
  strokeToFillGeometry,
  zoomBurstGeometry,
  surfaceFillGeometry,
  gradientBandsGeometry,
  delaunayMesh,
  meshEdgesGeometry,
  meshOutlineGeometry,
  subdivideMeshGeometry,
  smoothMeshGeometry,
  displaceMeshGeometry,
  meshGradientGeometry,
  instanceFillGeometry,
  instancesInShapeGeometry,
  instanceMirrorGridGeometry,
  joinPathsGeometry,
  breakPathsGeometry,
  splineThroughGeometry,
  closePathsGeometry,
  sineGeometry,
  zigzagGeometry,
  bezierGeometry,
  roundedRectGeometry,
  ringsGeometry,
  crosshatchGeometry,
  layeredFillGeometry,
  voronoiGeometry,
  gridMeshGeometry,
  meshDualGeometry,
  polygonTriangulateGeometry,
  meshCentroidsGeometry,
  instancesAlternatingGeometry,
  mirroredRingGeometry,
  instanceExtrudeGeometry,
  bridgePathsGeometry,
  extendPathsGeometry,
  clipBoxGeometry,
  boundsPathGeometry,
  lissajousGeometry,
  roseGeometry,
  randomWalkGeometry,
  hatchFill,
} from '@/nodes/vectorFx';
import { createNode, validateGraph } from '@/nodes/graph';
import { cardHeight, cardRows, cardWidth, HEADER, PAD, portAt, ROW, rowHeights, spacePaintCards, WIDTH } from '@/nodes/layout';
import { clearNodeCache, layerAt, liveNumber } from '@/nodes/runtime';
import type { Geometry, GraphNode, GraphResult } from '@/nodes/types';
import { fixture } from './nodeFixture';

const shape = (result: GraphResult, n: GraphNode) =>
  objectSignal(result.values.get(n.id)?.geometry, 'geometry')!;
function edit(src: Geometry, values: GraphNode['values']) {
  const n = createNode('geometryProperties');
  Object.assign(n.values, values);
  return editGeometry(src, n, (k, fallback = 0) => Number(n.values[k] ?? fallback));
}

describe('geometry paint streams', () => {
  it('passes through the same editable geometry, with two independent colors, alphas and a single 2 px width', () => {
    const { node, wire, at } = fixture();
    const src = node('rectangle'),
      props = node('geometryProperties', {
        fillOpacity: 45,
        strokeOpacity: 72,
        opacity: 63,
        dash: 11,
        gap: 5,
        dashOffset: -7,
        cap: 'Square',
        join: 'Miter',
        miter: 3,
        rule: 'Even-odd',
        order: 'Stroke first',
      }),
      out = node('geometryOut', { opacity: 0, width: 90, color: '#123456' });
    expect(out.values.style).toBe('As is');
    expect(createNode('geometryOut').values.width).toBe(2);
    wire(src, 'geometry', props, 'geometry');
    wire(node('color', { color: '#ffeedd' }), 'color', props, 'color');
    wire(node('color', { color: '#331177' }), 'color', props, 'stroke');
    wire(props, 'geometry', out, 'geometry');
    const r = at(3),
      g = shape(r, props);
    expect(r.issues.size).toBe(0);
    expect(r.images).toHaveLength(1);
    expect(r.images[0].parts[0].geometry).toBe(g);
    expect(g.paths[0].paint).toMatchObject({
      fill: '#ffeedd',
      stroke: '#331177',
      width: 2,
      fillOpacity: 0.45,
      strokeOpacity: 0.72,
      opacity: 0.63,
      dash: 11,
      gap: 5,
      dashOffset: -7,
      cap: 'square',
      join: 'miter',
      miter: 3,
      fillRule: 'evenodd',
      strokeFirst: true,
    });
    expect(shape(r, src).paths[0].paint).toBeUndefined();
    expect(shape(r, src).paths[0].points).toEqual(g.paths[0].points);
    out.values.style = 'Stroke';
    clearNodeCache();
    const override = at(3).images[0].parts[0].geometry!.paths[0].paint;
    expect(override?.fill).toBeUndefined();
    expect(override).toMatchObject({ stroke: '#ffedba', width: 90, opacity: 0 });
    expect(shape(at(3), props)).toEqual(g);
    out.values.style = 'As is';
    clearNodeCache();
    expect(at(3).images[0].parts[0].geometry).toEqual(g);
  });

  it('keeps separate styles through array, join, transform and the Fill & Stroke image and geometry sockets', () => {
    const { node, wire, at } = fixture();
    const a = node('paint', { style: 'Fill', color: '#09feac', opacity: 75 }),
      b = node('geometryProperties', { style: 'Stroke', stroke: '#ae4500', width: 5, opacity: 30 });
    wire(node('ellipse'), 'geometry', a, 'geometry');
    wire(node('line'), 'geometry', b, 'geometry');
    const join = node('join'),
      array = node('array', { count: 3 }),
      move = node('transform', { rotation: 42 }),
      passthrough = node('geometryProperties', { style: 'As is', x: 5, opacity: 0 });
    wire(a, 'geometry', join, 'a');
    wire(b, 'geometry', join, 'b');
    wire(join, 'geometry', array, 'geometry');
    wire(array, 'geometry', move, 'geometry');
    wire(move, 'geometry', passthrough, 'geometry');
    wire(passthrough, 'geometry', node('geometryOut'), 'geometry');
    wire(a, 'image', node('imageOut', { opacity: 55 }), 'image');
    const r = at(12),
      [timeline, img] = r.images;
    expect(img.parts[0].geometry).toBe(shape(r, a));
    expect(img.parts[0].opacity).toBe(0.55);
    const paths = timeline.parts[0].geometry!.paths;
    expect(paths).toHaveLength(6);
    for (const [i, p] of paths.entries()) expect(p.paint).toBe(shape(r, i % 2 ? b : a).paths[0].paint);
    expect(paths[0].paint).toMatchObject({ fill: '#09feac', opacity: 0.75 });
    expect(paths[1].paint).toMatchObject({ stroke: '#ae4500', width: 5, opacity: 0.3 });
    expect(paths[1].points[0]).toEqual([5, 0]);
  });

  it('keeps a layer’s keyed paint, rounded shape, no-fill and mask properties without mutating it', () => {
    const { l, node, wire, at } = fixture('shape');
    l.fill = '#17d2ee';
    l.strokeColor = '#ab8547';
    prop(l, 'round').v = 14;
    insertKey(l, 'stroke', 0, 2, 'Linear');
    insertKey(l, 'stroke', 10, 12, 'Linear');
    insertKey(l, 'opacity', 0, 80, 'Linear');
    insertKey(l, 'opacity', 10, 40, 'Linear');
    l.masks.push({ id: 'hole', kind: 'Ellipse', mode: 'Add' });
    for (const [k, v] of Object.entries({ holeop: 25, holew: 60, holeh: 40, holex: 15, holey: 7 }))
      prop(l, k).v = v;
    const original = copy(l);
    const src = node('layerPath', { layer: l.id, source: 'Shape' }),
      mask = node('layerPath', { layer: l.id, source: 'First mask' });
    wire(src, 'geometry', node('geometryOut'), 'geometry');
    const path = at(5).images[0].parts[0].geometry!.paths[0];
    expect(path.paint).toMatchObject({ fill: '#17d2ee', stroke: '#ab8547', width: 7, opacity: 0.6 });
    expect(path.points.length).toBeGreaterThan(4);
    expect(shape(at(10), src).paths[0].paint).toMatchObject({ width: 12, opacity: 0.4 });
    expect(shape(at(5), mask).paths[0]).toMatchObject({
      closed: true,
      paint: { opacity: 0.25, fill: '#ffffff' },
    });
    expect(shape(at(5), mask).paths[0].points[0]).toEqual([15, -13]);
    expect(l).toEqual(original);
    l.noFill = true;
    clearNodeCache();
    expect(shape(at(8), src).paths[0].paint?.fill).toBeUndefined();
    expect(shape(at(8), src).paths[0].paint?.stroke).toBe('#ab8547');
  });

  it('keeps ink color, pressure-independent brush width, stroke alpha and layer opacity for each cel stroke', () => {
    const { l, node, wire, at } = fixture('drawing');
    prop(l, 'opacity').v = 70;
    l.drawings![1].strokes = [
      {
        color: '#102050',
        w: 9,
        pts: [
          [0, 2],
          [1, 12],
        ],
        alpha: 0.4,
      },
      { color: '#554433', w: 2, pts: [[0, 0]], eraser: true },
      { color: '#ff5533', w: 4, pts: [[3, 7]] },
    ];
    l.cels!.push({ d: 0, f: 7 });
    wire(node('layerPath', { layer: l.id, source: 'Drawing' }), 'geometry', node('geometryOut'), 'geometry');
    const paths = at(5).images[0].parts[0].geometry!.paths;
    expect(paths).toHaveLength(2);
    expect(paths[0]).toMatchObject({
      closed: false,
      paint: { stroke: '#102050', width: 9, strokeOpacity: 0.4, opacity: 0.7 },
    });
    expect(paths[1]).toMatchObject({
      closed: false,
      paint: { stroke: '#ff5533', width: 4, strokeOpacity: 1, opacity: 0.7 },
    });
    expect(at(7).images[0].parts[0].geometry!.paths).toEqual([]);
  });

  it('does not resurrect transparent paints, zero-width strokes or open fills using generator defaults', () => {
    const { node, wire, at } = fixture();
    const src = node('line'),
      paint = node('geometryOut', {
        style: 'Fill & stroke',
        width: 0,
        strokeOpacity: 0,
        fillOpacity: -5,
        opacity: 137,
      });
    wire(src, 'geometry', paint, 'geometry');
    const first = at(2).images[0].parts[0].geometry!.paths[0];
    expect(pathPaint(first)).toMatchObject({ width: 0, strokeOpacity: 0, fillOpacity: 0, opacity: 1 });
    expect(pathPaint(shape(at(2), src).paths[0])).toMatchObject({ width: 2, stroke: '#ff8356' });
    expect(pathPaint({ closed: true, points: [], paint: {} })).toEqual({});
    expect(pathPaint(rectangle(10, 20).paths[0])).toMatchObject({ fill: '#ff8356' });
    paint.values.style = 'Fill';
    clearNodeCache();
    expect(pathPaint(at(3).images[0].parts[0].geometry!.paths[0]).stroke).toBeUndefined();
  });

  it('parks invalid drivers only while their style is off; hidden tabs still animate', () => {
    const { node, wire, at, graph } = fixture();
    const src = node('rectangle'),
      out = node('geometryOut'),
      color = node('color'),
      time = node('time');
    color.muted = true;
    wire(src, 'geometry', out, 'geometry');
    wire(color, 'color', out, 'stroke');
    wire(time, 'frame', out, 'fillOpacity');
    wire(time, 'frame', out, 'dashOffset');
    const before = copy(graph.links);
    expect(at(23).issues.size).toBe(0);
    expect(at(23).images[0].parts[0].geometry).toBe(shape(at(23), src));
    out.values.style = 'Fill';
    clearNodeCache();
    expect(at(23).issues.size).toBe(0);
    expect(at(23).images[0].parts[0].geometry!.paths[0].paint?.fillOpacity).toBe(0.23);
    out.values.style = 'Fill & stroke';
    clearNodeCache();
    // Bypassed color node: the stroke socket falls back to its default
    // paint instead of failing the whole geometryOut chain.
    expect(at(23).issues.size).toBe(0);
    expect(at(23).images[0].parts[0].geometry!.paths[0].paint?.stroke).toBe('#ffffff');
    color.muted = false;
    clearNodeCache();
    for (const f of [23, 41, 7])
      expect(at(f).images[0].parts[0].geometry!.paths[0].paint).toMatchObject({
        fillOpacity: f / 100,
        dashOffset: f,
        stroke: '#ff784b',
      });
    expect(graph.links).toEqual(before);
  });
});

describe('geometry properties edit vertices', () => {
  it('sizes a whole stream about its chosen pivot before independent scales, rotation and absolute placement', () => {
    const src = geometry([
      {
        closed: false,
        points: [
          [10, 12],
          [40, 12],
        ],
      },
      {
        closed: false,
        points: [
          [40, 32],
          [70, 32],
        ],
      },
    ]);
    const original = copy(src);
    expect(edit(src, {})).toBe(src);
    const a = edit(src, {
      sizeX: 120,
      sizeY: 100,
      scale: 50,
      scaleX: 200,
      scaleY: 50,
      rotation: 90,
      position: 'Place pivot',
      x: 7,
      y: -4,
      pivotX: 0,
      pivotY: 0,
    });
    const expected = [
      [7, -4],
      [7, 56],
      [-18, 56],
      [-18, 116],
    ];
    for (const [i, point] of a.paths.flatMap((p) => p.points).entries())
      for (const axis of [0, 1]) expect(point[axis]).toBeCloseTo(expected[i][axis]);
    expect(edit(src, { x: 5, y: -10, scaleX: -100 }).paths[0].points[0]).toEqual([75, 2]);
    expect(src).toEqual(original);
  });
  it('rounds corners with tangent arcs, respects open endpoints and can reverse and close a path', () => {
    const box = rectangle(40, 20);
    const p = edit(box, { round: 5, steps: 2 }).paths[0];
    expect(p.points).toHaveLength(12);
    expect(p.points[0]).toEqual([-20, expect.closeTo(-5, 8)]);
    expect(p.points[1][0]).toBeCloseTo(-15 - 5 / Math.sqrt(2));
    expect(p.points[2]).toEqual([-15, -10]);
    const open = edit(box, { closure: 'Open', direction: 'Reverse', round: 100, steps: 4 });
    expect(open.paths[0].closed).toBe(false);
    expect(open.paths[0].points[0]).toEqual([-20, 10]);
    expect(open.paths[0].points.at(-1)).toEqual([-20, -10]);
    expect(edit(open, { closure: 'Closed' }).paths[0].closed).toBe(true);
    expect(edit(box, { direction: 'Reverse' }).paths[0].points.slice(0, 2)).toEqual([
      [-20, -10],
      [-20, 10],
    ]);
  });
  it('trims by arc length, wraps only closed contours and resamples open sections including their ends', () => {
    const box = rectangle(20, 20);
    const edge = edit(box, { start: 75, end: 25 }).paths[0];
    expect(edge).toEqual({
      closed: false,
      points: [
        [-10, 10],
        [-10, -10],
        [10, -10],
      ],
    });
    expect(edit(box, { offset: 25 }).paths[0]).toMatchObject({
      closed: true,
      points: [
        [10, -10],
        [10, 10],
        [-10, 10],
        [-10, -10],
      ],
    });
    expect(edit(box, { start: 20, end: 20 }).paths).toEqual([]);
    const open = line(
      [
        [0, 0],
        [10, 0],
        [100, 0],
      ],
      false
    );
    expect(edit(open, { start: 20, end: 80, resample: 4 }).paths[0].points).toEqual([
      [20, 0],
      [40, 0],
      [60, 0],
      [80, 0],
    ]);
    expect(edit(open, { start: 75, end: 25 }).paths).toHaveLength(0);
    expect(edit(open, { start: 60, offset: 20 }).paths[0].points).toEqual([
      [80, 0],
      [100, 0],
    ]);
    expect(
      edit(
        line(
          [
            [0, 0],
            [0, 0],
          ],
          false
        ),
        { start: 50 }
      ).paths
    ).toEqual([]);
    expect(edit(geometry(), { x: 4, sizeY: 8 })).toEqual(geometry());
  });
  it('bounds dense geometry, respects all paths and keeps vertical lines finite with auto dimensions', () => {
    const src = geometry(Array.from({ length: 128 }, () => rectangle(20, 30).paths[0]));
    const r = edit(src, { round: 1e6, steps: 240, resample: 1e6, offset: 20 });
    expect(r.paths).toHaveLength(128);
    expect(r.paths.flatMap((p) => p.points)).toHaveLength(pointLimit);
    const vert = edit(
      line(
        [
          [0, 3],
          [0, 23],
        ],
        false
      ),
      { sizeX: 500, scaleX: 1000, resample: 5 }
    );
    expect(samplePath(vert, 0.5)).toMatchObject({ x: 0, y: 13, length: 20 });
    expect(edit(rectangle(10, 10), { resample: 1 }).paths[0].points).toHaveLength(3);
  });
  it('sends actual edited coordinates to Sample Path and Set Path for playback and baking', () => {
    const { node, wire, sc, group, l, at } = fixture('shape');
    const props = node('geometryProperties', {
        style: 'As is',
        sizeX: 200,
        position: 'Place pivot',
        y: 40,
        direction: 'Reverse',
        resample: 3,
      }),
      sample = node('sample', { factor: 0.25 });
    wire(node('line', { endX: 100 }), 'geometry', props, 'geometry');
    wire(node('time'), 'frame', props, 'x');
    wire(props, 'geometry', sample, 'geometry');
    wire(props, 'geometry', node('setPath', { layer: l.id, progress: 25 }), 'geometry');
    expect(at(18).images).toEqual([]);
    expect(at(18).values.get(sample.id)).toMatchObject({ x: 68, y: 40, length: 200 });
    expect(layerAt(l, sc, 18).path).toEqual([
      [118, 40],
      [18, 40],
      [-82, 40],
    ]);
    expect(bakeRange(sc, bakeTargets(sc, group, 18), 17, 18)).toBe(6);
    group.nodeGraph.disabled = true;
    clearNodeCache();
    expect(liveNumber(l, 'motionX', 17, sc)).toBe(67);
    expect(liveNumber(l, 'motionY', 18, sc)).toBe(40);
  });
});

describe('geometry controls and interchange', () => {
  it('shows the correct controls, anchors live cables to a tab and parks inactive ones at Style', () => {
    const n = createNode('geometryProperties', 32, 80);
    const quick = cardRows(n),
      tab = new Map<string, PaintPage>([[n.id, 'Transform']]);
    const port = (id: string) => portAt(n, { id: n.id, side: 'in', port: id }, tab);
    expect(quick.flatMap((r) => (r.part === 'input' ? [r.port.id] : []))).toEqual([
      'geometry',
      'color',
      'fillOpacity',
      'stroke',
      'width',
      'strokeOpacity',
      'opacity',
    ]);
    expect(cardHeight(n, tab)).toBeGreaterThan(cardHeight(n));
    expect(port('width')).toMatchObject({ x: 32, y: 80 + HEADER + PAD + 2.5 * ROW, parked: false });
    expect(port('x').y).toBe(80 + HEADER + PAD + 4.5 * ROW);
    n.values.style = 'As is';
    expect(port('width')).toMatchObject({ y: 80 + HEADER + PAD + 1.5 * ROW, parked: true });
    expect(activePaintPort(n, 'round')).toBe(true);
    expect(activePaintPort(n, 'opacity')).toBe(false);
    n.collapsed = true;
    expect(port('x').y).toBe(80 + HEADER / 2);
    const output = createNode('geometryOut');
    expect(cardRows(output).map((r) => r.part)).toEqual(['input', 'field', 'inherited']);
  });
  it('makes temporary room for taller tabs and older cards without rewriting saved coordinates', () => {
    const top = createNode('geometryOut', 0, 0),
      bottom = createNode('geometryOut', 0, 200),
      third = createNode('rectangle', 0, 400);
    const all = [top, bottom, third];
    expect(spacePaintCards(all)).toBe(all);
    top.values.style = 'Fill & stroke';
    const projected = spacePaintCards(all, new Map([[top.id, 'Details']]));
    expect(projected[1].y).toBeGreaterThan(cardHeight(top, new Map([[top.id, 'Details']])));
    expect(projected[2].y).toBeGreaterThan(projected[1].y + cardHeight(bottom));
    expect(all.map((n) => n.y)).toEqual([0, 200, 400]);
    top.values.style = 'As is';
    expect(spacePaintCards(all)).toBe(all);
  });
  it('upgrades v1 color wires and widths without changing existing Fill & Stroke nodes or duplicating connections', () => {
    for (const style of ['Fill', 'Stroke', 'Fill & stroke']) {
      const { graph, node, wire, at } = fixture();
      const src = node('rectangle'),
        swatch = node('color', { color: '#117722' }),
        out = node('geometryOut');
      out.values = { style, opacity: 70, color: '#22ff55', width: 13 };
      wire(src, 'geometry', out, 'geometry');
      wire(swatch, 'color', out, 'color');
      const old = node('paint');
      old.values = { style: 'Fill & stroke', color: '#357642', stroke: '#444555', width: 1 };
      wire(src, 'geometry', old, 'geometry');
      validateGraph(graph);
      upgradePaint(graph);
      validateGraph(graph);
      const once = copy(graph);
      upgradePaint(graph);
      expect(graph).toEqual(once);
      expect(graph.links).toHaveLength(style === 'Fill & stroke' ? 4 : 3);
      const paint = at(1).images[0].parts[0].geometry!.paths[0].paint!;
      expect(paint.fill).toBe(style === 'Stroke' ? undefined : '#117722');
      expect(paint.stroke).toBe(style === 'Fill' ? undefined : '#117722');
      expect(paint).toMatchObject({ width: 13, opacity: 0.7 });
      expect(shape(at(1), old).paths[0].paint).toMatchObject({ fill: '#357642', stroke: '#444555' });
    }
  });
  it('keeps old Fill open lines outlined and does not classify new As is outputs as legacy', () => {
    const { node, graph, wire, at } = fixture();
    const old = node('geometryOut'),
      modern = node('geometryOut');
    old.values = { color: '#1144ff' };
    const values = copy(modern.values);
    const input = node('line');
    wire(input, 'geometry', old, 'geometry');
    wire(input, 'geometry', modern, 'geometry');
    upgradePaint(graph);
    expect(at(5).images[0].parts[0].geometry!.paths[0].paint).toMatchObject({ width: 3, stroke: '#1144ff' });
    expect(modern.values).toEqual(values);
    expect(at(5).images[1].parts[0].geometry).toBe(shape(at(5), input));
  });
  it('accepts full dense property graphs and rejects malformed color and enum settings', () => {
    const { node, wire, graph } = fixture();
    const value = node('value'),
      col = node('color'),
      geo = node('rectangle'),
      vec = node('vec2Combine');
    const source = { geometry: geo, value, color: col, vec2: vec };
    for (let i = 0; i < 4; i++) {
      const props = node('geometryProperties');
      for (const p of catalog.geometryProperties.inputs) {
        const key = p.type as keyof typeof source;
        wire(source[key], key === 'vec2' ? 'result' : key, props, p.id);
      }
    }
    expect(graph.links.length).toBeGreaterThan(graph.nodes.length * 12);
    expect(() => validateGraph(copy(graph))).not.toThrow();
    const n = graph.nodes.at(-1)!;
    n.values.stroke = '#zzzzzz';
    expect(() => validateGraph(graph)).toThrow();
    n.values.stroke = '#327650';
    n.values.closure = 'invalid';
    expect(() => validateGraph(graph)).toThrow();
  });
});

describe('vector fx additions', () => {
  const squares = () =>
    geometry([
      { points: [[0, 0], [10, 0], [10, 10], [0, 10]], closed: true },
      { points: [[100, 0], [110, 0], [110, 10], [100, 10]], closed: true },
    ]);
  it('chamfers every corner flat', () => {
    const out = chamferGeometry(squares(), 3);
    expect(out.paths).toHaveLength(2);
    expect(out.paths[0].points).toHaveLength(8);
    expect(out.paths[0].points.some(([x, y]) => x === 10 && y === 10)).toBe(false);
  });
  it('explodes paths away from the stream centre', () => {
    const out = explodeGeometry(squares(), 10);
    expect(out.paths[0].points[0]).toEqual([-10, 0]);
    expect(out.paths[1].points[0]).toEqual([110, 0]);
  });
  it('sorts paths by centre, descending', () => {
    const out = sortGeometry(squares(), 'cx', true);
    expect(out.paths[0].points[0]).toEqual([100, 0]);
  });
  it('welds nearby points onto shared positions', () => {
    const src = geometry([
      { points: [[0, 0], [10, 0]], closed: false },
      { points: [[1, 1], [11, 1]], closed: false },
    ]);
    const out = weldGeometry(src, 4);
    expect(out.paths[1].points).toEqual([[0, 0], [10, 0]]);
  });
  it('splits paths at sharp corners only', () => {
    const src = geometry([{ points: [[0, 0], [10, 0], [10, 10]], closed: false }]);
    const out = splitCornersGeometry(src, 60);
    expect(out.paths).toHaveLength(2);
    expect(out.paths[0].points).toEqual([[0, 0], [10, 0]]);
    expect(out.paths[1].points).toEqual([[10, 0], [10, 10]]);
    expect(splitCornersGeometry(src, 120).paths).toHaveLength(1);
  });
  it('joins every point into one open path', () => {
    const out = pointsToPath(squares());
    expect(out.paths).toHaveLength(1);
    expect(out.paths[0].closed).toBe(false);
    expect(out.paths[0].points).toHaveLength(8);
  });
  it('honours horizontal width overrides with clamps', () => {
    const n = createNode('twist');
    expect(cardWidth(n)).toBe(WIDTH);
    n.w = 300;
    expect(cardWidth(n)).toBe(300);
    n.w = 40;
    expect(cardWidth(n)).toBe(150);
  });
});

describe('vector fx blur/shadow/glass batch', () => {
  const square = (x = 0, y = 0, s = 100) =>
    geometry([
      {
        points: [
          [x, y],
          [x + s, y],
          [x + s, y + s],
          [x, y + s],
        ],
        closed: true,
      },
    ]);
  it('soften tension 0 is a no-op and 1 snaps to neighbour midpoints', () => {
    const src = geometry([{ points: [[0, 0], [5, 3], [10, 0], [15, 3], [20, 0]], closed: false }]);
    expect(softenGeometry(src, 4, 0).paths[0].points).toEqual(src.paths[0].points);
    expect(softenGeometry(src, 1, 1).paths[0].points[1]).toEqual([5, 0]);
  });
  it('soften pulls jitter toward the straight line', () => {
    const src = geometry([{ points: [[0, 0], [5, 3], [10, 0], [15, 3], [20, 0]], closed: false }]);
    const out = softenGeometry(src, 12);
    expect(out.paths[0].points[1][1]).toBeLessThan(3);
    expect(out.paths[0].points[0]).toEqual([0, 0]);
  });
  it('drop shadow adds a black offset copy behind', () => {
    const out = dropShadowGeometry(square(), 10, 12, 0, 40);
    expect(out.paths).toHaveLength(2);
    expect(out.paths[0].paint?.fill).toBe('#000000');
    expect(out.paths[0].paint?.opacity).toBeCloseTo(0.4);
    expect(out.paths[0].points[0]).toEqual([10, 12]);
    expect(out.paths[1].points[0]).toEqual([0, 0]);
  });
  it('drop shadow takes a colour and spread, and keeps alpha exact', () => {
    const out = dropShadowGeometry(square(), 10, 12, 0, 40, '#3b82f6', 20);
    expect(out.paths[0].paint?.fill).toBe('#3b82f6');
    // Alpha rides on opacity alone (no fillOpacity squaring).
    expect(out.paths[0].paint?.opacity).toBeCloseTo(0.4);
    expect(out.paths[0].paint?.fillOpacity).toBeUndefined();
    // Spread grows the shape away from its centre.
    expect(out.paths[0].points[0][0]).toBeLessThan(10);
  });
  it('drop shadow blur builds a penumbra under a solid core', () => {
    const out = dropShadowGeometry(square(), 10, 12, 8, 40);
    expect(out.paths).toHaveLength(5);
    expect(out.paths[0].paint?.opacity ?? 1).toBeLessThan(out.paths[3].paint?.opacity ?? 0);
    expect(out.paths[3].paint?.opacity).toBeCloseTo(0.4);
    expect(out.paths[4].points[0]).toEqual([0, 0]);
  });
  it('drop shadow preserves stroke-only paint structure', () => {
    const src = geometry([
      { points: [[0, 0], [100, 0]], closed: false, paint: { stroke: '#ff0000', width: 4, strokeOpacity: 0.8 } },
    ]);
    const out = dropShadowGeometry(src, 5, 5, 0, 50);
    expect(out.paths[0].paint?.stroke).toBe('#000000');
    expect(out.paths[0].paint?.fill).toBeUndefined();
    expect(out.paths[0].paint?.strokeOpacity).toBeCloseTo(0.8);
    expect(out.paths[0].paint?.opacity).toBeCloseTo(0.5);
  });
  it('glass light angle steers the halo upward at 90 degrees', () => {
    const diagonal = glassGeometry(square(), 26, 6, 45, 100, 0).paths[0].points[0];
    const out = glassGeometry(square(), 26, 6, 90, 100, 0).paths[0].points[0];
    // Halo offset rotates from (-6,-6) to (0,-8.5): less x drift, more y rise.
    expect(out[0]).toBeGreaterThan(diagonal[0]);
    expect(out[1]).toBeLessThan(diagonal[1]);
  });
  it('glass adds pale and dark backing layers, rims and a face wash', () => {
    const out = glassGeometry(square(), 26, 6);
    // Halo, shade, rim light, rim shade, original, face wash.
    expect(out.paths).toHaveLength(6);
    expect(out.paths[0].paint?.fill).toBe('#ffffff');
    expect(out.paths[1].paint?.fill).toBe('#000000');
    expect(out.paths[2].paint?.stroke).toBe('#ffffff');
    expect(out.paths[2].paint?.fill).toBeUndefined();
    expect(out.paths[2].paint?.width).toBe(2);
    expect(out.paths[3].paint?.stroke).toBe('#000000');
    expect(out.paths[4].points[0]).toEqual([0, 0]);
    expect(out.paths[5].paint?.fill).toBe('#ffffff');
    expect(out.paths[5].paint?.opacity).toBeCloseTo(0.12);
  });
  it('glass rim 0 and face 0 reproduces the plain backing', () => {
    const out = glassGeometry(square(), 26, 6, 45, 100, 2, '#ffffff', 0, 0);
    expect(out.paths).toHaveLength(3);
    expect(out.paths[2].points[0]).toEqual([0, 0]);
  });
  it('glass tint recolours halo, rim and face wash', () => {
    const out = glassGeometry(square(), 26, 6, 45, 100, 0, '#99ccff', 20, 3);
    expect(out.paths[0].paint?.fill).toBe('#99ccff');
    expect(out.paths[2].paint?.stroke).toBe('#99ccff');
    expect(out.paths[2].paint?.width).toBe(3);
    expect(out.paths[5].paint?.fill).toBe('#99ccff');
    expect(out.paths[5].paint?.opacity).toBeCloseTo(0.2);
  });
  it('soften keep-corners spares a sharp turn while straight runs still relax', () => {
    const pts: [number, number][] = [];
    for (let x = 0; x <= 50; x += 10) pts.push([x, 0]);
    for (let y = 10; y <= 50; y += 10) pts.push([50, y]);
    for (let x = 60; x <= 100; x += 10) pts.push([x, 50]);
    const src = geometry([{ points: pts, closed: false }]);
    const corner = pts.findIndex(([x, y]) => x === 50 && y === 50);
    const kept = softenGeometry(src, 6, 0.5, 1).paths[0].points[corner];
    const melted = softenGeometry(src, 6, 0.5, 0).paths[0].points[corner];
    const keptDist = Math.hypot(kept[0] - 50, kept[1] - 50);
    const meltedDist = Math.hypot(melted[0] - 50, melted[1] - 50);
    // The corner barely moves when preserved, and melts far more without.
    expect(keptDist).toBeLessThan(6);
    expect(meltedDist).toBeGreaterThan(keptDist + 4);
  });
  it('glow alpha rides on opacity alone and tints toward the mix colour', () => {
    const src = geometry([
      { points: [[0, 0], [100, 0], [100, 100], [0, 100]], closed: true, paint: { fill: '#0000ff' } },
    ]);
    const out = glowGeometry(src, 18, 80, '#ff0000', 50, 0);
    expect(out.paths[0].paint?.opacity).toBeCloseTo(0.36);
    expect(out.paths[0].paint?.fillOpacity).toBeUndefined();
    expect(out.paths[0].paint?.fill).toBe('#800080');
    const flat = glowGeometry(square(), 18, 80, '#ff0000', 100, 0);
    expect(flat.paths[0].paint?.fill).toBe('#ff0000');
  });
  it('glow layers translucent expansions behind the original', () => {
    const out = glowGeometry(square(), 18, 80);
    expect(out.paths).toHaveLength(4);
    expect(out.paths[0].paint?.opacity ?? 1).toBeLessThan(0.5);
    expect(out.paths[3].points[0]).toEqual([0, 0]);
  });
  it('contour rings fade inward', () => {
    const out = contourGeometry(square(), 3, 10, 50);
    expect(out.paths[0].paint?.opacity).toBeCloseTo(0.5);
    expect(out.paths[2].paint?.opacity).toBeCloseTo(0.125);
  });
  it('contour adds inset rings', () => {
    const out = contourGeometry(square(), 3, 10);
    expect(out.paths).toHaveLength(3);
    expect(out.paths[0].points[0][0]).toBeGreaterThan(0);
  });
  it('pixelate snaps points to the grid', () => {
    const src = geometry([{ points: [[3, 7], [12, 9]], closed: false }]);
    expect(pixelateGeometry(src, 8).paths[0].points).toEqual([[0, 8], [16, 8]]);
  });
  it('gradient scale grades across the extent', () => {
    const src = geometry([{ points: [[0, 0], [100, 0]], closed: false }]);
    const out = gradientScaleGeometry(src, 0, 50, 150, 0, 0);
    expect(out.paths[0].points[1]).toEqual([150, 0]);
  });
  it('variable stroke grades segment widths', () => {
    const src = geometry([{ points: [[0, 0], [100, 0]], closed: false }]);
    const out = variableStrokeGeometry(src, 1, 9, 4);
    expect(out.paths).toHaveLength(4);
    const widths = out.paths.map((p) => p.paint?.width ?? 0);
    expect(widths[0]).toBe(1);
    expect(widths[3]).toBe(9);
    expect(widths[1]).toBeGreaterThan(widths[0]);
    expect(widths[2]).toBeLessThan(widths[3]);
  });
  it('echo growth scales copies along the trail', () => {
    const out = echoGeometry(square(), 3, 10, 0, 70, 50, 0);
    // Farthest copy: grown 150% and stepped +30, so its first point
    // lands well left of the pure translation (+30).
    expect(out.paths[0].points[0][0]).toBeLessThan(0);
  });
  it('echo trails fading copies behind', () => {
    const out = echoGeometry(square(), 3, 10, 0, 70);
    expect(out.paths).toHaveLength(4);
    expect(out.paths[3].points[0]).toEqual([0, 0]);
    expect(out.paths[0].points[0][0]).toBe(30);
  });
  it('accounts tall gizmo pose rows in card height', () => {
    const xyz = createNode('gizmoXYZ');
    expect(rowHeights(xyz)).toContain(110);
    const dial = createNode('gizmoDial');
    expect(rowHeights(dial)).toContain(74);
    const heights = rowHeights(xyz);
    expect(cardHeight(xyz)).toBe(HEADER + PAD * 2 + heights.reduce((a, b) => a + b, 0) + (cardRows(xyz).length ? 0 : 0) * ROW);
  });
});

describe('vector fx blur/gradient/glass batch two', () => {
  const square = (x = 0, y = 0, s = 100) =>
    geometry([
      {
        points: [
          [x, y],
          [x + s, y],
          [x + s, y + s],
          [x, y + s],
        ],
        closed: true,
      },
    ]);
  it('bevel adds light and shade side copies', () => {
    const out = bevelGeometry(square(), 2, 80);
    expect(out.paths).toHaveLength(3);
    expect(out.paths[0].paint?.fill).toBe('#ffffff');
    expect(out.paths[0].points[0][0]).toBeCloseTo(-2);
    expect(out.paths[0].points[0][1]).toBeCloseTo(-2);
    expect(out.paths[1].paint?.fill).toBe('#000000');
    expect(out.paths[2].points[0]).toEqual([0, 0]);
  });
  it('bevel light angle steers the highlight side', () => {
    const out = bevelGeometry(square(), 2, 80, 0);
    expect(out.paths[0].points[0][0]).toBeCloseTo(-2.828, 3);
    expect(out.paths[0].points[0][1]).toBeCloseTo(0, 3);
  });
  it('gradient trail grades copy colours', () => {
    const out = gradientTrailGeometry(square(), 2, 10, 0, '#000000', '#ffffff');
    expect(out.paths).toHaveLength(3);
    expect(out.paths[0].paint?.stroke).toBe('#ffffff');
    expect(out.paths[1].paint?.stroke).toBe('#808080');
  });
  it('motion blur fade 0 keeps a uniform trail', () => {
    const out = motionBlurGeometry(square(), 0, 60, 2, 0, 0);
    expect(out.paths[0].paint?.opacity).toBeCloseTo(1);
    const classic = motionBlurGeometry(square(), 0, 60, 2, 0, 100);
    expect(classic.paths[0].paint?.opacity).toBeCloseTo(1 / 3);
  });
  it('motion blur smears copies along the direction', () => {
    const out = motionBlurGeometry(square(), 0, 60, 2, 0);
    expect(out.paths).toHaveLength(3);
    expect(out.paths[0].points[0]).toEqual([60, 0]);
    expect(out.paths[2].points[0]).toEqual([0, 0]);
  });
  it('zoom burst blur softens distant copies', () => {
    const out = zoomBurstGeometry(square(), 2, 50, 70, 0, 0, 8);
    expect(out.paths[0].points[1][1]).toBeGreaterThan(0);
  });
  it('zoom burst scales copies about the centre', () => {
    const out = zoomBurstGeometry(square(), 2, 50, 70, 0, 0);
    expect(out.paths).toHaveLength(3);
    expect(out.paths[0].points[1]).toEqual([200, 0]);
  });
  it('stroke to fill makes a filled band', () => {
    const src = geometry([
      { points: [[0, 0], [100, 0], [100, 100], [0, 100]], closed: true, paint: { stroke: '#ff0000', width: 6 } },
    ]);
    const out = strokeToFillGeometry(src, 6);
    expect(out.paths).toHaveLength(1);
    expect(out.paths[0].closed).toBe(true);
    expect(out.paths[0].paint?.fill).toBe('#ff0000');
    expect(out.paths[0].paint?.stroke).toBeUndefined();
    expect(out.paths[0].points).toHaveLength(8);
  });
  it('bulge magnifies near the centre', () => {
    const src = geometry([{ points: [[10, 0], [100, 0]], closed: false }]);
    const out = bulgeGeometry(src, 100, 100, 0, 0);
    expect(out.paths[0].points[0][0]).toBeGreaterThan(15);
  });
  it('ripple offsets by a radial sine', () => {
    const src = geometry([{ points: [[25, 0], [26, 0]], closed: false }]);
    const out = rippleGeometry(src, 10, 100, 0, 0, 0);
    expect(out.paths[0].points[0][0]).toBeCloseTo(35, 5);
  });
  it('halftone replaces outlines with dots', () => {
    const out = halftoneGeometry(square(), 25, 5, 0);
    expect(out.paths.length).toBeGreaterThanOrEqual(4);
    expect(out.paths[0].closed).toBe(true);
    expect(out.paths[0].paint?.fill).toBeDefined();
  });
  it('gradient stroke grades segment colours', () => {
    const src = geometry([{ points: [[0, 0], [100, 0]], closed: false }]);
    const out = gradientStrokeGeometry(src, '#000000', '#ffffff', 4);
    expect(out.paths).toHaveLength(4);
    expect(out.paths[0].paint?.stroke).toBe('#000000');
    expect(out.paths[3].paint?.stroke).toBe('#ffffff');
    expect(out.paths[1].paint?.stroke).toBe('#555555');
  });
  it('long shadow extrudes stepped copies', () => {
    const out = longShadowGeometry(square(), 50, 0, 5, 30);
    expect(out.paths).toHaveLength(6);
    expect(out.paths[0].paint?.fill).toBe('#000000');
    expect(out.paths[5].points[0]).toEqual([0, 0]);
  });
  it('long shadow fades along its length and can stay crisp', () => {
    const out = longShadowGeometry(square(), 50, 0, 5, 30, '#112233', 100, 0);
    expect(out.paths).toHaveLength(6);
    expect(out.paths[0].paint?.fill).toBe('#112233');
    expect(out.paths[0].paint?.opacity).toBeCloseTo(0);
    expect(out.paths[4].paint?.opacity).toBeCloseTo(0.24);
    expect(out.paths[0].points[0]).toEqual([50, 0]);
  });
  it('convex hull wraps the whole stream or each path', () => {
    const two = geometry([...square().paths, ...square(300, 0).paths]);
    const whole = convexHullGeometry(two, false);
    expect(whole.paths).toHaveLength(1);
    expect(whole.paths[0].closed).toBe(true);
    const each = convexHullGeometry(two, true);
    expect(each.paths).toHaveLength(2);
  });
});

describe('inner shadow matte spread', () => {
  it('dilates a single pixel into a 3x3 block', () => {
    const a = new Uint8ClampedArray(25);
    a[12] = 255;
    const out = spreadMatte(a, 5, 5, 1);
    expect(out[12]).toBe(255);
    expect(out[6]).toBe(255);
    expect(out[18]).toBe(255);
    expect(out[0]).toBe(0);
  });
  it('erodes a solid matte from the edges', () => {
    const a = new Uint8ClampedArray(25).fill(255);
    const out = spreadMatte(a, 5, 5, -1);
    expect(out[12]).toBe(255);
    expect(out[0]).toBe(0);
    expect(out[2]).toBe(0);
  });
  it('spread of zero is a no-op', () => {
    const a = new Uint8ClampedArray([1, 2, 3, 4]);
    expect(spreadMatte(a, 2, 2, 0)).toBe(a);
  });
});

describe('surface, mesh, instance and path batch', () => {
  const square = (x = 0, y = 0, s = 100) =>
    geometry([
      {
        points: [
          [x, y],
          [x + s, y],
          [x + s, y + s],
          [x, y + s],
        ],
        closed: true,
      },
    ]);
  const twoTris = () =>
    geometry([
      { points: [[0, 0], [10, 0], [0, 10]], closed: true },
      { points: [[10, 0], [10, 10], [0, 10]], closed: true },
    ]);
  it('surface fill overrides fill paint', () => {
    const out = surfaceFillGeometry(square(), '#ff0000', 50);
    expect(out.paths[0].paint?.fill).toBe('#ff0000');
    expect(out.paths[0].paint?.fillOpacity).toBe(0.5);
  });
  it('gradient bands slice a surface into coloured stripes', () => {
    const out = gradientBandsGeometry(square(), '#000000', '#ffffff', 4, 0);
    expect(out.paths.length).toBeGreaterThanOrEqual(3);
    expect(out.paths[0].paint?.fill).not.toBe(out.paths[out.paths.length - 1].paint?.fill);
    expect(out.paths.every((p) => p.closed)).toBe(true);
  });
  it('delaunay mesh triangulates a point set', () => {
    const src = geometry([{ points: [[0, 0], [100, 0], [100, 100], [0, 100], [50, 50]], closed: false }]);
    const out = delaunayMesh(src);
    expect(out.paths.length).toBeGreaterThanOrEqual(3);
    expect(out.paths.every((p) => p.points.length === 3 && p.closed)).toBe(true);
  });
  it('mesh wireframe dedupes shared edges', () => {
    expect(meshEdgesGeometry(twoTris()).paths).toHaveLength(5);
  });
  it('mesh outline keeps only boundary edges', () => {
    expect(meshOutlineGeometry(twoTris()).paths).toHaveLength(4);
  });
  it('subdivide splits triangles by midpoints', () => {
    const out = subdivideMeshGeometry(twoTris(), 1);
    expect(out.paths).toHaveLength(8);
  });
  it('smooth mesh pulls shared vertices inward', () => {
    const src = geometry([
      { points: [[0, 0], [20, 0], [10, 4]], closed: true },
      { points: [[0, 0], [10, 4], [0, 20]], closed: true },
    ]);
    const out = smoothMeshGeometry(src, 4);
    expect(out.paths[0].points[2][1]).toBeGreaterThan(4);
  });
  it('displace mesh keeps shared vertices glued', () => {
    const out = displaceMeshGeometry(twoTris(), 3, 7);
    const a = out.paths[0].points[1],
      b = out.paths[1].points[0];
    expect(a).toEqual(b);
    expect(a).not.toEqual([10, 0]);
  });
  it('mesh gradient colours triangles across the extent', () => {
    const out = meshGradientGeometry(square(), '#000000', '#ffffff', 0, 0);
    const fills = out.paths.map((p) => p.paint?.fill);
    expect(new Set(fills).size).toBeGreaterThan(1);
    expect(fills.every(Boolean)).toBe(true);
  });
  it('instance fill stamps a lattice inside the area', () => {
    const motif = geometry([{ points: [[0, 0], [10, 0], [10, 10], [0, 10]], closed: true }]);
    const out = instanceFillGeometry(motif, square(), 25, 100);
    expect(out.paths.length).toBeGreaterThanOrEqual(8);
  });
  it('instances in shape scatter seeded stamps', () => {
    const motif = geometry([{ points: [[0, 0], [10, 0], [0, 10]], closed: true }]);
    const out = instancesInShapeGeometry(motif, square(), 5, 3, 100, false);
    expect(out.paths).toHaveLength(5);
  });
  it('mirrored grid flips alternate columns', () => {
    const src = geometry([{ points: [[0, 0], [10, 0]], closed: false }]);
    const out = instanceMirrorGridGeometry(src, 3, 1, 50, 0);
    expect(out.paths).toHaveLength(3);
    expect(out.paths[1].points).toEqual([
      [60, 0],
      [50, 0],
    ]);
  });
  it('join paths chains matching endpoints', () => {
    const src = geometry([
      { points: [[0, 0], [10, 0]], closed: false },
      { points: [[11, 0], [20, 0]], closed: false },
      { points: [[30, 5], [40, 5]], closed: false },
    ]);
    const out = joinPathsGeometry(src, 2);
    expect(out.paths).toHaveLength(2);
    expect(out.paths[0].points).toHaveLength(3);
  });
  it('break paths splits into segments', () => {
    const out = breakPathsGeometry(square());
    expect(out.paths).toHaveLength(4);
    expect(out.paths.every((p) => !p.closed && p.points.length === 2)).toBe(true);
  });
  it('spline through points interpolates its points', () => {
    const src = geometry([{ points: [[0, 0], [10, 10], [20, 0]], closed: false }]);
    const out = splineThroughGeometry(src, 8);
    expect(out.paths[0].points.some(([x, y]) => x === 10 && y === 10)).toBe(true);
  });
  it('close paths closes open outlines', () => {
    const src = geometry([{ points: [[0, 0], [10, 0], [10, 10]], closed: false }]);
    expect(closePathsGeometry(src).paths[0].closed).toBe(true);
  });
  it('sine wave reaches its amplitude', () => {
    const out = sineGeometry(100, 10, 100, 0, 0, 0);
    const peak = Math.max(...out.paths[0].points.map((p) => p[1]));
    expect(peak).toBeGreaterThan(9);
  });
  it('zigzag alternates around the baseline', () => {
    const out = zigzagGeometry(100, 10, 2, 0, 5);
    const ys = out.paths[0].points.map((p) => p[1]);
    expect(Math.max(...ys)).toBe(15);
    expect(Math.min(...ys)).toBe(-5);
  });
  it('bézier passes through its midpoint', () => {
    const out = bezierGeometry(0, 0, 0, 50, 100, 50, 100, 0, 16);
    expect(out.paths[0].points[0]).toEqual([0, 0]);
    const [mx, my] = out.paths[0].points[8];
    expect(mx).toBeCloseTo(50, 5);
    expect(my).toBeCloseTo(37.5, 5);
  });
  it('rounded rectangle spans its box with arc corners', () => {
    const out = roundedRectGeometry(0, 0, 100, 50, 20);
    const pts = out.paths[0].points;
    expect(out.paths[0].closed).toBe(true);
    expect(Math.min(...pts.map((p) => p[0]))).toBeCloseTo(0, 5);
    expect(Math.max(...pts.map((p) => p[0]))).toBeCloseTo(100, 5);
    expect(pts.length).toBeGreaterThan(8);
  });
  it('concentric rings step outward', () => {
    const out = ringsGeometry(0, 0, 3, 50, 20, 0.5);
    expect(out.paths).toHaveLength(3);
    const top = Math.max(...out.paths[0].points.map((p) => p[1]));
    expect(top).toBeCloseTo(25, 5);
  });
});

describe('surface, mesh, instance and path batch two', () => {
  const square = (x = 0, y = 0, s = 100) =>
    geometry([
      {
        points: [
          [x, y],
          [x + s, y],
          [x + s, y + s],
          [x, y + s],
        ],
        closed: true,
      },
    ]);
  const twoTris = () =>
    geometry([
      { points: [[0, 0], [10, 0], [0, 10]], closed: true },
      { points: [[10, 0], [10, 10], [0, 10]], closed: true },
    ]);
  it('crosshatch doubles the hatch directions', () => {
    const single = hatchFill(square(), 12, 45);
    const both = crosshatchGeometry(square(), 12, 45);
    expect(both.paths.length).toBeGreaterThan(single.paths.length);
  });
  it('layered fill stacks inset filled surfaces', () => {
    const out = layeredFillGeometry(square(), '#ff0000', 3, 10);
    expect(out.paths).toHaveLength(3);
    expect(out.paths.every((p) => p.closed && p.paint?.fill === '#ff0000')).toBe(true);
  });
  it('voronoi cells partition the bounds', () => {
    const src = geometry([{ points: [[10, 10], [90, 10], [50, 90]], closed: false }]);
    const out = voronoiGeometry(src, 0);
    expect(out.paths).toHaveLength(3);
    expect(out.paths.every((p) => p.closed)).toBe(true);
  });
  it('grid mesh triangulates a structured grid', () => {
    const out = gridMeshGeometry(4, 3, 400, 300, 0, 160, 0, 0);
    expect(out.paths).toHaveLength(24);
    expect(out.paths.every((p) => p.points.length === 3)).toBe(true);
  });
  it('mesh dual joins neighbouring centroids', () => {
    expect(meshDualGeometry(twoTris()).paths).toHaveLength(5);
  });
  it('polygon triangulate keeps faces inside a concave ring', () => {
    const src = geometry([
      {
        points: [
          [0, 0],
          [100, 0],
          [100, 50],
          [50, 50],
          [50, 100],
          [0, 100],
        ],
        closed: true,
      },
    ]);
    const out = polygonTriangulateGeometry(src);
    expect(out.paths.length).toBeGreaterThanOrEqual(2);
    expect(out.paths.every((p) => p.points.length === 3)).toBe(true);
  });
  it('mesh centroids mark every face', () => {
    expect(meshCentroidsGeometry(twoTris(), 8).paths).toHaveLength(4);
  });
  it('alternating instances flip every other stamp', () => {
    const src = geometry([{ points: [[0, 0], [10, 0]], closed: false }]);
    const along = geometry([{ points: [[0, 0], [100, 0]], closed: false }]);
    const out = instancesAlternatingGeometry(src, along, 3, false);
    expect(out.paths).toHaveLength(3);
    expect(out.paths[1].points).toEqual([
      [55, 0],
      [45, 0],
    ]);
  });
  it('mirrored ring orbits mirrored stamps', () => {
    const src = geometry([{ points: [[0, 0], [10, 0]], closed: false }]);
    const out = mirroredRingGeometry(src, 4, 100, 0, 0);
    expect(out.paths).toHaveLength(4);
    expect(out.paths[0].points).toEqual([
      [95, 0],
      [105, 0],
    ]);
  });
  it('instance extrude tapers stacked copies', () => {
    const out = instanceExtrudeGeometry(square(), 2, 10, 0, 50);
    expect(out.paths).toHaveLength(3);
    const width = (i: number) => {
      const xs = out.paths[i].points.map((p) => p[0]);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(width(2)).toBeLessThan(width(0));
  });
  it('bridge paths draws one continuous line', () => {
    const src = geometry([
      { points: [[0, 0], [10, 0]], closed: false },
      { points: [[20, 5], [30, 5]], closed: false },
    ]);
    const out = bridgePathsGeometry(src);
    expect(out.paths).toHaveLength(1);
    expect(out.paths[0].points).toHaveLength(4);
  });
  it('extend paths grows and trims ends', () => {
    const src = geometry([{ points: [[0, 0], [10, 0]], closed: false }]);
    expect(extendPathsGeometry(src, 5).paths[0].points).toEqual([
      [-5, 0],
      [15, 0],
    ]);
    expect(extendPathsGeometry(src, -3).paths[0].points).toEqual([
      [3, 0],
      [7, 0],
    ]);
  });
  it('clip box cuts paths at the rectangle', () => {
    const src = geometry([{ points: [[-10, 0], [110, 0]], closed: false }]);
    const out = clipBoxGeometry(src, 0, -10, 100, 20);
    expect(out.paths[0].points).toEqual([
      [0, 0],
      [100, 0],
    ]);
  });
  it('bounds path outlines the stream', () => {
    const out = boundsPathGeometry(square(10, 10, 100), 5);
    const xs = out.paths[0].points.map((p) => p[0]);
    expect(Math.min(...xs)).toBe(5);
    expect(Math.max(...xs)).toBe(115);
  });
  it('lissajous reaches its size', () => {
    const out = lissajousGeometry(3, 2, 100, 0, 0, 0);
    expect(Math.max(...out.paths[0].points.map((p) => Math.abs(p[0])))).toBeGreaterThan(90);
  });
  it('rose reaches its radius', () => {
    const out = roseGeometry(3, 100, 0, 0);
    expect(Math.max(...out.paths[0].points.map(([x, y]) => Math.hypot(x, y)))).toBeGreaterThan(95);
  });
  it('random walk is seeded and deterministic', () => {
    const a = randomWalkGeometry(10, 10, 90, 5, 0, 0);
    const b = randomWalkGeometry(10, 10, 90, 5, 0, 0);
    expect(a.paths[0].points).toHaveLength(11);
    expect(a.paths[0].points).toEqual(b.paths[0].points);
  });
});
