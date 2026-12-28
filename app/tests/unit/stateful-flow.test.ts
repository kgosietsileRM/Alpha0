import { beforeEach, describe, expect, it } from 'vitest';
import { clearFlowState, compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { fixture } from './nodeFixture';

/**
 * Phase 0 evidence for node-plan 1A (deterministic stateful semantics).
 * Passing tests pin current forward-playback behavior. The `it.fails` cases
 * are observed-but-unapproved divergences from the plan's acceptance rules:
 * repeated reads must be idempotent, results must not depend on evaluation
 * order, and independent graphs must not share state. They document the
 * reproducers Phase 1A must fix; flip them to plain `it` when fixed.
 * Note: the app never calls clearFlowState (no prod callers) — state is
 * module-level, keyed by node id only, with no scene/project scoping.
 */
const sample = { read: () => 1, peak: () => 0 };
beforeEach(() => clearFlowState());

function accumulator(initial = 10, step = 2, id?: string) {
  const fx = fixture();
  const inc = fx.node('value', { number: step });
  const acc = fx.node('accumulate', { initial });
  if (id) acc.id = id;
  fx.wire(inc, 'value', acc, 'value');
  const at = (f: number) =>
    evaluateGraph(compileGraph(fx.sc, fx.group), f, sample).values.get(acc.id)?.value as number;
  return { ...fx, acc, at };
}

describe('stateful flow nodes: current forward-playback behavior', () => {
  it('accumulate sums sequentially during forward playback', () => {
    const { at } = accumulator();
    expect([at(0), at(1), at(2), at(3), at(4)]).toEqual([12, 14, 16, 18, 20]);
  });
  it('loopBack delays by one frame during forward playback', () => {
    const fx = fixture();
    const src = fx.node('value', { number: 7 });
    const lb = fx.node('loopBack', { initial: 3 });
    fx.wire(src, 'value', lb, 'value');
    const at = (f: number) =>
      evaluateGraph(compileGraph(fx.sc, fx.group), f, sample).values.get(lb.id)?.value;
    expect([at(0), at(1), at(2)]).toEqual([3, 7, 7]);
  });
  it('toggle flips once on a sustained trigger and tolerates re-reads', () => {
    const fx = fixture();
    const src = fx.node('value', { number: 1 });
    const tg = fx.node('toggle');
    fx.wire(src, 'value', tg, 'value');
    const at = (f: number) =>
      evaluateGraph(compileGraph(fx.sc, fx.group), f, sample).values.get(tg.id)?.value;
    expect(at(0)).toBe(1);
    expect(at(0)).toBe(1);
    expect(at(5)).toBe(1);
  });
});

describe('stateful flow nodes: plan 1A divergences (observed, unapproved)', () => {
  it.fails('accumulate re-reading the same frame is idempotent', () => {
    const { at } = accumulator();
    at(0);
    at(1);
    at(2);
    expect(at(3)).toBe(18);
    // Plan 1A.4: a repeated read at the same frame must not advance or reset
    // state. Observed: f !== s.f + 1 resets the sum to Initial + Value.
    expect(at(3)).toBe(18);
  });
  it.fails('loopBack re-reading the same frame is idempotent', () => {
    const fx = fixture();
    const src = fx.node('value', { number: 7 });
    const lb = fx.node('loopBack', { initial: 3 });
    fx.wire(src, 'value', lb, 'value');
    const at = (f: number) =>
      evaluateGraph(compileGraph(fx.sc, fx.group), f, sample).values.get(lb.id)?.value;
    at(0);
    expect(at(1)).toBe(7);
    // Observed: the re-read falls into the seek branch and returns Initial.
    expect(at(1)).toBe(7);
  });
  it.fails('accumulate result at a frame does not depend on evaluation order', () => {
    const sequential = accumulator();
    let expected = 0;
    for (let f = 0; f <= 10; f++) expected = sequential.at(f);
    const leap = accumulator();
    // Plan 1A acceptance: preview scrubbing, export ranges starting mid-timeline
    // and interleaved renders must agree with sequential playback. Observed:
    // a non-consecutive frame restarts from Initial + Value only.
    expect(leap.at(10)).toBe(expected);
  });
  it.fails('graphs in different scenes with equal node ids do not share flow state', () => {
    const a = accumulator(10, 2, 'shared-accumulate');
    const b = accumulator(100, 1, 'shared-accumulate');
    expect(a.at(0)).toBe(12);
    expect(b.at(0)).toBe(101);
    // Observed: flowState is keyed by node id alone, so a.at(1) continues b's
    // sum (103) instead of its own (14). Duplicated scene/asset ids leak.
    expect(a.at(1)).toBe(14);
  });
});
