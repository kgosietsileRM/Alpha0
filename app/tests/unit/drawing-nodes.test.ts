import { describe, expect, it } from 'vitest';
import { toolIds, tools, isInk } from '@/ink/tools';
import { catalog as extended, graphs } from '@/art/catalog';
import { extent, center } from '@/art/geometry';
import { catalog } from '@/nodes/catalog';
import { drawingNodes, drawingTools, drawingSpec, drawKind, type DrawTool } from '@/nodes/draw/catalog';
import { drawingNode } from '@/nodes/draw/evaluate';
import { handleModel } from '@/nodes/draw/handles';
import { pictureOf, poly, wave } from '@/nodes/draw/flow';
import { cardRows, cardHeight, portAt, rowHeights, HEADER, PAD, ROW } from '@/nodes/layout';
import { geometry, rectangle, pointLimit, pathLimit, transformGeometry } from '@/nodes/geometry';
import { createNode, validateGraph, loadGraph } from '@/nodes/graph';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import type { Signals, Geometry, Picture } from '@/nodes/types';
import { copy } from '@/model/math';
import { fixture } from './nodeFixture';

const shape = rectangle(172, 146);
shape.paths[0].paint = { fill: '#2288cc', stroke: '#ffaa00', width: 7 };
const other = transformGeometry(rectangle(164, 150), 112, 49, 15, 1);
const guide = geometry([wave()]);
const image = pictureOf(shape);
function run(tool: DrawTool, inputs: Signals = {}, values: Record<string, string | number> = {}) {
  const kind = drawKind(tool),
    node = createNode(kind);
  Object.assign(node.values, values);
  return drawingNode(drawingNodes[kind], node, { ...node.values, ...inputs }, 800, 600);
}
function geo(s: Signals) {
  return s.geometry as Geometry;
}

