// Layer stack invariants under the panel's operations (drops, arranges,
// creates): no layer is ever lost or duplicated, folder links stay valid
// and acyclic, the flat array always matches the DFS display order, and a
// drop lands its block exactly where the panel indicated (before / after
// the target's subtree / into the group).
import { describe, it, expect } from 'vitest';
import { makeLayer, makeScene } from '@/model/factory';
import { visibleLayerRows } from '@/model/layerTree';
import { arrangeLayers, moveLayers, withDescendants } from '@/nodes/graph';
import type { Layer, Scene } from '@/model/types';

let seed = 1234567;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const ri = (n: number) => Math.floor(rnd() * n);
const pick = <T,>(arr: T[]): T => arr[ri(arr.length)];

function randomForest(): Scene {
  const sc = makeScene('T', 100, 100, 24, 24);
  const all: Layer[] = [];
  let counter = 0;
  const build = (folder: string | undefined, depth: number): Layer[] => {
    const out: Layer[] = [];
    const count = depth === 0 ? 2 + ri(3) : ri(3);
    for (let i = 0; i < count; i++) {
      const isGroup = depth < 2 && rnd() < 0.4;
      const l = makeLayer(isGroup ? 'group' : 'shape', `L${counter++}`, '', sc);
      if (isGroup) l.open = true;
      if (folder) l.folder = folder;
      out.push(l);
      all.push(l);
      if (isGroup) out.push(...build(l.id, depth + 1));
    }
    return out;
  };
  sc.layers = build(undefined, 0);
  return sc;
}

const idsOf = (rows: ReturnType<typeof visibleLayerRows>) => rows.map((r) => r.layer.id);

function checkInvariants(sc: Scene, ctx: string, expectedIds: Set<string>) {
  const problems: string[] = [];
  const ids = sc.layers.map((l) => l.id);
  if (ids.length !== expectedIds.size || new Set(ids).size !== ids.length)
    problems.push(`layer count/dup: ${ids.length} vs ${expectedIds.size}`);
  for (const l of sc.layers) if (!expectedIds.has(l.id)) problems.push(`unexpected layer ${l.id}`);
  const byId = new Map(sc.layers.map((l) => [l.id, l]));
  for (const l of sc.layers) {
    if (l.folder) {
      const f = byId.get(l.folder);
      if (!f || f.type !== 'group') problems.push(`${l.name}.folder -> ${l.folder} not a group`);
    }
    const seen = new Set<string>();
    let cur: Layer | undefined = l;
    while (cur?.folder) {
      if (seen.has(cur.id)) {
        problems.push(`cycle at ${l.name}`);
        break;
      }
      seen.add(cur.id);
      cur = byId.get(cur.folder);
    }
  }
  // Array must be exactly the DFS display order (all groups open).
  for (const l of sc.layers) if (l.type === 'group') l.open = true;
  const display = idsOf(visibleLayerRows(sc.layers));
  if (display.length !== ids.length || display.some((id, i) => id !== ids[i]))
    problems.push(
      `array not DFS-contiguous.\n  array:   ${ids.map((id) => byId.get(id)?.name).join(',')}\n  display: ${display.map((id) => byId.get(id)?.name).join(',')}`
    );
  if (problems.length) throw new Error(`[${ctx}] ${problems.join('\n')}`);
  return display;
}

// Verbatim replica of Workbench.tsx applyDrop (minus React state).
function panelDrop(sc: Scene, ids: string[], target: Layer, zone: 'before' | 'after' | 'into') {
  if (withDescendants(sc, ids).some((x) => x.id === target.id)) return 'guarded-self';
  if (zone === 'into') return moveLayers(sc, ids, target, true) ? 'moved' : 'refused';
  if (zone === 'before') return moveLayers(sc, ids, target, false) ? 'moved' : 'refused';
  const subtree = new Set(withDescendants(sc, [target.id]).map((x) => x.id));
  const at = sc.layers.indexOf(target);
  const anchorLayer = sc.layers.slice(at + 1).find((x) => !subtree.has(x.id));
  if (anchorLayer) return moveLayers(sc, ids, anchorLayer, false) ? 'moved' : 'refused';
  const picked = new Set(ids);
  const dest = target.folder;
  for (const l of sc.layers)
    if (picked.has(l.id) && !(l.folder && picked.has(l.folder))) {
      if (dest) l.folder = dest;
      else delete l.folder;
    }
  arrangeLayers(sc, ids, 'back');
  return 'back-fallback';
}

describe('layer reordering', () => {
  it('keeps drops, arranges and creates consistent with the display order', () => {
    for (const s0 of [1234567, 987654, 424242]) {
      seed = s0;
      const sc = randomForest();
      const expected = new Set(sc.layers.map((l) => l.id));
      checkInvariants(sc, `seed ${s0} init`, expected);
      for (let step = 0; step < 250; step++) {
        const op = ri(10);
        const layers = sc.layers;
        if (op <= 4) {
          // panel drop
          const dragIds = [pick(layers).id];
          if (rnd() < 0.35) dragIds.push(pick(layers).id);
          const target = pick(layers);
          const zone: 'before' | 'after' | 'into' =
            target.type === 'group' && rnd() < 0.4 ? 'into' : rnd() < 0.5 ? 'before' : 'after';
          const preRows = idsOf(visibleLayerRows(sc.layers));
          const movingIds = new Set(withDescendants(sc, dragIds).map((l) => l.id));
          const movingBlock = preRows.filter((id) => movingIds.has(id));
          const result = panelDrop(sc, dragIds, target, zone);
          const ctx = `seed ${s0} step ${step} drop ${zone} drag=[${dragIds}] target=${target.name} -> ${result}`;
          const postRows = checkInvariants(sc, ctx, expected);
          if (result === 'moved' || result === 'back-fallback') {
            // Moved block must be contiguous in display.
            const first = postRows.indexOf(movingBlock[0]);
            const contiguous = movingBlock.every((id, i) => postRows[first + i] === id);
            if (!contiguous) throw new Error(`[${ctx}] moved block not contiguous/intact in display`);
            const tIdx = postRows.indexOf(target.id);
            if (zone === 'before' && first + movingBlock.length !== tIdx)
              throw new Error(`[${ctx}] block not immediately before target (block@${first} target@${tIdx})`);
            if (zone === 'into' && first !== tIdx + 1)
              throw new Error(`[${ctx}] block not immediately after group row (block@${first} group@${tIdx})`);
            if (zone === 'after') {
              const subSize = withDescendants(sc, [target.id]).length;
              if (first !== tIdx + subSize)
                throw new Error(`[${ctx}] block not immediately after target subtree (block@${first} target@${tIdx} subSize@${subSize})`);
            }
          }
        } else if (op <= 7) {
          const ids = [pick(layers).id];
          if (rnd() < 0.3) ids.push(pick(layers).id);
          const dir = pick(['front', 'back', 'up', 'down']);
          arrangeLayers(sc, ids, dir);
          checkInvariants(sc, `seed ${s0} step ${step} arrange ${dir} [${ids}]`, expected);
        } else {
          // addLayer replica: new layer before selected, same folder as selected
          const at = pick(layers);
          const l = makeLayer(rnd() < 0.25 ? 'group' : 'shape', `N${step}`, '', sc);
          if (l.type === 'group') l.open = true;
          if (at.folder) l.folder = at.folder;
          sc.layers.splice(Math.max(0, sc.layers.indexOf(at)), 0, l);
          expected.add(l.id);
          checkInvariants(sc, `seed ${s0} step ${step} create before ${at.name}`, expected);
        }
      }
    }
    expect(true).toBe(true);
  }, 60000);
});
