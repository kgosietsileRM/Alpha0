import { AmbientLight, DirectionalLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { decode3, pack3, releaseModel, mainFormat } from '@/space/assets';
import { externalFile, siblingFiles, type ExternalAsset } from '@/studio/assetFolders';
import { fileData } from '@/engine/compositor';
import type { Sound } from '@/engine/types';
import { uid } from '@/model/math';
import type { MediaItem } from '@/model/types';

/**
 * Lightweight previews for files that have not been imported: waveform peaks
 * for audio, rendered snapshots for 3D models and poster frames for video.
 * Results are cached by asset id; model renders are serialised through one
 * shared offscreen renderer so a folder full of models costs one GL
 * context, not many.
 */
export function audioPeaks(buffer: AudioBuffer, bars: number): number[] {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const per = Math.max(1, Math.floor(buffer.length / bars));
  const peaks: number[] = [];
  let top = 0;
  for (let bar = 0; bar < bars; bar++) {
    const start = bar * per;
    let peak = 0;
    for (const data of channels)
      for (let i = start; i < Math.min(data.length, start + per); i += 7) {
        const value = Math.abs(data[i]);
        if (value > peak) peak = value;
      }
    peaks.push(peak);
    if (peak > top) top = peak;
  }
  return peaks.map((p) => (top > 0 ? p / top : 0));
}
/** Reduce a stored peak array to `bars` display bars. */
export function downsamplePeaks(peaks: ArrayLike<number>, bars: number): number[] {
  if (!peaks.length) return [];
  const out: number[] = [];
  let top = 0;
  for (let i = 0; i < bars; i++) {
    const start = Math.floor((i * peaks.length) / bars);
    const end = Math.max(start + 1, Math.floor(((i + 1) * peaks.length) / bars));
    let peak = 0;
    for (let j = start; j < Math.min(peaks.length, end); j++) peak = Math.max(peak, Math.abs(peaks[j]));
    out.push(peak);
    if (peak > top) top = peak;
  }
  return out.map((p) => (top > 0 ? p / top : 0));
}
function drawPeaksNow(
  canvas: HTMLCanvasElement,
  peaks: ArrayLike<number>,
  progress: number,
  played: string,
  rest: string
) {
  const ctx = canvas.getContext('2d');
  if (!ctx || !peaks.length) return;
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  const step = Math.max(2, Math.floor(w / peaks.length));
  for (let i = 0; i < peaks.length; i++) {
    const x = i * step;
    if (x >= w) break;
    const amp = Math.max(1.5, peaks[i] * (h - 4));
    ctx.fillStyle = i / peaks.length <= progress ? played : rest;
    ctx.fillRect(x, (h - amp) / 2, Math.max(1, step - 1), amp);
  }
}
export function drawPeaks(canvas: HTMLCanvasElement, peaks: ArrayLike<number>, progress = 0) {
  drawPeaksNow(canvas, peaks, progress, '#6fd3a7', '#55585f');
}

let decodeContext: OfflineAudioContext | AudioContext | undefined;
function makeDecodeContext(): OfflineAudioContext | AudioContext {
  const Offline =
    window.OfflineAudioContext ||
    (window as Window & { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  return Offline
    ? new Offline(1, 1, 44100)
    : new (
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      )();
}
export async function decodeAudioBytes(bytes: ArrayBuffer): Promise<AudioBuffer> {
  if (!decodeContext) decodeContext = makeDecodeContext();
  return decodeContext.decodeAudioData(bytes.slice(0));
}
/** Rebuild a playable buffer from stored decoded channels (project audio). */
export function soundBuffer(sound: Sound): AudioBuffer | null {
  if (!sound.channels?.length || !sound.sr) return null;
  if (!decodeContext) decodeContext = makeDecodeContext();
  const length = sound.channels[0].length;
  const buffer =
    'createBuffer' in decodeContext
      ? decodeContext.createBuffer(sound.channels.length, length, sound.sr)
      : null;
  if (!buffer) return null;
  sound.channels.forEach((data, c) => buffer.copyToChannel(data as Float32Array<ArrayBuffer>, c));
  return buffer;
}

const bufferCache = new Map<string, AudioBuffer>();
export async function loadAudioBuffer(asset: ExternalAsset): Promise<AudioBuffer> {
  const cached = bufferCache.get(asset.id);
  if (cached) return cached;
  const file = await externalFile(asset);
  const buffer = await decodeAudioBytes(await file.arrayBuffer());
  if (bufferCache.size >= 4) bufferCache.clear();
  bufferCache.set(asset.id, buffer);
  return buffer;
}
const peaksCache = new Map<string, number[]>();
export async function loadAudioPeaks(asset: ExternalAsset, bars = 48): Promise<number[]> {
  const key = `${asset.id}@${bars}`;
  const cached = peaksCache.get(key);
  if (cached) return cached;
  const buffer = await loadAudioBuffer(asset);
  const peaks = audioPeaks(buffer, bars);
  if (peaksCache.size > 256) peaksCache.clear();
  peaksCache.set(key, peaks);
  return peaks;
}
/** Decoded audio for a project media item, via the stored file data. */
export async function loadMediaAudioBuffer(item: MediaItem): Promise<AudioBuffer> {
  const data = fileData[item.id];
  if (!data) throw Error('Audio data unavailable');
  const response = await fetch(data);
  return decodeAudioBytes(await response.arrayBuffer());
}

function asData(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export interface ModelPreview {
  url: string;
  triangles: number;
  clips: number;
}
const modelCache = new Map<string, Promise<ModelPreview | null>>();
let renderer: WebGLRenderer | undefined;
let renderChain: Promise<unknown> = Promise.resolve();
function snapshot(w: number, h: number, render: () => string): string {
  if (!renderer) renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(w, h, false);
  return render();
}
export function modelPreview(asset: ExternalAsset, w = 160, h = 120): Promise<ModelPreview | null> {
  const key = `${asset.id}@${w}x${h}`;
  const cached = modelCache.get(key);
  if (cached) return cached;
  const task = async (): Promise<ModelPreview | null> => {
    if (!mainFormat.test(asset.name)) return null;
    const main = await externalFile(asset);
    const files = [main, ...(await siblingFiles(asset))];
    const packed = await pack3(files, main, asData);
    const id = `preview-${uid()}`;
    try {
      const model = await decode3(id, packed);
      const url = snapshot(w, h, () => {
        const scene = new Scene();
        const root = model.root;
        const scale = 2.2 / (model.size || 1);
        root.scale.setScalar(scale);
        root.position.set(-model.center.x * scale, -model.center.y * scale, -model.center.z * scale);
        scene.add(root);
        scene.add(new AmbientLight(0xffffff, 2.4));
        const keyLight = new DirectionalLight(0xffffff, 2.6);
        keyLight.position.set(2.5, 3.5, 4);
        scene.add(keyLight);
        const fill = new DirectionalLight(0xbfd4ff, 0.9);
        fill.position.set(-3, 1, -2);
        scene.add(fill);
        const camera = new PerspectiveCamera(38, w / h, 0.05, 50);
        const az = -0.62,
          el = 0.34,
          dist = 3.6;
        camera.position.set(
          dist * Math.cos(el) * Math.sin(az),
          dist * Math.sin(el),
          dist * Math.cos(el) * Math.cos(az)
        );
        camera.lookAt(new Vector3(0, 0, 0));
        renderer!.render(scene, camera);
        return renderer!.domElement.toDataURL('image/png');
      });
      return { url, triangles: model.triangles, clips: model.clips.length };
    } catch {
      return null;
    } finally {
      releaseModel(id);
    }
  };
  const queued = renderChain.then(task, task);
  renderChain = queued.catch(() => {});
  modelCache.set(key, queued);
  return queued;
}

const posterCache = new Map<string, Promise<string | null>>();
function posterFromUrl(url: string, width = 320): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      video.removeAttribute('src');
      video.load();
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 8000);
    video.addEventListener('loadedmetadata', () => {
      const at = Math.min(0.5, Math.max(0, (video.duration || 0) / 4));
      video.currentTime = Number.isFinite(video.duration) ? at : 0;
    });
    video.addEventListener('seeked', () => {
      clearTimeout(timer);
      try {
        const scale = width / (video.videoWidth || width);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = Math.max(1, Math.round((video.videoHeight || width) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return finish(null);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(canvas.toDataURL('image/jpeg', 0.72));
      } catch {
        finish(null);
      }
    });
    video.addEventListener('error', () => {
      clearTimeout(timer);
      finish(null);
    });
    video.src = url;
  });
}
export function videoPosterUrl(url: string, width = 320): Promise<string | null> {
  const key = `${url}@${width}`;
  const cached = posterCache.get(key);
  if (cached) return cached;
  const task = posterFromUrl(url, width);
  if (posterCache.size > 256) posterCache.clear();
  posterCache.set(key, task);
  return task;
}
export async function videoPosterForAsset(asset: ExternalAsset): Promise<string | null> {
  const file = await externalFile(asset);
  const url = URL.createObjectURL(file);
  try {
    return await posterFromUrl(url, 320);
  } finally {
    URL.revokeObjectURL(url);
  }
}
