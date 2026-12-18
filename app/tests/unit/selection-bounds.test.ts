import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boxFor, selectionBounds, objectMatrix } from '@/engine/compositor';
import { makeLayer, newProject } from '@/model/factory';
import { prop } from '@/model/tracks';
import { useEditor } from '@/state/editor';
import { strokeBounds } from '@/flat/draw';
import type { Drawing, Point } from '@/model/types';
import { fixture } from './nodeFixture';
import { multiBounds } from '@/draw/multiTransform';
import { clearNodeCache, groupResult } from '@/nodes/runtime';

// The compositor uses DOMMatrix in the browser; provide its 2D operations for node tests.
class Matrix {
  a = 1;
  b = 0;
  c = 0;
  d = 1;
  e = 0;
  f = 0;
  multiply(n: Matrix) {
    const m = new Matrix();
    m.a = this.a * n.a + this.c * n.b;
    m.b = this.b * n.a + this.d * n.b;
    m.c = this.a * n.c + this.c * n.d;
    m.d = this.b * n.c + this.d * n.d;
    m.e = this.a * n.e + this.c * n.f + this.e;
    m.f = this.b * n.e + this.d * n.f + this.f;
    return m;
  }
  translate(x = 0, y = 0) {
    const m = new Matrix();
    m.e = x;
    m.f = y;
    return this.multiply(m);
  }
  scale(x = 1, y = x) {
    const m = new Matrix();
    m.a = x;
    m.d = y;
    return this.multiply(m);
  }
  rotate(degrees = 0) {
    const m = new Matrix(),
      t = (degrees * Math.PI) / 180;
    m.a = m.d = Math.cos(t);
    m.b = Math.sin(t);
    m.c = -m.b;
    return this.multiply(m);
  }
  skewX(degrees = 0) {
    const m = new Matrix();
    m.c = Math.tan((degrees * Math.PI) / 180);
    return this.multiply(m);
  }
  skewY(degrees = 0) {
    const m = new Matrix();
    m.b = Math.tan((degrees * Math.PI) / 180);
    return this.multiply(m);
  }
  inverse() {
    const m = new Matrix(),
      det = this.a * this.d - this.b * this.c;
    m.a = this.d / det;
    m.b = -this.b / det;
    m.c = -this.c / det;
    m.d = this.a / det;
    m.e = -(m.a * this.e + m.c * this.f);
    m.f = -(m.b * this.e + m.d * this.f);
    return m;
  }
}
const map = (m: DOMMatrix, [x, y]: Point): Point => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];

