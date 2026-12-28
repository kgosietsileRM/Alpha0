import { LayerMenu } from '@/fx/LayerMenu';
import { createElement, Fragment } from 'react';
import { linked, linkIssue, linkStage } from '@/space/stageLink';
import { foregroundPass } from '@/engine/compositor';
import { $, q } from '@/app/dom';
import { revealSection } from '@/app/inspector';
import { closeDialog, modal, pop, say } from '@/app/overlays';
import { closeDrawer } from '@/app/workspace';
import { addLayer } from '@/commands/edit';
import {
  audioAnalysis,
  controllerDialog,
  createEffect,
  createMask,
  expressionDialog,
  ikDialog,
  linkPropertyDialog,
  pinDialog,
  poseDialog,
} from '@/commands/forms';
import { register, run } from '@/commands/registry';
import { inputDialog, help, toggleField } from '@/components/Fields';
import { scheduleSave } from '@/engine/io';
import { FX } from '@/model/constants';
import { captureFX, restoreFX, clearDetails, nameMasks, maskChannels } from '@/model/finishing';
import { uid } from '@/model/math';
import { drawn, prop } from '@/model/tracks';
import { L, cur, put, scene } from '@/state/access';
import { patchUI, publishDraft, readUI, selectLayer, workingProject } from '@/state/editor';
import { assertEditable, mutate } from '@/state/history';
import { quickSelection } from '@/timeline/gestures';
import { at } from './menus';

