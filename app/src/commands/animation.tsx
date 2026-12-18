import { defaultsFor } from '@/space/data';
import { driven } from '@/nodes/runtime';
import { showBake } from './nodes';
import { easeKey } from '@/app/inspector';
import { modal, pop, say } from '@/app/overlays';
import { editCels, primaryProperty, setEase, toggleKey, transformKeys } from '@/commands/edit';
import { keyDialog, parameterForm } from '@/commands/forms';
import { register, run } from '@/commands/registry';
import { confirmDialog, field, inputDialog, numField, toggleField } from '@/components/Fields';
import { jump } from '@/engine/transport';
import { defVal } from '@/model/constants';
import { baseValue, curve } from '@/model/interpolate';
import { copy, mix, pad, rnd } from '@/model/math';
import { growScene, MAX_FRAMES } from '@/timeline/duration';
import { animated, celEnd, groupKeys, isCel, newDrawing, prop, putCel, trackLabel } from '@/model/tracks';
import { L, celAt, chosen, cur, keyAt, scene } from '@/state/access';
import { patchUI, publishDraft, readUI, resetSelection, selectLayer, workingProject } from '@/state/editor';
import { assertEditable, mutate } from '@/state/history';
import { quickSelection } from '@/timeline/gestures';
import { measureTimeline } from '@/timeline/viewport';
import { at, celItems, chooseEasing, chooseKeyTools, keyItems, showPropertyMenu } from './menus';

