import { media } from '@/state/access';
import { videoTime } from './timing';
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Layer, Scene } from '@/model/types';
import { localTime, sources } from '@/engine/compositor';
import { val } from '@/model/interpolate';
import { clamp, rnd } from '@/model/math';
import { editor, useEditor } from '@/state/editor';
import type { Sound } from '@/engine/types';
import { makeCanvas } from '@/app/dom';
import s from './Cut.module.css';
const cache = new WeakMap<HTMLVideoElement, Map<number, HTMLCanvasElement>>();
interface Tile {
  l: Layer;
  sc: Scene;
  w: number;
  h: number;
}
/** Thumbnail decoders never seek the player. Pool a small set of reduced
 * key images per asset so moving the same shot doesn't decode it again. */
export function Filmstrip({ l, sc, w, h }: Tile) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current,
      src = sources[l.src]?.video;
    if (!canvas || !src) return;
    let frames = cache.get(src);
    if (!frames) cache.set(src, (frames = new Map()));
    const a = canvas.getContext('2d')!,
      fps = media(l.src)?.fps || sc.fps,
      duration = src.duration,
      ratio = src.videoWidth / src.videoHeight || 1.78;
    const count = clamp(Math.round(w / Math.max(38, h * ratio)), 1, 64),
      step = canvas.width / count;
    let cancelled = false,
      video: HTMLVideoElement | undefined,
      ready: (() => void) | undefined;
    const wait = () =>
      new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 1400);
        ready = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    async function run() {
      for (let i = 0; i < count; i++) {
        if (cancelled) return;
        const f = l.in + Math.floor((i * (l.out - l.in)) / count),
          t = videoTime((localTime(l, f, sc) / sc.fps) * fps, fps, duration);
        let b = frames!.get(t);
        if (!b && !editor().pending) {
          if (!video) {
            video = document.createElement('video');
            video.muted = true;
            video.playsInline = true;
            video.preload = 'auto';
            video.onloadeddata = video.onseeked = video.onerror = () => ready?.();
            const loaded = wait();
            video.src = src!.src;
            await loaded;
          }
          if (cancelled) return;
          if (Math.abs(video.currentTime - t) > 0.0001) {
            const sought = wait();
            video.currentTime = t;
            await sought;
          }
          if (cancelled) return;
          if (video.readyState >= 2) {
            b = makeCanvas(144, clamp(Math.round(144 / ratio), 40, 180));
            b.getContext('2d')!.drawImage(video, 0, 0, b.width, b.height);
            frames!.set(t, b);
            if (frames!.size > 128) frames!.delete(frames!.keys().next().value!);
          }
        }
        if (!b) continue;
        const scale = Math.max(step / b.width, canvas!.height / b.height),
          x = b.width * scale,
          y = b.height * scale;
        a.save();
        a.beginPath();
        a.rect(i * step, 0, step + 0.6, canvas!.height);
        a.clip();
        a.drawImage(b, i * step + (step - x) / 2, (canvas!.height - y) / 2, x, y);
        a.restore();
      }
    }
    const timer = window.setTimeout(() => void run().catch(() => {}), 45);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      ready?.();
      if (video) {
        video.onloadeddata = video.onseeked = video.onerror = null;
        video.removeAttribute('src');
        video.load();
      }
    };
  }, [l, sc, w, h]);
  return (
    <canvas
      ref={ref}
      className={s.film}
      aria-label="Video filmstrip"
      width={clamp(Math.round(w * 1.25), 1, 4096)}
      height={Math.max(1, Math.round(h * 1.25))}
      style={{ height: h }}
    />
  );
}
export const levelY = (db: number) => clamp(0.23 - db / 52, 0.04, 0.96);
export const dbAt = (y: number) => rnd(clamp((0.23 - y) * 52, -38, 10), 1);
export function Waveform({ l, sc, w, h }: Tile) {
  const peaks = useEditor((s) => s.ui.showWave);
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current,
      signal = sources[l.src] as Sound | undefined;
    if (!canvas || !signal?.channels) return;
    const c = canvas.getContext('2d')!,
      n = canvas.width,
      H = canvas.height,
      d = l.out - l.in,
      sr = signal.sr;
    c.clearRect(0, 0, n, H);
    const levels = new Float32Array(n),
      active = signal.channels.slice(0, 2),
      lines = H > 84 ? active.length : 1;
    const center = H / lines / 2;
    c.fillStyle = '#7ad9bf66';
    for (let b = 0; b < lines; b++) c.fillRect(0, (2 * b + 1) * center, n, 1);
    const stride = Math.max(1, Math.floor(((d / n) * sr) / sc.fps / 28));
    const frames = Array.from({ length: n }, (_, i) => l.in + (d * i) / n);
    // The volume curve, edit points and fade grips remain usable without peaks.
    const times = peaks ? frames.map((f) => Math.floor((localTime(l, f, sc) * sr) / sc.fps)) : [];
    c.fillStyle = '#83e7cbca';
    for (let i = 0; i < n; i++) {
      const f = frames[i],
        db = val(l, 'level', f, sc);
      const fade = Math.min(1, l.fadeIn ? (f - l.in) / l.fadeIn : 1, l.fadeOut ? (l.out - f) / l.fadeOut : 1);
      const gain = 10 ** (clamp(db, -80, 12) / 20) * fade;
      levels[i] = levelY(db) * H;
      if (!peaks) continue;
      const at = times[i];
      let span = (times[i + 1] ?? at + 1) - at;
      if (Math.abs(span) > sr * 4) span = 1;
      for (let b = 0; b < lines; b++) {
        let pk = 0;
        for (
          let j = Math.min(0, span);
          j < Math.max(1, span);
          j += Math.max(stride, Math.ceil(Math.abs(span) / 72))
        ) {
          const size = Math.abs(active[b][at + j] || 0);
          pk = Math.max(pk, size, lines === 1 ? Math.abs(active[1]?.[at + j] || 0) : 0);
        }
        const r = Math.min(center - 1, pk * gain * center * 1.3);
        c.fillRect(i, (2 * b + 1) * center - r, 1.6, Math.max(0.5, 2 * r));
      }
    }
    c.lineWidth = 2;
    c.strokeStyle = '#fbe3a0';
    c.beginPath();
    for (let j = 0; j < n; j++) c.lineTo(j, levels[j]);
    c.stroke();
    c.fillStyle = '#ffe4a2';
    for (const key of l.props.level?.keys ?? []) {
      const x = ((key.f - l.in) * n) / d;
      c.beginPath();
      c.arc(x, levelY(key.v) * H, 4, 0, Math.PI * 2);
      c.fill();
    }
    for (const left of [true, false]) {
      const width = (((left ? l.fadeIn : l.fadeOut) ?? 0) * n) / d;
      if (!width) continue;
      c.save();
      if (!left) {
        c.translate(n, 0);
        c.scale(-1, 1);
      }
      c.fillStyle = '#0c111a85';
      c.beginPath();
      c.moveTo(0, H);
      c.lineTo(0, 0);
      c.lineTo(width, 0);
      c.closePath();
      c.fill();
      c.strokeStyle = '#c5ffed';
      c.beginPath();
      c.moveTo(0, H);
      c.lineTo(width, 0);
      c.stroke();
      c.restore();
    }
  }, [l, sc, w, h, peaks]);
  return (
    <canvas
      ref={ref}
      data-peaks={peaks}
      className={s.waveform}
      aria-label="Clip waveform"
      width={clamp(Math.round(w * 1.8), 1, 6144)}
      height={Math.max(1, Math.round(h * 1.8))}
      style={{ height: h }}
    />
  );
}
