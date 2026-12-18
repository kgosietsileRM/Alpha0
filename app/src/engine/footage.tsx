import { mediaActive, videoTime } from '@/reel/timing';
import { isVisible, layerAt } from '@/nodes/runtime';
import { $, makeCanvas, waitFrame } from '@/app/dom';
import { closeDialog, modal, say } from '@/app/overlays';
import { field, help, numField } from '@/components/Fields';
import formStyles from '@/components/Fields.module.css';
import { drawCache } from '@/engine/cache';
import { instanceScene, loadImg, localTime, renderScene, sources } from '@/engine/compositor';
import { db, store } from '@/engine/io';
import { type Samples } from '@/engine/types';
import { clamp, mix } from '@/model/math';
import { type Layer, type Scene } from '@/model/types';
import { media, scene } from '@/state/access';
import { readUI, workingProject } from '@/state/editor';
import { mutate } from '@/state/history';

/* Frame sampling for user footage. Proxy images never replace originals at render.
   The motion option estimates a small displacement field between source frames.
   It is a block matcher, not a dense neural flow or an occlusion solver. */
export function footageSettings(id: string) {
  let m = media(id);
  if (!m) return;
  let proxy = workingProject()
    .media.filter((a) => a.type === m.type && m !== a && !a.builtin && a.w)
    .map((a) => [a.id, a.name]);
  modal(
    'Footage settings',
    <>
      {help(m.name + ' · ' + m.w + ' × ' + m.h)}
      {m.type === 'video'
        ? numField('Source FPS for frame sampling', 'fps', m.fps || scene().fps, 1, 240)
        : ''}
      {field('Preview proxy', 'proxy', m.proxy || '', [['', 'Use original'], ...proxy])}
      {help(
        'Import a smaller copy of the same footage and choose it here. Exports use the original media. Set source FPS before using slow motion.'
      )}
    </>,
    {
      icon: 'Film',
      ok: 'Apply',
      submit: (v) =>
        mutate(() => {
          m.proxy = v.proxy;
          if (m.type === 'video') m.fps = +v.fps;
        }),
    }
  );
}

function estimateMotion(a: HTMLCanvasElement, b: HTMLCanvasElement) {
  let w = a.width,
    ht = a.height,
    block = 8,
    cols = Math.ceil(w / block) + 1,
    rows = Math.ceil(ht / block) + 1;
  let lum = (img: HTMLCanvasElement) => {
    let pixels = img.getContext('2d')!.getImageData(0, 0, w, ht).data,
      out = new Uint8Array(w * ht);
    for (let i = 0; i < w * ht; i++)
      out[i] = (pixels[i * 4] * 3 + pixels[i * 4 + 1] * 6 + pixels[i * 4 + 2]) / 10;
    return out;
  };
  let A = lum(a),
    B = lum(b),
    X = new Int8Array(cols * rows),
    Y = new Int8Array(cols * rows);
  for (let row = 0, i = 0; row < rows; row++)
    for (let col = 0; col < cols; col++, i++) {
      let x = clamp(col * block, 10, w - 11),
        y = clamp(row * block, 10, ht - 11),
        best = Infinity;
      for (let dy = -6; dy <= 6; dy++)
        for (let dx = -6; dx <= 6; dx++) {
          let score = 2 * (dx * dx + dy * dy),
            off = dy * w + dx;
          for (let v = -4; v <= 4 && score < best; v += 2)
            for (let u = -4; u <= 4; u += 2) {
              let p = (v + y) * w + x + u;
              score += Math.abs(A[p] - B[p + off]);
            }
          if (score < best) {
            best = score;
            X[i] = dx;
            Y[i] = dy;
          }
        }
    }
  return { X, Y, cols, block, w, ht };
}

