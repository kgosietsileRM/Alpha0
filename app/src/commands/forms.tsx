import { confirmProjectTransition } from '@/engine/projectGuard';
import { saveProject } from '@/engine/io';
import { preferences, spaceDefaults } from '@/studio/Preferences';
import { settings } from '@/studio/settings';
import { setMode } from '@/timeline/viewport';
import { editFrame, growScene, includeTime, MAX_FRAMES, resizeScene } from '@/timeline/duration';
import { hasGraphShot } from '@/space/stageLink';
import { withDescendants } from '@/nodes/graph';
import { controllingKey } from '@/app/inspector';
import { modal, say, type FormValues, type DialogOptions } from '@/app/overlays';
import { refresh } from '@/app/workspace';
import {
  addLayer,
  chosenRangeLayers,
  cleanTimes,
  mapLayer,
  primaryProperty,
  ripple,
  shiftLayer,
  stretchLayer,
  toggleKey,
} from '@/commands/edit';
import {
  ExpressionEditor,
  actionChip,
  colorField,
  field,
  help,
  inputDialog,
  linkButton,
  numField,
  toggleField,
  two,
  type Choices,
} from '@/components/Fields';
import formStyles from '@/components/Fields.module.css';
import { Checkbox, TextInput } from '@/components/FormControls';
import { audioGain, peakAt } from '@/engine/audio';
import { invalidate, setParent, sources, monitorEdit } from '@/engine/compositor';
import { replaceProject, scheduleSave } from '@/engine/io';
import { pause } from '@/engine/transport';
import { EASE, FX, palette } from '@/model/constants';
import { compileExpr } from '@/model/expressions';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { curve, val } from '@/model/interpolate';
import { copy, pad, rnd, uid } from '@/model/math';
import { animated, preceding, prop, putCel, trackLabel } from '@/model/tracks';
import {
  type Layer,
  type Marker,
  type Mask,
  type Point,
  type PropertyTrack,
  type Scene,
} from '@/model/types';
import { L, chosen, cur, editable, fixF, frameMax, put, scene, setValue } from '@/state/access';
import {
  editor,
  useEditor,
  patchUI,
  readUI,
  resetSelection,
  selectLayer,
  setFrame,
  workingProject,
} from '@/state/editor';
import { assertEditable, mutate, ParameterEdit } from '@/state/history';
import { syncEdits } from '@/reel/guard';
import { defaults, type EditorUI } from '@/state/view';
import { useState, type ReactNode } from 'react';
export async function showSceneSettings(mode = 'edit') {
  if (mode === 'project' && !(await confirmProjectTransition(saveProject))) return;
  let s = scene(),
    isNew = mode !== 'edit',
    proj = mode === 'project',
    name = proj
      ? 'Untitled'
      : isNew
        ? 'Scene ' + pad(Object.keys(workingProject().scenes).length + 1)
        : s.name;
  modal(
    proj ? 'New project' : isNew ? 'New scene' : 'Scene settings',
    <>
      {field(proj ? 'Project name' : 'Scene name', 'name', name, 'text', {
        required: true,
        focus: true,
        maxLength: 64,
      })}
      {two(
        numField('Width (px)', 'w', proj ? +settings().newW : s.w, 16, 7680, 1),
        numField('Height (px)', 'h', proj ? +settings().newH : s.h, 16, 4320, 1)
      )}
      <div className={formStyles.chipRow}>
        {['1920 × 1080', '1920 × 816', '1080 × 1080', '1080 × 1920'].map((d) =>
          actionChip(d, 'dimensions', d)
        )}
      </div>
      {two(
        numField('Frame rate', 'fps', proj ? +settings().newRate : s.fps, 1, 240),
        numField('Duration (frames)', 'n', proj ? +settings().newFrames : s.n, 1, MAX_FRAMES, 1),
        numField('First frame', 'start', s.start, 0, 999999, 1)
      )}
      {isNew
        ? help(
            proj
              ? 'Starts a new project. Save a copy of the current project first if you want to keep it.'
              : 'A reusable composition will be added to Assets.'
          )
        : toggleField('Retime keys and exposures to fit duration', 'stretch', false)}
    </>,
    {
      keepPlaying: !isNew,
      ok: proj ? 'Create project' : isNew ? 'Create scene' : 'Apply',
      icon: 'Clapperboard',
      width: 435,
      submit: (v) => {
        if (proj) {
          let p = newProject();
          p.name = v.name;
          Object.assign(p.scenes.main, {
            space: spaceDefaults(),
            w: +v.w,
            h: +v.h,
            n: +v.n,
            start: +v.start,
            fps: +v.fps,
            work: [0, +v.n],
          });
          replaceProject(p);
          useEditor.setState({ dirty: true });
          return;
        }
        if (isNew) {
          mutate(() => {
            let child = makeScene(v.name, +v.w, +v.h, +v.fps, +v.n);
            child.space = spaceDefaults();
            child.start = +v.start;
            workingProject().scenes[child.id] = child;
            addCompAsset(child);
            enterScene(child.id);
          });
          return;
        }
        mutate(() => {
          let old = s.n,
            d = +v.n / old;
          s.name = v.name;
          resizeScene(s, +v.n);
          s.fps = +v.fps;
          s.start = +v.start;
          for (let l of s.layers) {
            if (l.type !== 'audio' && !l.parent) {
              for (let k of ['x', 'y']) {
                let a = l.props[k];
                if (!a) continue;
                let add = k === 'x' ? (+v.w - s.w) / 2 : (+v.h - s.h) / 2;
                a.v += add;
                for (let t of a.keys) t.v += add;
              }
            }
            if (l.space)
              for (const k of ['tx3', 'ty3']) {
                const t = l.props[k];
                if (!t) continue;
                const shift = k === 'tx3' ? (+v.w - s.w) / 2 : (+v.h - s.h) / 2;
                t.v += shift;
                for (const key of t.keys) key.v += shift;
              }
            if (v.stretch && d !== 1) {
              mapLayer(l, (f) => f * d, true);
              if (!l.cels) l.rate /= d;
              l.out = Math.max(l.in + 1, l.out);
            }
          }
          for (const view of s.views ?? []) {
            view.v.x += (+v.w - s.w) / 2;
            view.v.y += (+v.h - s.h) / 2;
            if (v.stretch && d !== 1) view.frame = fixF(view.frame * d);
          }
          s.w = +v.w;
          s.h = +v.h;
          if (v.stretch && d !== 1) {
            s.work = [0, s.n];
            for (let m of s.markers) m.f = fixF(m.f * d);
            s.notes = Object.fromEntries(Object.entries(s.notes).map(([f, t]) => [fixF(+f * d), t]));
          }
          for (let m of workingProject().media)
            if (m.scene === s.id) Object.assign(m, { w: s.w, h: s.h, name: s.name });
        }, 'Scene settings updated');
      },
    }
  );
}
export function layerChoice(except: Layer | null = null, filter: (l: Layer) => unknown = () => true) {
  return scene()
    .layers.filter((l) => l !== except && filter(l))
    .map((l) => [l.id, l.name]);
}
export function markerDialog(id = '', f = readUI().frame) {
  let s = scene(),
    m = s.markers.find((m) => m.id === id),
    i = s.markers.length;
  modal(
    m ? 'Edit marker' : 'New marker',
    <>
      {field('Name', 'name', m?.name || 'Marker ' + (i + 1), 'text', {
        required: true,
        focus: true,
        maxLength: 40,
      })}
      {two(
        numField('Frame', 'f', m?.f ?? f, 0, frameMax(), 1),
        numField('Duration', 'd', m?.dur || 0, 0, s.n, 1),
        colorField('Color', 'c', m?.color || palette[(i + 1) % palette.length])
      )}
      {field('Scope', 'layer', m?.layer || '', [['', 'Entire scene'], ...layerChoice()])}
      {field('Notes', 'note', m?.note || '', 'textarea')}
    </>,
    {
      icon: 'BookmarkPlus',
      keepPlaying: true,
      ok: m ? 'Save' : 'Add marker',
      footer: m ? linkButton('marker-delete', 'Trash2', 'Remove', id) : '',
      submit: (v) =>
        mutate(
          () => {
            let a: Marker = m || { id: uid(), name: v.name, f: 0, color: v.c };
            Object.assign(a, {
              name: v.name,
              f: fixF(+v.f),
              dur: +v.d,
              color: v.c,
              layer: v.layer,
              note: v.note,
            });
            if (!m) s.markers.push(a);
            resetSelection('marker');
            patchUI({ mark: a.id, showMarkers: true });
          },
          m ? 'Marker updated' : 'Marker added'
        ),
    }
  );
}
export function workDialog() {
  let sc = scene();
  modal(
    'Work area',
    <>
      {two(
        numField('Start frame', 'a', sc.work[0], 0, frameMax(), 1),
        numField('Last frame', 'b', sc.work[1] - 1, 0, frameMax(), 1)
      )}
      {help(
        'The gray handles limit playback. To change the scene length, drag End on the ruler or choose Duration.'
      )}
    </>,
    {
      icon: 'StretchHorizontal',
      keepPlaying: true,
      ok: 'Set range',
      submit: (v) =>
        mutate(() => {
          sc.work = [Math.min(+v.a, +v.b), Math.max(+v.a, +v.b) + 1];
        }),
    }
  );
}
function ClipTiming({ layer: l, n }: { layer: Layer; n: number }) {
  const [start, setStart] = useState(String(l.in));
  const [explicitEnd, setEnd] = useState<string | null>(null);
  const [move, setMove] = useState(true);
  // Until Out is edited explicitly, a move is a translation, not a trim.
  const end = explicitEnd ?? String(l.out + (move ? +start - l.in : 0));
  return (
    <>
      {help(l.name + ' · All times in frames')}
      {two(
        <label className={formStyles.formField} key="start">
          <span>In</span>
          <TextInput
            type="number"
            required
            min={-MAX_FRAMES}
            max={MAX_FRAMES - 1}
            name="start"
            value={start}
            onChange={(v) => setStart(v)}
          />
        </label>,
        <label className={formStyles.formField} key="end">
          <span>Out (exclusive)</span>
          <TextInput
            type="number"
            required
            min={1}
            max={MAX_FRAMES}
            name="end"
            value={end}
            onChange={(v) => setEnd(v)}
          />
        </label>,
        numField('Slip / offset', 'offset', l.offset, -36000, 36000)
      )}
      {two(
        numField('Stretch (%)', 'stretch', 100, 1, 10000),
        numField('Playback rate', 'rate', l.rate, 0.01, 100)
      )}
      {two(
        field('Outside source', 'cycle', l.cycle || 'None', ['None', 'Loop', 'Ping-pong']),
        toggleField('Reverse', 'reverse', l.reverse)
      )}
      <div className={formStyles.checkField}>
        <Checkbox
          name="move"
          checked={move}
          ariaLabel="Move clip, keys and drawings with In"
          onChange={(v) => setMove(v)}
        >
          Move clip, keys and drawings with In
        </Checkbox>
      </div>
      {help(
        `Set Out past frame ${n} to extend the scene. Shift-drag the right edge of a clip to stretch its animation.`
      )}
    </>
  );
}
/** Form drafts keep their Apply / Cancel contract. Each valid input projects
 * the entire form from the original document, never from a half-typed retime.
 * Re-resolve by ID because rewindEdit replaces the writable document. */
