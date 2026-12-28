/**
 * Node-system performance harness (plan Phase 5). Not part of the unit
 * suite — run explicitly with `npm run bench:nodes`. Numbers are for
 * relative comparison on the same machine (CI/sandbox timings vary);
 * migrate a hotspot to Rust only when this shows it dominates.
 */
import { bench, describe } from 'vitest';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { fixture } from '../unit/nodeFixture';

const sample = { read: () => 1, peak: () => 0 };

function mathChain() {
  const fx = fixture();
  let prev = fx.node('value', { number: 1 });
  for (let i = 0; i < 120; i++) {
    const m = fx.node('math', {});
    fx.wire(prev, 'value', m, 'a');
    prev = m;
  }
  return { fx, program: compileGraph(fx.sc, fx.group) };
}

function geometryChain() {
  const fx = fixture();
  const line = fx.node('line');
  const a1 = fx.node('array', { count: 48 });
  const move = fx.node('transform', { x: 4, y: 2 });
  const props = fx.node('geometryProperties', { style: 'Stroke', width: 3 });
  fx.wire(line, 'geometry', a1, 'geometry');
  fx.wire(a1, 'geometry', move, 'geometry');
  fx.wire(move, 'geometry', props, 'geometry');
  return { fx, program: compileGraph(fx.sc, fx.group) };
}

function imageChain() {
  const fx = fixture('image');
  let prev = fx.node('ref', { layer: fx.l.id });
  for (let i = 0; i < 40; i++) {
    const inv = fx.node('avInvert');
    fx.wire(prev, 'image', inv, 'image');
    prev = inv;
  }
  return { fx, program: compileGraph(fx.sc, fx.group) };
}

const math = mathChain();
const geo = geometryChain();
const img = imageChain();

describe('node graph evaluation (per frame)', () => {
  bench('math chain ×120', () => {
    evaluateGraph(math.program, 0, sample);
  });
  bench('geometry chain (array ×48)', () => {
    evaluateGraph(geo.program, 0, sample);
  });
  bench('image chain ×40 (recipe build)', () => {
    evaluateGraph(img.program, 0, sample);
  });
});

describe('graph compilation', () => {
  bench('compile math chain ×120', () => {
    compileGraph(math.fx.sc, math.fx.group);
  });
  bench('compile image chain ×40', () => {
    compileGraph(img.fx.sc, img.fx.group);
  });
});