describe('selection bounds', () => {
  beforeEach(() => vi.stubGlobal('DOMMatrix', Matrix));
  afterEach(() => vi.unstubAllGlobals());
  it('encloses actual path coordinates and painted stroke, not only nominal shape dimensions', () => {
    const p = newProject(),
      sc = p.scenes.main;
    useEditor.getState().replace(p);
    const l = makeLayer('shape', 'offset path', '', sc);
    l.shape = 'Path';
    l.points = [
      [1, 0],
      [2, 0],
      [2, 1],
      [1, 1],
    ];
    prop(l, 'width').v = 100;
    prop(l, 'height').v = 80;
    prop(l, 'stroke').v = 4;
    const [x, y, w, h] = boxFor(l, 0, sc);
    expect(x).toBeLessThan(100);
    expect(x + w).toBeGreaterThan(200);
    expect(y).toBeLessThan(0);
    expect(y + h).toBeGreaterThan(80);
  });
  it('encloses every visible nested member in the transformed group’s local axes', () => {
    const p = newProject(),
      sc = p.scenes.main;
    const group = makeLayer('group', 'Group', '', sc),
      nested = makeLayer('group', 'Nested', '', sc);
    const a = makeLayer('shape', 'A', '', sc),
      b = makeLayer('shape', 'B', '', sc);
    nested.folder = group.id;
    a.folder = group.id;
    b.folder = nested.id;
    prop(group, 'rot').v = 28;
    prop(group, 'sx').v = 140;
    prop(group, 'sy').v = 75;
    prop(nested, 'rot').v = -35;
    prop(nested, 'x').v += 210;
    prop(a, 'x').v -= 250;
    prop(a, 'width').v = 120;
    prop(a, 'height').v = 60;
    prop(b, 'x').v += 300;
    prop(b, 'y').v += 120;
    prop(b, 'width').v = 90;
    prop(b, 'height').v = 120;
    sc.layers.push(a, b, nested, group);
    useEditor.getState().replace(p);
    const [x, y, w, h] = selectionBounds(group, sc, 0),
      inv = objectMatrix(group, 0, sc).inverse();
    for (const part of [a, b]) {
      const [px, py, pw, ph] = boxFor(part, 0, sc),
        m = inv.multiply(objectMatrix(part, 0, sc));
      for (const q of [
        [px, py],
        [px + pw, py],
        [px + pw, py + ph],
        [px, py + ph],
      ] as Point[]) {
        const [u, v] = map(m, q);
        expect(u).toBeGreaterThanOrEqual(x - 1e-7);
        expect(u).toBeLessThanOrEqual(x + w + 1e-7);
        expect(v).toBeGreaterThanOrEqual(y - 1e-7);
        expect(v).toBeLessThanOrEqual(y + h + 1e-7);
      }
    }
  });
  it('encloses separate rotated layers in a single shared scene-space frame', () => {
    const p = newProject(),
      sc = p.scenes.main;
    const a = makeLayer('shape', 'A', '', sc),
      b = makeLayer('shape', 'B', '', sc);
    prop(a, 'x').v = 400;
    prop(a, 'rot').v = 30;
    prop(a, 'width').v = 120;
    prop(a, 'height').v = 70;
    prop(b, 'x').v = 900;
    prop(b, 'y').v = 550;
    prop(b, 'width').v = 100;
    prop(b, 'height').v = 140;
    sc.layers.push(a, b);
    useEditor.getState().replace(p);
    const [tl, , br] = multiBounds([a, b], sc, 0);
    for (const part of [a, b]) {
      const [x, y, w, h] = boxFor(part, 0, sc),
        m = objectMatrix(part, 0, sc);
      for (const q of [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ] as Point[]) {
        const [u, v] = map(m, q);
        expect(u).toBeGreaterThanOrEqual(tl[0] - 1e-7);
        expect(u).toBeLessThanOrEqual(br[0] + 1e-7);
        expect(v).toBeGreaterThanOrEqual(tl[1] - 1e-7);
        expect(v).toBeLessThanOrEqual(br[1] + 1e-7);
      }
    }
  });
  it('measures generated graph output in the group’s local space', () => {
    const { sc, group, node, wire } = fixture('shape');
    const p = newProject();
    p.scenes.main = sc;
    p.root = sc.id;
    p.scenes[sc.id] = sc;
    prop(group, 'rot').v = 24;
    const shape = node('line', { endX: 350, endY: 180 });
    wire(shape, 'geometry', node('geometryOut'), 'geometry');
    useEditor.getState().replace(p);
    clearNodeCache();
    const path = groupResult(group, sc, 0)!.images[0].parts[0].geometry!.paths[0];
    const [x, y, w, h] = selectionBounds(group, sc, 0);
    expect(w).toBeLessThan(sc.w / 2);
    for (const [u, v] of path.points) {
      expect(u).toBeGreaterThanOrEqual(x - 1e-7);
      expect(u).toBeLessThanOrEqual(x + w + 1e-7);
      expect(v).toBeGreaterThanOrEqual(y - 1e-7);
      expect(v).toBeLessThanOrEqual(y + h + 1e-7);
    }
  });
  it('uses rendered multiline text alignment and glyph metrics', () => {
    const context = {
      font: '',
      textAlign: '',
      textBaseline: '',
      measureText: (s: string) => ({
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: s.length * 12,
        actualBoundingBoxAscent: 8,
        actualBoundingBoxDescent: 3,
      }),
    };
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
    const p = newProject(),
      sc = p.scenes.main,
      l = makeLayer('text', 'Text', '', sc);
    l.text = 'AB\nC';
    l.align = 'left';
    prop(l, 'size').v = 20;
    prop(l, 'stroke').v = 2;
    expect(boxFor(l, 0, sc)).toEqual([-1, -20.4, 26, 35.8]);
  });
  it('includes chart-only drawings and unions charts with displaced pixels', () => {
    const chart = { w: 100, h: 60 } as NonNullable<Drawing['chart']>;
    expect(strokeBounds({ strokes: [], chart })).toEqual([-50, -30, 100, 60]);
    const pixels = { x: 200, y: 90, w: 20, h: 10 } as NonNullable<Drawing['pixels']>;
    expect(strokeBounds({ strokes: [], chart, pixels })).toEqual([-50, -30, 270, 130]);
  });
});