describe('Drawing is an independent, procedural Add Node family', () => {
  it('matches both shelves, provides a unique saved kind per tool and reachable controls on every page', () => {
    expect(drawingTools).toEqual([...toolIds, ...Object.keys(extended)]);
    expect(Object.keys(drawingNodes)).toHaveLength(130);
    expect(new Set(Object.values(drawingNodes).map((d) => d.title)).size).toBe(130);
    expect(Object.values(drawingNodes).filter((n) => n.vector)).toHaveLength(95);
    expect(Object.values(drawingNodes).filter((n) => n.pixel)).toHaveLength(63);
    for (const tool of drawingTools) {
      const kind = drawKind(tool),
        n = createNode(kind),
        spec = drawingSpec(kind)!;
      expect(spec).toBe(catalog[kind]);
      expect(spec.title).toBe(isInk(tool) ? tools[tool].name : extended[tool].name);
      expect(spec.category).toBe('Create');
      expect(spec.inputs.length).toBeGreaterThan(0);
      expect(spec.pages.flatMap((p) => p.keys).sort()).toEqual(
        [...spec.inputs, ...spec.controls].map((p) => p.id).sort()
      );
      for (const page of spec.pages) {
        const tabs = new Map([[n.id, page.name]]),
          rows = cardRows(n, tabs);
        expect(
          rows
            .filter((row) => row.part === 'input' || row.part === 'field')
            .map((r) => (r.part === 'field' ? r.field.id : r.part === 'input' ? r.port.id : ''))
        ).toEqual(page.keys);
        for (const p of spec.inputs) {
          const index = rows.findIndex((row) => row.part === 'input' && row.port.id === p.id);
          const position = portAt(n, { id: n.id, port: p.id, side: 'in' }, tabs);
          expect(position.parked).toBe(false);
          const heights = rowHeights(n, tabs);
          const at = Math.max(0, index);
          expect(position.y).toBe(
            HEADER +
              PAD +
              heights.slice(0, at).reduce((a, b) => a + b, 0) +
              (heights[at] ?? ROW) / 2
          );
        }
        for (const p of spec.outputs)
          expect(portAt(n, { id: n.id, port: p.id, side: 'out' }, tabs).y).toBeLessThan(
            cardHeight(n, tabs) - ROW * 3
          );
      }
    }
  });
  it('evaluates every tool with compatible sources, bounded geometry and no mutations of shared art', () => {
    const before = JSON.stringify({ shape, other, guide, image });
    for (const t of drawingTools) {
      const inlets: Signals = {
        geometry: shape,
        other,
        guide,
        plane: shape,
        image,
        old: image,
        tile: image,
        mask: image,
      };
      if (t === 'wand') delete inlets.image;
      const result = run(t, inlets);
      for (const p of drawingNodes[drawKind(t)].outputs) {
        const v = result[p.id];
        expect(v, `${t}.${p.id}`).toBeDefined();
        if (p.type === 'geometry') {
          const g = v as Geometry;
          expect(g.type, t).toBe('geometry');
          expect(g.paths.length, t).toBeGreaterThan(0);
          expect(g.paths.length).toBeLessThanOrEqual(pathLimit);
          const pts = g.paths.flatMap((p) => p.points);
          expect(
            pts.every((p) => p.every(Number.isFinite)),
            t
          ).toBe(true);
          expect(pts.length).toBeLessThanOrEqual(pointLimit);
        } else if (p.type === 'image') expect((v as Picture).parts.length, t).toBeGreaterThan(0);
        else if (p.type === 'value') expect(Number.isFinite(v), t).toBe(true);
        else if (p.type === 'vec2' || p.type === 'vec3') {
          const vec = v as { type: string; x: number; y: number };
          expect(vec.type, t).toBe(p.type);
          expect(Number.isFinite(vec.x) && Number.isFinite(vec.y), t).toBe(true);
        } else if (p.type === 'table') {
          const tbl = v as { type: string; rows: unknown[] };
          expect(tbl.type, t).toBe('table');
          expect(Array.isArray(tbl.rows), t).toBe(true);
        } else if (p.type === 'points') {
          const pts = v as { type: string; strokes: unknown[] };
          expect(pts.type, t).toBe('points');
          expect(Array.isArray(pts.strokes), t).toBe(true);
        } else expect(typeof v, t).toBe('string');
      }
      expect(JSON.stringify({ shape, other, guide, image }), t).toBe(before);
    }
  });
  it('evaluates unconnected sources for editing but does not route, replace or serialize render jobs', () => {
    const { node, wire, graph, at, l } = fixture();
    const art = node('drawStar'),
      stroke = node('drawPaintbrush'),
      brush = node('drawPxBrush'),
      asset = node('media', { layer: l.id });
    wire(art, 'geometry', stroke, 'geometry');
    wire(stroke, 'geometry', brush, 'geometry');
    wire(asset, 'image', brush, 'image');
    const frame = at(5);
    expect(frame.issues.size).toBe(0);
    expect((frame.values.get(brush.id)?.image as Picture).parts[0].drawing?.sources.image.parts[0].id).toBe(
      l.id
    );
    expect(frame.images).toEqual([]);
    expect(frame.replaceImage.size).toBe(0);
    expect(frame.patches.size).toBe(0);
    expect(frame.drivers).toEqual([]);
    const saved = JSON.stringify(graph);
    expect(saved).not.toContain('drawing');
    const g = JSON.parse(saved);
    loadGraph(g);
    expect(g).toEqual(graph);
  });
  it('only follows image dependencies to replace source layers when the output is connected and on', () => {
    const { node, l, wire, graph, sc, group } = fixture();
    const src = node('media', { layer: l.id }),
      brush = node('drawPxBrush'),
      eraser = node('drawEraser'),
      mask = node('drawOvalSelect'),
      out = node('imageOut', { route: 'Replace sources' });
    wire(src, 'image', brush, 'image');
    wire(brush, 'image', eraser, 'image');
    wire(mask, 'mask', eraser, 'mask');
    wire(eraser, 'image', out, 'image');
    const result = () => evaluateGraph(compileGraph(sc, group), 1, { read: () => 0 });
    expect(result().images.length).toBe(1);
    expect([...result().replaceImage]).toEqual([l.id]);
    out.values.route = 'Add to scene';
    expect(result().replaceImage.size).toBe(0);
    out.muted = true;
    expect(result().images).toHaveLength(0);
    delete out.muted;
    eraser.muted = true;
    // Bypassed eraser: its image input passes straight through to the
    // output instead of failing the chain with an upstream error.
    expect(result().issues.get(out.id)).toBeUndefined();
    expect(result().images.length).toBe(1);
    graph.links.pop();
    expect(result().images).toHaveLength(0);
  });
  it('resolves wired shape controls, paint and time in reverse card order, with no hidden tab bypass', () => {
    const { node, wire, at, graph } = fixture();
    const out = node('geometryOut'),
      star = node('drawStar', { tips: 5, radius: 64, rotation: 0 }),
      clock = node('time'),
      val = node('value', { number: 8.7 }),
      src = node('drawSample'),
      rect = node('drawRectangle', { color: '#3188f2', opacity: 50 });
    wire(clock, 'frame', star, 'x');
    wire(val, 'value', star, 'tips');
    wire(rect, 'geometry', src, 'geometry');
    wire(src, 'color', star, 'color');
    wire(star, 'geometry', out, 'geometry');
    validateGraph(graph);
    const early = at(8),
      late = at(45);
    expect(early.issues).toEqual(new Map());
    expect(early.inputs.get(star.id)?.tips).toBe(9);
    expect(early.values.get(src.id)).toMatchObject({ color: '#3188f2', alpha: 50, r: 49, g: 136, b: 242 });
    const a = early.images[0].parts[0].geometry!.paths[0],
      b = late.images[0].parts[0].geometry!.paths[0];
    expect(a.points).toHaveLength(18);
    expect(a.paint?.fill).toEqual('#3188f2');
    expect(b.points[0][0] - a.points[0][0]).toBeCloseTo(37);
  });
  it('uses the real Bézier handles, parametric forms, pressure profiles and repeatable symbol distributions', () => {
    const path = geo(run('pen')).paths[0];
    expect(path.points.length).toBeGreaterThan(12);
    expect(path.points[0]).toEqual([-160, 65]);
    expect(path.points.at(-1)).toEqual([160, -65]);
    expect(geo(run('pen', { ay: 515 })).paths[0].points).not.toEqual(path.points);
    const closed = geo(run('curvature', { points: '0,0 50,0 0,50', closed: 1 }));
    expect(closed.paths[0].closed).toBe(true);
    expect(geo(run('star', { tips: 70000 })).paths[0].points.length).toBe(2000);
    expect(geo(run('grid', { cols: 4, rows: 4 })).paths).toHaveLength(7);
    expect(geo(run('paintbrush', { pressure: 8 }))).not.toEqual(geo(run('paintbrush')));
    expect(geo(run('blob', {}, { mirror: 'Both' })).paths.length).toBe(4);
    const spread = geo(run('spray', { count: 6, seed: 7 }));
    expect(spread.paths.length).toBe(6);
    expect(spread).toEqual(geo(run('spray', { count: 6, seed: 7 })));
    expect(spread).not.toEqual(geo(run('spray', { count: 6, seed: 8 })));
    const along = geo(run('along', { guide, count: 3, align: 0 }));
    expect(center(extent(along.paths[1].points))[0]).toBeCloseTo(0, 0);
  });
  it('edits individual contours, regions and anchors without overwriting the parent path', () => {
    const original = copy(shape);
    expect(geo(run('insert', { geometry: shape })).paths[0].points).toHaveLength(5);
    expect(geo(run('remove', { geometry: shape })).paths[0].points).toHaveLength(3);
    expect(geo(run('anchor', { geometry: shape })).paths[0].points.length).toBeGreaterThan(4);
    const sc = run('scissors', { geometry: shape });
    expect(geo(sc).paths).toHaveLength(2);
    expect((sc.first as Geometry).paths[0].closed).toBe(false);
    expect(
      geo(run('builder', { geometry: shape, other: rectangle(30, 35) }, { mode: 'Subtract' })).paths
    ).toHaveLength(2);
    expect(geo(run('knife', { geometry: shape })).paths.length).toBe(2);
    expect(geo(run('direct', { geometry: shape, point: 1, dx: 5 })).paths[0].points[0][0]).toBeCloseTo(
      shape.paths[0].points[0][0] + 5
    );
    expect(geo(run('twirl', { geometry: shape }))).not.toEqual(shape);
    expect(
      geo(run('liveFill', { geometry: shape, color: '#667788' })).paths.some(
        (p) => p.paint?.fill === '#667788'
      )
    ).toBe(true);
    expect(run('measure', { geometry: shape })).toMatchObject({ length: 636, area: 25112 });
    expect(run('count', { geometry: shape }, { mode: 'Vertices' })).toMatchObject({ count: 4 });
    expect(shape).toEqual(original);
  });
  it('propagates data, mask and text sockets, and reports bad inputs without killing sibling nodes', () => {
    for (const t of graphs) {
      const out = run(t, { row: 2, column: 2, delta: 14 });
      expect(out.value).toBe(t === 'scatter' ? 30 : 38);
      expect(out.rows).toBe(5);
    }
    const { node, wire, at, graph } = fixture();
    const note = node('drawNote', { text: '4,50 | 3,24' }),
      chart = node('drawBars'),
      label = node('drawVerticalText'),
      bad = node('drawPencil', { points: 'NaN,5' }),
      no = node('drawHistory');
    wire(note, 'text', chart, 'table');
    wire(note, 'text', label, 'text');
    validateGraph(graph);
    expect(at(1).values.get(chart.id)).toMatchObject({ rows: 2, value: 50 });
    expect(at(1).values.get(label.id)?.text).toBe(note.values.text);
    expect(at(1).issues.get(bad.id)).toContain('pairs');
    expect(at(1).issues.get(no.id)).toContain('Reference');
    expect(at(1).images).toEqual([]);
    note.values.text = 12;
    expect(() => validateGraph(graph)).toThrow();
  });
  it('transforms gradient handles with compound silhouettes and keeps the original paint untouched', () => {
    const large = geo(run('ellipse', { width: 300, height: 210 })),
      hole = geo(run('ellipse', { width: 55, height: 93 }));
    const rings = geo(run('builder', { geometry: large, other: hole }, { mode: 'Subtract' }));
    const before = geo(run('gradient', { geometry: rings, x: -80, y: 0, endX: 80, endY: 0 }));
    expect(before.paths).toHaveLength(2);
    expect(before.paths[0].paint).toBe(before.paths[1].paint);
    const after = geo(run('hand', { geometry: before, dx: 24, dy: 3 }));
    expect(after.paths[0].paint).toBe(after.paths[1].paint);
    expect(after.paths[0].paint).toMatchObject({
      fillRule: 'evenodd',
      pigment: { a: [-56, 3], b: [104, 3] },
    });
    expect(before.paths[0].paint?.pigment?.a).toEqual([-80, 0]);
    expect(rings.paths[0].paint?.pigment).toBeUndefined();
    const full = geo(run('gradient'));
    expect(extent(full.paths[0].points)).toEqual([-400, -300, 800, 600]);
  });
  it('matches custom dimensions and leaves missed eraser paths unaltered', () => {
    const art = geo(run('custom', { width: 244, height: 155 }, { shape: 'Flower' }));
    const [, , w, h] = extent(art.paths.flatMap((p) => p.points));
    expect(w).toBeCloseTo(244);
    expect(h).toBeCloseTo(155);
    const kept = geo(run('pathEraser', { geometry: art, x: 520, endX: 520, size: 45 }));
    expect(kept).toEqual(art);
    expect(() => run('wand')).toThrow('Connect');
    expect(() => run('free')).toThrow('Image');
    expect(() => run('gradient', { geometry: guide })).toThrow('closed');
  });
  it('respects wired axes on preview handles and preserves actual point-list space', () => {
    const n = createNode('drawRectangle'),
      g = handleModel(n, { ...n.values, x: 36 }, (k) => k === 'x');
    expect(g.grips[0].move([77, 96])).toEqual({ y: 96 });
    expect(g.grips[1].move([156, 82])).toEqual({ width: 240, height: 164 });
    const p = createNode('drawPencil'),
      a = handleModel(p, { ...p.values, x: 35, rotation: 90 }, () => false);
    expect(a.sketch).toBe(true);
    expect(a.local([35, 100])[0]).toBeCloseTo(100);
    expect(
      handleModel(
        p,
        {
          ...p.values,
          geometry: geometry([
            poly(
              [
                [0, 0],
                [1, 2],
              ],
              false
            ),
          ]),
        },
        () => false
      ).sketch
    ).toBe(false);
  });
});
