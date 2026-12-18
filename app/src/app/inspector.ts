import { $, eventTarget, q } from '@/app/dom';
import { gesture } from '@/app/gesture';
import { openDrawer } from '@/app/workspace';
import { setEase } from '@/commands/edit';
import { monitorEdit } from '@/engine/compositor';
import { baseValue, curve, val } from '@/model/interpolate';
import { clamp, rnd } from '@/model/math';
import { preceding } from '@/model/tracks';
import { type Layer } from '@/model/types';
import { cur, keyAt, scene, setValue } from '@/state/access';
import { patchUI, readUI, resetSelection, editFrame, editor } from '@/state/editor';
import { begin, commit } from '@/state/history';

export function controllingKey(l = cur(), k = readUI().prop) {
  let key = readUI().keys.find((x) => x.l === l?.id && x.p === k);
  let a = l?.props[k]?.keys;
  if (!a?.length) return null;
  return (key && keyAt(l!, k, key.f)) || preceding(a, editFrame()) || a[0];
}

export function easeKey() {
  return (
    controllingKey() || { e: readUI().ease, b: readUI().ease === 'Custom' ? readUI().customCurve : undefined }
  );
}

export function fitInspector() {
  const box = $('controls'),
    el = $('ease');
  if (el) el.style.removeProperty('height');
  if (!el || !el.offsetHeight || box.classList.contains('locked')) return;
  let available = box.getBoundingClientRect().bottom - el.getBoundingClientRect().top - box.scrollTop;
  if (available > 56 && available < 192)
    el.style.height = Math.floor(available - clamp(box.clientHeight * 0.043, 9, 19)) + 'px';
}

export function revealSection(id: string) {
  patchUI({ section: id });
  openDrawer('inspector');
}

export function applyField(k: string, n: number, obj: Layer = cur()!, f = editFrame()) {
  let r0 = baseValue(obj, k, f, scene());
  if (!obj.unlink && ['sx', 'sy'].includes(k)) {
    let other = k === 'sx' ? 'sy' : 'sx';
    setValue(obj, other, (n * baseValue(obj, other, f, scene())) / (r0 || 100), f);
  }
  setValue(obj, k, n, f);
  if (!readUI().keys.some((o) => o.l === obj.id && o.p === k && o.f === f)) resetSelection('key');
  patchUI({ prop: k });
}

export function dragInspector(e: PointerEvent) {
  let numeric = eventTarget(e).closest<HTMLElement>('[data-dragvalue]'),
    handle = eventTarget(e).closest<HTMLElement>('[data-ease-point]');
  let l = cur();
  if (!l || l.lock || e.button !== 0) return;
  if (numeric) {
    let k = numeric.dataset.dragvalue!,
      a = val(l, k),
      slot = q<HTMLInputElement>('input', numeric)!;
    gesture(
      e,
      (dx, _dy, ev, first) => {
        if (first) {
          slot.blur();
          begin();
        }
        let n = rnd(a + dx * (ev.shiftKey ? 5 : ev.altKey ? 0.05 : 1));
        applyField(k, n, l);
        monitorEdit();
      },
      (did) => {
        if (did) commit();
        else if (!eventTarget(e).matches('input')) {
          slot.focus();
          slot.select();
        }
      },
      'ew-resize',
      4,
      () => {
        editor().cancelEdit();
        monitorEdit();
      }
    );
  }
  if (handle) {
    e.preventDefault();
    let i = Number(handle.dataset.easePoint) * 2,
      r = $('ease').getBoundingClientRect(),
      k = easeKey(),
      b = curve(k).slice();
    const { ease, customCurve } = readUI();
    gesture(
      e,
      (dx, dy, _ev, first) => {
        if (first) begin();
        let a = b.slice();
        a[i] = rnd(clamp(b[i] + ((dx / r.width) * 260) / 246, 0, 1), 3);
        a[i + 1] = rnd(clamp(b[i + 1] - ((dy / r.height) * 80) / 59, -0.5, 1.5), 3);
        setEase('Custom', a);
        monitorEdit();
      },
      (did) => {
        if (did) commit();
      },
      'move',
      1,
      () => {
        editor().cancelEdit();
        patchUI({ ease, customCurve });
        monitorEdit();
      }
    );
  }
}
