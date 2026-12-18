import { placeVideo } from '@/reel/Place';
import { pair } from '@/reel/timing';
import { patchClip, unlink } from '@/reel/ops';
import { startDrawing } from '@/flat/drawActions';
import { addNodeLayer } from './nodes';
import { arrangeLayers, isGraph, moveLayers } from '@/nodes/graph';
import { $, makeCanvas } from '@/app/dom';
import { revealSection } from '@/app/inspector';
import { modal, pop, say } from '@/app/overlays';
import { setTimelineOpen } from '@/app/workspace';
import {
  addLayer,
  canSplit,
  enableRemap,
  toggleFreeze,
  copySelection,
  deleteSelection,
  layerFromMedia,
  nudge,
  pasteClipboard,
  selectAll,
  moveClip,
  split,
  trim,
} from '@/commands/edit';
import { layerChoice, timingDialog, timingRangeDialog, parameterForm, draftForm } from '@/commands/forms';
import { register, run } from '@/commands/registry';
import { colorField, field, inputDialog, numField, two } from '@/components/Fields';
import { Icon, cmd } from '@/components/controls';
import { renderScene, setParent } from '@/engine/compositor';
import { decodeMedia } from '@/engine/io';
import { go } from '@/engine/transport';
import { blends, palette, types } from '@/model/constants';
import { val } from '@/model/interpolate';
import { rnd, uid } from '@/model/math';
import { MAX_FRAMES } from '@/timeline/duration';
import { type LayerType } from '@/model/types';
import { L, chosen, cur, editable, scene, setValue } from '@/state/access';
import {
  editor,
  patchUI,
  publishDraft,
  readUI,
  resetSelection,
  selectLayer,
  workingProject,
} from '@/state/editor';
import { assertEditable, mutate } from '@/state/history';
import { timelineVisible, type EditorUI } from '@/state/view';
import { doubleHit, quickSelection } from '@/timeline/gestures';
import { measureTimeline, scrollToLayer, setMode } from '@/timeline/viewport';
import { at, pickL, showAddMenu, showLayerMenu } from './menus';

