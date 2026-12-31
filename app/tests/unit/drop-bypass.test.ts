import { describe, expect, it } from 'vitest';
import { fixture } from './nodeFixture';
import { spliceForNode, frameAt } from '@/nodes/network';
import { portAt, cablePoints, cardHeight, cardWidth } from '@/nodes/layout';
import type { PageMap } from '@/nodes/appearance';

const pages = new Map() as PageMap;
const nodeOf = (nodes: { id: string }[]) => (id: string) =>
  nodes.find((n) => n.id === id) as never;

describe('drop-on-wire splice targeting', () => {
  it('splices a compatible node dropped over a wire midpoint', () => {
    const { node, wire, graph, l } = fixture();
    const src = node('media', { layer: l.id });
    src.x = 0;
    src.y = 0;
    const dst = node('drawEraser');
    dst.x = 620;
    dst.y = 0;
    const link = wire(src, 'image', dst, 'image');
    const a = portAt(src, { id: src.id, port: 'image', side: 'out' }, pages),
      b = portAt(dst, { id: dst.id, port: 'image', side: 'in' }, pages);
    const d = Math.min(230, Math.max(32, Math.abs(b.x - a.x) * 0.5 + (a.x > b.x ? 60 : 0)));
    const mid = {
        x: (a.x + 3 * (a.x + d) + 3 * (b.x - d) + b.x) / 8,
        y: (a.y + 3 * a.y + 3 * b.y + b.y) / 8,
      },
      midNode = node('drawEraser');
    const hit = spliceForNode({
      links: graph.links,
      movedIds: new Set([midNode.id]),
      node: midNode,
      point: mid,
      nodeOf: nodeOf(graph.nodes),
      pages,
    });
    expect(hit?.wire).toBe(link);
    expect(hit?.input).toBe('image');
    expect(hit?.output).toBe('image');
  });

  it('does not splice nodes without a similar input/output, or far from any wire', () => {
    const { node, wire, graph, l } = fixture();
    const src = node('media', { layer: l.id });
    src.x = 0;
    src.y = 0;
    const dst = node('drawEraser');
    dst.x = 620;
    dst.y = 0;
    const link = wire(src, 'image', dst, 'image');
    const a = portAt(src, { id: src.id, port: 'image', side: 'out' }, pages),
      b = portAt(dst, { id: dst.id, port: 'image', side: 'in' }, pages);
    const d = Math.min(230, Math.max(32, Math.abs(b.x - a.x) * 0.5 + (a.x > b.x ? 60 : 0)));
    const mid = {
      x: (a.x + 3 * (a.x + d) + 3 * (b.x - d) + b.x) / 8,
      y: (a.y + 3 * a.y + 3 * b.y + b.y) / 8,
    };
    const srcOnly = node('value');
    expect(
      spliceForNode({
        links: graph.links,
        movedIds: new Set([srcOnly.id]),
        node: srcOnly,
        point: mid,
        nodeOf: nodeOf(graph.nodes),
        pages,
      })
    ).toBeUndefined();
    const midNode = node('drawEraser');
    expect(
      spliceForNode({
        links: graph.links,
        movedIds: new Set([midNode.id]),
        node: midNode,
        point: { x: 4000, y: 4000 },
        nodeOf: nodeOf(graph.nodes),
        pages,
      })
    ).toBeUndefined();
    // Only the cursor counts: a point offset from the wire misses even
    // though the node itself sits over it, and a point a few units off
    // the curve still splices.
    expect(
      spliceForNode({
        links: graph.links,
        movedIds: new Set([midNode.id]),
        node: midNode,
        point: { x: mid.x, y: mid.y + 25 },
        nodeOf: nodeOf(graph.nodes),
        pages,
      })
    ).toBeUndefined();
    expect(
      spliceForNode({
        links: graph.links,
        movedIds: new Set([midNode.id]),
        node: midNode,
        point: { x: mid.x, y: mid.y + 6 },
        nodeOf: nodeOf(graph.nodes),
        pages,
      })?.wire
    ).toBe(link);
  });

  it('frameAt finds the frame a drop would join', () => {
    const groups = [
      { f: { id: 'f1', title: 'A', color: '#fff', members: ['a'] }, rect: { x: 0, y: 0, width: 100, height: 100 } },
      { f: { id: 'f2', title: 'B', color: '#fff', members: [], folded: true }, rect: { x: 200, y: 0, width: 100, height: 100 } },
    ];
    expect(frameAt(groups, 50, 50, ['b'])).toBe('f1');
    expect(frameAt(groups, 50, 50, ['a'])).toBeUndefined();
    expect(frameAt(groups, 250, 50, ['b'])).toBeUndefined();
    expect(frameAt(groups, 500, 50, ['b'])).toBeUndefined();
  });
});

