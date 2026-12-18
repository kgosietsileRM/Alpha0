import { $ } from '@/app/dom';
import { invalidate, rendered } from '@/engine/compositor';
import { workCache } from '@/engine/footage';
import { isIn } from '@/model/tracks';
import { type Project } from '@/model/types';
import { scene } from '@/state/access';
import { readUI, workingProject, type Checkpoint } from '@/state/editor';
import { pxAt, viewport } from '@/timeline/viewport';
/* Keep preview frames outside edited clip spans when there are no dependencies. */
export function invalidateChanges(previous: Checkpoint | null) {
  workCache.clear();
  if (
    !previous ||
    previous.scene !== readUI().scene ||
    previous.document.length > 1500000 ||
    !rendered.size
  ) {
    invalidate();
    return;
  }
  let before = JSON.parse(previous.document) as Project,
    now = scene(),
    a = before.scenes[readUI().scene];
  if (
    !a ||
    before.materials?.length ||
    workingProject().materials?.length ||
    now.layers.some((t) => t.light2) ||
    !!now.space ||
    now.layers.some((l) => l.reel) ||
    a.layers.some((l) => l.reel) ||
    !!a.space ||
    now.layers.some((l) => !!l.space) ||
    a.layers.some((l) => !!l.space) ||
    a.layers.length !== now.layers.length ||
    now.layers.some(
      (l, i) =>
        l.id !== a.layers[i].id ||
        l.nodeGraph ||
        l.placement ||
        a.layers[i].placement ||
        a.layers[i].nodeGraph ||
        l.child ||
        l.matte ||
        Object.values(l.props).some((t) => t.expr || t.link)
    ) ||
    a.w !== now.w ||
    a.h !== now.h ||
    a.fps !== now.fps ||
    a.n !== now.n ||
    JSON.stringify(before.media) !== JSON.stringify(workingProject().media)
  ) {
    invalidate();
    return;
  }
  for (let [i, l] of now.layers.entries()) {
    let was = a.layers[i];
    if (JSON.stringify(was) === JSON.stringify(l)) continue;
    if (
      l.solo !== was.solo ||
      l.type === 'group' ||
      now.layers.some((t) => t.parent === l.id || t.target === l.id)
    ) {
      invalidate();
      return;
    }
    for (let f of rendered.keys()) if (isIn(was, f) || isIn(l, f)) rendered.delete(f);
  }
  drawCache();
}
export function drawCache() {
  let c = $('cache');
  if (!c) return;
  let ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  if (rendered.size + workCache.size < 2) return;
  ctx.fillStyle = '#75d6a4';
  let scale = c.width / viewport().width;
  for (let f of [...rendered.keys(), ...workCache.keys()])
    ctx.fillRect(pxAt(f) * scale, 0, viewport().px * scale + 1, c.height);
}