register({
  'cel-menu': (_, el) => pop(at(el), celItems(), 231),
  cel: (v) => editCels(v),
  substitute: () => {
    let l = cur();
    if (!isCel(l)) {
      say('Select a drawing layer', 'Pencil');
      return;
    }
    if (!assertEditable(l)) return;
    const frame = readUI().frame;
    modal(
      'Drawing substitution',
      <>
        {field('Drawing', 'd', celAt(l)?.d || 0, [
          [0, 'Blank'],
          ...Object.keys(l.drawings).map((k) => [k, 'Drawing ' + pad(k)]),
        ])}
        {toggleField('New independent copy', 'unique', false)}
      </>,
      {
        ok: 'Apply',
        icon: 'Repeat2',
        ...parameterForm(l.id, (layer, v) => {
          if (!isCel(layer)) return;
          const i = v.unique && +v.d ? newDrawing(layer, layer.drawings[+v.d]) : +v.d;
          layer.in = Math.min(layer.in, frame);
          layer.out = Math.max(layer.out, frame + 1);
          putCel(layer, frame, i);
        }),
      }
    );
  },
  expose: () => {
    let l = cur();
    if (!isCel(l)) {
      run('options', 'timeline');
      return;
    }
    if (!assertEditable(l)) return;
    const chosen = new Set(
      readUI()
        .cels.filter((k) => k.l === l.id)
        .map((k) => k.f)
    );
    const a = l.cels.find((c) => chosen.has(c.f)) ?? celAt(l);
    if (!a) return;
    if (!chosen.size) chosen.add(a.f);
    modal(
      'Drawing exposure',
      <>
        {numField(
          'Frames per drawing',
          'hold',
          Math.max(1, Math.min(l.out, celEnd(l, a)) - Math.max(l.in, a.f)),
          1,
          MAX_FRAMES,
          1
        )}
        {field('Scope', 'scope', 'selected', [
          ['selected', 'Selected drawings'],
          ['all', 'Entire layer'],
        ])}
        {toggleField('Also use as default', 'use', true)}
      </>,
      {
        keepPlaying: true,
        submit: (v) => {
          let delta = 0;
          const positions = l.cels.map((c, i) => {
            const pos = c.f + delta;
            const end = Math.min(l.out, l.cels[i + 1]?.f ?? l.out);
            if (c.f < l.out && end > l.in && (v.scope === 'all' || chosen.has(c.f)))
              delta += +v.hold - (end - Math.max(c.f, l.in));
            return pos;
          });
          if (l.out + delta > MAX_FRAMES) {
            say('Choose shorter holds to stay within 36,000 frames', 'Info');
            return false;
          }
          mutate(() => {
            if (v.use) patchUI({ exposure: +v.hold });
            const selected = l.cels.filter((c) => chosen.has(c.f));
            l.cels.forEach((c, i) => {
              c.f = positions[i];
            });
            patchUI({ cels: selected.map((c) => ({ l: l.id, f: c.f })), focus: 'cel' });
            l.out += delta;
            if (delta > 0) growScene(scene(), l.out);
          });
        },
      }
    );
  },
  'add-key': () => {
    let l = cur();
    if (!assertEditable(l)) return;
    toggleKey(l, primaryProperty(l), readUI().frame, true);
  },
  key: (v) => {
    let [id, k] = v.split(':');
    toggleKey(L(id), k);
  },
  'edit-key': () => keyDialog(),
  'key-menu': (_, el) => pop(at(el), keyItems(), 231),
  'key-tools': (_, el) => chooseKeyTools(at(el)),
  'key-fx': (v) => {
    let item = {
      scale: ['Time scale (%)', 150],
      random: ['Range (± frames)', 3],
      stagger: ['Frames per key', 2],
      quantize: ['Grid size (frames)', 6],
    }[v];
    if (!item) {
      transformKeys(v);
      return;
    }
    inputDialog('Keyframe timing', String(item[0]), item[1], (n) => transformKeys(v, +n), {
      type: 'number',
      attrs: { min: 1, max: 36000 },
    });
  },
  simplify: () => {
    let l = cur();
    if (!assertEditable(l)) return;
    const channel = readUI().prop;
    modal(
      'Simplify curve',
      field('Maximum value error', 'val', 1, 'number', { min: 0, step: 'any', required: true, focus: true }),
      parameterForm(l.id, (layer, { val: m }) => {
        let p = prop(layer, channel),
          a = p.keys;
        p.keys = a.filter((t, i) => {
          if (!i || i === a.length - 1) return true;
          let [u, z] = [a[i - 1], a[i + 1]];
          return Math.abs(t.v - mix(u.v, z.v, (t.f - u.f) / (z.f - u.f))) > +m;
        });
      })
    );
  },
  smooth: () => {
    let l = cur();
    if (!assertEditable(l)) return;
    mutate(() => {
      let t = prop(l, readUI().prop);
      t.keys = t.keys.map((k, i, a) =>
        i && i < a.length - 1 ? { ...k, v: (a[i - 1].v + k.v * 2 + a[i + 1].v) / 4 } : k
      );
    });
  },
  'copy-ease': () => {
    patchUI({ copiedEase: copy(easeKey()) });
    say('Easing copied');
  },
  'paste-ease': () => {
    const copiedEase = readUI().copiedEase;
    if (!copiedEase) {
      say('Copy easing first');
      return;
    }
    mutate(() => setEase(copiedEase.e, copiedEase.b));
  },
  'ease-menu': (_, el) => chooseEasing(at(el)),
  ease: (v) => {
    if (cur() && !assertEditable()) return;
    mutate(() => setEase(v));
  },
  'save-ease': () =>
    inputDialog('Save easing curve', 'Preset name', 'Custom ease', (n) =>
      mutate(() => {
        if (!['__proto__', 'constructor'].includes(n)) workingProject().presets[n] = curve(easeKey()).slice();
      })
    ),
  preset: (v) => mutate(() => setEase('Custom', workingProject().presets[v])),
  'jump-prop': (v) => {
    let [id, k, d] = v.split(':');
    if (!readUI().sel.includes(id)) selectLayer(id);
    patchUI({ prop: k });
    jump(+d, 'key', k, id);
  },
  'select-prop': (v) => {
    let [id, p] = v.split(':');
    if (!readUI().sel.includes(id)) selectLayer(id);
    patchUI({ prop: p });
    resetSelection('key');
    const layer = L(id);
    if (!layer) return;
    patchUI({
      keys: groupKeys(layer, p).flatMap((k) =>
        (layer.props[k]?.keys || []).map((a) => ({ p: k, f: a.f, l: id }))
      ),
    });
    quickSelection();
  },
  'select-property': (v) => {
    resetSelection('key');
    const keys = scene().layers.flatMap((l) =>
      (l.props[v]?.keys ?? []).map((k) => ({ l: l.id, p: v, f: k.f }))
    );
    patchUI({ keys });
    quickSelection();
  },
  stopwatch: (v) => {
    let [id, p] = v.split(':'),
      l = L(id);
    if (!assertEditable(l)) return;
    let ks = groupKeys(l, p);
    if (!ks.some((k) => l.props[k]?.keys.length)) {
      toggleKey(l, p);
      return;
    }
    confirmDialog(
      'Disable animation?',
      'This removes the ' + trackLabel(l, p) + ' keys and keeps the current value.',
      'Disable',
      () =>
        mutate(() => {
          for (let k of ks) {
            let t = prop(l, k);
            t.v = baseValue(l, k, readUI().frame, scene());
            t.keys = [];
          }
          resetSelection();
        })
    );
  },
  'prop-menu': (v, el) => showPropertyMenu(v, at(el)),
  'pin-prop': (v) => {
    let l = cur();
    if (!l || !v) return;
    l.favs ??= [];
    l.favs = l.favs.includes(v) ? l.favs.filter((p) => p !== v) : [v, ...l.favs];
    l.open = true;
    publishDraft();
    measureTimeline();
  },
  'reset-prop': (v) => {
    let l = cur();
    if (!assertEditable(l)) return;
    mutate(() => {
      for (let k of groupKeys(l, v)) {
        let t = prop(l, k);
        t.v = l.space
          ? l.parent && ['x', 'y', 'z'].includes(k)
            ? 0
            : (defaultsFor(l.space, scene())[k] ?? defVal[k] ?? 0)
          : k === 'x'
            ? scene().w / 2
            : k === 'y'
              ? scene().h / 2
              : (defVal[k] ?? 0);
        t.keys = [];
        delete t.expr;
        delete t.link;
      }
    });
  },
  bake: () => {
    let l = cur();
    if (!assertEditable(l)) return;
    let k = readUI().prop;
    const driver = driven(l, k, readUI().frame, scene());
    if (driver) return showBake(driver.owner, driver.node);
    if (l.props[k]?.bake) return say('Restore this baked channel before baking its source animation', 'Info');
    mutate(
      () => {
        let arr = [];
        for (let i = l.in; i < l.out; i++)
          arr.push({ f: i, v: rnd(baseValue(l, k, i, scene()), 4), e: 'Linear' });
        let t = prop(l, k);
        t.keys = arr;
        delete t.expr;
        delete t.link;
        l.open = true;
      },
      'Baked ' + trackLabel(l, k)
    );
  },
  'transform-menu': (_, el) => {
    let l = cur();
    if (!l) return;
    pop(at(el), [
      ['More transform fields', 'more-transform', 'Move', '', '', l.extra],
      ['Separate dimensions', 'separate', 'Split', '', '', l.separate],
      ['Motion path & pivot', 'toggle', 'Waypoints', '', 'handles', readUI().handles],
      ['Parent & rig', 'panel', 'Link2', '', 'rig'],
      ['Animate property', 'property-list', 'Diamond', '›'],
      ['Reveal all properties', 'reveal', 'List', '', 'all'],
      ['Only animated', 'reveal', 'Diamond', 'U', 'animated'],
      ['Reset transform', 'reset-transform', 'RotateCcw'],
    ]);
  },
  'property-list': (_, el) => {
    let l = cur();
    if (!l) return;
    pop(
      at(el),
      [
        ...new Set([
          'x',
          'y',
          'sx',
          'sy',
          'rot',
          'opacity',
          'ax',
          'skew',
          'skewY',
          'z',
          ...Object.keys(l.props),
        ]),
      ].map((p) => [trackLabel(l, p, true), 'key', 'Diamond', '', l.id + ':' + p, !!keyAt(l, p)])
    );
  },
  'reset-transform': () => {
    let l = cur();
    if (!assertEditable(l)) return;
    mutate(() => {
      if (l.space) {
        const values = defaultsFor(l.space, scene());
        for (const key of [
          'x',
          'y',
          'z',
          'sx',
          'sy',
          'sz',
          'ax',
          'ay',
          'az',
          'rx',
          'ry',
          'rot',
          'opacity',
          'zoom',
          'shake',
        ]) {
          if (values[key] === undefined) continue;
          delete l.props[key];
          prop(l, key).v = l.parent && ['x', 'y', 'z'].includes(key) ? 0 : values[key];
        }
        resetSelection();
        return;
      }
      for (let k of [
        'x',
        'y',
        'sx',
        'sy',
        'ax',
        'ay',
        'rot',
        'skew',
        'skewY',
        'opacity',
        'z',
        'zoom',
        'shake',
      ])
        delete l.props[k];
      if (!l.parent) {
        prop(l, 'x').v = scene().w / 2;
        prop(l, 'y').v = scene().h / 2;
      }
      resetSelection();
    });
  },
  'more-transform': () => {
    cur()!.extra = !cur()!.extra;
    publishDraft();
  },
  separate: () =>
    mutate(() => {
      let l = cur();
      if (!l) return;
      l.separate = !l.separate;
      if (l.show && l.separate && !l.show.includes('y')) l.show.splice(1, 0, 'y');
    }),
  'link-scale': () => {
    cur()!.unlink = !cur()!.unlink;
    publishDraft();
  },
  reveal: (v) => {
    for (let l of chosen()) {
      if (l.reveal === v && l.open) {
        l.open = false;
        l.reveal = '';
      } else {
        l.open = true;
        l.reveal = v;
      }
    }
    publishDraft();
    measureTimeline();
  },
  'graph-setting': (v) => {
    if (v === 'grid' || v === 'handle' || v === 'normalized' || v === 'speed')
      patchUI({ graph: { ...readUI().graph, [v]: !readUI().graph[v] } });
    measureTimeline();
  },
  'graph-all': () => {
    patchUI({
      graph: {
        ...readUI().graph,
        channels: readUI().graph.channels.length > 1 ? [readUI().prop] : cur() ? animated(cur()!) : [],
      },
    });
    if (!readUI().graph.channels.length) patchUI({ graph: { ...readUI().graph, channels: ['x', 'y'] } });
  },
  'channel-toggle': (v) => {
    let a = readUI().graph.channels;
    patchUI({ graph: { ...readUI().graph, channels: a.includes(v) ? a.filter((k) => k !== v) : [...a, v] } });
    if (!readUI().graph.channels.includes(readUI().prop)) patchUI({ prop: readUI().graph.channels[0] || v });
  },
  'channel-select': (v) => {
    patchUI({ prop: v, graph: { ...readUI().graph, channels: [v] } });
    resetSelection('key');
  },
  'graph-menu': (_, el) =>
    pop(at(el), [
      ['Value / speed', 'graph-setting', 'Activity', '', 'speed', readUI().graph.speed],
      ['Normalize channels', 'graph-setting', 'Scaling', '', 'normalized', readUI().graph.normalized],
      ['Tangent handles', 'graph-setting', 'Tangent', '', 'handle', readUI().graph.handle],
      ['Show grid', 'graph-setting', 'Grid2X2', '', 'grid', readUI().graph.grid],
      ['Continuous tangents', 'layer-flag', 'Spline', '', cur()?.id + ':continuous', cur()?.continuous],
      ['Fit selected keys', 'zoom', 'Focus', '', 'selection'],
      ['Keyframe tools', 'key-tools', 'Wand2', '›'],
    ]),
});
