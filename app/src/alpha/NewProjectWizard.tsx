import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { closeDialog, modal, say } from '@/app/overlays';
import { Icon } from '@/components/controls';
import { replaceProject, preserveCurrentRecent, rememberCurrentProject, saveProject } from '@/engine/io';
import { confirmProjectTransition } from '@/engine/projectGuard';
import { newProject } from '@/model/factory';
import { spaceDefaults } from '@/studio/Preferences';
import { settings } from '@/studio/settings';
import { MAX_FRAMES } from '@/timeline/duration';
import { useAlpha } from './state';
import { useEditor } from '@/state/editor';
import s from './NewProjectWizard.module.css';

interface Preset {
  id: string;
  name: string;
  ratio: string;
  w: number;
  h: number;
}

const PRESETS: Preset[] = [
  { id: 'full-hd', name: 'Full HD', ratio: '16:9', w: 1920, h: 1080 },
  { id: 'widescreen', name: 'Widescreen', ratio: '2.35:1', w: 1920, h: 816 },
  { id: 'square', name: 'Square', ratio: '1:1', w: 1080, h: 1080 },
  { id: 'portrait', name: 'Portrait', ratio: '9:16', w: 1080, h: 1920 },
];

const FPS_CHOICES = [24, 25, 30, 60];

function initial() {
  const prefs = settings();
  const w = Math.min(7680, Math.max(16, Math.round(+prefs.newW) || 1920));
  const h = Math.min(4320, Math.max(16, Math.round(+prefs.newH) || 816));
  const fps = Math.min(240, Math.max(1, +prefs.newRate || 24));
  const frames = Math.min(MAX_FRAMES, Math.max(1, Math.round(+prefs.newFrames) || 144));
  const preset = PRESETS.find((p) => p.w === w && p.h === h)?.id ?? 'custom';
  const seconds = Math.max(0.1, Math.round((frames / fps) * 100) / 100);
  return { w, h, fps, seconds, preset };
}