function intermediateFrame(a: HTMLCanvasElement, b: HTMLCanvasElement, mixAmount: number, motion: boolean) {
  let w = a.width,
    ht = a.height,
    c = makeCanvas(w, ht),
    ctx = c.getContext('2d')!,
    t = mixAmount;
  if (!motion) {
    ctx.drawImage(a, 0, 0);
    ctx.globalAlpha = t;
    ctx.drawImage(b, 0, 0);
    return c;
  }
  let low = (im: HTMLCanvasElement) => {
    let small = makeCanvas(
      Math.max(32, (w / Math.max(w, ht)) * 176),
      Math.max(32, (ht / Math.max(w, ht)) * 176)
    );
    small.getContext('2d', { willReadFrequently: true })!.drawImage(im, 0, 0, small.width, small.height);
    return small;
  };
  let field = estimateMotion(low(a), low(b)),
    { X, Y, cols, block } = field;
  let A = a.getContext('2d')!.getImageData(0, 0, w, ht).data,
    B = b.getContext('2d')!.getImageData(0, 0, w, ht).data;
  let image = ctx.createImageData(w, ht),
    D = image.data,
    scaleX = w / field.w,
    scaleY = ht / field.ht;
  for (let y = 0; y < ht; y++)
    for (let x = 0; x < w; x++) {
      let xx = x / scaleX / block,
        yy = y / scaleY / block,
        u = xx % 1,
        v = yy % 1,
        i = (yy | 0) * cols + (xx | 0);
      let dx = scaleX * mix(mix(X[i], X[i + 1], u), mix(X[i + cols], X[i + cols + 1], u), v),
        dy = scaleY * mix(mix(Y[i], Y[i + 1], u), mix(Y[i + cols], Y[i + cols + 1], u), v);
      let i1 = 4 * (clamp(Math.round(y - dy * t), 0, ht - 1) * w + clamp(Math.round(x - dx * t), 0, w - 1));
      let i2 =
        4 *
        (clamp(Math.round(y + dy * (1 - t)), 0, ht - 1) * w + clamp(Math.round(x + dx * (1 - t)), 0, w - 1));
      for (let j = 0; j < 4; j++) D[(y * w + x) * 4 + j] = mix(A[i1 + j], B[i2 + j], t);
    }
  ctx.putImageData(image, 0, 0);
  return c;
}

function seekTo(video: HTMLVideoElement, frame: number, fps: number) {
  const t = videoTime(frame, fps, video.duration);
  if (Math.abs(video.currentTime - t) < 0.0001 && !video.seeking && video.readyState >= 2)
    return Promise.resolve();
  return new Promise<void>((resolve) => {
    let timer = setTimeout(done, 1200);
    function done() {
      clearTimeout(timer);
      video.removeEventListener('seeked', done);
      resolve();
    }
    video.addEventListener('seeked', done, { once: true });
    video.currentTime = t;
  });
}

interface ProofContext {
  videos: Map<string, HTMLVideoElement>;
  stopped: () => boolean;
}
async function sampleFootage(
  l: Layer,
  timelineFrame: number,
  sc: Scene,
  working: Samples,
  proof?: ProofContext
) {
  // Sampling switches follow the timeline clock, not the retimed source clock.
  l = layerAt(l, sc, timelineFrame);
  const t = localTime(l, timelineFrame, sc);
  let s = sources[l.src],
    m = media(l.src),
    video = s?.video;
  if (!video || !m?.w || !m.h || !m.duration) return null;
  let fps = m.fps || sc.fps,
    f = Math.max(0, (t / sc.fps) * fps),
    left = Math.floor(f),
    u = f - left,
    mode = l.sample || 'Nearest';
  let interpolated = mode !== 'Nearest' || l.blending;
  let get = async (n: number) => {
    let key = l.src + '_' + fps + '_' + n;
    if (working.has(key)) return working.get(key)!;
    let decoder = video;
    if (proof) {
      const cached = proof.videos.get(l.src);
      if (!cached) {
        const copy = document.createElement('video');
        copy.muted = true;
        copy.preload = 'auto';
        copy.playsInline = true;
        proof.videos.set(l.src, copy);
        await new Promise<void>((resolve, reject) => {
          copy.onloadeddata = () => resolve();
          copy.onerror = copy.onabort = () => reject(Error('Preview frame not loaded'));
          copy.src = video.src;
        });
      }
      decoder = proof.videos.get(l.src)!;
      if (proof.stopped() || !decoder) throw Error('Superseded');
    }
    await seekTo(decoder, n, fps);
    if (proof?.stopped()) throw Error('Superseded');
    let c = makeCanvas(m.w, m.h);
    c.getContext('2d', { willReadFrequently: true })!.drawImage(decoder, 0, 0);
    working.set(key, c);
    let max = clamp(Math.floor(30000000 / (m.w! * m.h! * 4)), 2, 12);
    if (working.size > max) working.delete(working.keys().next().value!);
    return c;
  };
  let a = await get(interpolated ? left : Math.round(f));
  if (!interpolated || u < 0.001 || left + 1 >= m.duration * fps) return a;
  let b = await get(left + 1);
  return intermediateFrame(a, b, u, mode === 'Motion estimate');
}

