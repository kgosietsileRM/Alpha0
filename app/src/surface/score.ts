import { seedRand } from '@/model/math';
import { makeLayer } from '@/model/factory';
import type { Scene } from '@/model/types';
import { waveSource } from '@/engine/audio';
import { saveSound } from '@/reel/synth';
import { insert } from '@/reel/insert';
import { strip } from '@/reel/timing';

/** Two original six-second stems. Printed as PCM once so the user can split,
 * retime, solo or remove either stem with the standard clip tools. */
export function tideScore(sc: Scene) {
  const sr = 24000,
    N = 6 * sr,
    sin = Math.sin,
    tau = 2 * Math.PI,
    random = seedRand(6823);
  const frequency = (n: number) => 440 * 2 ** ((n - 69) / 12);
  const keys = new Float32Array(N),
    wash = new Float32Array(N);
  const notes = [
    [0, 74],
    [0.33, 81],
    [0.67, 85],
    [1, 88],
    [1.66, 81],
    [2.33, 78],
    [3, 76],
    [4, 73],
    [5, 81],
    [5.67, 83],
    [6, 74],
    [6.67, 78],
    [7.33, 81],
    [8, 90],
    [9, 86],
    [9.67, 81],
    [10, 78],
  ];
  for (const [at, n] of notes) {
    const start = Math.round((at * sr) / 2),
      a = (tau * frequency(n)) / sr;
    for (let j = 0; j < Math.min(2.5 * sr, N - start); j++) {
      const u = a * j,
        t = j / sr;
      keys[start + j] +=
        Math.min(1, 400 * t) *
        (0.228 * sin(u) * Math.exp(-3.4 * t) +
          0.061 * sin(u * 2.003) * Math.exp(-7.6 * t) +
          0.026 * sin(u * 3.008) * Math.exp(-14 * t) +
          0.031 * sin(u * 0.5) * Math.exp(-3 * t));
    }
  }
  const chords = [
    [38, 57, 61, 66],
    [33, 52, 57, 61],
    [35, 54, 57, 62],
    [31, 50, 57, 59],
  ];
  for (const [bar, chord] of chords.entries()) {
    const start = bar * sr * 1.5;
    for (const [k, note] of chord.entries()) {
      const w = (tau * frequency(note)) / sr;
      for (let i = 0; i < Math.min(3 * sr, N - start); i++) {
        const t = i / sr,
          x = i * w;
        const envelope = (1 - Math.exp(-t * (k ? 7 : 63))) * Math.exp(-t * (k ? 1.3 : 1.7));
        wash[start + i] +=
          (k ? 0.042 : 0.17) * envelope * (sin(x) + 0.31 * sin(x * 1.004) + 0.15 * sin(x * 2));
      }
    }
  }
  let smooth = 0,
    bass = 0;
  for (let i = 0; i < N; i++) {
    const t = i / sr,
      a = t % 1.5;
    smooth += (random() * 2 - 1 - smooth) * 0.19;
    bass += (smooth - bass) * 0.034;
    const water = (smooth - bass) * (0.026 + 0.044 * (0.5 + 0.5 * sin((tau * t) / 3 - 2)));
    const tap = 0.2 * sin(tau * (49 * a + 1.97 * (1 - Math.exp(-a * 35)))) * Math.exp(-a * 14);
    const fade = Math.min(1, t * 300, (6 - t) * 2.6);
    keys[i] *= fade;
    wash[i] = (wash[i] + water + tap) * fade;
  }
  function track(data: Float32Array, name: string) {
    const m = saveSound(waveSource([data], sr), name + '.wav', 'Tideglass · music · 120 bpm');
    m.soundOrigin = 'Synth';
    const l = makeLayer('audio', name, m.id, sc, '#41baad');
    sc.layers.push(l);
    const ch = strip(l.id, 'audio', name);
    ch.route = 'music';
    return ch;
  }
  const a = track(keys, 'Glass keys'),
    b = track(wash, 'Sea floor'),
    music = strip('music', 'bus', 'Music'),
    master = strip('master', 'master', 'Master');
  a.pan = -14;
  a.sends = { room: 0.17 };
  a.rack = [
    insert('avEQ', 0, { settings: { bass: -4, center: 1440, mid: 3.5, q: 1.4, treble: 1.5 } }),
    insert('avDelay', 2, {
      sync: 0.75,
      bpm: 120,
      wet: 78,
      settings: { mix: 32, feedback: 38, cross: 90, offset: 14 },
    }),
  ];
  b.pan = 9;
  b.level = -2;
  b.rack = [
    insert('avHigh', 0, { settings: { hz: 33 } }),
    insert('avDrive', 1, { wet: 44, settings: { drive: 7, mix: 40 } }),
  ];
  music.rack = [
    insert('avCompressor', 0, {
      settings: { threshold: -18, attack: 19, release: 185, ratio: 2, makeup: 3 },
    }),
    insert('avWidth', 1, { settings: { width: 145 } }),
  ];
  master.rack = [insert('avLimit', 0, { settings: { ceiling: -1.5, release: 72 } })];
  sc.mix = [a, b, music, master];
}
