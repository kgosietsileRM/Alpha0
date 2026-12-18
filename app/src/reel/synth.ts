import { clamp, seedRand, uid } from '@/model/math';
import { audioGain, getAudio, waveSource, localPCM } from '@/engine/audio';
import { fileData, sources } from '@/engine/compositor';
import type { Sound } from '@/engine/types';
import { say } from '@/app/overlays';
import { mutate } from '@/state/history';
import { workingProject, patchUI, readUI } from '@/state/editor';
import type { MediaItem } from '@/model/types';
import { insertClip } from './ops';
import { schedule } from '@/engine/queue';
import { stereo } from './mix';
import { showEdit } from './desk';
import { go } from '@/engine/transport';

export type Shape = 'Hit' | 'Click' | 'Chime' | 'Sweep' | 'Whoosh' | 'Ambience';
export interface Tone {
  preset: number;
  pitch: number;
  seconds: number;
}
export const sounds: [string, Shape, number, number, string][] = [
  ['Velvet knock', 'Hit', 0.36, 132, 'soft · wood · foley'],
  ['Low impact', 'Hit', 0.85, 52, 'bass · kick · impact'],
  ['Tin roof', 'Hit', 0.52, 406, 'metal · dry · snap'],
  ['Cap switch', 'Click', 0.09, 950, 'ui · button'],
  ['Tiny step', 'Click', 0.18, 320, 'foley · step'],
  ['Latch', 'Click', 0.24, 570, 'fx · double · switch'],
  ['Sun drop', 'Chime', 1.12, 622, 'ui · bright'],
  ['Clear signal', 'Chime', 1.7, 330, 'bell · pickup'],
  ['Afterglow', 'Chime', 2.25, 196, 'pad · sparkle'],
  ['Escalator', 'Sweep', 1.3, 226, 'rise · lift'],
  ['Power down', 'Sweep', 0.75, 185, 'fall · robot'],
  ['Scanner', 'Sweep', 0.52, 610, 'sci-fi · chirp'],
  ['Quick pass', 'Whoosh', 0.58, 370, 'air · transition'],
  ['Fabric rush', 'Whoosh', 1.16, 176, 'soft · movement'],
  ['Sky train', 'Whoosh', 2.4, 105, 'deep · flyby'],
  ['Low tide', 'Ambience', 6, 76, 'sea · coast'],
  ['Evening rain', 'Ambience', 5, 146, 'weather · field'],
  ['Quiet orbit', 'Ambience', 8, 110, 'space · mood'],
];
export const validTone = (t: Tone) =>
  !!t &&
  Number.isInteger(t.preset) &&
  !!sounds[t.preset] &&
  Number.isFinite(t.seconds) &&
  t.seconds >= 0.04 &&
  t.seconds <= 16 &&
  Number.isFinite(t.pitch) &&
  Math.abs(t.pitch) <= 24;
/** Original procedural one-shots and beds: phase-continuous chirps and
 * seeded exciters stay deterministic even in the offline HTML editor. */
