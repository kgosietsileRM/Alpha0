import { describe, expect, it } from 'vitest';
import { compileExpr } from '@/model/expressions';
import { makeLayer, makeScene } from '@/model/factory';
import { easeAt, rawValue, val } from '@/model/interpolate';
import {
  celEnd,
  groupChannels,
  insertKey,
  isIn,
  newDrawing,
  preceding,
  prop,
  putCel,
  removeKey,
} from '@/model/tracks';
import type { PropertyTrack } from '@/model/types';
import { celAt, clock, keyRefs } from '@/state/access';
import { graphData } from '@/timeline/geometry';

function riderScene() {
  const sc = makeScene();
  sc.layers.push(makeLayer('image', 'Backdrop', '', sc));
  const rider = makeLayer('image', 'Rider', '', sc);
  sc.layers.push(rider);
  [0, 22, 48, 72, 98, 121, 143].forEach((f, i) => {
    insertKey(rider, 'x', f, [652, 784, 930, 865, 1075, 916, 652][i]);
    insertKey(rider, 'y', f, [454, 452, 454, 451, 451, 453, 454][i]);
  });
  return { sc, rider };
}

describe('animation channels', () => {
  it('inserts in order, reuses exact frames, and retains the final static value', () => {
    const l = makeLayer('shape', 'Box', '', makeScene());
    const key = insertKey(l, 'rot', 23, 90, 'Linear');
    insertKey(l, 'rot', 0, 0);
    expect(insertKey(l, 'rot', 23, 45)).toBe(key);
    expect(prop(l, 'rot').keys.map((x) => x.f)).toEqual([0, 23]);
    removeKey(l, 'rot', 0);
    removeKey(l, 'rot', 23);
    expect(l.props.rot).toEqual({ v: 45, keys: [] });
  });
  it('holds, cycles, mirrors and continues values beyond the keyed span', () => {
    const track: PropertyTrack = {
      v: 0,
      keys: [
        { f: 10, v: 2, e: 'Linear' },
        { f: 20, v: 12, e: 'Linear' },
      ],
    };
    expect(rawValue(track, 13)).toBe(5);
    expect(rawValue(track, 23)).toBe(12);
    track.after = 'Cycle';
    expect(rawValue(track, 23)).toBe(5);
    track.after = 'Ping-pong';
    expect(rawValue(track, 23)).toBe(9);
    track.before = 'Continue';
    expect(rawValue(track, 7)).toBe(-1);
    track.keys[0].e = 'Hold';
    expect(rawValue(track, 19.98)).toBe(2);
  });
  it('samples custom cubic curves and keeps their endpoints exact', () => {
    const ease = { e: 'Custom', b: [0.3, 0.05, 0.7, 0.95] };
    expect(easeAt(ease, 0)).toBe(0);
    expect(easeAt(ease, 1)).toBe(1);
    expect(easeAt(ease, 0.5)).toBeCloseTo(0.5, 3);
    expect(easeAt({ e: 'Hold' }, 0.75)).toBe(0);
  });
  it('displays one timeline diamond for an XY pair until separated', () => {
    const { rider } = riderScene();
    expect(groupChannels(rider, ['x', 'y', 'rot'])).toEqual(['x', 'rot']);
    expect(keyRefs(rider, 'x').find((o) => o.f === 48)?.ks).toEqual(['x', 'y']);
    rider.separate = true;
    expect(groupChannels(rider, ['x', 'y', 'rot'])).toEqual(['x', 'y', 'rot']);
  });
  it('uses the same values for graph sampling and the inspector, with an inverse for dragging', () => {
    const { sc, rider: l } = riderScene();
    const graph = { channels: ['x', 'y'], handle: true, speed: false, normalized: true, grid: true };
    const plot = graphData(l, graph.channels, 320, graph, sc, 1296);
    const [f, sample] = plot.data[0].samples[144];
    expect(f).toBe(48);
    expect(sample).toBe(val(l, 'x', 48, sc));
    const x = plot.geometry.domains.x;
    expect(x.v(x.y(sample))).toBeCloseTo(sample, 1);
  });
  it('uses half-open spans, distinct blank holds and independent drawing copies', () => {
    const sc = makeScene(),
      l = makeLayer('drawing', 'Ink', '', sc);
    l.out = 48;
    putCel(l, 18, 1);
    putCel(l, 8, 0);
    expect(celAt(l, 7)?.d).toBe(1);
    expect(celAt(l, 13)?.d).toBe(0);
    const prev = preceding(l.cels!, 19);
    expect(celEnd(l, prev)).toBe(48);
    expect(isIn(l, 48)).toBe(false);
    expect(celAt(l, 48)).toBeUndefined();
    const d = newDrawing(l, l.drawings![1]);
    l.drawings![d].strokes.push({ w: 1, color: '#000000', pts: [[1, 2]] });
    expect(l.drawings![1].strokes).toHaveLength(0);
  });
  it('keeps the scene start separate from the displayed duration', () => {
    const sc = makeScene();
    sc.start = 100;
    expect(clock(20, sc)).toBe('00:00:05:00');
    expect(clock(sc.n, sc, false)).toBe('00:00:06:00');
  });
});

describe('numeric expressions', () => {
  it('uses precedence and whitelisted math, variables and functions', () => {
    const f = compileExpr('value + 3 * (4 + 1) + clamp(sin(pi / 2), 0, 1)');
    expect(f({ value: 20, pi: Math.PI })).toBe(36);
    const { sc, rider: l } = riderScene();
    l.props.x.expr = 'value + time * 2 + index';
    expect(val(l, 'x', 48, sc)).toBe(936);
  });
  it('rejects non-numeric syntax, unknown functions and unbounded input', () => {
    for (const text of ['window', 'unknown(1)', 'value; 1', '3 + (', 'k'.repeat(641)])
      expect(() => compileExpr(text)).toThrow();
  });
});