import menuStyles from '@/components/OverlayHost.module.css';
register({
  'time-link': () => {
    const selected = cur();
    if (selected && pair(selected, scene()))
      return patchClip(selected.id, (l, sc) => unlink(sc, l), 'Sound unlinked');
    let a = editable();
    if (!a.length) return;
    if (a.length === 1 && !cur()?.timeLink) {
      say('Select two or more layers to link their timing', 'Info');
      return;
    }
    let id = cur()?.timeLink ? '' : uid();
    mutate(() => a.forEach((l) => (l.timeLink = id)), id ? 'Layer timing linked' : 'Timing unlinked');
  },
  'add-menu': (_, el) => showAddMenu(at(el)),
  'new-layer': (request) => {
    const [v, destination] = request.split(':');
    if (v === 'drawing' || v === 'vector')
      return startDrawing(v === 'drawing' ? 'pixel' : 'vector', destination);
    if (v === 'video') return placeVideo({ at: destination || undefined });
    if (v === 'nodes') return addNodeLayer();
    if (!Object.hasOwn(types, v)) return;
    mutate(
      () => {
        let l = addLayer(v as LayerType);
        const folder = L(destination);
        if (isGraph(folder)) moveLayers(scene(), [l.id], folder);
        if (v === 'adjust') patchUI({ section: 'fx', rightOpen: true });
        if (v === 'bone') patchUI({ section: 'rig', rightOpen: true });
      },
      types[v as LayerType][0] + ' added'
    );
    scrollToLayer(cur()!.id);
    if (v === 'text') run('edit-text');
    else if (['shape', 'solid', 'guide'].includes(v)) revealSection('content');
    else if (v === 'adjust') revealSection('fx');
  },
  'edit-text': () => {
    let l = cur();
    if (l?.type !== 'text' || !assertEditable(l)) return;
    const size = rnd(val(l, 'size'), 4);
    modal(
      'Text layer',
      <>
        {field('Text', 't', l.text, 'textarea', { required: true, focus: true })}
        {two(numField('Size (px)', 'size', size, 1, 3000), colorField('Color', 'color', l.fill || '#fff4de'))}
      </>,
      {
        icon: 'Type',
        ...parameterForm(l.id, (layer, v) => {
          layer.text = v.t;
          layer.name = v.t.slice(0, 40);
          layer.fill = v.color;
          if (+v.size !== size) setValue(layer, 'size', +v.size);
        }),
      }
    );
  },
  'layer-pick': (_, el) => pickL(at(el)),
  'pick-layer': (v) => {
    selectLayer(v);
    quickSelection();
    scrollToLayer(v);
  },
  'select-layer': (v, _el, e) => {
    if (doubleHit('layer:' + v) && readUI().sel.length === 1) {
      if (L(v)?.nodeGraph) run('open-nodes', v);
      else if (L(v)?.child) run('open-comp');
      else run('rename');
      return;
    }
    selectLayer(v, e?.ctrlKey || e?.metaKey, e?.shiftKey);
    quickSelection();
  },
  'sheet-layer': (v) => {
    selectLayer(v);
    quickSelection();
  },
  'layer-menu': (v, el) => showLayerMenu(v, at(el)),
  'layer-flag': (v) => {
    let [id, k] = v.split(':'),
      l = L(id);
    if (!l) return;
    const flags = [
      'hidden',
      'solo',
      'lock',
      'muted',
      'blur',
      'guide',
      'shy',
      'draft',
      'blending',
      'reverse',
      'continuous',
    ] as const;
    const flag = flags.find((f) => f === k);
    if (flag)
      mutate(() => {
        l[flag] = !l[flag];
      });
  },
  'layer-switches': (_, el) => {
    let l = cur();
    if (!l) return;
    pop(
      at(el),
      (
        [
          ['Visibility', 'hidden', 'Eye', !l.hidden],
          ['Solo', 'solo', 'CircleDot'],
          ['Locked', 'lock', 'Lock'],
          ['Mute audio', 'muted', 'VolumeX'],
          ['Motion blur', 'blur', 'Waves'],
          ['Guide layer', 'guide', 'Scan'],
          ['Shy', 'shy', 'EyeOff'],
          ['Draft sampling', 'draft', 'Image'],
          ['Frame blend', 'blending', 'Layers2'],
        ] as const
      ).map(([n, k, i, v]) => [n, 'layer-flag', i, '', l.id + ':' + k, v ?? l[k]])
    );
  },
  'expand-layer': (v) => {
    let l = L(v);
    if (!l) return;
    if (readUI().mode === 'dope' && l.type !== 'group') l.dopeClosed = !l.dopeClosed;
    else l.open = !l.open;
    publishDraft();
    measureTimeline();
  },
  'layer-search': () => {
    const searching = !timelineVisible(readUI()) || !readUI().searching;
    setTimelineOpen(true);
    if (['graph', 'sheet', 'nodes'].includes(readUI().mode)) setMode('timeline');
    patchUI({ layerQ: '', searching });
    measureTimeline();
    requestAnimationFrame(() => $('l-query')?.focus());
  },
  'layer-filter': (_, el) =>
    pop(
      at(el),
      [
        ...Object.entries({
          all: 'All layers',
          selected: 'Selected',
          animated: 'Animated',
          draw: 'Drawings',
          unlocked: 'Unlocked',
          fx: 'With effects',
          audio: 'Audio',
          solo: 'Solo',
          visible: 'Visible',
        }).map(([k, t]) => [t, 'filter-layers', 'ListFilter', '', k, readUI().layerFilter === k]),
        '-',
        ['Hide shy layers', 'toggle', 'EyeOff', '', 'hideShy', readUI().hideShy],
        ['Reset filters', 'reset-filters', 'RotateCcw'],
      ],
      195
    ),
  'filter-layers': (v) => {
    patchUI({ layerFilter: v });
    measureTimeline();
  },
  'reset-filters': () => {
    patchUI({ layerFilter: 'all', hideShy: false, layerQ: '', isolate: null, searching: false });
    measureTimeline();
  },
  columns: (_, el) =>
    pop(
      at(el),
      [
        'Channel switches',
        ...Object.entries({
          showSolo: 'Solo',
          showLabels: 'Color labels',
          showLayerIcons: 'Layer icons',
          showNumbers: 'Layer numbers',
          showThumbnails: 'Thumbnails',
        }).map(([k, v]) => [v, 'toggle', 'Columns3', '', k, readUI()[k as keyof EditorUI]]),
        '-',
        'Compositing column',
        ...['blend', 'matte', 'parent'].map((k) => [
          k[0].toUpperCase() + k.slice(1),
          'set-comp-col',
          'Columns2',
          '',
          k,
          readUI().compCol === k,
        ]),
      ],
      203
    ),
  'set-comp-col': (v) => {
    if (v === 'matte' || v === 'parent' || v === 'blend') patchUI({ compCol: v });
    setMode('comp');
  },
  'comp-col': (v, el) => {
    let l = L(v);
    if (!l) return;
    let list =
      readUI().compCol === 'blend'
        ? Object.keys(blends).map((n) => [n, n])
        : [['', 'None'], ...layerChoice(l)];
    pop(
      at(el),
      list.map(([k, t]) => [t, 'comp-switch', 'Blend', '', v + ':' + k, l[readUI().compCol] === k]),
      205
    );
  },
  'comp-switch': (v) => {
    let [id, k] = v.split(':'),
      l = L(id);
    if (assertEditable(l))
      mutate(() => {
        if (readUI().compCol === 'parent') setParent(l, k);
        else l[readUI().compCol] = k;
      });
  },
  'label-color': (v, el) => {
    let l = L(v) || cur();
    if (!l) return;
    pop(
      at(el),
      <>
        <div className={menuStyles.menuTitle}>Layer color</div>
        <div className={menuStyles.swatchList}>
          {palette.map((c) => (
            <button key={c} {...cmd('set-color', l.id + ':' + c)} style={{ background: c }} aria-label={c}>
              {c === l.color ? <Icon name="Check" /> : null}
            </button>
          ))}
        </div>
      </>,
      223
    );
  },
  'set-color': (v) => {
    let [id, c] = v.split(':');
    const layer = L(id);
    if (layer) mutate(() => (layer.color = c));
  },
  rename: () => {
    let l = cur();
    if (l)
      inputDialog('Rename layer', 'Layer name', l.name, (t) => mutate(() => (l.name = t)), {
        ok: 'Rename',
        icon: 'Pencil',
      });
  },
  duplicate: () => {
    if (readUI().focus === 'cel' && readUI().cels.length) {
      copySelection();
      let a = editor().clipboard;
      if (a?.type !== 'cels') return;
      let f = Math.max(...a.data.map((t) => t.f + t.dur));
      if (f >= MAX_FRAMES) {
        say('Not enough time after selection', 'Info');
        return;
      }
      pasteClipboard(f, true);
      go(f);
      return;
    }
    copySelection();
    if (editor().clipboard)
      pasteClipboard(
        readUI().focus === 'key' ? Math.max(...readUI().keys.map((k) => k.f)) + 1 : readUI().frame,
        true
      );
  },
  copy: () => copySelection(),
  cut: () => copySelection(true),
  paste: () => pasteClipboard(),
  delete: () => deleteSelection(),
  nudge: (v) => nudge(+v),
  'select-all': (v) => selectAll(v || 'auto'),
  'invert-selection': () => {
    patchUI({
      sel: scene()
        .layers.map((l) => l.id)
        .filter((id) => !readUI().sel.includes(id)),
    });
    resetSelection();
    quickSelection();
  },
  deselect: () => {
    resetSelection();
    patchUI({ sel: [], clipTool: 'select', tool: 'select' });
    quickSelection();
  },
  group: () => {
    let list = chosen();
    if (!list.length) return;
    mutate(() => {
      let g = addLayer('group');
      const ids = list.map((l) => l.id);
      if (!moveLayers(scene(), ids, g)) throw Error('Could not group selection');
      g.open = true;
      selectLayer(g.id);
    });
  },
  ungroup: () => {
    let l = cur();
    if (!l) return;
    let id = l.type === 'group' ? l.id : l.folder;
    if (!id) {
      say('Select a group');
      return;
    }
    if (L(id)?.skeleton) return say('Remove the bone rig before ungrouping this artwork', 'Bone');
    mutate(() => {
      for (const a of scene().layers) if (a.folder === id) a.folder = L(id)?.folder;
      scene().layers = scene().layers.filter((a) => a.id !== id);
    });
  },
  merge: async () => {
    if (!editable().length) return;
    let s = scene(),
      b = makeCanvas(s.w, s.h),
      ids = editable().map((l) => l.id);
    renderScene(b, s, readUI().frame, { only: ids });
    let id = uid(),
      url = b.toDataURL();
    await decodeMedia(id, 'image', url);
    mutate(() => {
      let m = { id, name: 'Merged frame', type: 'image' as const, w: s.w, h: s.h };
      workingProject().media.push(m);
      s.layers = s.layers.filter((l) => !ids.includes(l.id));
      layerFromMedia(m, 0);
    }, 'Merged current frame');
  },
  'arrange-menu': (_, el) =>
    pop(
      at(el),
      [
        ['Bring to front', 'front'],
        ['Move up', 'up'],
        ['Move down', 'down'],
        ['Send to back', 'back'],
        ['Align starts', 'starts'],
        ['Align ends', 'ends'],
        ['Sequence layers', 'sequence'],
        ['Stagger by frames…', 'stagger'],
      ].map(([t, k]) => [t, 'arrange', 'Layers', '', k])
    ),
  arrange: (v) => {
    if (!editable().length) return;
    const fn = (n: number) =>
      mutate(() => {
        const a = editable(),
          s = scene();
        if (['up', 'down', 'front', 'back'].includes(v)) {
          arrangeLayers(
            s,
            a.map((l) => l.id),
            v
          );
          return;
        }
        let start = Math.min(...a.map((l) => l.in)),
          end = Math.max(...a.map((l) => l.out));
        for (let [i, l] of a.entries()) {
          let delta = v === 'ends' ? end - l.out : v === 'stagger' ? i * n : start - l.in;
          moveClip(l, Math.max(delta, -l.in));
          if (v === 'sequence') start = l.out;
        }
      });
    if (v === 'stagger')
      modal(
        'Stagger layers',
        field('Frames per layer', 'val', 4, 'number', { focus: true, required: true, step: 1 }),
        draftForm((v) => fn(+v.val))
      );
    else fn(0);
  },
  'trim-menu': (_, el) =>
    pop(at(el), [
      ['Split at playhead', 'split', 'Scissors'],
      ['Trim start here', 'trim', 'ArrowRightToLine', '', 'l'],
      ['Trim end here', 'trim', 'ArrowLeftToLine', '', 'r'],
      ['Layer timing…', 'timing', 'Timer'],
      ['Time remapping', 'time-remap', 'TimerReset', '', '', cur()?.remap],
      ['Freeze frame', 'freeze', 'Snowflake', '', '', cur()?.freeze != null],
      ['Reverse source', 'layer-flag', 'Rewind', '', cur()?.id + ':reverse', cur()?.reverse],
      ['Edit time range…', 'range-edit', 'StretchHorizontal'],
    ]),
  'range-edit': (v) => timingRangeDialog(v || 'insert'),
  timing: () => timingDialog(),
  trim: (v) => {
    if (assertEditable())
      mutate(() => {
        for (let l of editable()) trim(l, v, readUI().frame + (v === 'r' ? 1 : 0));
      });
  },
  split: () => {
    if (!assertEditable()) return;
    let list = editable().filter((l) => readUI().frame > l.in && readUI().frame < l.out);
    if (!list.length) {
      say('Position the playhead inside the clip', 'Info');
      return;
    }
    if (!list.every(canSplit)) return;
    mutate(() => {
      for (let l of list) split(l, readUI().frame);
    }, 'Split at playhead');
  },
  freeze: () => {
    const l = cur();
    if (assertEditable(l)) mutate(() => toggleFreeze(l, readUI().frame));
  },
  'time-remap': () => {
    let l = cur();
    if (!assertEditable(l)) return;
    mutate(() => {
      enableRemap(l, !l.remap);
      if (l.remap) {
        patchUI({ prop: 'source', section: 'timing', rightOpen: true });
      }
    });
  },
});
