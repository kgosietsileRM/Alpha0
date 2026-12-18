import { $ } from '@/app/dom';
import { closePop, say } from '@/app/overlays';
import { position, type Playback } from './playhead';
import {
  ampAt,
  audibles,
  monitorPlayback,
  peakAt,
  scrubSound,
  stopSound,
  meterAt,
  watchMeter,
} from '@/engine/audio';
import { val } from '@/model/interpolate';
import { clamp } from '@/model/math';
import { animated, groupKeys } from '@/model/tracks';
import { L, chosen, fixF, scene } from '@/state/access';
import { editor, readUI, setFrame } from '@/state/editor';
import { updateTime } from '@/timeline/viewport';

let startTimeMs = 0;
let running: Playback | undefined;
let animationFrameId = 0;
let unwatch: (() => void) | undefined;
/** Only an explicit seek, a clock/range change or starting a new run needs
 * a new epoch. Parameter edits are picked up by the existing audio queue. */
export function syncTransport() {
  if (!editor().playing) return;
  const sc = scene(),
    { speed, loop, frame } = readUI(),
    [a, b] = sc.work,
    { direction } = editor();
  const from = frame < a || frame >= b ? (direction > 0 ? a : b - 1) : frame;
  if (frame !== from) setFrame(from);
  running = { scene: sc.id, fps: sc.fps, speed, loop, direction, from, a, b };
  startTimeMs = monitorPlayback(running);
}
export function checkTransport() {
  if (!editor().playing || !running) return;
  const sc = scene(),
    { a, b, fps, speed, loop } = running;
  if (sc.id !== running.scene) return pause();
  if (
    sc.fps !== fps ||
    sc.work[0] !== a ||
    sc.work[1] !== b ||
    readUI().speed !== speed ||
    readUI().loop !== loop
  )
    syncTransport();
}

export function pause() {
  if (!editor().playing) return;
  running = undefined;
  unwatch?.();
  unwatch = undefined;
  editor().setPlayback(false);
  cancelAnimationFrame(animationFrameId);
  stopSound();
  updateTime();
  $('liveinfo').textContent = '';
}

export function play(which = 1) {
  if (editor().playing && editor().direction === which) {
    pause();
    return;
  }
  pause();
  closePop();
  let sc = scene();
  if (
    readUI().frame < sc.work[0] ||
    readUI().frame >= sc.work[1] ||
    (which > 0 && readUI().frame === sc.work[1] - 1) ||
    (which < 0 && readUI().frame === sc.work[0])
  )
    setFrame(which > 0 ? sc.work[0] : sc.work[1] - 1);
  editor().setPlayback(true, which);
  syncTransport();
  unwatch = watchMeter(updateMeter);
  let fpsStart = startTimeMs;
  let fpsCount = 0;
  updateTime();
  const animate = (now: number) => {
    if (!editor().playing || !running) return;
    const { a, b, fps, speed } = running;
    const ticks = Math.max(0, Math.floor(((now - startTimeMs) * fps * speed) / 1000));
    const next = position(running, ticks);
    if (!next) {
      setFrame(running.direction > 0 ? b - 1 : a);
      pause();
      return;
    }
    const changed = next.direction !== editor().direction;
    if (changed) editor().setPlayback(true, next.direction);
    let fr = next.frame;
    if (!readUI().frameDrop && !changed && (fr - readUI().frame) * next.direction > 1) {
      fr = readUI().frame + next.direction;
      setFrame(fr);
      syncTransport();
      updateTime(true);
    } else if (fr !== readUI().frame || changed) {
      setFrame(fr);
      fpsCount++;
      if (now - fpsStart > 480) {
        const realFPS = (fpsCount * 1000) / (now - fpsStart);
        fpsCount = 0;
        fpsStart = now;
        if (readUI().showFPS) $('liveinfo').textContent = realFPS.toFixed(1) + ' fps';
      }
      updateTime(true);
    }
    animationFrameId = requestAnimationFrame(animate);
  };
  animationFrameId = requestAnimationFrame(animate);
}

export function go(f: number, follow = true, scrub = false) {
  setFrame(fixF(f));
  if (editor().playing) syncTransport();
  updateTime(follow);
  if (scrub) scrubSound();
}

export function jump(dir: number, kind = 'key', key: string | null = null, id: string | null = null) {
  pause();
  let list: number[] = [],
    items = id ? [L(id)!] : readUI().sel.length ? chosen() : scene().layers;
  if (kind === 'marker') list = scene().markers.map((m) => m.f);
  else if (kind === 'cel') list = items.flatMap((l) => l.cels?.map((c) => c.f) || []);
  else
    list = items.flatMap((l) =>
      (key ? groupKeys(l, key) : animated(l)).flatMap((k) => l.props[k]?.keys.map((a) => a.f) || [])
    );
  const n = scene().n;
  let sorted = list
    .filter((f) => f >= 0 && f < n && (f - readUI().frame) * dir > 0)
    .sort((a, b) => (a - b) * dir);
  if (!sorted.length) {
    say('No ' + (dir < 0 ? 'previous ' : 'next ') + kind, 'Info');
    return;
  }
  go(sorted[0]);
}

export function updateMeter() {
  let bar = $('peak-meter');
  if (!bar) return;
  let a = 0,
    b = 0;
  const sc = scene(),
    ui = readUI();
  if (editor().playing || sc.mix?.length || sc.layers.some((l) => l.reel || l.nodeGraph)) {
    // Match the post-fader mix rather than showing a muted or ducked source
    // at its original peak on the monitor transport.
    const master = meterAt(sc, ui.frame).master;
    a = (master?.[0] ?? 0) * ui.volume;
    b = (master?.[1] ?? 0) * ui.volume;
  } else
    for (let l of audibles()) {
      let g = ampAt(l, readUI().frame, scene()),
        pan = val(l, 'pan') / 100,
        r = peakAt(l, readUI().frame) * g * readUI().volume;
      a = Math.max(a, r * Math.min(1, 1 - pan));
      b = Math.max(b, r * Math.min(1, 1 + pan));
    }
  bar.style.setProperty('--a', clamp(a * 135, 0, 100) + '%');
  bar.style.setProperty('--b', clamp(b * 135, 0, 100) + '%');
}