function trimmedSeconds(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function formatFps(fps: number): string {
  return Number.isInteger(fps) ? String(fps) : String(Math.round(fps * 100) / 100);
}

export function Wizard({ embedded = false, onCancel }: { embedded?: boolean; onCancel?: () => void }) {
  const start = useRef(initial()).current;
  const [step, setStep] = useState<'format' | 'details'>('format');
  const [preset, setPreset] = useState(start.preset);
  const [name, setName] = useState('Untitled');
  const [width, setWidth] = useState(String(start.w));
  const [height, setHeight] = useState(String(start.h));
  const [fps, setFps] = useState(formatFps(start.fps));
  const [seconds, setSeconds] = useState(trimmedSeconds(start.seconds));
  const [error, setError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === 'details') {
      nameRef.current?.focus();
      nameRef.current?.select();
    }
  }, [step]);

  const fpsValue = Number(fps);
  const secondsValue = Number(seconds);
  const frames =
    Number.isFinite(fpsValue) && Number.isFinite(secondsValue) ? Math.round(fpsValue * secondsValue) : NaN;

  function choosePreset(next: Preset) {
    setPreset(next.id);
    setWidth(String(next.w));
    setHeight(String(next.h));
    setError('');
  }

  function changeDimensions(nextW: string, nextH: string) {
    setWidth(nextW);
    setHeight(nextH);
    const match = PRESETS.find((p) => String(p.w) === nextW && String(p.h) === nextH);
    setPreset(match?.id ?? 'custom');
    setError('');
  }

  function validate(): {
    error: string;
    focus?: 'name' | 'width' | 'fps' | 'seconds';
    values?: { projectName: string; w: number; h: number; fps: number; frames: number };
  } {
    const projectName = name.trim();
    if (!projectName) return { error: 'Enter a project name.', focus: 'name' };
    const w = Number(width);
    const h = Number(height);
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 16 || w > 7680 || h < 16 || h > 4320)
      return {
        error: 'Resolution must be whole numbers: 16–7680 px wide and 16–4320 px high.',
        focus: 'width',
      };
    if (!Number.isFinite(fpsValue) || fpsValue < 1 || fpsValue > 240)
      return { error: 'Frame rate must be between 1 and 240 fps.', focus: 'fps' };
    if (!Number.isFinite(secondsValue) || secondsValue < 0.1)
      return { error: 'Duration must be at least 0.1 seconds.', focus: 'seconds' };
    if (!Number.isFinite(frames) || frames < 1 || frames > MAX_FRAMES)
      return { error: `Duration must fit within ${MAX_FRAMES} frames.`, focus: 'seconds' };
    return { error: '', values: { projectName, w, h, fps: fpsValue, frames } };
  }

  function create() {
    const result = validate();
    if (result.error || !result.values) {
      setError(result.error || 'Check the project settings.');
      const id =
        result.focus === 'name'
          ? 'np-name'
          : result.focus === 'width'
            ? 'np-width'
            : result.focus === 'fps'
              ? 'np-fps'
              : 'np-seconds';
      document.getElementById(id)?.focus();
      return;
    }
    const { projectName, w, h, fps: nextFps, frames: nextFrames } = result.values;
    const project = newProject();
    project.name = projectName;
    Object.assign(project.scenes.main, {
      space: spaceDefaults(),
      w,
      h,
      n: nextFrames,
      start: 0,
      fps: nextFps,
      work: [0, nextFrames],
    });
    preserveCurrentRecent();
    replaceProject(project);
    useEditor.setState({ dirty: true });
    rememberCurrentProject();
    if (embedded) onCancel?.();
    else closeDialog();
    useAlpha.getState().go('Artist');
    window.dispatchEvent(new Event('resize'));
    say(`Created ${project.name} · save your project when ready`, 'FilePlus');
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    const target = event.target as HTMLElement | null;
    if (!target || target.tagName === 'BUTTON' || target.tagName === 'TEXTAREA') return;
    if (target instanceof HTMLInputElement) {
      event.preventDefault();
      if (step === 'format') {
        setError('');
        setStep('details');
      } else create();
    }
  }

  const summaryW = Number(width);
  const summaryH = Number(height);

  return (
    <div className={embedded ? `${s.wizard} ${s.embedded}` : s.wizard} onKeyDown={onKeyDown}>
      <div className={s.intro}>
        <div>
          <strong>Set up a new document</strong>
          <p>Choose a format, then fine-tune the canvas and timing.</p>
        </div>
        <ol className={s.steps} aria-label="Project setup steps">
          <li aria-current={step === 'format' ? 'step' : undefined}>
            <span>1</span> Format
          </li>
          <li aria-current={step === 'details' ? 'step' : undefined}>
            <span>2</span> Details
          </li>
        </ol>
      </div>

      {step === 'format' ? (
        <div className={s.stepBody}>
          <div className={s.presetGrid} role="group" aria-label="Project format">
            {PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={s.preset}
                aria-pressed={preset === item.id}
                data-focus={preset === item.id ? '' : undefined}
                onClick={() => choosePreset(item)}
              >
                <span className={s.presetArt} aria-hidden="true">
                  <span className={s.presetSheet} style={{ aspectRatio: `${item.w} / ${item.h}` }} />
                </span>
                <span className={s.presetText}>
                  <strong>{item.name}</strong>
                  <small>
                    {item.w} × {item.h} · {item.ratio}
                  </small>
                </span>
                <span className={s.radio} aria-hidden="true">
                  {preset === item.id && <Icon name="Check" size={12} />}
                </span>
              </button>
            ))}
            <button
              type="button"
              className={`${s.preset} ${s.customPreset}`}
              aria-pressed={preset === 'custom'}
              onClick={() => {
                setPreset('custom');
                setError('');
              }}
            >
              <span className={s.customArt} aria-hidden="true">
                <Icon name="SlidersHorizontal" size={20} />
              </span>
              <span className={s.presetText}>
                <strong>Custom</strong>
                <small>Set your own width, height and timing</small>
              </span>
              <span className={s.radio} aria-hidden="true">
                {preset === 'custom' && <Icon name="Check" size={12} />}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className={s.stepBody}>
          <div className={s.fieldGrid}>
            <label className={`${s.field} ${s.wideField}`} htmlFor="np-name">
              <span>Project name</span>
              <input
                ref={nameRef}
                id="np-name"
                name="project-name"
                type="text"
                value={name}
                maxLength={64}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  setName(event.target.value);
                  setError('');
                }}
              />
            </label>
            <label className={s.field} htmlFor="np-width">
              <span>Width</span>
              <div className={s.unitInput}>
                <input
                  id="np-width"
                  name="width"
                  type="number"
                  inputMode="numeric"
                  min={16}
                  max={7680}
                  step={1}
                  value={width}
                  onChange={(event) => changeDimensions(event.target.value, height)}
                />
                <small>px</small>
              </div>
            </label>
            <label className={s.field} htmlFor="np-height">
              <span>Height</span>
              <div className={s.unitInput}>
                <input
                  id="np-height"
                  name="height"
                  type="number"
                  inputMode="numeric"
                  min={16}
                  max={4320}
                  step={1}
                  value={height}
                  onChange={(event) => changeDimensions(width, event.target.value)}
                />
                <small>px</small>
              </div>
            </label>
            <div className={`${s.field} ${s.wideField}`}>
              <label htmlFor="np-fps">Frame rate</label>
              <div className={s.rateRow}>
                <div className={s.rateChoices} role="group" aria-label="Frame rate presets">
                  {FPS_CHOICES.map((choice) => (
                    <button
                      key={choice}
                      type="button"
                      className={s.rateChoice}
                      aria-pressed={fpsValue === choice}
                      onClick={() => {
                        setFps(String(choice));
                        setError('');
                      }}
                    >
                      {choice}
                    </button>
                  ))}
                </div>
                <div className={`${s.unitInput} ${s.fpsInput}`}>
                  <input
                    id="np-fps"
                    name="fps"
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={240}
                    step={0.01}
                    value={fps}
                    onChange={(event) => {
                      setFps(event.target.value);
                      setError('');
                    }}
                  />
                  <small>fps</small>
                </div>
              </div>
            </div>
            <label className={`${s.field} ${s.wideField}`} htmlFor="np-seconds">
              <span>Duration</span>
              <div className={s.durationRow}>
                <div className={s.unitInput}>
                  <input
                    id="np-seconds"
                    name="duration"
                    type="number"
                    inputMode="decimal"
                    min={0.1}
                    step={0.1}
                    value={seconds}
                    onChange={(event) => {
                      setSeconds(event.target.value);
                      setError('');
                    }}
                  />
                  <small>sec</small>
                </div>
                <output className={s.frameCount} htmlFor="np-seconds">
                  {Number.isFinite(frames) && frames > 0 ? `${frames} frames` : '— frames'}
                </output>
              </div>
            </label>
          </div>

          <div className={s.summary} aria-label="Project summary">
            <span className={s.summaryArt} aria-hidden="true">
              {Number.isFinite(summaryW) && Number.isFinite(summaryH) && summaryW > 0 && summaryH > 0 && (
                <span className={s.summarySheet} style={{ aspectRatio: `${summaryW} / ${summaryH}` }} />
              )}
            </span>
            <div>
              <strong>{name.trim() || 'Untitled'}</strong>
              <p>
                {Number.isFinite(summaryW) ? summaryW : '—'} × {Number.isFinite(summaryH) ? summaryH : '—'} px
                {' · '}
                {Number.isFinite(fpsValue) ? formatFps(fpsValue) : '—'} fps
                {' · '}
                {Number.isFinite(frames) && frames > 0
                  ? `${truncated(secondsValue)} sec · ${frames} frames`
                  : 'Custom duration'}
              </p>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className={s.error} role="alert">
          <Icon name="CircleAlert" size={15} />
          {error}
        </div>
      )}

      <footer className={s.footer}>
        {step === 'details' && (
          <button
            type="button"
            className={`button ${s.back}`}
            onClick={() => {
              setError('');
              setStep('format');
            }}
          >
            <Icon name="ChevronLeft" size={15} />
            Back
          </button>
        )}
        <span className={s.spacer} />
        <button type="button" className="button" onClick={embedded ? onCancel : closeDialog}>
          Cancel
        </button>
        {step === 'format' ? (
          <button
            type="button"
            className="button primary"
            onClick={() => {
              setError('');
              setStep('details');
            }}
          >
            Next
            <Icon name="ArrowRight" size={15} />
          </button>
        ) : (
          <button type="button" className="button primary" onClick={create}>
            <Icon name="FilePlus" size={15} />
            Create project
          </button>
        )}
      </footer>
    </div>
  );
}

function truncated(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return String(Math.round(value * 100) / 100);
}

/** Guard run before showing the wizard inline on the Start screen. */
export async function canCreateNewProject(): Promise<boolean> {
  return confirmProjectTransition(saveProject);
}

export async function openNewProjectWizard() {
  if (!(await confirmProjectTransition(saveProject))) return;
  modal('New project', <Wizard />, {
    width: 660,
    icon: 'FilePlus',
    cls: s.dialog,
    nofooter: true,
    submit: () => false,
  });
}
