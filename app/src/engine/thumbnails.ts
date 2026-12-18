import { applyControls } from '@/flat/assets';
import { entry } from '@/space/data';
import { buildStage } from '@/space/scene';
import { paintStage, finish } from '@/space/paint';
import { sampleAudioGraph } from '@/nodes/runtime';
import { makeCanvas } from '@/app/dom';
import { ampAt, peakAt } from '@/engine/audio';
import { paintHighway, renderScene, sources, tiles } from '@/engine/compositor';
import { rgb, seedRand } from '@/model/math';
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
  if (id === 'rider') {
    let k = Math.min(w / 1164, ht / 716);
    ctx.drawImage(pic!, (w - 1470 * k) / 2, (ht - 794 * k) / 2, k * 1376, k * 768);
  } else if (id === 'road') {
    ctx.fillStyle = '#c27869';
    ctx.fillRect(0, 0, w, ht);
    let k = w / 460;
    ctx.scale(k, ht / 210);
    ctx.translate(-230, -125);
    paintHighway(ctx, 2);
  } else if (id === 'city') {
    ctx.drawImage(
      pic!,
      Math.max(0, 1020 - (228 * w) / ht),
      0,
      Math.min(1632, (456 * w) / ht),
      456,
      0,
      0,
      w,
      ht
    );
  } else if (id === 'scarf') {
    ctx.drawImage(tiles.scarf[2], 68, 16, 652, 286, 1, ht * 0.04, w - 1, ht * 0.9);
  } else if (id === 'lines') {
    let r = seedRand(141);
    for (let i = 0; i < 15; i++) {
      let x = r() * w * 0.7 - w * 0.1,
        y = r() * ht;
      ctx.fillStyle = i % 4 === 0 ? '#ffb166' : rgb('#fff6d9', r() * 0.6 + 0.33);
      ctx.beginPath();
      ctx.moveTo(x, y + 2);
      ctx.lineTo(x + w * (0.2 + r() * 0.59), y - 5);
      ctx.lineTo(x + w * 0.19, y + 4);
      ctx.fill();
    }
  } else if (m?.type === 'model') {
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
    if (l.src === 'rider') {
      let b = makeCanvas(236, 84),
        ctx = b.getContext('2d')!;
      ctx.fillStyle = '#14172235';
      ctx.fillRect(0, 0, 3, 84);
      ctx.drawImage(c, 44, 0);
      c = b;
    }
    if (l.src === 'city') {
      c = makeCanvas(264, 84);
      c.getContext('2d')!.drawImage(sources.city.img!, 280, 0, 1352, 456, 0, 0, 264, 84);
    }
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
