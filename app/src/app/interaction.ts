import { closeEffectStudio, useEffectStudio } from '@/fx/Launch';
import { isBranch } from '@/components/MenuItem';
import { foldBranch, dismissDialog } from '@/app/overlays';
import { setRelink } from '@/engine/io';
import { hidePalette, palette } from '@/draw/palette';
import { pixelKey } from '@/art/pixel/input';
import { isArt } from '@/art/catalog';
import { activeTrace } from '@/ink/edit';
import { isInk } from '@/ink/tools';
import { useWork, update as updateSpace } from '@/space/work';
import { watchCanvas } from '@/draw/devices';
import { drawingPoint, gestureStage, wheelStage } from '@/app/canvas';
import { $, eventTarget, qa } from '@/app/dom';
import { dragging, swallowed } from '@/app/gesture';
import { closePop, hideTip, hoverTip, overlays, pop, say } from '@/app/overlays';
import { closeDrawer, refresh, setWorkspace, workLayout } from '@/app/workspace';
import { uiOptions } from '@/commands/forms';
import { celItems, keyItems, showAddMenu, showLayerMenu, showPropertyMenu } from '@/commands/menus';
import { run, type Anchor } from '@/commands/registry';
import { hotDialog, hotList, keyName } from '@/commands/shortcuts';
import { renderTask } from '@/engine/export';
import { bundle, db, store } from '@/engine/io';
import { go, pause } from '@/engine/transport';
import { mod } from '@/model/math';
import { L, celAt, cur } from '@/state/access';
import { editor, patchUI, readUI, resetSelection, selectLayer } from '@/state/editor';
import { gestureTimeline, quickSelection, wheelTimeline } from '@/timeline/gestures';
import { pointerFrame } from '@/timeline/viewport';
import type { MouseEvent as ReactMouseEvent } from 'react';

