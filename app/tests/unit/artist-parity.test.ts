/**
 * Artist parity matrix (node plan Phase 4), evidence edition: every Artist
 * layer effect in the FX catalog must be reachable in the node graph —
 * either as a dedicated picture-tool node (lensFor) or through the
 * layerEffect node's classic-effect path — and the layerEffect node must
 * accept every classic effect without warning. Gaps found here are the
 * parity backlog; this test is the ratchet that keeps it from growing.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { FX } from '@/model/constants';
import { lensFor, pictureTools } from '@/fx/catalog';
import { catalog } from '@/nodes/catalog';
import { classicEffectNames, classicEffectType } from '@/nodes/layerEffects';
import { clearFlowState, compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { fixture } from './nodeFixture';

const sample = { read: () => 1, peak: () => 0 };
beforeEach(() => clearFlowState());

describe('Artist parity: layer effects in the node graph', () => {
  it('every picture-tool kind exists in the node catalog', () => {
    const missing = Object.keys(pictureTools).filter((k) => !(k in catalog));
    expect(missing).toEqual([]);
  });

  it('no two picture tools claim the same layer effect (lensFor shadowing)', () => {
    const layers = Object.values(pictureTools).map((t) => t.layer);
    const dupes = layers.filter((l, i) => layers.indexOf(l) !== i);
    expect(dupes).toEqual([]);
  });

  it('every FX layer effect is a picture tool or a classic effect', () => {
    const uncovered = Object.keys(FX).filter(
      (key) => !lensFor(key) && !classicEffectType(FX[key][0])
    );
    expect(uncovered).toEqual([]);
  });

  it('classic effect names round-trip through classicEffectType', () => {
    const bad = classicEffectNames.filter((name) => !classicEffectType(name));
    expect(bad).toEqual([]);
  });

  it('the layerEffect node accepts every classic effect without warning', () => {
    const failures: string[] = [];
    for (const name of classicEffectNames) {
      const fx = fixture('image');
      const le = fx.node('layerEffect', { effect: name });
      fx.wire(fx.node('ref', { layer: fx.l.id }), 'image', le, 'image');
      const r = evaluateGraph(compileGraph(fx.sc, fx.group), 0, sample);
      if (r.issues.has(le.id)) failures.push(`${name}: ${r.issues.get(le.id)}`);
      if (!r.values.has(le.id)) failures.push(`${name}: no values`);
    }
    expect(failures).toEqual([]);
  });
});
