// Layer reordering by gesture intent (Layers panel + timeline):
// the pointer's height over a row picks the slot — top edge before the
// row, bottom edge after its subtree, a group row's middle into the
// group — and the folder follows the pointed-at row. So dropping below
// a group's last child is the group bottom, below the group row itself
// exits the group, and above its first child is the group top. The fuzz
// asserts stack invariants plus that every drop lands exactly where the
// gesture pointed; hand cases pin the reported group-edge failures.
import { describe, it, expect } from 'vitest';
import { makeLayer, makeScene } from '@/model/factory';
import { visibleLayerRows } from '@/model/layerTree';
import { arrangeLayers, dropLayers, layerDropZone, withDescendants } from '@/nodes/graph';
import type { Layer, Scene } from '@/model/types';

let seed = 1234567;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const ri = (n: number) => Math.floor(rnd() * n);
const pick = <T,>(arr: T[]): T => arr[ri(arr.length)];

/** One user gesture: drag `ids` onto `target` at pointer fraction `frac`. */
function gestureDrop(sc: Scene, ids: string[], target: Layer, frac: number) {
  return dropLayers(sc, ids, { kind: layerDropZone(frac, target.type === 'group'), id: target.id });
}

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
const namesOf = (sc: Scene) => sc.layers.map((l) => l.name);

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

/** A(shape), G(group){G1,G2}, B(shape) — the reported failure shapes. */
function fixture(groupsOpen = true) {
  const sc = makeScene('T', 100, 100, 24, 24);
  const A = makeLayer('shape', 'A', '', sc);
  const G = makeLayer('group', 'G', '', sc);
  G.open = groupsOpen;
  const G1 = makeLayer('shape', 'G1', '', sc);
  const G2 = makeLayer('shape', 'G2', '', sc);
  const B = makeLayer('shape', 'B', '', sc);
  G1.folder = G.id;
  G2.folder = G.id;
  sc.layers = [A, G, G1, G2, B];
  return { sc, A, G, G1, G2, B };
}

describe('layer drop zones', () => {
  it('maps pointer height to before / into / after', () => {
    expect(layerDropZone(0.1, true)).toBe('before');
    expect(layerDropZone(0.5, true)).toBe('into');
    expect(layerDropZone(0.9, true)).toBe('after');
    expect(layerDropZone(0.4, false)).toBe('before');
    expect(layerDropZone(0.6, false)).toBe('after');
  });

  it('drags an item out of its group upward (above the group row)', () => {
    const { sc, G, G1 } = fixture();
    expect(gestureDrop(sc, [G1.id], G, 0.1)).toBe(true);
    expect(namesOf(sc)).toEqual(['A', 'G1', 'G', 'G2', 'B']);
    expect(G1.folder).toBeUndefined();
  });

  it('drags an item out of its group downward (below the group row)', () => {
    const { sc, G, G1 } = fixture();
    expect(gestureDrop(sc, [G1.id], G, 0.9)).toBe(true);
    expect(namesOf(sc)).toEqual(['A', 'G', 'G2', 'G1', 'B']);
    expect(G1.folder).toBeUndefined();
  });

  it('drops at the top of a group (above its first child)', () => {
    const { sc, G, G1, B } = fixture();
    expect(gestureDrop(sc, [B.id], G1, 0.1)).toBe(true);
    expect(namesOf(sc)).toEqual(['A', 'G', 'B', 'G1', 'G2']);
    expect(B.folder).toBe(G.id);
  });

  it('drops into a group from its middle band, opening it', () => {
    const { sc, G, B } = fixture(false);
    expect(gestureDrop(sc, [B.id], G, 0.5)).toBe(true);
    expect(namesOf(sc)).toEqual(['A', 'G', 'B', 'G1', 'G2']);
    expect(B.folder).toBe(G.id);
    expect(G.open).toBe(true);
  });

  it('drops at the bottom of a group without leaving it (below last child)', () => {
    const { sc, G, G2, A } = fixture();
    expect(gestureDrop(sc, [A.id], G2, 0.9)).toBe(true);
    expect(namesOf(sc)).toEqual(['G', 'G1', 'G2', 'A', 'B']);
    expect(A.folder).toBe(G.id);
  });

  it('refuses to drop a group into itself', () => {
    const { sc, G, G1 } = fixture();
    expect(gestureDrop(sc, [G.id], G1, 0.1)).toBe(false);
    expect(gestureDrop(sc, [G.id], G, 0.5)).toBe(false);
    expect(namesOf(sc)).toEqual(['A', 'G', 'G1', 'G2', 'B']);
  });
});

describe('layer reordering fuzz', () => {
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
          // panel/timeline gesture: drag onto a row at a pointer height
          const dragIds = [pick(layers).id];
          if (rnd() < 0.35) dragIds.push(pick(layers).id);
          const target = pick(layers);
          const frac = pick([0.1, 0.5, 0.9]) + (rnd() - 0.5) * 0.08;
          const zone = layerDropZone(frac, target.type === 'group');
          const preRows = idsOf(visibleLayerRows(sc.layers));
          const movingIds = new Set(withDescendants(sc, dragIds).map((l) => l.id));
          const movingBlock = preRows.filter((id) => movingIds.has(id));
          const moved = gestureDrop(sc, dragIds, target, frac);
          const ctx = `seed ${s0} step ${step} drop ${zone}@{${frac.toFixed(2)}} drag=[${dragIds}] target=${target.name} -> ${moved}`;
          const postRows = checkInvariants(sc, ctx, expected);
          if (moved) {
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