let sameSource: Anchor = null;
function contextMenu(e: MouseEvent) {
  if (eventTarget(e).closest<HTMLElement>('input,textarea,select')) return;
  e.preventDefault();
  hideTip();
  let el = eventTarget(e),
    D = el.closest<HTMLElement>('[data-act]')?.dataset,
    pt = { x: e.clientX, y: e.clientY };
  if (!$('modal').hidden) return;
  if (el.closest('#topbar,[data-quick-tools]')) {
    pop(pt, [
      ['Customize workspace…', 'personalize', 'Wrench'],
      ['Settings & profiles…', 'profiles', 'CircleUserRound'],
      ['Manage layouts…', 'manager', 'PanelsTopLeft'],
    ]);
    return;
  }
  if (el.closest('#space-panel')) {
    run('space-views', '', pt);
    return;
  }
  if (el.closest<HTMLElement>('#viewbar,#stage')) {
    run('view-options', '', pt);
    return;
  }
  if (el.closest<HTMLElement>('#transport')) {
    if (D?.act === 'mute') uiOptions('audio');
    else run('play-menu', '', pt);
    return;
  }
  if (el.closest<HTMLElement>('#edit-tools')) {
    let w = D?.v;
    if (w && ['snap', 'onion'].includes(w)) uiOptions(w);
    else run('timeline-options', '', pt);
    return;
  }
  if (el.closest('[data-toolbox]')) {
    if (isInk(readUI().tool)) run('ink-options', '', pt);
    else if (isArt(readUI().tool)) run('art-options', '', pt);
    return;
  }
  if (el.closest<HTMLElement>('#assets')) {
    const object = el.closest<HTMLElement>('[data-object]')?.dataset.object;
    if (object) return showLayerMenu(object, pt);
    if (readUI().mode !== 'edit' && readUI().lib === 'scene') {
      run('space-menu', '', pt);
      return;
    }
    let id = el.closest<HTMLElement>('[data-asset]')?.dataset.asset;
    if (id) run('asset-more', id, pt);
    else run('import');
    return;
  }
  if (el.closest<HTMLElement>('#ruler,#needle')) {
    let id = el.closest<HTMLElement>('[data-marker]')?.dataset.marker,
      f = pointerFrame(e);
    pause();
    go(f, false);
    if (id) {
      resetSelection('marker');
      patchUI({ mark: id });
      pop(
        pt,
        [
          ['Edit marker…', 'edit-marker', 'Pencil', '', id],
          ['Delete marker', 'marker-delete', 'Trash2', '', id],
        ],
        190
      );
    } else
      pop(pt, [
        ['New marker…', 'marker', 'BookmarkPlus', '*'],
        ['Set work start', 'work-edge', 'ArrowRightToLine', '[', 'a'],
        ['Set work end', 'work-edge', 'ArrowLeftToLine', ']', 'b'],
        ['Work area…', 'work-area', 'StretchHorizontal'],
        ['Reset work area', 'work-reset', 'RotateCcw'],
        ['Scene duration…', 'scene-duration', 'Timer'],
        ['Timeline settings…', 'options', 'Settings2', '', 'timeline'],
      ]);
    return;
  }
  const field = el.closest<HTMLElement>('[data-field]')?.dataset.field;
  if (field) {
    showPropertyMenu(field, pt);
    return;
  }
  let l = L(
      el.closest<HTMLElement>('[data-l]')?.dataset.l || el.closest<HTMLElement>('[data-xs]')?.dataset.xs
    ),
    pr = el.closest<HTMLElement>('[data-p]')?.dataset.p;
  if (l) {
    if (el.closest('[data-cel],[data-xs]')) pause();
    let key = el.closest<HTMLElement>('[data-key]'),
      cel = el.closest<HTMLElement>('[data-cel]');
    if (!readUI().sel.includes(l.id)) selectLayer(l.id);
    if (key) {
      let f = Number(key.dataset.key),
        props = key.dataset.props!.split(',');
      patchUI({ prop: props[0] });
      if (!readUI().keys.some((t) => t.f === f && t.l === l.id && props.includes(t.p))) {
        resetSelection('key');
        patchUI({ keys: props.map((p) => ({ l: l.id, p, f })) });
      }
      if (!editor().playing) go(f, false);
      quickSelection();
      pop(pt, keyItems());
      return;
    }
    if (cel || (el.closest<HTMLElement>('[data-xs]') && l.cels)) {
      let f = cel ? Number(cel.dataset.cel) : Number(el.closest<HTMLElement>('[data-xf]')?.dataset.xf);
      let c = celAt(l, f);
      if (!readUI().cels.some((t) => t.l === l.id && t.f === c?.f)) {
        resetSelection('cel');
        if (c) patchUI({ cels: [{ l: l.id, f: c.f }] });
      }
      go(f, false);
      quickSelection();
      pop(pt, celItems());
      return;
    }
    if (readUI().range && el.closest<HTMLElement>('.lane')) {
      pop(pt, [
        ['Copy time range', 'copy', 'Copy'],
        ['Delete range', 'delete', 'Trash2'],
        ['Edit range…', 'range-edit', 'StretchHorizontal'],
        ['Reverse range…', 'range-edit', 'ArrowLeftRight', '', 'reverse'],
        ['Duplicate range…', 'range-edit', 'CopyPlus', '', 'duplicate'],
      ]);
      return;
    }
    if (pr) {
      if (!editor().playing && el.closest<HTMLElement>('.lane')) go(pointerFrame(e), false);
      showPropertyMenu(pr, pt);
      return;
    }
    if (el.closest<HTMLElement>('#graph')) {
      if (!editor().playing) go(pointerFrame(e), false);
      run('graph-menu', '', pt);
      return;
    }
    if (!editor().playing && el.closest<HTMLElement>('.lane')) go(pointerFrame(e), false);
    resetSelection();
    quickSelection();
    showLayerMenu(l.id, pt);
    return;
  }
  if (el.closest<HTMLElement>('#timebody')) showAddMenu(pt);
}

