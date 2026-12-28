/**
 * Catalog-wide contracts (node plan Phase 3): every registered kind must be
 * discoverable in the add menu (title, known category, icon, description),
 * must not declare duplicate port/control ids, and must evaluate at frame 0
 * with default values without throwing — producing values or explaining
 * itself through the issues channel. Kinds this build does not know (a
 * project saved by a newer version, a removed plugin node) must degrade to
 * a warning with settings preserved, never a crash.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { catalog } from '@/nodes/catalog';
import { categories } from '@/nodes/schema';
import { clearFlowState, compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { createNode } from '@/nodes/graph';
import type { NodeKind } from '@/nodes/catalog';
import { fixture } from './nodeFixture';

const sample = { read: () => 1, peak: () => 0 };
beforeEach(() => clearFlowState());

const kinds = Object.keys(catalog);

describe('catalog spec contracts', () => {
  it('every kind is discoverable: title, known category, icon, description', () => {
    const bad: string[] = [];
    for (const kind of kinds) {
      const s = catalog[kind as NodeKind];
      if (!s.title) bad.push(`${kind}: missing title`);
      if (!(s.category in categories)) bad.push(`${kind}: unknown category ${s.category}`);
      if (!s.icon) bad.push(`${kind}: missing icon`);
      if (!s.description) bad.push(`${kind}: missing description`);
    }
    expect(bad).toEqual([]);
  });

  it('input, output and control ids are unique within each spec', () => {
    const bad: string[] = [];
    const dupes = (ids: string[]) => ids.filter((id, i) => ids.indexOf(id) !== i);
    for (const kind of kinds) {
      const s = catalog[kind as NodeKind];
      for (const [group, ids] of [
        ['inputs', s.inputs.map((p) => p.id)],
        ['outputs', s.outputs.map((p) => p.id)],
        ['controls', s.controls.map((c) => c.id)],
      ] as const)
        for (const id of dupes(ids)) bad.push(`${kind}: duplicate ${group} id ${id}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('catalog evaluation contracts', () => {
  it('every kind evaluates at frame 0 with defaults without throwing', () => {
    const fx = fixture();
    const failures: string[] = [];
    for (const kind of kinds) {
      const n = createNode(kind as NodeKind);
      fx.graph.nodes = [n];
      fx.graph.links = [];
      try {
        const r = evaluateGraph(compileGraph(fx.sc, fx.group), 0, sample);
        if (!r.values.has(n.id) && !r.issues.has(n.id))
          failures.push(`${kind}: produced neither values nor an issue`);
      } catch (e) {
        failures.push(`${kind}: threw ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('an unknown kind warns and preserves the node instead of crashing', () => {
    const fx = fixture();
    const ghost = { ...createNode('value'), kind: 'definitelyNotAKind' as NodeKind };
    fx.graph.nodes = [ghost];
    fx.graph.links = [];
    const r = evaluateGraph(compileGraph(fx.sc, fx.group), 0, sample);
    expect(r.issues.get(ghost.id)).toMatch(/Unknown node kind/);
    // The node itself stays in the document untouched (never silently lost).
    expect(fx.graph.nodes).toContain(ghost);
  });
});