export function design(t: Tone, sr = 32000): Sound {
  if (!validTone(t)) throw Error('Invalid sound recipe');
  const { preset, seconds: len } = t,
    [, family, , base] = sounds[preset],
    hz = base * 2 ** (t.pitch / 12),
    mode = preset % 3;
  const data = new Float32Array(Math.round(len * sr)),
    rand = seedRand(380 + preset * 149);
  const ta = Math.PI * 2,
    sine = Math.sin;
  let phase = 0,
    lo = 0,
    hi = 0,
    peak = 0.001,
    drop = 0;
  for (let i = 0; i < data.length; i++) {
    const now = i / sr,
      u = now / len,
      n = rand() * 2 - 1;
    const f =
      family === 'Sweep'
        ? hz * (mode === 1 ? 4 - 3.7 * u : mode === 2 ? 1 + 0.51 * sine(ta * u) : 0.46 + 3 * u * u)
        : family === 'Hit'
          ? hz * (1 + 2.2 * Math.exp(-u * 35))
          : family === 'Whoosh'
            ? hz * (1.45 - u)
            : hz;
    phase += (ta * f) / sr;
    lo += (n - lo) * clamp((ta * f) / sr, 0.002, 0.93);
    hi += (n - hi) * clamp((ta * f * 5) / sr, 0.01, 1);
    let wave = 0;
    if (family === 'Hit')
      wave =
        (sine(phase) + 0.37 * sine(phase * (mode === 2 ? 3.71 : 2))) * Math.exp(-u * 6) +
        n * 0.53 * Math.exp(-u * 34);
    if (family === 'Click') {
      const pulse = mode === 2 && u > 0.44 ? u - 0.44 : u;
      wave = (0.5 * sine(phase) + hi) * Math.exp(-pulse * 17) + n * 0.53 * Math.exp(-pulse * 58);
    }
    if (family === 'Chime')
      wave =
        (sine(phase) +
          0.63 * sine(phase * 1.5 + (mode === 2 ? 3 * sine(ta * u) : 0)) +
          0.33 * sine(phase * 2.002) +
          0.19 * sine(phase * 3.982)) *
        Math.exp(-u * 4.2);
    if (family === 'Sweep')
      wave = (sine(phase) + 0.32 * sine(phase * 2.02) + 0.08 * n) * Math.sin(Math.PI * u) ** 0.72;
    if (family === 'Whoosh')
      wave = (lo * 4 + hi * 0.42 + 0.04 * sine(phase)) * Math.sin(Math.PI * u) ** (mode === 0 ? 5 : 2);
    if (family === 'Ambience') {
      drop = rand() < 0.0016 ? rand() * 0.7 : drop * 0.992;
      wave =
        mode === 0
          ? (hi * 0.14 + lo * 2.2) * (0.6 + 0.34 * sine(ta * 2 * u))
          : mode === 1
            ? (n - hi) * 0.12 + lo * 0.3 + drop * sine(phase * 12)
            : 0.34 * sine(phase) + 0.2 * sine(phase * 1.496) + 0.15 * sine(phase * 2.015) + lo * 1.4;
    }
    data[i] =
      wave *
      Math.min(1, now * 700, (len - now) * 140) *
      (family === 'Ambience' ? Math.sin(Math.PI * u) ** 0.25 : 1);
    peak = Math.max(peak, Math.abs(data[i]));
  }
  for (let i = 0; i < data.length; i++) data[i] *= (family === 'Ambience' ? 0.5 : 0.84) / peak;
  return waveSource([data], sr);
}
/** PCM16 keeps voice takes portable; no capture-specific local URL is stored. */
export function wavPCM(s: Sound) {
  const count = Math.min(s.channels.length, 2),
    n = s.channels[0].length,
    bytes = n * count * 2;
  const data = new Uint8Array(44 + bytes),
    v = new DataView(data.buffer);
  const text = (at: number, t: string) => [...t].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + bytes, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, count, true);
  v.setUint32(24, s.sr, true);
  v.setUint32(28, s.sr * count * 2, true);
  v.setUint16(32, count * 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, bytes, true);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < count; j++)
      v.setInt16(44 + 2 * (i * count + j), Math.round(clamp(s.channels[j][i], -1, 1) * 32767), true);
  return data;
}
export function saveSound(
  sound: Sound,
  name: string,
  tags: string,
  tone?: Tone,
  preparedBytes?: Uint8Array<ArrayBuffer>
) {
  const bytes = preparedBytes ?? wavPCM(sound);
  let text = '';
  for (let j = 0; j < bytes.length; j += 24576)
    text += btoa(String.fromCharCode(...bytes.subarray(j, j + 24576)));
  const id = uid(),
    m: MediaItem = {
      id,
      name,
      type: 'audio',
      duration: sound.duration,
      soundTags: tags,
      soundOrigin: tone ? 'Synth' : 'Voice',
      tone,
    };
  fileData[id] = 'data:audio/wav;base64,' + text;
  sources[id] = preparedBytes ? sound : (localPCM(bytes.buffer) ?? sound);
  workingProject().media.push(m);
  patchUI({ asset: id, assetQ: '' });
  return m;
}
interface Audition {
  stop: () => void;
  update: (data: Partial<Sound>, loop: boolean) => void;
}
let voice: Audition | undefined;
export function stopAudition() {
  voice?.stop();
  voice = undefined;
}
/** Independent library playback. Changing a recipe swaps the source, not the
 * playhead. The timeline and a looped library audition may run together. */