register({
  'dock-panel': (id, el) => {
    if (el instanceof HTMLElement && el.getAttribute('aria-pressed') === 'true') {
      return run('dock-close', 'inspector');
    }
    if (id === 'bone2' && cur()?.skeleton && readUI().rigLayer !== cur()?.id) run('rig-toggle');
    revealSection(id);
  },
  panel: (v) => {
    if (cur()) revealSection(v);
  },
  'layer-fx': (v) => {
    selectLayer(v);
    quickSelection();
    revealSection('fx');
  },
  favorites: () => {
    patchUI({ favOnly: !readUI().favOnly });
  },
  favorite: (v) => {
    workingProject().favorites = workingProject().favorites.includes(v)
      ? workingProject().favorites.filter((x) => x !== v)
      : [v, ...workingProject().favorites];
    publishDraft();
    scheduleSave();
  },
  'add-effect': (_, el) => pop(at(el), createElement(LayerMenu), 454, 'layer-effects'),
  'fx-bypass': () => {
    if (assertEditable()) mutate(() => (cur()!.bypass = !cur()!.bypass));
  },
  'fx-add': (v) => {
    let l = cur();
    if (l?.lock) {
      assertEditable(l);
      return;
    }
    mutate(() => {
      if (!l || (!drawn(l) && l.type !== 'group')) l = addLayer('adjust');
      createEffect(l, v);
    }, FX[v][0] + ' applied');
    revealSection('fx');
  },
  'effect-menu': (v, el) =>
    pop(
      at(el),
      [
        ['Duplicate', 'effect-edit', 'Copy', '', 'duplicate:' + v],
        ['Copy effect', 'effect-edit', 'ClipboardCopy', '', 'copy:' + v],
        ['Save as preset…', 'effect-edit', 'Star', '', 'save:' + v],
        ['Reset', 'effect-edit', 'RotateCcw', '', 'reset:' + v],
        ['Remove', 'effect-edit', 'Trash2', '', 'delete:' + v],
      ],
      200
    ),
  'effect-edit': (v) => {
    let [k, id] = v.split(':'),
      l = cur();
    if (!assertEditable(l)) return;
    let fx = l.fx.find((f) => f.id === id);
    if (!fx) return;
    if (k === 'copy') {
      patchUI({ fxCopy: captureFX(l, fx) });
      say('Effect copied · use Paste from Effects');
      return;
    }
    if (k === 'save') {
      inputDialog('Save effect preset', 'Name', FX[fx.type][0] + ' preset', (name) =>
        mutate(() => {
          workingProject().effectPresets ??= [];
          workingProject().effectPresets!.push({ name, id: uid(), ...captureFX(l, fx) });
        })
      );
      return;
    }
    mutate(() => {
      let i = l.fx.indexOf(fx);
      const current = readUI().prop;
      if (k === 'reset' || k === 'delete') {
        clearDetails(l, fx);
        if (current.startsWith(id + '__')) patchUI({ prop: k === 'reset' ? id : 'x' });
      }
      if (k === 'toggle') fx.off = !fx.off;
      else if (k === 'reset') {
        const spec = FX[fx.type];
        l.props[id] = { v: spec[4], keys: [], label: spec[0] + ' · ' + spec[1] };
      } else if (k === 'delete') {
        l.fx.splice(i, 1);
        delete l.props[id];
        if (readUI().prop === id) patchUI({ prop: 'x' });
      } else if (k === 'duplicate') {
        createEffect(l, fx.type, l.props[id]);
        restoreFX(l, l.fx[l.fx.length - 1], captureFX(l, fx));
      } else {
        l.fx.splice(i, 1);
        l.fx.splice(i + (k === 'up' ? -1 : 1), 0, fx);
      }
    });
  },
  'fx-preset': (v) => {
    let a = v === 'paste' ? readUI().fxCopy : workingProject().effectPresets?.find((x) => x.id === v);
    if (a && assertEditable()) {
      mutate(() => {
        const l = cur()!;
        if (!Object.hasOwn(FX, a.type)) return;
        createEffect(l, a.type, a.t);
        restoreFX(l, l.fx[l.fx.length - 1], a);
      });
      revealSection('fx');
    }
  },
  'add-mask': (_, el) =>
    pop(
      at(el),
      [
        ['Ellipse', 'mask-new', 'Circle', '', 'Ellipse'],
        ['Rectangle', 'mask-new', 'Square', '', 'Rectangle'],
        ['Draw path', 'tool', 'PenTool', '', 'mask'],
      ],
      193
    ),
  'mask-new': (v) => {
    if (!cur() || !drawn(cur())) {
      say('Select a visual layer');
      return;
    }
    if (!assertEditable()) return;
    mutate(() => createMask(cur()!, v));
    revealSection('masks');
  },
  'mask-edit': (v) => {
    let [id, k] = v.split(':'),
      l = cur(),
      a = l?.masks.find((m) => m.id === id);
    if (!a || !assertEditable(l)) return;
    mutate(() => {
      if (k === 'delete') {
        l.masks = l.masks.filter((o) => o !== a);
        const keys = Object.keys(maskChannels).map((suffix) => id + suffix);
        keys.forEach((key) => {
          delete l.props[key];
        });
        if (keys.includes(readUI().prop)) patchUI({ prop: 'x' });
        nameMasks(l);
      }
      if (k === 'toggle') a.off = !a.off;
      if (k === 'invert') a.inverse = !a.inverse;
    });
  },
  'camera-cut': () => {
    const l = cur();
    if (!assertEditable(l)) return;
    const frame = readUI().frame;
    const pass = l.space?.role === 'Camera' ? foregroundPass(scene(), frame) : undefined;
    const cut = (link = false) =>
      mutate(() => {
        l.in = frame;
        if (l.space && l.out <= l.in) l.out = scene().n;
        scene().layers = scene().layers.filter((x) => x !== l);
        scene().layers.unshift(l);
        if (link && pass) linkStage(pass, 'camera', frame);
      });
    if (!pass || linked(pass, 'camera')) return cut();
    const reason = linkIssue(pass, 'camera');
    modal(
      'Cut to ' + l.name,
      createElement(
        Fragment,
        null,
        help(
          `Start the selected camera at frame ${frame}. “${pass.group.name}” currently uses its own framing.`
        ),
        reason
          ? help(reason)
          : toggleField('Use timeline cameras in “' + pass.group.name + '” from here', 'useGraph', true)
      ),
      { ok: reason ? 'Cut on timeline' : 'Cut here', icon: 'Clapperboard', submit: (v) => cut(!!v.useGraph) }
    );
  },
  'add-pin': () => pinDialog(),
  'remove-pin': (v) => mutate(() => (cur()!.pins = cur()!.pins.filter((p) => p.id !== v))),
  ik: () => ikDialog(),
  pose: () => poseDialog(),
  'apply-pose': (v) => {
    closeDialog();
    mutate(() => {
      for (let a of workingProject().poses[v]) {
        let l = L(a.id) || cur();
        if (l && !l.lock) for (let [k, n] of Object.entries(a.channels)) put(l, k, readUI().frame, n);
      }
    }, 'Applied ' + v);
  },
  expression: () => {
    expressionDialog();
  },
  'link-property': () => linkPropertyDialog(),
  snippet: (v) => {
    let el = q<HTMLTextAreaElement>('[name=expr]', $('modal'));
    if (el) {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.focus();
    }
  },
  'expr-clear': () => {
    closeDialog();
    if (cur()) mutate(() => delete prop(cur()!, readUI().prop).expr);
  },
  'lip-sync': () => audioAnalysis('lip'),
  'to-keys': () => audioAnalysis('keys'),
  morph: (id) => {
    patchUI({ morphTarget: id });
    run('tool', 'morph');
    closeDrawer();
  },
  'add-control': () => controllerDialog(),
});
