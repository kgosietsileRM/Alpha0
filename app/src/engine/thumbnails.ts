import { applyControls } from '@/flat/assets';
import { entry } from '@/space/data';
import { buildStage } from '@/space/scene';
import { paintStage, finish } from '@/space/paint';
import { sampleAudioGraph } from '@/nodes/runtime';
import { makeCanvas } from '@/app/dom';
import { ampAt, peakAt } from '@/engine/audio';
import { renderScene, sources } from '@/engine/compositor';
import { seedRand } from '@/model/math';
import { type Layer } from '@/model/types';
import { media, scene } from '@/state/access';
import { editor, readUI, workingProject } from '@/state/editor';
export function miniAsset(c: HTMLCanvasElement, id: string) {
  if (!c || !editor().ready) return;
  let ctx = c.getContext('2d')!,
    w = c.width,
    ht = c.height,
    s = sources[id],
    m = media(id);
  ctx.clearRect(0, 0, w, ht);
  ctx.save();
  let pic = s?.img || s?.video;
  if (m?.type === 'model') {
    const sc = { ...scene(), w, h: ht };
    const model = entry(
      sc,
      'asset',
      { role: 'Model', shading: 'Original' },
      { modelSize: ht * 0.82, ry: -25, rx: 10 }
    );
    model.src = id;
    const pass = buildStage(sc, [model], 0, () => undefined, 'Lit');
    paintStage(c, pass);
    finish(pass);
  } else if (m?.scene) {
    let a = workingProject().scenes[m.scene];
    if (a) {
      let b = makeCanvas(w, (w * a.h) / a.w);
      renderScene(
        b,
        applyControls(a, (d) => d.initial),
        0,
        { output: true }
      );
      ctx.drawImage(b, 0, (ht - b.height) * 0.5);
    }
  } else if (pic && m?.w && m.h) {
    try {
      let k = Math.max(w / m.w, ht / m.h);
      ctx.drawImage(pic!, (w - m.w * k) / 2, (ht - m.h * k) / 2, m.w * k, m.h * k);
    } catch {}
  } else if (s?.peaks) {
    ctx.fillStyle = '#162e2b';
    ctx.fillRect(0, 0, w, ht);
    ctx.fillStyle = '#60d8ab';
    for (let x = 3; x < w - 1; x += 3) {
      let a = ht * (0.07 + 0.9 * s.peaks[Math.floor((x / w) * s.peaks.length)]);
      ctx.fillRect(x, (ht - a) / 2, 2, a);
    }
  }
  ctx.restore();
}
export const thumbURLs: Record<string, string> = Object.create(null);
export function thumbURL(l: Layer) {
  if (!editor().ready || !media(l.src) || sources[l.src]?.video) return '';
  if (!thumbURLs[l.src]) {
    let c = makeCanvas(148, 84);
    miniAsset(c, l.src);
    thumbURLs[l.src] = c.toDataURL();
  }
  return thumbURLs[l.src];
}
export function drawWaveCanvas(c: HTMLCanvasElement, l: Layer) {
  sampleAudioGraph(() => paintWaveform(c, l));
}
function paintWaveform(c: HTMLCanvasElement, l: Layer) {
  let d = window.devicePixelRatio || 1,
    w = (c.width = Math.min(10000, Math.ceil(c.clientWidth * d))),
    ht = (c.height = Math.ceil(c.clientHeight * d));
  if (w < 1) return;
  let ctx = c.getContext('2d')!,
    a = sources[l.src];
  if (!a) return;
  let r = seedRand(552),
    len = Math.min(scene().n, l.out) - l.in;
  ctx.fillStyle = l.color;
  ctx.globalAlpha = 0.92;
  let step = Math.max(1, d);
  for (let x = 0; x < w; x += step) {
    let f = l.in + (x / w) * len,
      amp = 0;
    for (let i = 0; i < 3; i++) amp = Math.max(amp, peakAt(l, f + (len / w) * step * 0.33 * i));
    amp = Math.min(0.96, Math.pow(amp, 0.78) * ampAt(l, f, scene()) * readUI().mag * 1.24);
    let y = Math.max(d * 0.7, ht * amp * 0.53);
    ctx.fillRect(x, ht / 2 - y, step, y * (1.69 + 0.31 * r()));
  }
}