export function handleCommandClick(event: ReactMouseEvent<HTMLElement>) {
  const e = event.nativeEvent;
  hideTip();
  if (swallowed) {
    e.preventDefault();
    return;
  }
  let el = (eventTarget(e) as Element).closest<HTMLButtonElement & { savedRect?: DOMRect }>('[data-act]');
  if (!el?.dataset.act || el.disabled) return;
  e.preventDefault();
  if (sameSource === el) {
    sameSource = null;
    return;
  }
  if (el.closest<HTMLElement>('#popover')) {
    el.savedRect = el.getBoundingClientRect();
    closePop();
  }
  if (el.closest<HTMLElement>('#modal') && el.dataset.act === 'close-dialog') {
    dismissDialog('button');
    return;
  }
  if (
    el.closest<HTMLElement>('[data-section]') &&
    cur()?.lock &&
    !['fold', 'layer-flag'].includes(el.dataset.act)
  ) {
    say('Unlock the layer to edit', 'Lock');
    return;
  }
  run(el.dataset.act, el.dataset.v || '', el, e);
}

function menuKey(e: KeyboardEvent, target: HTMLElement) {
  const { menu, branches } = overlays();
  if (
    menu &&
    e.key === 'ArrowLeft' &&
    target instanceof HTMLInputElement &&
    target.type === 'search' &&
    !target.value &&
    target.closest('[data-menu-level]:not([data-menu-level="0"])')
  ) {
    e.preventDefault();
    foldBranch(branches.length - 1, true);
    return true;
  }
  if (
    !menu ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    target.closest('input,textarea,select,[contenteditable],[data-ink-menu]')
  )
    return false;
  const box =
    target.closest<HTMLElement>('[data-menu-level]:not([data-covered])') ??
    document.getElementById('flyout-' + branches.length) ??
    $('popover');
  const level = Number(box.dataset.menuLevel);
  const rows = qa('[role=menuitem]:not(:disabled),[data-act=set-color]', box).filter(
    (el) => el.closest('[data-menu-level]') === box
  );
  let i = rows.indexOf(target);
  if (e.key === 'Tab' && rows.length) {
    closePop();
    return true;
  }
  if (e.key === 'ArrowLeft' && level > 0) {
    foldBranch(level - 1, true);
  } else if (!rows.length) return false;
  else if (e.key === 'ArrowRight' && i >= 0 && target.hasAttribute('aria-haspopup')) target.click();
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    // Left at the root and Right on leaves should not nudge the layer or seek.
    e.preventDefault();
    return true;
  } else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) target.click();
  else if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
    if (e.key === 'Home' || e.key === 'End') i = e.key === 'Home' ? 0 : rows.length - 1;
    else i = mod((i < 0 && e.key === 'ArrowUp' ? 0 : i) + (e.key === 'ArrowUp' ? -1 : 1), rows.length);
    foldBranch(level);
    rows[i].focus();
  } else return false;
  e.preventDefault();
  return true;
}

