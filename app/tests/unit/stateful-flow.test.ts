/**
 * Plan 1A (deterministic stateful semantics) and 2A (limit diagnostics).
 *
 * Documented semantics for stateful flow nodes: sequential playback advances
 * state frame by frame; seeking (any non-consecutive frame, forward or
 * backward) resets to Initial; re-reading the current frame is idempotent.
 * State is scoped by project + scene + graph owner + node id, so independent
 * graphs — including duplicate-id copies — never share it.
 *
 * Limits (geometry paths/points, image/audio parts, effect operations) must
 * surface as per-node issues with requested vs kept counts instead of
 * truncating silently.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { clearFlowState, compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { fixture } from './nodeFixture';

const sample = { read: () => 1, peak: () => 0 };
beforeEach(() => clearFlowState());

function accumulator(initial = 10, step = 2, id?: string) {
  const fx = fixture();
  const inc = fx.node('value', { number: step });
  const acc = fx.node('accumulate', { initial });
  if (id) acc.id = id;
  fx.wire(inc, 'value', acc, 'value');
  const program = compileGraph(fx.sc, fx.group);
  const at = (f: number) => evaluateGraph(program, f, sample).values.get(acc.id)?.value as number;
  return { ...fx, acc, at };
}

describe('stateful flow nodes: forward playback (unchanged behaviour)', () => {
  it('accumulate sums sequentially during forward playback', () => {
    const { at } = accumulator();
    expect([at(0), at(1), at(2), at(3), at(4)]).toEqual([12, 14, 16, 18, 20]);
  });

  it('loopBack delays by one frame during forward playback', () => {
    const fx = fixture();
    const src = fx.node('value', { number: 7 });
    const lb = fx.node('loopBack', { initial: 3 });
    fx.wire(src, 'value', lb, 'value');
    const program = compileGraph(fx.sc, fx.group);
    const at = (f: number) => evaluateGraph(program, f, sample).values.get(lb.id)?.value;
    expect([at(0), at(1), at(2)]).toEqual([3, 7, 7]);
  });

  it('toggle flips once on a sustained trigger and tolerates re-reads', () => {
    const fx = fixture();
    const src = fx.node('value', { number: 1 });
    const tg = fx.node('toggle');
    fx.wire(src, 'value', tg, 'value');
    const program = compileGraph(fx.sc, fx.group);
    const at = (f: number) => evaluateGraph(program, f, sample).values.get(tg.id)?.value;
    expect(at(0)).toBe(1);
    expect(at(0)).toBe(1);
    expect(at(5)).toBe(1);
  });
});

describe('plan 1A: idempotent re-reads, seek reset, scoped state', () => {
  it('accumulate re-reading the same frame does not advance or reset', () => {
    const { at } = accumulator();
    at(0);
    at(1);
    at(2);
    expect(at(3)).toBe(18);
    expect(at(3)).toBe(18);
    expect(at(3)).toBe(18);
    expect(at(4)).toBe(20); // playback resumes correctly after re-reads
  });

  it('loopBack re-reading the same frame holds its output', () => {
    const fx = fixture();
    const src = fx.node('value', { number: 7 });
    const lb = fx.node('loopBack', { initial: 3 });
    fx.wire(src, 'value', lb, 'value');
    const program = compileGraph(fx.sc, fx.group);
    const at = (f: number) => evaluateGraph(program, f, sample).values.get(lb.id)?.value;
    at(0);
    expect(at(1)).toBe(7);
    expect(at(1)).toBe(7);
  });

  it('a forward seek resets to Initial + one step (documented semantics)', () => {
    const leap = accumulator();
    // No sequential replay: jumping straight to frame 10 restarts state.
    // This is the app's documented "seeking resets to Initial" behaviour;
    // exports clear state first and replay the requested range sequentially.
    expect(leap.at(10)).toBe(12);
  });

  it('a backward seek resets, then sequential playback resumes', () => {
    const { at } = accumulator();
    let last = 0;
    for (let f = 0; f <= 4; f++) last = at(f);
    expect(last).toBe(20);
    expect(at(2)).toBe(12); // reset: Initial + step
    expect(at(3)).toBe(14);
  });

  it('graphs in different scenes with equal node ids do not share flow state', () => {
    const a = accumulator(10, 2, 'shared-accumulate');
    const b = accumulator(100, 1, 'shared-accumulate');
    expect(a.at(0)).toBe(12);
    expect(b.at(0)).toBe(101);
    expect(a.at(1)).toBe(14); // a continues its own chain, not b's sum
    expect(b.at(1)).toBe(102);
  });
});

describe('plan 2A: limit diagnostics surface in node issues', () => {
  it('reports geometry path-cap truncation with requested vs kept counts', () => {
    const fx = fixture();
    const line = fx.node('line');
    const a1 = fx.node('array', { count: 64 });
    const a2 = fx.node('array', { count: 64 });
    fx.wire(line, 'geometry', a1, 'geometry');
    fx.wire(a1, 'geometry', a2, 'geometry');
    const program = compileGraph(fx.sc, fx.group);
    const r = evaluateGraph(program, 0, sample);
    expect(r.issues.get(a2.id)).toMatch(/Geometry limit: 4096 paths/);
    expect(r.issues.get(a2.id)).toMatch(/128 \/ \d+ kept/);
  });

  it('reports copies clamped by the path cap (array count past 128)', () => {
    const fx = fixture();
    const line = fx.node('line');
    const a = fx.node('array', { count: 200 });
    fx.wire(line, 'geometry', a, 'geometry');
    const program = compileGraph(fx.sc, fx.group);
    const r = evaluateGraph(program, 0, sample);
    expect(r.issues.get(a.id)).toMatch(/Geometry limit: 200 paths \/ 400 points requested, 128 \/ 256 kept/);
  });

  it('reports operation-chain overflow (32 cap) instead of truncating silently', () => {
    const fx = fixture('image');
    let prev = fx.node('ref', { layer: fx.l.id });
    let last = prev;
    for (let i = 0; i < 40; i++) {
      const inv = fx.node('avInvert');
      fx.wire(prev, 'image', inv, 'image');
      prev = inv;
      last = inv;
    }
    const program = compileGraph(fx.sc, fx.group);
    const r = evaluateGraph(program, 0, sample);
    const all = [...r.issues.values()].join(' ');
    expect(all).toMatch(/Effect chain limit: \d+ operations requested, 32 kept/);
    expect(r.issues.get(last.id)).toBeTruthy();
  });

  it('reports image-chain overflow (64 parts cap) instead of truncating silently', () => {
    const fx = fixture('image');
    const ref = () => fx.node('ref', { layer: fx.l.id });
    let acc = fx.node('composite');
    fx.wire(ref(), 'image', acc, 'a');
    fx.wire(ref(), 'image', acc, 'b');
    let last = acc;
    for (let i = 0; i < 70; i++) {
      const c = fx.node('composite');
      fx.wire(acc, 'image', c, 'a');
      fx.wire(ref(), 'image', c, 'b');
      acc = c;
      last = c;
    }
    const program = compileGraph(fx.sc, fx.group);
    const r = evaluateGraph(program, 0, sample);
    const all = [...r.issues.values()].join(' ');
    expect(all).toMatch(/Image chain limit: \d+ parts requested, 64 kept/);
    expect(r.issues.get(last.id)).toBeTruthy();
  });
});