export function parameterForm(
  id: string,
  write: (l: Layer, v: FormValues, apply: boolean) => void,
  validate?: (v: FormValues) => string | undefined
): DialogOptions {
  return draftForm((v, apply) => {
    const l = L(id);
    if (l && !l.lock) mutate(() => write(l, v, apply));
  }, validate);
}
export function draftForm(
  update: (v: FormValues, apply: boolean) => void,
  validate?: (v: FormValues) => string | undefined
): DialogOptions {
  const edit = new ParameterEdit();
  const show = (v: FormValues, apply: boolean) => {
    const error = validate?.(v);
    if (error) {
      if (apply) say(error, 'CircleAlert');
      return false;
    }
    edit.preview(() => update(v, apply), true);
    if (apply) edit.finish();
    return true;
  };
  return { preview: (v) => show(v, false), submit: (v) => show(v, true), onclose: edit.cancel };
}
export function timingDialog() {
  const l = cur();
  if (!assertEditable(l)) return;
  const length = (v: FormValues) => Math.max(1, Math.round(((+v.end - +v.start) * +v.stretch) / 100));
  modal('Layer timing', <ClipTiming layer={copy(l)} n={scene().n} />, {
    icon: 'Timer',
    ok: 'Apply',
    ...parameterForm(
      l.id,
      (layer, v) => {
        const old = layer.out;
        if (v.move) shiftLayer(layer, +v.start - layer.in);
        layer.in = +v.start;
        layer.out = +v.end;
        layer.offset = +v.offset;
        layer.rate = +v.rate;
        layer.reverse = !!v.reverse;
        layer.cycle = v.cycle;
        if (+v.stretch !== 100) stretchLayer(layer, length(v));
        else if (layer.out !== old) growScene(scene(), layer.out);
        if (layer.reel?.pair) syncEdits(workingProject(), editor().pending?.document);
      },
      (v) => {
        if (+v.end <= +v.start) return 'The out-point must follow the in-point';
        if (+v.start + length(v) > MAX_FRAMES || +v.start + length(v) < 1)
          return 'The stretched end must be between 1 and 36,000 frames';
      }
    ),
  });
}
export function timingRangeDialog(which = 'insert') {
  let sc = scene(),
    a = readUI().range?.a ?? readUI().frame,
    b = readUI().range?.b ?? Math.min(a + readUI().exposure, sc.n);
  modal(
    'Edit time',
    <>
      {field('Operation', 'op', which, [
        ['insert', 'Insert empty time'],
        ['remove', 'Ripple delete time'],
        ['reverse', 'Reverse range'],
        ['move', 'Move range'],
        ['scale', 'Scale range'],
        ['duplicate', 'Duplicate range'],
      ])}
      {two(
        numField('From', 'a', a, 0, frameMax(), 1),
        numField('To (inclusive)', 'b', b - 1, 0, frameMax(), 1)
      )}
      {two(
        numField('Target frame', 'at', editFrame(b), 0, MAX_FRAMES - 1, 1),
        numField('Scale (%)', 'scale', 150, 1, 1000)
      )}
      {field('Affect', 'layers', readUI().range ? 'range' : 'selected', [
        ['selected', 'Selected layers'],
        ['range', 'Layers in the range'],
        ['all', 'All unlocked layers'],
      ])}
      {help('Edits past the last frame extend the scene. Deleting time does not shorten it.')}
    </>,
    {
      keepPlaying: true,
      icon: 'StretchHorizontal',
      ok: 'Apply',
      submit: (v) => {
        let a = Math.min(+v.a, +v.b),
          b = Math.max(+v.a, +v.b) + 1,
          items =
            v.layers === 'all'
              ? sc.layers.filter((l) => !l.lock)
              : v.layers === 'range'
                ? chosenRangeLayers()
                : editable();
        if (!items.length) {
          say('No unlocked layers in selection');
          return false;
        }
        mutate(() => {
          for (let l of items) {
            if (v.op === 'insert' || v.op === 'remove') {
              ripple(l, a, (b - a) * (v.op === 'insert' ? 1 : -1));
              continue;
            }
            const target = (f: number) =>
              v.op === 'move' || v.op === 'duplicate'
                ? +v.at + f - a
                : v.op === 'reverse'
                  ? a + b - 1 - f
                  : a + Math.round(((f - a) * +v.scale) / 100);
            // A moved range containing a drawing includes the hold after
            // its last start, up to the exclusive end of the selection.
            if (l.cels && v.op !== 'reverse') {
              const end = Math.min(b, l.out);
              const last = preceding(l.cels, end - 1);
              if (last && last.f >= a && target(end) > end) includeTime(sc, l, target(end));
            }
            const after = (f: number) => {
              const next = editFrame(target(f));
              if (next > f) includeTime(sc, l, next + 1);
              return next;
            };
            if (v.op === 'duplicate') {
              function duplicate<T extends { f: number }>(xs: T[]) {
                xs.push(...xs.filter((x) => x.f >= a && x.f < b).map((t) => ({ ...copy(t), f: after(t.f) })));
              }
              for (const track of Object.values(l.props)) duplicate(track.keys);
              if (l.cels) duplicate(l.cels);
              cleanTimes(l);
            } else mapLayer(l, (f) => (f >= a && f < b ? after(f) : f));
          }
          resetSelection();
        });
      },
    }
  );
}
export function keyDialog() {
  let l = cur(),
    p = readUI().prop;
  if (!assertEditable(l)) return;
  let a = controllingKey();
  if (!a) {
    toggleKey(l, p);
    return;
  }
  const original = a.f;
  let b = curve(a),
    t = prop(l, p),
    modes = ['Hold', 'Cycle', 'Ping-pong', 'Continue'];
  modal(
    'Keyframe · ' + trackLabel(l, p, true),
    <>
      {two(
        numField('Frame', 'f', a.f, 0, MAX_FRAMES - 1, 1),
        numField('Value', 'v', a.v),
        colorField('Label', 'color', a.color || l.color)
      )}
      {field('Interpolation', 'ease', a.b ? 'Custom' : a.e, [
        ...Object.keys(EASE),
        ...Object.keys(workingProject().presets),
        'Custom',
      ])}
      {two(
        numField('Out influence (%)', 'x1', b[0] * 100, 0, 100),
        numField('Out value (%)', 'y1', b[1] * 100, -500, 500)
      )}
      {two(
        numField('In influence (%)', 'x2', (1 - b[2]) * 100, 0, 100),
        numField('In value (%)', 'y2', (1 - b[3]) * 100, -500, 500)
      )}
      {two(
        field('Before first key', 'before', t.before, modes),
        field('After last key', 'after', t.after, modes)
      )}
      {help('Custom handles control velocity across the following segment.')}
    </>,
    {
      icon: 'Diamond',
      ok: 'Apply',
      ...parameterForm(l.id, (l, v, apply) => {
        const t = prop(l, p),
          a = t.keys.find((key) => key.f === original);
        if (!a) return;
        if (+v.f > a.f) includeTime(scene(), l, +v.f + 1);
        a.f = +v.f;
        a.v = +v.v;
        let c = [+v.x1 / 100, +v.y1 / 100, 1 - +v.x2 / 100, 1 - +v.y2 / 100];
        let changed = c.some((x, i) => Math.abs(x - b[i]) > 0.0001);
        if (changed || v.ease === 'Custom') {
          a.b = c;
          a.e = 'Custom';
        } else {
          delete a.b;
          a.e = v.ease;
        }
        a.color = v.color;
        t.before = v.before;
        t.after = v.after;
        t.keys = t.keys.filter((z) => z === a || z.f !== a.f);
        cleanTimes(l);
        patchUI({ keys: [{ l: l.id, p, f: a.f }] });
        if (apply && !editor().playing) setFrame(fixF(a.f));
      }),
    }
  );
}
export function uiOptions(which: string) {
  let labels: Record<string, [string, string]> = {
    onion: ['Onion skin', 'Blend'],
    snap: ['Snapping', 'Magnet'],
    prefs: ['Studio preferences', 'Settings'],
    timeline: ['Timeline settings', 'ChartGantt'],
    audio: ['Audio preview', 'Volume2'],
  };
  let [title, icon] = labels[which];
  let ck = (k: keyof EditorUI, t: string) => toggleField(t, k, Boolean(readUI()[k])),
    menu = (k: keyof EditorUI, t: string, list: Choices) => field(t, k, readUI()[k], list),
    nf = (k: keyof EditorUI, t: string, a: number, b: number, s = 1) =>
      numField(t, k, Number(readUI()[k]), a, b, s),
    out: ReactNode = null;
  if (which === 'onion')
    out = (
      <>
        {ck('onion', 'Enable onion skin')}
        {two(
          nf('before', 'Previous', 0, 12),
          nf('after', 'Next', 0, 12),
          nf('fade', 'Opacity (0–1)', 0.01, 1, 0.01)
        )}
        {two(
          colorField('Past color', 'past', readUI().past),
          colorField('Future color', 'future', readUI().future)
        )}
        {menu('skinScope', 'Show', [
          ['current', 'Current layer'],
          ['selected', 'Selected layers'],
          ['all', 'All animated layers'],
        ])}
        {ck('falloff', 'Progressive opacity falloff')}
        {ck('byDrawing', 'By drawing · skip holds')}
        {two(nf('traceX', 'Trace offset X', -2000, 2000), nf('traceY', 'Trace offset Y', -2000, 2000))}
        {field('Pinned frame (optional)', 'pinned', readUI().pinned ?? '', 'number', {
          min: 0,
          max: frameMax(),
        })}
      </>
    );
  if (which === 'snap')
    out = (
      <>
        {ck('snap', 'Enable snapping')}
        {ck('snapPlayhead', 'Playhead')}
        {ck('snapKeys', 'Keyframes and exposures')}
        {ck('snapMarkers', 'Markers')}
        {ck('snapEdges', 'Layer edges')}
        {help('All edits land on full frames. Hold Alt to move keys without magnetic snapping.')}
      </>
    );
  if (which === 'prefs') return preferences();
  if (which === 'audio')
    out = (
      <>
        {ck('mute', 'Mute preview')}
        {nf('volume', 'Monitor gain (0–1)', 0, 1, 0.01)}
        {ck('scrub', 'Play audio while scrubbing')}
        {ck('showWave', 'Show waveforms')}
        {nf('mag', 'Waveform magnification', 0.1, 8, 0.1)}
      </>
    );
  if (which === 'timeline')
    out = (
      <>
        {two(
          menu('units', 'Ruler units', [
            ['time', 'Timecode'],
            ['frames', 'Frames'],
            ['seconds', 'Seconds'],
          ]),
          menu('height', 'Row height', [
            [0, 'Fit'],
            [24, 'Compact'],
            [32, 'Regular'],
            [40, 'Large'],
            [55, 'Expanded'],
          ])
        )}
        {two(
          nf('exposure', 'Drawing hold (frames)', 1, MAX_FRAMES),
          menu('compCol', 'Compositing column', [
            ['blend', 'Blend mode'],
            ['parent', 'Parent'],
            ['matte', 'Matte'],
          ])
        )}
        {ck('ripple', 'Ripple edit drawings')}
        {ck('showThumbnails', 'Show clip thumbnails')}
        {ck('showWave', 'Show audio waveforms')}
        {ck('showMarkers', 'Show markers')}
        {ck('showMini', 'Show navigator')}
        {ck('autoScroll', 'Follow playhead')}
      </>
    );
  const original = readUI(),
    restore: Partial<EditorUI> = {};
  let applied = false;
  function update(v: FormValues) {
    const patch: Partial<EditorUI> = {};
    for (const [k, a] of Object.entries(v)) {
      if (!Object.hasOwn(defaults, k)) continue;
      const name = k as keyof EditorUI,
        kind = typeof defaults[name];
      const next =
        k === 'pinned' ? (a === '' ? null : +a) : kind === 'number' ? +a : kind === 'boolean' ? !!a : a;
      Object.assign(patch, { [k]: next });
      Object.assign(restore, { [k]: original[name] });
    }
    patchUI(patch);
    if (which === 'audio' && audioGain) audioGain.gain.value = readUI().mute ? 0 : readUI().volume;
  }
  modal(title, out, {
    icon,
    ok: 'Apply',
    keepPlaying: true,
    preview:
      which === 'audio' || which === 'onion'
        ? (v) => {
            update(v);
            if (which === 'onion') monitorEdit();
          }
        : undefined,
    onclose: () => {
      if (applied || !Object.keys(restore).length) return;
      patchUI(restore);
      if (which === 'audio' && audioGain) audioGain.gain.value = readUI().mute ? 0 : readUI().volume;
      if (which === 'onion') monitorEdit();
    },
    submit: (v) => {
      applied = true;
      update(v);
      if (which === 'timeline') patchUI({ layerHeights: {} });
      refresh();
      scheduleSave();
    },
  });
}
export function addCompAsset(s: Scene) {
  workingProject().media.push({ id: uid(), name: s.name, scene: s.id, type: 'comp', w: s.w, h: s.h });
}
export function enterScene(id: string, fr = 0, push = true) {
  if (!workingProject().scenes[id]) return;
  pause();
  if (push && id !== readUI().scene)
    patchUI({
      stack: [
        ...readUI().stack,
        { id: readUI().scene, frame: readUI().frame, sel: readUI().sel, mode: readUI().mode },
      ],
    });
  const graph = hasGraphShot(workingProject().scenes[id]);
  const world = graph || workingProject().scenes[id].layers.some((l) => l.space);
  patchUI({
    tool: 'select',
    rigLayer: undefined,
    scene: id,
    spaceOpen: graph ? true : undefined,
    ...(readUI().lib === 'scene' && !world ? { lib: 'assets' as const, assetQ: '' } : {}),
  });
  setFrame(fixF(fr));
  patchUI({ zoom: 1, canvasZoom: 1, panX: 0, panY: 0, sel: [] });
  resetSelection();
  patchUI({ layerQ: '', layerFilter: 'all', isolate: null });
  if (scene().layers.length) selectLayer(scene().layers[0].id);
  if (world && readUI().mode === 'nodes' && !scene().layers.some((l) => l.nodeGraph)) setMode('timeline');
  invalidate();
  refresh();
}
export function precompose() {
  let items = withDescendants(scene(), readUI().sel);
  if (!items.length) return;
  inputDialog(
    'Pre-compose',
    'Composition name',
    items[0].name + ' comp',
    (name) =>
      mutate(
        () => {
          let sc = scene(),
            child = makeScene(name, sc.w, sc.h, sc.fps, sc.n);
          child.layers = items;
          if (items.some((l) => l.space)) child.space = { ...sc.space };
          workingProject().scenes[child.id] = child;
          addCompAsset(child);
          let outer = makeLayer('comp', name, '', sc),
            ix = sc.layers.indexOf(items[0]);
          outer.child = child.id;
          const roots = items.filter((l) => !items.some((a) => a.id === l.folder));
          if (roots.length && roots.every((l) => l.folder === roots[0].folder))
            outer.folder = roots[0].folder;
          for (const l of roots) delete l.folder;
          outer.in = Math.min(...items.map((l) => l.in));
          outer.out = Math.max(...items.map((l) => l.out));
          outer.offset = outer.in;
          for (let l of sc.layers)
            if (l.parent && items.includes(l) !== items.some((parent) => parent.id === l.parent))
              setParent(l, '');
          sc.layers = sc.layers.filter((l) => !items.includes(l));
          sc.layers.splice(ix, 0, outer);
          selectLayer(outer.id);
        },
        'Pre-composed ' + items.length + ' layers'
      ),
    { ok: 'Pre-compose', icon: 'Clapperboard' }
  );
}
export function overrideDialog() {
  let l = cur(),
    sc = workingProject().scenes[l?.child || ''];
  if (!l || !sc) return;
  let list = sc.layers.flatMap((a) =>
    [...new Set([...animated(a), 'x', 'y', 'rot', 'opacity'])].map((k) => [
      a.id + ':' + k,
      a.name + ' · ' + trackLabel(a, k, true),
    ])
  );
  if (!list.length) {
    say('Add a layer to the child scene first');
    return;
  }
  modal('Expose property', field('Property', 'target', list[0][0], list), {
    keepPlaying: true,
    submit: (v) =>
      mutate(() => {
        let [id, k] = v.target.split(':'),
          key = uid(),
          o = L(id, sc)!;
        l.overrides ??= [];
        l.overrides.push({ id, k, key });
        l.props[key] = { v: val(o, k, 0, sc), keys: [], label: o.name + ' · ' + trackLabel(o, k, true) };
      }),
  });
}
export function createMask(l: Layer, kind: string, pts?: Point[]) {
  let id = uid(),
    m: Mask = { id, kind, mode: 'Add' };
  l.masks.push(m);
  let w = scene().w * 0.5,
    ht = scene().h * 0.6,
    x = 0,
    y = 0;
  if (pts) {
    let xs = pts.map((a) => a[0]),
      ys = pts.map((a) => a[1]);
    w = Math.max(1, Math.max(...xs) - Math.min(...xs));
    ht = Math.max(1, Math.max(...ys) - Math.min(...ys));
    x = Math.min(...xs) + w / 2;
    y = Math.min(...ys) + ht / 2;
    m.points = pts.map((p) => [(p[0] - x) / w, (p[1] - y) / ht]);
  }
  for (let [k, v] of Object.entries({ w, h: ht, x, y, op: 100, rot: 0, soft: 0, ex: 0 }))
    l.props[id + k] = {
      label: `Mask ${l.masks.length} · ${{ op: 'Opacity', ex: 'Expand', soft: 'Feather', w: 'Width', h: 'Height', rot: 'Rotation' }[k] || k}`,
      v,
      keys: [],
    };
  patchUI({ section: 'masks', rightOpen: true });
}
export function createEffect(l: Layer | undefined, k: string, source?: PropertyTrack) {
  if (!l || !FX[k] || l.lock) return;
  let fx = FX[k],
    id = uid();
  l.fx.push({ id, type: k });
  l.props[id] = source ? copy(source) : { label: fx[0] + ' · ' + fx[1], v: fx[4], keys: [] };
  patchUI({ prop: id, section: 'fx', rightOpen: true });
}
export function expressionDialog() {
  let l = cur();
  if (!assertEditable(l)) return;
  let p = primaryProperty(l),
    a = l.props[p] || {};
  let snippets = [
    'wiggle(2, 25)',
    'loop()',
    'pingpong()',
    'value + time * 90',
    'spring(50, 3, 4)',
    'audio() * 100',
    'delay(4)',
    'link(1, 2)',
    'random(0, 20)',
  ];
  modal(
    'Expression · ' + trackLabel(l, p, true),
    <>
      <ExpressionEditor initial={a.expr || 'value'} />
      <div className={formStyles.chipRow}>{snippets.map((v) => actionChip(v, 'snippet', v))}</div>
      {toggleField('Enabled', 'enabled', !a.off)}
      {help(
        'Variables: value, frame, time, fps, index, pi. Use arithmetic, clamp, mix and math functions. link(layer number, delay frames) reads this channel on another layer.'
      )}
    </>,
    {
      icon: 'Braces',
      width: 440,
      ok: 'Apply',
      footer: linkButton('expr-clear', 'Trash2', 'Remove'),
      ...parameterForm(
        l.id,
        (target, v) => {
          const t = prop(target, p);
          t.expr = v.expr.trim();
          t.off = !v.enabled;
        },
        (v) => {
          try {
            if (v.expr.trim()) compileExpr(v.expr);
          } catch (e) {
            return e instanceof Error ? e.message : 'Unknown error';
          }
        }
      ),
    }
  );
}
export function linkPropertyDialog() {
  let l = cur();
  if (!assertEditable(l)) return;
  let p = primaryProperty(l),
    list = scene().layers.flatMap((o) =>
      [...new Set(['x', 'y', 'rot', 'opacity', ...Object.keys(o.props)])]
        .filter((k) => o !== l || k !== p)
        .map((k) => [o.id + ':' + k, o.name + ' · ' + trackLabel(o, k, true)])
    ),
    a = l.props[p]?.link;
  modal(
    'Link · ' + trackLabel(l, p, true),
    <>
      {field('Source', 'from', a ? a.id + ':' + a.k : '', [['', 'None'], ...list])}
      {two(
        numField('Multiply', 'mul', a?.mul ?? 1),
        numField('Offset', 'off', a?.offset ?? 0),
        numField('Delay (f)', 'd', a?.delay || 0)
      )}
    </>,
    {
      icon: 'Link',
      ...parameterForm(l.id, (target, v) => {
        const [id, k] = v.from.split(':');
        prop(target, p).link = id ? { id, k, mul: +v.mul, offset: +v.off, delay: +v.d } : null;
      }),
    }
  );
}
export function pinDialog() {
  let l = cur();
  if (!assertEditable(l)) return;
  modal(
    'Deformation pin',
    <>
      {two(
        numField('X offset', 'x', 0),
        numField('Y offset', 'y', 0),
        numField('Falloff radius', 'r', 260, 1, 4000)
      )}
      {help('Place the pin relative to the layer origin, then keyframe its X and Y offsets.')}
    </>,
    {
      keepPlaying: true,
      icon: 'Pin',
      submit: (v) =>
        mutate(() => {
          let id = uid();
          l.pins.push({ id, x: +v.x, y: +v.y, r: +v.r });
          for (let k of ['x', 'y'])
            l.props[id + k] = { label: 'Pin ' + l.pins.length + ' ' + k, v: 0, keys: [] };
          patchUI({ section: 'rig', rightOpen: true });
        }),
    }
  );
}
export function ikDialog() {
  let l = cur();
  if (!assertEditable(l)) return;
  modal(
    'Two-bone IK',
    <>
      {field('Target', 'target', l.target || '', [['', 'Create target null'], ...layerChoice(l)])}
      {two(
        numField('Upper length', 'a', val(l, 'tip'), 1, 5000),
        numField('Lower length', 'b', l.ikLength || 140, 1, 5000)
      )}
      {toggleField('Flip bend direction', 'flip', l.flipIK)}
    </>,
    {
      keepPlaying: true,
      icon: 'Bone',
      submit: (v) =>
        mutate(() => {
          let target = v.target;
          if (!target) {
            let n = addLayer('null', 'IK target');
            prop(n, 'x').v = val(l, 'x') + +v.a;
            prop(n, 'y').v = val(l, 'y') + +v.b * 0.66;
            target = n.id;
          }
          l.constraint = 'IK';
          l.target = target;
          l.ikLength = +v.b;
          l.flipIK = !!v.flip;
          setValue(l, 'tip', +v.a);
          let b =
            scene().layers.find((x) => x.parent === l.id && x.type === 'bone') ||
            addLayer('bone', 'Lower bone');
          b.parent = l.id;
          prop(b, 'x').v = +v.a;
          prop(b, 'y').v = 0;
          prop(b, 'tip').v = +v.b;
          selectLayer(l.id);
        }),
    }
  );
}
export function poseDialog() {
  let l = cur();
  if (!assertEditable(l)) return;
  let keys = Object.keys(workingProject().poses);
  modal(
    'Pose library',
    <>
      {field('Save current pose as', 'name', 'Pose ' + pad(keys.length + 1), 'text', { required: true })}
      {help('Saves transform channels for selected layers. Applying a pose creates keys at the playhead.')}
      <div className={formStyles.chipRow}>{keys.map((k) => actionChip('Apply ' + k, 'apply-pose', k))}</div>
    </>,
    {
      ok: 'Save pose',
      icon: 'PersonStanding',
      submit: (v) =>
        mutate(() => {
          workingProject().poses[v.name] = chosen().map((l) => ({
            id: l.id,
            name: l.name,
            channels: Object.fromEntries(
              ['x', 'y', 'rot', 'sx', 'sy', 'skew', 'opacity'].map((k) => [k, val(l, k)])
            ),
          }));
        }, 'Pose saved'),
    }
  );
}
export function audioAnalysis(which: string) {
  let l = cur(),
    arr = layerChoice(null, (o) => o.cels);
  if (!l || !sources[l.src]?.channels) {
    say('Select an audio layer', 'Info');
    return;
  }
  let lip = which === 'lip';
  modal(
    lip ? 'Lip sync' : 'Audio to keyframes',
    lip ? (
      <>
        {field('Mouth drawing layer', 'draw', '', [['', 'Create a simple viseme layer'], ...arr])}
        {two(
          numField('Quiet cel', 'a', 1, 0, 9999, 1),
          numField('Mid cel', 'b', 2, 0, 9999, 1),
          numField('Loud cel', 'c', 3, 0, 9999, 1)
        )}
        {field('Transcript (optional)', 'words', '', 'textarea')}
        {help(
          'Uses amplitude to estimate closed, middle and open shapes. Words are evenly spaced, not speech recognition. Change M, E or A on the X-Sheet to correct a pose.'
        )}
      </>
    ) : (
      <>
        {field('Target', 'id', l.id, layerChoice())}
        {field('Property', 'p', 'amp', [
          ['amp', 'New amplitude controller'],
          ['opacity', 'Opacity'],
          ['rot', 'Rotation'],
          ['sx', 'X Scale'],
          ['sy', 'Y Scale'],
        ])}
        {numField('Multiplier', 'mul', 100, 0, 2000)}
      </>
    ),
    {
      icon: 'AudioLines',
      ok: 'Generate',
      submit: (v) =>
        mutate(() => {
          if (lip) {
            let o = L(v.draw);
            if (o?.lock) {
              say('Unlock drawing layer first');
              return;
            }
            if (!o) {
              o = addLayer('drawing', 'Mouth shapes');
              for (let i = 1; i <= 3; i++) {
                let pts: Point[] = [];
                for (let j = 0; j <= 36; j++)
                  pts.push([
                    45 * Math.sin((j * Math.PI) / 18),
                    [2, 13, 26][i - 1] * Math.cos((j * Math.PI) / 18),
                  ]);
                o.drawings![i] = { strokes: [{ color: '#321c2c', w: 9, pts }] };
              }
            }
            o.visemes = { M: +v.a, E: +v.b, A: +v.c };
            o.cels = [];
            let prev = -1;
            for (let f = l.in; f < l.out; f += 2) {
              let peak = 0;
              for (let i = 0; i < 24; i++) peak = Math.max(peak, peakAt(l, f + i / 12));
              let d = peak > 0.56 ? +v.c : peak > 0.19 ? +v.b : +v.a;
              if (!o.drawings![d]) d = 0;
              if (d !== prev) {
                putCel(o, f, d);
                scene().notes[f] = {
                  ...scene().notes[f],
                  phoneme: d === +v.a ? 'M' : d === +v.b ? 'E' : 'A',
                };
              }
              prev = d;
            }
            let words = v.words.trim().split(/\s+/).filter(Boolean);
            words.forEach((w, i) => {
              let f = l.in + Math.floor(((l.out - l.in) * i) / words.length);
              scene().notes[f] = { ...scene().notes[f], dialogue: w };
            });
            selectLayer(o.id);
          } else {
            let o = L(v.id);
            if (!o || o.lock) return;
            let p = v.p;
            if (p === 'amp') o.props.amp = { v: 0, label: 'Amplitude', keys: [], custom: true };
            for (let f = l.in; f < l.out; f++) {
              let peak = 0;
              for (let j = 0; j < 8; j++) peak = Math.max(peak, peakAt(l, f + j / 8));
              put(o, p, f, rnd(peak * +v.mul), 'Linear');
            }
            o.show = [p];
            o.open = true;
            selectLayer(o.id);
            patchUI({ prop: p });
          }
        }),
    }
  );
}
export function controllerDialog() {
  if (!assertEditable()) return;
  modal(
    'New controller',
    <>
      {field('Control name', 'name', 'Control', 'text', { required: true, focus: true })}
      {field('Type', 'kind', 'Slider', ['Slider', 'Angle', 'Checkbox', 'Point', 'Color (RGB)'])}
      {numField('Initial value', 'v', 0)}
      {help(
        'Link another property with Link, or read a controller with control(1) in an expression. Point and RGB values have individual numeric channels.'
      )}
    </>,
    {
      keepPlaying: true,
      ok: 'Create',
      submit: (v) =>
        mutate(() => {
          let labels =
            v.kind === 'Point' ? [' X', ' Y'] : v.kind === 'Color (RGB)' ? [' R', ' G', ' B'] : [''];
          for (let t of labels)
            cur()!.props[uid()] = { v: +v.v, keys: [], custom: v.kind, label: v.name + t };
        }),
    }
  );
}
