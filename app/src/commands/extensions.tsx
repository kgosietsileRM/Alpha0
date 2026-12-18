import { modal, say } from '@/app/overlays';
import { register } from '@/commands/registry';
import { field, help } from '@/components/Fields';
import formStyles from '@/components/Fields.module.css';
import { EASE, defVal, palette } from '@/model/constants';
import { val } from '@/model/interpolate';
import { uid } from '@/model/math';
import { prop, putCel } from '@/model/tracks';
import { type Layer, type Scene } from '@/model/types';
import { editable, frameMax, put, scene } from '@/state/access';
import { patchUI, readUI } from '@/state/editor';
import { assertEditable, mutate } from '@/state/history';

/* Source-level extension point. Modules loaded by the developer can register a
   command for the command palette without adding code to a project file. */
export const extensions = new Map<string, () => void>();
interface EditContext {
  scene: Scene;
  frame: number;
  layers: Layer[];
  sample: typeof val;
  putKey: typeof put;
  expose: typeof putCel;
}
export const Kinetic = {
  register(label: string, handler: () => void) {
    if (typeof handler !== 'function') throw TypeError('Expected a command function');
    extensions.set(label, handler);
    return () => extensions.delete(label);
  },
  edit(handler: (context: EditContext) => void) {
    mutate(() =>
      handler({
        scene: scene(),
        frame: readUI().frame,
        layers: editable(),
        sample: val,
        putKey: put,
        expose: putCel,
      })
    );
  },
};
Kinetic.register('Mirror selected motion horizontally', () =>
  Kinetic.edit(({ scene, layers }) => {
    for (let l of layers) {
      if (l.type === 'audio') continue;
      let t = prop(l, 'x'),
        pivot = l.parent ? 0 : scene.w;
      t.v = pivot - t.v;
      for (let a of t.keys) a.v = pivot - a.v;
    }
  })
);
Kinetic.register('Add beat markers at 120 BPM', () =>
  Kinetic.edit(({ scene }) => {
    for (
      let i = 0, f = scene.work[0];
      f < scene.work[1] && i < 256;
      i++, f = Math.round(scene.work[0] + (i * scene.fps) / 2)
    )
      scene.markers.push({ id: uid(), f, name: 'Beat ' + (i + 1), color: palette[5] });
  })
);
function runBatch(text: string) {
  let layers = editable(),
    s = scene();
  let instructions: (() => void)[] = [];
  if (!layers.length) throw Error('Select an unlocked layer');
  for (let [i, line] of text.split('\n').entries()) {
    let cmd = line.trim();
    if (!cmd || cmd.startsWith('#')) continue;
    let a = cmd.split(/\s+/),
      kind = a.shift(),
      time = a.shift() ?? '',
      f = /^[+-]/.test(time) ? readUI().frame + Number(time) : Number(time);
    if (!Number.isInteger(f) || f < 0 || f >= s.n) throw Error(`Line ${i + 1}: frame outside scene`);
    let err = () => {
      throw Error('Check line ' + (i + 1) + ': ' + line.slice(0, 32));
    };
    if (kind === 'key') {
      let p = a.shift() ?? '',
        v = Number(a.shift()),
        ease = a.join(' ') || readUI().ease;
      if (!Object.hasOwn(defVal, p) || !Number.isFinite(v) || Math.abs(v) > 1e6 || !Object.hasOwn(EASE, ease))
        err();
      instructions.push(() => {
        for (let l of layers) {
          put(l, p, f, v, ease);
          l.open = true;
          l.show = [...new Set([...(l.show || []), p])];
        }
      });
    } else if (kind === 'cel') {
      let index = Number(a[0]);
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        layers.some((l) => !l.cels || (index && !l.drawings?.[index]))
      )
        err();
      instructions.push(() => {
        for (let l of layers) putCel(l, f, index);
      });
    } else if (kind === 'marker' && a.length) {
      instructions.push(() =>
        s.markers.push({ id: uid(), name: a.join(' ').slice(0, 40), f, color: palette[1] })
      );
    } else if (kind === 'note' && a.length) {
      instructions.push(() => {
        s.notes[f] = { ...s.notes[f], notes: a.join(' ') };
      });
    } else err();
    if (instructions.length > 2000) throw Error('Limit a batch to 2,000 lines');
  }
  if (!instructions.length) throw Error('Enter an operation first');
  mutate(() => instructions.forEach((fn) => fn()), 'Applied ' + instructions.length + ' operations');
}

function batchDialog() {
  if (!assertEditable()) return;
  let f = readUI().frame;
  let end = Math.min(f + Math.round(scene().fps), frameMax());
  let sample = `# Fade in\nkey ${f} opacity 0 Ease In Out\nkey ${end} opacity 100\nmarker ${end} Fade complete`;
  modal(
    'Batch edit',
    <>
      {help(
        'One instruction per line. Keys and cels affect your selected layers. Use a frame number, or +12 for a relative time. Undo restores the entire batch.'
      )}
      {field('Instructions', 'batch', readUI().batchText || sample, 'textarea', {
        className: formStyles.codebox,
        spellCheck: false,
        rows: 8,
        required: true,
      })}
      <div className={formStyles.commandDoc}>
        <code>key 12 x 800 Ease Out</code>
        <br />
        <code>cel +2 3</code> &nbsp;•&nbsp; display drawing 3<br />
        <code>marker 8 Launch</code>
        <br />
        <code>note 24 Hold pose</code>
      </div>
      {help(
        'Channel names include x, y, sx, sy, rot, opacity, zoom, level, ax and ay. This is a restricted editing language, not JavaScript.'
      )}
    </>,
    {
      width: 445,
      icon: 'Braces',
      ok: 'Apply batch',
      submit: (v) => {
        try {
          runBatch(v.batch);
          patchUI({ batchText: v.batch });
        } catch (e) {
          say(e instanceof Error ? e.message : 'Unknown error', 'CircleAlert');
          return false;
        }
      },
    }
  );
}
register({
  batch: () => batchDialog(),
  extension: (v) => {
    if (assertEditable()) extensions.get(v)?.();
  },
});