describe('muted (bypassed) node passthrough', () => {
  it('passes values through differently-named ports of a similar type', () => {
    const { node, wire, at } = fixture();
    const src = node('value', { number: 5 }),
      r1 = node('relay'),
      r2 = node('relay');
    wire(src, 'value', r1, 'in');
    wire(r1, 'out', r2, 'in');
    r1.muted = true;
    const r = at(0);
    expect(r.issues.get(r1.id)).toBeUndefined();
    expect(r.issues.get(r2.id)).toBeUndefined();
    expect(r.values.get(r2.id)?.out).toBe(5);
  });

  it('falls back to defaults without warnings when no payload is similar', () => {
    const { node, wire, at } = fixture();
    const art = node('drawStar'),
      stroke = node('drawPaintbrush'),
      brush = node('drawPxBrush'),
      eraser = node('drawEraser'),
      out = node('imageOut', { route: 'Replace sources' });
    wire(art, 'geometry', stroke, 'geometry');
    wire(stroke, 'geometry', brush, 'geometry');
    wire(brush, 'image', eraser, 'image');
    wire(eraser, 'image', out, 'image');
    brush.muted = true;
    const r = at(0);
    expect(r.issues.get(brush.id)).toBeUndefined();
    expect(r.issues.get(eraser.id)).toBeUndefined();
    expect(r.issues.get(out.id)).toBeUndefined();
    const img = r.values.get(eraser.id)?.image as { parts?: unknown[] } | undefined;
    expect(img?.parts?.length ?? 0).toBe(0);
  });

  it('uses defaults without warnings when a bypassed node has no predecessor', () => {
    const { node, wire, at } = fixture();
    const eraser = node('drawEraser'),
      out = node('imageOut', { route: 'Replace sources' });
    eraser.muted = true;
    wire(eraser, 'image', out, 'image');
    const r = at(0);
    expect(r.issues.get(eraser.id)).toBeUndefined();
    expect(r.issues.get(out.id)).toBeUndefined();
    expect(r.images).toHaveLength(0);
  });
});

describe('reroute dot geometry', () => {
  it('places both reroute sockets at the dot centre', () => {
    const { node } = fixture();
    const r = node('relay');
    r.x = 100;
    r.y = 50;
    const pages = new Map() as PageMap;
    const centre = { x: r.x + cardWidth(r) / 2, y: r.y + cardHeight(r, pages) / 2 };
    expect(portAt(r, { id: r.id, port: 'in', side: 'in' }, pages)).toEqual({ ...centre, parked: false });
    expect(portAt(r, { id: r.id, port: 'out', side: 'out' }, pages)).toEqual({ ...centre, parked: false });
  });
});

describe('reroute cable direction', () => {
  it('leaves a free (reroute) end toward its target, even below or behind', () => {
    const [, c1] = cablePoints({ x: 0, y: 0 }, { x: 0, y: 200 }, true, false);
    expect(c1.x).toBe(0);
    expect(c1.y).toBeGreaterThan(0);
    expect(c1.y).toBeLessThanOrEqual(130);
    const [, , c2] = cablePoints({ x: 0, y: 0 }, { x: -200, y: 100 }, false, true);
    expect(c2.x).toBeGreaterThan(-200);
    expect(c2.y).toBeLessThan(100);
  });

  it('keeps horizontal handles for ordinary card sockets', () => {
    const [a, c1, c2, b] = cablePoints({ x: 0, y: 0 }, { x: 300, y: 120 });
    expect(c1.y).toBe(a.y);
    expect(c2.y).toBe(b.y);
  });
});
