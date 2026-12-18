import { reveal } from '@/studio/arrangement';
import { $ } from '@/app/dom';
import { gesture } from '@/app/gesture';
import { closePop } from '@/app/overlays';
import { paintPreview, sceneSize } from '@/engine/compositor';
import { clamp } from '@/model/math';
import { scene } from '@/state/access';
import { editor, patchUI, readUI } from '@/state/editor';
import { timelineVisible } from '@/state/view';
import { measureTimeline, updateTime } from '@/timeline/viewport';
export function workLayout() {
  let app = $('app'),
    desk = $('studio');
  let aw = app.clientWidth,
    small = aw < 880;
  if (small !== readUI().mobile) patchUI({ mobile: small });
  if (readUI().left) app.style.setProperty('--left', clamp(readUI().left, 202, aw * 0.33) + 'px');
  else app.style.removeProperty('--left');
  if (readUI().right) app.style.setProperty('--right', clamp(readUI().right, 256, aw * 0.34) + 'px');
  else app.style.removeProperty('--right');
  if (readUI().col)
    app.style.setProperty('--column', clamp(readUI().col, small ? 133 : 212, aw * 0.63) + 'px');
  else app.style.removeProperty('--column');
  let he = desk.clientHeight,
    hh =
      aw < 547 && readUI().split === 0.48
        ? clamp((((aw - 10) * scene().h) / scene().w + 130) / he, 0.34, 0.49)
        : readUI().split;
  let px = clamp(hh * he, Math.min(218, he * 0.44), he - Math.min(he * 0.43, 210));
  desk.style.setProperty('--split', Math.floor(px) + 'px');
  if (!small && readUI().uiMode !== 'monitor') closeDrawer();
}
export function closeDrawer() {
  if (readUI().drawer) patchUI({ drawer: null });
}
export function openDrawer(x: string) {
  if (x !== 'inspector' && x !== 'library') return;
  reveal(x);
  patchUI(x === 'inspector' ? { rightOpen: true } : { leftOpen: true });
  if (readUI().uiMode === 'time' || (innerWidth >= 880 && readUI().uiMode === 'monitor')) {
    setWorkspace('studio');
    if (innerWidth >= 880) return;
  }
  if (innerWidth < 880 || readUI().uiMode === 'monitor') {
    patchUI({ drawer: x });
    closePop();
  }
}
export function setWorkspace(m: string) {
  patchUI({
    uiMode: readUI().uiMode === m || (m !== 'time' && m !== 'monitor') ? 'studio' : m,
    drawer: null,
  });
}
export function setTimelineOpen(open: boolean) {
  if (open !== timelineVisible(readUI())) patchUI({ uiMode: 'studio', timelineOpen: open, drawer: null });
}
export function refresh() {
  editor().ensureFocus();
  sceneSize();
  measureTimeline();
  updateTime();
}
export function startResize(id: string, e: PointerEvent) {
  e.preventDefault();
  let split = $('workbench').offsetHeight,
    w =
      document.querySelector<HTMLElement>('[data-studio-pane][data-position=left]:not([hidden])')
        ?.offsetWidth ?? $('library').offsetWidth,
    r =
      document.querySelector<HTMLElement>('[data-studio-pane][data-position=right]:not([hidden])')
        ?.offsetWidth ?? $('inspector').offsetWidth,
    c = $('column-head').offsetWidth;
  gesture(
    e,
    (dx, dy) => {
      if (id === 'hgrip') patchUI({ split: (split + dy) / $('studio').clientHeight });
      else if (id === 'grip-left') patchUI({ left: w + dx });
      else if (id === 'split-col') patchUI({ col: c + dx });
      else patchUI({ right: r - dx });
      workLayout();
      sceneSize();
      paintPreview();
      measureTimeline();
    },
    () => {},
    id === 'hgrip' ? 'ns-resize' : 'ew-resize'
  );
}
export function resetLayout() {
  patchUI({ split: 0.48, left: 0, right: 0, col: 0 });
  workLayout();
  refresh();
}
export function syncVertical() {
  for (let [box, k] of [
    ['controls', 'ui'],
    ['lanes', 'timeline'],
    ['assets', 'asset'],
  ]) {
    let el = $(box),
      rail = $(k + '-scroll');
    if (!rail || !el) continue;
    if (Math.round(el.scrollHeight) <= Math.round(el.offsetHeight) + 1 || !el.offsetHeight) {
      rail.hidden = true;
      continue;
    }
    rail.hidden = false;
    rail.style.top = el.offsetTop + 'px';
    rail.style.height = el.offsetHeight + 'px';
    (rail.firstElementChild as HTMLElement).style.height = (el.offsetHeight / el.scrollHeight) * 100 + '%';
    (rail.firstElementChild as HTMLElement).style.top = (el.scrollTop / el.scrollHeight) * 100 + '%';
  }
}