export async function renderSamples(
  sc: Scene,
  f: number,
  map: Samples,
  working: Samples,
  visited: string[] = [],
  proof?: ProofContext
): Promise<void> {
  if (visited.includes(sc.id) || visited.length > 6 || proof?.stopped()) return;
  for (let l of sc.layers) {
    if (!mediaActive(l, f, sc) || !isVisible(l, sc, f)) continue;
    if (l.type === 'video') {
      let c = await sampleFootage(l, f, sc, working, proof);
      if (c) map.set(sc.id + '/' + l.id + '/' + f, c);
    }
    if (l.type === 'comp' && l.child && workingProject().scenes[l.child]) {
      let s = workingProject().scenes[l.child],
        tf = Math.floor((localTime(l, f, sc) * s.fps) / sc.fps);
      await renderSamples(instanceScene(l, sc, f, s), tf, map, working, [...visited, sc.id], proof);
    }
  }
}
/* Compressed work-area preview. Write only on request, using the browser's
   private origin store. A project signature avoids reusing stale frame data. */
export const workCache = new Map<number, HTMLImageElement>();
function previewSignature() {
  let state = JSON.stringify(workingProject()),
    hash = 2166136261;
  for (let i = 0; i < state.length; i++) hash = Math.imul(hash ^ state.charCodeAt(i), 16777619);
  let c = $('preview');
  return [workingProject().uid, readUI().scene, c.width, c.height, hash].join(':');
}

export async function buildPreview(reuse = false) {
  let sc = scene(),
    canvas = $('preview'),
    [a, b] = sc.work;
  let cancelled = false;
  modal(
    reuse ? 'Load cached frames' : 'Cache work area',
    <>
      <div className={formStyles.progress}>
        <div id="pcent" />
      </div>
      <p className={formStyles.hint} id="cache-info">
        Preparing frames…
      </p>
    </>,
    { ok: 'Stop', nocancel: true, onclose: () => (cancelled = true) }
  );
  await waitFrame();
  if (cancelled) return;
  try {
    let key = previewSignature(),
      c = makeCanvas(canvas.width, canvas.height),
      stored = reuse && db ? await store('preview') : null,
      rows: string[] = [],
      storeBytes = 0;
    if (reuse && stored?.key !== key) {
      closeDialog();
      say('No matching cached preview at this viewer size', 'Info');
      return;
    }
    for (let f = a; f < b; f++) {
      if (cancelled) return;
      if (canvas.width !== c.width || canvas.height !== c.height) {
        closeDialog();
        say('Viewer resized · cache cancelled', 'Info');
        return;
      }
      $('pcent').style.width = (100 * (f - a + 1)) / (b - a) + '%';
      $('cache-info').textContent = `Preview ${f - a + 1} of ${b - a} · ${c.width} × ${c.height}`;
      let url = stored?.rows[f - a];
      if (!url) {
        if (reuse) break;
        renderScene(c, sc, f);
        url = c.toDataURL('image/webp', 0.89);
      }
      storeBytes += url.length;
      if (storeBytes > 36000000) break;
      rows.push(url);
      let im = await loadImg(url);
      if (cancelled) return;
      workCache.set(f, im);
      if ((f - a) % 5 === 0) {
        drawCache();
        await waitFrame();
      }
    }
    if (!reuse && db)
      try {
        await store('preview', { key, rows });
      } catch {}
    if (!cancelled) {
      closeDialog();
      drawCache();
      say(`${rows.length} frames cached`, 'Film');
    }
  } catch (e) {
    closeDialog();
    say('Could not build preview cache', 'Info');
  }
}
