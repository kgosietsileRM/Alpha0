import { describe, expect, it } from 'vitest';
import { catalog } from '@/nodes/catalog';
import { inferredRange } from '@/nodes/units';
import type { NodeSpec } from '@/nodes/types';
import { fixture } from './nodeFixture';

const port = (kind: string, id: string, side: 'inputs' | 'outputs' = 'inputs') =>
  (catalog as Record<string, NodeSpec>)[kind][side].find((p) => p.id === id);

describe('inferred numeric ranges', () => {
  it('stamps bounds on opacity, counts and plain percents only', () => {
    expect(inferredRange({ id: 'opacity', title: 'Opacity %', initial: 100 })).toEqual([0, 100, false]);
    expect(inferredRange({ id: 'fillOpacity', title: 'Fill opacity %', initial: 100 })).toEqual([0, 100, false]);
    expect(inferredRange({ id: 'count', title: 'Count', initial: 5 })).toEqual([0, 16384, true]);
    expect(inferredRange({ id: 'copies', title: 'Copies', initial: 3, slot: 'integer' })).toEqual([0, 16384, true]);
    expect(inferredRange({ id: 'influence', title: 'Influence %', initial: 100 })).toEqual([0, 100, false]);
    expect(inferredRange({ id: 'rough', title: 'Roughness %', initial: 42 })).toEqual([0, 100, false]);
    // Scale-like percents may pass 100; signed percents may pass 0.
    expect(inferredRange({ id: 'sx', title: 'Scale X %', initial: 100 })).toEqual([-1000, 1000, false]);
    expect(inferredRange({ id: 'amount', title: 'Amount %', initial: 40 })).toEqual([-1000, 1000, false]);
    expect(inferredRange({ id: 'pan', title: 'Pan %', initial: 0 })).toEqual([-100, 100, false]);
    expect(inferredRange({ id: 'contrast3', title: 'Contrast %', initial: 100 })).toEqual([-1000, 1000, false]);
    // Initials already outside 0–100 widen the bound instead of fighting them.
    expect(inferredRange({ id: 'power', title: 'Intensity %', initial: 115 })).toEqual([-1000, 1000, false]);
    expect(inferredRange({ id: 'x', title: 'Position X %', initial: -35 })).toEqual([-1000, 1000, false]);
    // Angles, lengths, times, indices and seeds stay free.
    expect(inferredRange({ id: 'rotation', title: 'Rotation °', initial: 0 })).toBeUndefined();
    expect(inferredRange({ id: 'seed', title: 'Seed', initial: 1 })).toBeUndefined();
    expect(inferredRange({ id: 'index', title: 'Index', initial: 0 })).toBeUndefined();
    expect(inferredRange({ id: 'frame', title: 'Frame', initial: 0 })).toBeUndefined();
    expect(inferredRange({ id: 'time', title: 'Time (s)', initial: 0 })).toBeUndefined();
    // Sizes cannot be negative; offsets and pads still can.
    expect(inferredRange({ id: 'width', title: 'Width px', initial: 240 })).toEqual([0, 1e7, false]);
    expect(inferredRange({ id: 'radius', title: 'Radius', initial: 360 })).toEqual([0, 1e7, false]);
    expect(inferredRange({ id: 'dx', title: 'Move X', initial: 0 })).toBeUndefined();
    expect(inferredRange({ id: 'pad', title: 'Pad px', initial: 10 })).toBeUndefined();
  });

  it('catalog specs carry the stamped ranges', () => {
    expect(port('imageOut', 'opacity')?.range).toEqual([0, 100, false]);
    expect(port('array', 'count')?.range).toEqual([0, 16384, true]);
    expect(port('transform3D', 'sx')?.range).toEqual([-1000, 1000, false]);
    expect(port('audioOut', 'pan')?.range).toEqual([-100, 100, false]);
    expect(port('attractor', 'radius')?.range).toEqual([0, 1e7, false]);
    expect(port('ellipse', 'rx')?.range).toBeUndefined();
    // Authored draw ranges still win over inference.
    expect(port('drawPen', 'opacity')?.range).toEqual([0, 100, false]);
  });

  it('evaluator clamps literal and wired values to the port range', () => {
    const { node, wire, at, l } = fixture();
    const loud = node('value', { number: 150 });
    const quiet = node('value', { number: -40 });
    const img = node('constImage', { layer: l.id });
    const out = node('imageOut', { opacity: 100 });
    wire(img, 'image', out, 'image');
    wire(loud, 'value', out, 'opacity');
    const arr = node('array', { count: 3 });
    wire(quiet, 'value', arr, 'count');
    const turb = node('turbulence', { seed: 1 });
    const negSeed = node('value', { number: -5 });
    wire(negSeed, 'value', turb, 'seed');
    const move = node('moveImage', { rotation: 0 });
    const spin = node('value', { number: 720 });
    wire(spin, 'value', move, 'rotation');
    // Stored out-of-range literals clamp too (saved projects stay sane).
    const stale = node('imageOut', { opacity: 250 });
    const r = at(0);
    const inputOf = (n: typeof out) => r.inputs.get(n.id)!;
    expect(inputOf(out).opacity).toBe(100);
    expect(inputOf(arr).count).toBe(0);
    expect(inputOf(turb).seed).toBe(-5);
    expect(inputOf(move).rotation).toBe(720);
    expect(inputOf(stale).opacity).toBe(100);
  });
});
