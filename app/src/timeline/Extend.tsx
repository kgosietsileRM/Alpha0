import { useState } from 'react';
import { modal, say } from '@/app/overlays';
import { register } from '@/commands/registry';
import { toggleField, help } from '@/components/Fields';
import form from '@/components/Fields.module.css';
import { Icon } from '@/components/controls';
import { scene } from '@/state/access';
import { mutate } from '@/state/history';
import { patchUI } from '@/state/editor';
import { MAX_FRAMES, extendScene, frameLabel, resizeScene, secondsAt } from './duration';
import s from './Timeline.module.css';

type Unit = 'frames' | 'seconds' | 'add';
function Duration() {
  const { n: old, fps, work } = scene();
  const [{ unit, raw }, set] = useState<{ unit: Unit; raw: string }>({ unit: 'frames', raw: String(old) });
  const n = unit === 'seconds' ? Math.round(+raw * fps) : unit === 'add' ? old + Number(raw) : +raw;
  const valid = Number.isInteger(n) && n > 0 && n <= MAX_FRAMES && (unit !== 'add' || n >= old);
  const seconds = valid ? secondsAt(n, fps) : '';
  const add = (frames: number) => set({ unit: 'add', raw: String(frames) });
  return (
    <>
      <div className={s.newLength} aria-live="polite">
        <b>{old} f</b>
        <Icon name="ArrowRight" size={15} />
        <strong>{valid ? frameLabel(n) : '1–36,000 frames'}</strong>
        <small>
          {valid && `${seconds} s · `}
          {fps} fps
        </small>
      </div>
      <div className={form.formRow}>
        <label className={form.formField}>
          Total frames
          <input
            type="number"
            name="frames"
            min={1}
            max={MAX_FRAMES}
            step={1}
            required
            data-focus
            value={unit === 'frames' ? raw : valid ? n : ''}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => set({ unit: 'frames', raw: e.currentTarget.value })}
          />
        </label>
        <label className={form.formField}>
          Seconds
          <input
            type="number"
            name="seconds"
            min={0}
            step="any"
            required
            inputMode="decimal"
            value={unit === 'seconds' ? raw : seconds}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => set({ unit: 'seconds', raw: e.currentTarget.value })}
          />
        </label>
      </div>
      {old < MAX_FRAMES && (
        <div className={s.addTime}>
          <label className={s.moreTime}>
            Frames to add
            <input
              type="number"
              name="add"
              min={0}
              max={MAX_FRAMES - old}
              step={1}
              placeholder="0"
              value={unit === 'add' ? raw : valid && n > old ? n - old : ''}
              onChange={(e) => set({ unit: 'add', raw: e.currentTarget.value })}
            />
          </label>
          <div className={s.durations}>
            {[1, 5, 10].map((d) => (
              <button
                type="button"
                key={d}
                className="link-button"
                disabled={old + Math.round(fps * d) > MAX_FRAMES}
                onClick={() => add(Math.round(fps * d))}
              >
                +{d} s
              </button>
            ))}
            <button
              type="button"
              className="link-button"
              disabled={old * 2 > MAX_FRAMES}
              onClick={() => add(old)}
            >
              Double
            </button>
          </div>
        </div>
      )}
      {valid && n > old && work[1] === old && toggleField('Extend playback to the new end', 'work', true)}
      {work[1] < old && toggleField('Use the full scene for playback', 'full', false)}
      {valid && n > old && toggleField('Continue unlocked artwork at the old end', 'art', false)}
      {help(
        valid && n < old
          ? 'Later frames will be hidden, not deleted. Increase the duration to reveal them again.'
          : 'Seconds round to the nearest frame. Drag the End handle on the ruler to resize, or move a clip past it to grow the scene automatically.'
      )}
    </>
  );
}

function showDuration() {
  const sc = scene();
  modal('Scene duration', <Duration />, {
    icon: 'Timer',
    keepPlaying: true,
    ok: 'Set duration',
    width: 410,
    submit: (v) => {
      const n = +v.frames;
      if (!Number.isInteger(n) || n < 1 || n > MAX_FRAMES) {
        say('Choose 1 to 36,000 frames', 'Info');
        return false;
      }
      if (n === sc.n && !v.full) return;
      mutate(
        () => {
          if (n > sc.n) extendScene(sc, n - sc.n, !!v.work, !!v.art);
          else resizeScene(sc, n);
          if (v.full) sc.work = [0, n];
          patchUI({ zoom: 1 });
        },
        `Scene duration · ${frameLabel(n)} · ${secondsAt(n, sc.fps)} s`
      );
    },
  });
}
register({ 'scene-duration': showDuration, 'extend-time': showDuration });
