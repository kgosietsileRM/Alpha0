import { Analyzer } from '@/reel/spectrum';
import { processors } from '@/reel/specs';
import { gesture } from '@/app/gesture';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { say } from '@/app/overlays';
import { Icon, tip } from '@/components/controls';
import { audioGain, getAudio, mixAudio, type AudioTap } from '@/engine/audio';
import { readScope, watchScope } from '@/engine/scopes';
import { schedule } from '@/engine/queue';
import { clamp, seedRand } from '@/model/math';
import { ProcessorState, stereo, type Stereo } from '@/reel/mix';
import type { Pass } from '@/reel/types';
import { scene, L } from '@/state/access';
import { readUI, useEditor } from '@/state/editor';
import s from './AudioProof.module.css';

const rate = 32000;
const duration = 2;
function reference() {
  const data = stereo(rate * duration),
    rand = seedRand(530);
  for (let i = 0; i < data[0].length; i++) {
    const t = i / rate,
      p = (t * 2) % 1,
      n = Math.floor(t * 2),
      hz = [165, 220, 247, 196][n];
    const wave = (h: number) => Math.sin(Math.PI * 2 * h * t);
    const tone =
      (wave(hz) + 0.55 * wave(2 * hz) + 0.24 * wave(4 * hz) + 0.15 * wave(14 * hz)) *
      Math.sin(Math.PI * p) ** 2;
    const air = (rand() - 0.5) * (0.006 + Math.max(0, 1 - p * 6) * 0.28);
    const x = 0.28 * tone + 0.06 * wave(50) + 0.04 * wave(60) + air;
    data[0][i] = x;
    data[1][i] = x * 0.93;
  }
  return data;
}
function sample(tap: AudioTap, frame: number) {
  const sc = scene(),
    l = 'clip' in tap ? L(tap.clip, sc) : undefined;
  // A selected clip may be out of view after a cut. In that case play
  // from its head rather than offering a single frame followed by silence.
  const start = l && (frame < l.in || frame >= l.out) ? l.in : frame;
  const count = Math.max(1, Math.min(Math.ceil(duration * sc.fps), sc.n - start));
  // Keep a short warm-up for the insert being compared, then trim both
  // recordings to the same interval. Upstream processors use mixAudio's
  // normal transport history. This monitor holds current dial positions.
  const lead = Math.min(start, Math.ceil(0.6 * sc.fps)),
    skip = Math.round((lead * rate) / sc.fps);
  return {
    input: mixAudio(sc, start - lead, count + lead, 1, rate, 0, tap),
    skip,
    offset: Math.round(((start - lead) * rate) / sc.fps),
    start,
  };
}
function plot([L, R]: Stereo) {
  const columns = 420;
  let max = 0;
  const peaks = [L, R].map((ch) => {
    const points = new Float32Array(columns * 2);
    const n = ch.length;
    for (let p = 0; p < columns; p++) {
      let high = 0,
        low = 0;
      for (let i = Math.floor((p * n) / columns), end = Math.floor(((p + 1) * n) / columns); i < end; i++) {
        high = Math.max(high, ch[i]);
        low = Math.min(low, ch[i]);
      }
      max = Math.max(max, high, -low);
      points[2 * p] = high;
      points[2 * p + 1] = low;
    }
    return points;
  });
  function draws(scale: number) {
    return peaks.map((line, c) => {
      let d = '';
      const h = 28 + 52 * c;
      for (let i = 0; i < line.length; i += 2)
        d += `M${i + 1} ${Math.round(h - 23 * scale * line[i])}V${Math.round(h - 23 * scale * line[i + 1])}`;
      return d;
    });
  }
  return { draws, max, level: max < 0.00001 ? '−∞' : (20 * Math.log10(max)).toFixed(1) };
}
function measure(samples: Stereo) {
  const peak = new Uint8Array(64),
    fft = new Analyzer(),
    n = samples[0].length;
  // Peak hold on a bounded set of stereo windows across the audition.
  const windows = Math.min(20, Math.ceil(n / 1024));
  for (let i = 0; i < windows; i++) {
    const bins = fft.push(samples, Math.floor(((i + 1) * n) / windows), rate);
    for (let j = 0; j < bins.length; j++) peak[j] = Math.max(peak[j], bins[j]);
  }
  return Array.from(peak);
}
const hzPosition = (hz: number) => clamp(Math.log(hz / 20) / Math.log(800), 0, 1);
function compare(input: Stereo, unit: Pass, offset: number, skip: number) {
  const full = input.map((ch) => ch.slice()),
    proc = new ProcessorState(offset);
  proc.apply(full, full[0].length, rate, unit);
  const wet = full.map((ch) => ch.subarray(skip));
  return { wet, after: plot(wet), reduction: -20 * Math.log10(Math.max(1e-5, proc.minGain)) };
}
// A private audition pair, not the export destination or the project transport.
// Both sides start at the same sample and crossfade without a transport jump.
let silence: (() => void) | undefined;
function audition(dry: Stereo, wet: Stereo, before: boolean, head: HTMLElement, done: () => void, pos = 0) {
  const ac = getAudio();
  if (!ac || !audioGain) {
    say('Audio unavailable in this browser');
    return;
  }
  if (readUI().mute || readUI().volume === 0) {
    say('Turn up the monitor volume to audition');
    return;
  }
  silence?.();
  // Keep the private A/B excerpt moving, too. Pull the newest wet samples
  // and crossfade the switch rather than stopping it on every knob event.
  const first = Math.floor(pos * dry[0].length),
    length = dry[0].length - first;
  let mix = Number(before);
  const clip = {
    offset: 0,
    catchUp(seconds: number) {
      this.offset = Math.ceil(seconds * rate);
    },
    next() {
      const n = Math.min(1024, length - this.offset);
      if (n <= 0) return;
      const result = stereo(n);
      for (let i = 0; i < n; i++) {
        const p = first + this.offset + i;
        mix += clamp(Number(before) - mix, -1 / 160, 1 / 160);
        for (let c = 0; c < 2; c++) result[c][i] = dry[c][p] * mix + (wet[c][p] ?? 0) * (1 - mix);
      }
      this.offset += n;
      return result;
    },
  };
  const queue = schedule(ac, audioGain, clip);
  let id = 0;
  const stop = () => {
    if (silence !== stop) return;
    silence = undefined;
    cancelAnimationFrame(id);
    head.style.display = '';
    queue.stop();
    done();
  };
  const tick = () => {
    const t = ((performance.now() - queue.anchor) * rate) / 1000 / dry[0].length + pos;
    if (t >= 1) return stop();
    head.style.left = 100 * Math.max(0, t) + '%';
    id = requestAnimationFrame(tick);
  };
  silence = stop;
  head.style.display = 'block';
  tick();
  return {
    stop,
    switchTo: (a: boolean) => {
      before = a;
    },
    retune: (data: Stereo) => {
      wet = data;
    },
  };
}
interface Props {
  editHz?: (v?: number, commit?: boolean) => void;
  tap: AudioTap;
  unit: Pass;
}
export function AudioProof({ tap, unit, editHz }: Props) {
  const [spectrum, switchView] = useState(false);
  const [before, setBefore] = useState(false),
    [demo, setDemo] = useState(false),
    [listening, set] = useState(false);
  const cursor = useRef<HTMLDivElement>(null),
    playing = useRef<ReturnType<typeof audition>>(undefined);
  const frame = useEditor((a) => (a.playing ? -1 : a.ui.frame)),
    revision = useEditor((a) => a.revision),
    mute = useEditor((a) => a.ui.mute);
  const focus = JSON.stringify(tap),
    time = useEditor((a) => a.ui.frame);
  // A held/low-fps frame can contain many monitor blocks and no UI tick.
  const [, refresh] = useState(0);
  useLayoutEffect(
    () =>
      watchScope(tap, (f) => {
        if (f === readUI().frame) refresh((n) => n + 1);
      }),
    [focus]
  );
  const live = !demo && frame < 0 ? readScope(tap, time) : undefined;
  const source = useMemo(
    () =>
      demo
        ? { input: reference(), start: 0, offset: 0, skip: 0 }
        : frame < 0
          ? live && { input: live.input, start: live.frame, offset: 0, skip: 0 }
          : sample(tap, frame),
    [demo, frame, revision, focus, live]
  );
  const excerpt = useMemo(() => source?.input.map((ch) => ch.subarray(source.skip)), [source]);
  const dry = useMemo(() => excerpt && plot(excerpt), [excerpt]);
  const key = JSON.stringify(unit);
  const result = useMemo(
    () =>
      live
        ? {
            wet: live.output,
            after: plot(live.output),
            reduction: -20 * Math.log10(Math.max(1e-5, live.gain)),
          }
        : source && compare(source.input, unit, source.offset, source.skip),
    [source, key, live]
  );
  const chosen = before ? dry : result?.after;
  const active = !!dry && (!!dry.max || !!live) && !!result;
  const magnify = active ? Math.min(48, 0.96 / Math.max(dry.max, result.after.max, 0.00001)) : 1;
  const wave = useMemo(() => chosen?.draws(magnify), [chosen, magnify]);
  const referenceBins = useMemo(() => (spectrum && excerpt ? measure(excerpt) : []), [spectrum, excerpt]);
  const spectrumBins = useMemo(() => (spectrum && result ? measure(result.wet) : []), [spectrum, result]);
  const param = processors[unit.kind].params.hz;
  const bins = before ? referenceBins : spectrumBins;
  const moving = !!(editHz && param && !before);
  useLayoutEffect(
    () => () => {
      playing.current?.stop();
    },
    [focus, demo, frame, mute]
  );
  useLayoutEffect(() => {
    if (result) playing.current?.retune(result.wet);
  }, [result]);
  function listen(pos = 0) {
    if (!excerpt || !result || !cursor.current) return;
    playing.current = audition(
      excerpt,
      result.wet,
      before,
      cursor.current,
      () => {
        playing.current = undefined;
        set(false);
      },
      pos
    );
    set(!!playing.current);
  }
  return (
    <div data-audio-proof={unit.kind} className={s.audio}>
      <div className={s.bar}>
        <div className={s.switcher}>
          {['Before', 'After'].map((label, j) => (
            <button
              key={label}
              type="button"
              aria-pressed={before === (j === 0)}
              onClick={() => {
                setBefore(j === 0);
                playing.current?.switchTo(j === 0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          className={s.mode}
          type="button"
          {...tip('Show frequency spectrum|Compare the input and current output')}
          aria-pressed={spectrum}
          onClick={() => switchView(!spectrum)}
        >
          <Icon name="ChartColumn" size={14} />
          <span>Spectrum</span>
        </button>
        <button
          className={s.source}
          type="button"
          aria-pressed={demo}
          {...tip('Use test signal|An original phrase with mains hum and noise')}
          onClick={() => setDemo(!demo)}
        >
          <Icon name="AudioLines" size={13} />
          {demo ? 'Test signal' : 'Input'}
          <Icon name="ArrowLeftRight" size={12} />
        </button>
        {frame < 0 ? (
          <span
            className={s.live}
            data-live-audio={live ? 'input' : 'idle'}
            {...tip(
              live
                ? 'Listening on the timeline|Before and After show the insert input and output.'
                : 'Timeline playback|Adjust the effect to hear it in the mix.'
            )}
          >
            <i />
            LIVE
          </span>
        ) : (
          <button
            type="button"
            className={s.listen}
            disabled={!active || frame < 0}
            aria-pressed={listening}
            onClick={() => {
              if (listening) playing.current?.stop();
              else listen();
            }}
          >
            <Icon name={listening ? 'Square' : 'Play'} size={11} />
            {listening ? 'Stop' : 'Listen'}
          </button>
        )}
      </div>
      <div className={s.scope} data-spectrum={spectrum || undefined} data-before={before}>
        {active && chosen ? (
          <>
            {spectrum ? (
              <>
                <svg
                  role="img"
                  aria-label={(before ? 'Before' : 'After') + ' frequency spectrum'}
                  viewBox="0 0 640 110"
                  preserveAspectRatio="none"
                  data-frequency-edit={moving || undefined}
                  onPointerDown={(e) => {
                    if (!moving || e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const [, lo, hi, , , step = 1] = param,
                      b = e.currentTarget.getBoundingClientRect();
                    const value = (x: number) =>
                      +clamp(Math.round((20 * 800 ** ((x - b.x) / b.width)) / step) * step, lo, hi).toFixed(
                        2
                      );
                    editHz(value(e.clientX));
                    gesture(
                      e.nativeEvent,
                      (_x, _y, p) => editHz(value(p.clientX)),
                      (_, p) => editHz(value(p.clientX), true),
                      'ew-resize',
                      0,
                      () => editHz()
                    );
                  }}
                >
                  {bins.map((n, i) => (
                    <g key={i}>
                      <rect
                        x={i * 10 + 1}
                        y={92 - n / 3}
                        width={8}
                        height={n / 3}
                        fill="currentColor"
                        opacity={0.4 + n / 450}
                      />
                      {!before && referenceBins[i] > 0 && (
                        <path
                          d={`M${i * 10 + 1} ${92 - referenceBins[i] / 3}h8`}
                          stroke="#f0f3ff"
                          opacity="0.68"
                          strokeWidth={1.4}
                        />
                      )}
                    </g>
                  ))}
                </svg>
                <div className={s.ticks}>
                  {[50, 200, 1000, 4000, 12000].map((h) => (
                    <span key={h} style={{ left: hzPosition(h) * 100 + '%' }}>
                      {h > 999 ? h / 1000 + 'k' : h}
                    </span>
                  ))}
                </div>
                {param && <div className={s.freq} style={{ left: 100 * hzPosition(unit.values.hz) + '%' }} />}
              </>
            ) : (
              <svg
                role="img"
                aria-label={(before ? 'Before' : 'After') + ' stereo waveform'}
                viewBox="0 0 840 108"
                preserveAspectRatio="none"
                onPointerDown={(e) => {
                  if (e.button !== 0 || frame < 0) return;
                  const b = e.currentTarget.getBoundingClientRect();
                  listen(clamp((e.clientX - b.x) / b.width, 0, 0.995));
                }}
              >
                <path d="M0 28H840M0 80H840" stroke="#8cabb867" />
                {wave?.map((d, i) => (
                  <path d={d} key={i} opacity={i ? 0.72 : 0.97} stroke="currentColor" strokeWidth="1.65" />
                ))}
              </svg>
            )}
            <div ref={cursor} className={s.cursor} />
          </>
        ) : (
          <div className={s.empty}>
            {frame < 0
              ? 'No signal at this insert · check routing and bypass'
              : 'No input here · Move the playhead or try the test signal'}
          </div>
        )}
      </div>
      <div className={s.stats}>
        <span>{demo ? 'TEST' : source ? 'f ' + source.start : '—'}</span>
        <span>
          {spectrum
            ? param
              ? unit.values.hz + ' Hz'
              : '20 Hz – 16 kHz'
            : excerpt
              ? (excerpt[0].length / rate).toFixed(2) + ' s'
              : '—'}
        </span>
        {active && !spectrum && (
          <span className={s.scale} {...tip('Waveform display scale|Does not change gain')}>
            ×{magnify.toFixed(1)}
          </span>
        )}
        {!!result && result.reduction > 0.1 && <span>GR {result.reduction.toFixed(1)} dB</span>}
        <strong data-hot={(chosen?.max ?? 0) > 1}>{chosen?.level ?? '—'} dBFS</strong>
      </div>
    </div>
  );
}