export function audition(s?: Partial<Sound>, ended?: () => void, offset = 0, seconds = 16, loop = false) {
  stopAudition();
  const ac = getAudio();
  if (!ac || !s?.channels?.[0] || !s.sr) {
    ended?.();
    say('Audio unavailable. Check the source or browser.', 'Info');
    return;
  }
  if (readUI().mute) say('Studio muted · unmute the monitor to audition', 'Info');
  const rate = s.sr;
  let data = s.channels,
    first = Math.floor(offset * rate),
    length = Math.min(data[0].length - first, Math.ceil(seconds * rate));
  if (length < 1) {
    ended?.();
    return;
  }
  let pos = 0,
    previous: number[] = [],
    fade = 0;
  const clip = {
    offset: 0,
    catchUp(seconds: number) {
      const next = Math.ceil(seconds * rate);
      pos += next - this.offset;
      this.offset = next;
    },
    next() {
      if (loop) pos %= length;
      const size = Math.round(rate * 0.027),
        n = loop ? size : Math.min(length - pos, size);
      if (n <= 0) return;
      const out = stereo(n);
      for (let i = 0; i < n; i++) {
        if (pos === length) pos = 0;
        for (let c = 0; c < 2; c++) {
          const sample = (data[c] ?? data[0])[first + pos];
          out[c][i] = fade ? sample + (previous[c] - sample) * (fade / 64) : sample;
        }
        if (fade) fade--;
        pos++;
      }
      previous = out.map((a) => a[n - 1]);
      this.offset += n;
      return out;
    },
  };
  const queue = schedule(ac, audioGain ?? ac.destination, clip, rate, () => {
    if (voice === source) {
      voice = undefined;
      ended?.();
    }
  });
  const source: Audition = {
    stop: queue.stop,
    update(next, repeat) {
      if (voice !== source) return;
      loop = repeat;
      if (!next.channels?.[0]?.length || next.sr !== rate || next.channels === data) return;
      const start = Math.min(
        next.channels[0].length - 1,
        Math.floor((first * next.channels[0].length) / data[0].length)
      );
      data = next.channels;
      first = start;
      const count = Math.min(data[0].length - first, Math.ceil(seconds * rate));
      pos = Math.floor((pos * count) / length);
      length = count;
      fade = previous.length ? 64 : 0;
    },
  };
  return (voice = source);
}
export function storeDesign(t: Tone, name: string, tags: string) {
  const [label, kind, , , words] = sounds[t.preset];
  return saveSound(design(t), name.trim() || label, tags.trim() || kind + ' · ' + words, t);
}
export function dropBuiltIn(text: string, lane: string, frame: number) {
  try {
    const { recipe, name, tags } = JSON.parse(text) as { recipe: Tone; name: string; tags: string };
    if (!validTone(recipe) || typeof name !== 'string' || typeof tags !== 'string') throw Error();
    const tone = { preset: recipe.preset, pitch: recipe.pitch, seconds: recipe.seconds };
    mutate(() => {
      const m = storeDesign(tone, name.slice(0, 96), tags.slice(0, 160));
      insertClip(m, { lane, frame, mode: 'Sound only' });
    }, 'Sound placed');
    showEdit('Cut');
    go(frame);
  } catch {
    say('Invalid sound preset', 'Info');
  }
}