function handleKey(e: KeyboardEvent) {
  let name = keyName(e),
    target = eventTarget(e);
  if ((e.ctrlKey || e.metaKey) && e.key === ',' && $('modal').hidden) {
    e.preventDefault();
    uiOptions('prefs');
    return;
  }
  const capture = readUI().shortcutCapture;
  if (capture) {
    if (['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) return;
    e.preventDefault();
    if (e.key !== 'Escape') {
      let conflict = hotList().find((k) => k[1] === name && k[0] !== capture);
      if (conflict)
        patchUI({
          shortcutMap: {
            ...readUI().shortcutMap,
            [conflict[0]]: hotList().find((k) => k[0] === capture)?.[1] ?? '',
          },
        });
      patchUI({ shortcutMap: { ...readUI().shortcutMap, [capture]: name } });
      store('shortcuts', readUI().shortcutMap).catch(() => {});
    }
    patchUI({ shortcutCapture: null });
    hotDialog();
    return;
  }
  if (menuKey(e, target)) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    if (!$('popover').hidden) {
      const source = overlays().menu?.source;
      closePop();
      if (source instanceof HTMLElement && source.isConnected) source.focus({ preventScroll: true });
    } else if (!$('modal').hidden) dismissDialog('escape');
    else if (useEffectStudio.getState().target && !dragging) closeEffectStudio();
    else if (readUI().drawer) closeDrawer();
    else if (useWork.getState().optic !== 'Off' && document.getElementById('space-panel'))
      updateSpace({ optic: 'Off', scope: false });
    else if (eventTarget(e).id === 'l-query') run('layer-search');
    else if (eventTarget(e).tagName === 'INPUT') eventTarget(e).blur();
    else if (pixelKey('Escape')) return;
    else if (readUI().trace2 || readUI().join2) run('ink-finish');
    else if (palette().open && document.getElementById('tool-palette')) hidePalette();
    else if (readUI().sel.length) {
      resetSelection();
      patchUI({ sel: [] });
      quickSelection();
    } else if (readUI().tool !== 'select' || readUI().clipTool !== 'select') run('tool', 'select');
    else if (readUI().rigLayer && readUI().rigLayer === cur()?.id) run('rig-toggle', readUI().rigLayer);
    else if (readUI().uiMode !== 'studio') setWorkspace('studio');
    else {
      resetSelection();
      quickSelection();
    }
    return;
  }
  if (!$('modal').hidden) return;
  if (target.closest('[data-personalize],[data-quick-tools]') && ['Tab', 'Enter', ' '].includes(e.key))
    return;
  if (target.closest('#topbar') && e.key === 'Tab') return;
  if (
    target.matches('button:focus-visible') &&
    (isBranch(target.dataset.act || '') || target.hasAttribute('data-switch-menu')) &&
    ['Enter', ' '].includes(e.key)
  )
    return;
  if (target.matches('#controls button:focus-visible') && ['Enter', ' '].includes(e.key)) return;
  if (target.matches('input:not([type=range]),textarea,select,[contenteditable]')) {
    if (e.key === 'Enter' && target.tagName === 'INPUT') {
      e.preventDefault();
      target.blur();
    }
    return;
  }
  // Let focused sliders use their native increments and endpoints. Home/End
  // must not move the playhead out from under a deformation proof.
  if (
    target.matches('input[type=range]') &&
    (e.key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(name))
  )
    return;
  if (e.key === 'Enter' && target.matches('[role=button],[role=menuitem]')) {
    target.click();
    return;
  }

  const ui = readUI();
  if ($('popover').hidden && !dragging && pixelKey(name)) {
    e.preventDefault();
    return;
  }
  if (ui.tool === 'direct' && ui.anchor2 && ['Delete', 'Backspace'].includes(name) && !dragging) {
    e.preventDefault();
    run('ink-delete');
    return;
  }
  if (isInk(ui.tool) && $('popover').hidden && !dragging) {
    const end = ui.trace2 || ui.join2;
    if (name === 'Enter' && end) {
      e.preventDefault();
      run('ink-finish');
      return;
    }
    if ((name === 'Delete' || name === 'Backspace') && ui.anchor2) {
      e.preventDefault();
      run('ink-delete');
      return;
    }
    if (end && (name === 'Delete' || name === 'Backspace' || name === 'Ctrl+Z')) {
      if (ui.join2 || (ui.trace2 && 'start' in ui.trace2)) {
        e.preventDefault();
        run('ink-finish');
        return;
      }
      if (name !== 'Ctrl+Z') {
        e.preventDefault();
        const tr = ui.trace2;
        if (tr && 'layer' in tr && tr.resumed === activeTrace()?.paths[0]?.knots.length) run('ink-finish');
        else run('undo');
        return;
      }
    }
  }
  if (name === 'Ctrl+Y') name = 'Ctrl+Shift+Z';
  if (name === 'Backspace') name = 'Delete';
  let item = hotList().find((arr) => arr[1] === name);
  if (!item || dragging) return;
  // Never fall through to deleting a timeline layer while the node editor is
  // empty, loading or has a popover open. The canvas handles node selection.
  if (
    (readUI().mode === 'nodes' ||
      (readUI().mode === 'edit' && document.querySelector('[data-graph-controls]'))) &&
    ['copy', 'paste', 'duplicate', 'delete', 'cut', 'select-all'].includes(item[2])
  ) {
    e.preventDefault();
    return;
  }
  e.preventDefault();
  if (e.repeat && !['step', 'nudge', 'jump', 'zoom'].includes(item[2])) return;
  closePop();
  run(item[2], item[3]);
}

export function wireApp(signal: AbortSignal) {
  watchCanvas(signal, drawingPoint);
  $('mediaInput').addEventListener('cancel', () => setRelink(null), { signal });
  document.addEventListener('pointerover', hoverTip, { signal });
  // Lateral tracking only after opening a menu in this same toolbar. Never
  // run an editing command, value picker or dialog while crossing the bar.
  let pending: number | undefined;
  document.addEventListener(
    'pointerover',
    (e) => {
      const root = overlays().menu,
        src = root?.source;
      if (e.pointerType !== 'mouse' || e.buttons || !(src instanceof HTMLElement)) return;
      const button = eventTarget(e).closest<HTMLButtonElement>('button');
      if (!button || button === src || button.disabled || button.closest('#popover')) return;
      const bar = src.closest(
        '#topbar,#column-head,#edit-tools,#modebar,#transport,#viewbar,[data-graph-controls],[data-quick-tools]'
      );
      if (!bar?.contains(button)) return;
      const canSwitch = (el: HTMLElement) =>
        el.hasAttribute('data-switch-menu') || isBranch(el.dataset.act || '');
      if (!canSwitch(src) || !canSwitch(button)) return;
      clearTimeout(pending);
      pending = window.setTimeout(() => {
        if (overlays().menu === root && button.isConnected && button.matches(':hover') && !button.disabled)
          button.click();
      }, 145);
    },
    { signal }
  );
  signal.addEventListener('abort', () => clearTimeout(pending));
  document.addEventListener('keydown', handleKey, { signal });
  document.addEventListener('contextmenu', contextMenu, { signal });
  document.addEventListener('wheel', hideTip, { signal, passive: true });
  $('timebody').addEventListener('wheel', wheelTimeline, { signal, passive: false });
  $('stage').addEventListener('wheel', wheelStage, { signal, passive: false });
  // Safari sends trackpad pinch as gesture events rather than wheel events.
  const gesturable = (el: HTMLElement) =>
    el as unknown as EventTarget & {
      addEventListener(t: string, fn: (e: Event) => void, o?: AddEventListenerOptions): void;
    };
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    gesturable($('timebody')).addEventListener(type, gestureTimeline, {
      signal,
      passive: type === 'gestureend' ? undefined : false,
    });
    gesturable($('stage')).addEventListener(type, gestureStage, {
      signal,
      passive: type === 'gestureend' ? undefined : false,
    });
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      hideTip();
      sameSource = null;
      // Some scrubs prevent the browser's default focus change. Settle a
      // typed edit before that drag captures the working layer reference.
      const current = document.activeElement;
      if (
        current instanceof HTMLElement &&
        current !== eventTarget(e) &&
        current.matches('[data-live-field]')
      )
        current.blur();
      let t = eventTarget(e),
        inside = t.closest<HTMLElement>('#popover');
      if (!$('popover').hidden && !inside) {
        // A tap to dismiss a tool list must not also put a mark on the paper.
        if (overlays().menu?.id.startsWith('ink-rail:') && t.closest('#stage')) {
          closePop();
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (t.closest<HTMLElement>('[data-act]') === overlays().menu?.source)
          sameSource = overlays().menu?.source ?? null;
        closePop();
      }
      if (t === $('modal')) {
        dismissDialog('outside');
        return;
      }
      if (t.closest<HTMLElement>('[data-resize]')) return;
      if (t.closest<HTMLElement>('.label-row button')) {
        let row = t.closest<HTMLElement>('[draggable=true]');
        if (row) {
          row.draggable = false;
          window.addEventListener(
            'pointerup',
            () => {
              row.draggable = true;
            },
            { once: true, signal }
          );
        }
      }
    },
    { capture: true, signal }
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden && !renderTask) pause();
    },
    { signal }
  );
  let resizeID = 0;
  window.addEventListener(
    'resize',
    () => {
      cancelAnimationFrame(resizeID);
      resizeID = requestAnimationFrame(() => {
        closePop();
        workLayout();
        refresh();
      });
    },
    { signal }
  );
  window.addEventListener(
    'pagehide',
    () => {
      if (editor().dirty && readUI().autosave && db) store('recovery', bundle()).catch(() => {});
    },
    { signal }
  );
  signal.addEventListener('abort', () => cancelAnimationFrame(resizeID));
}
