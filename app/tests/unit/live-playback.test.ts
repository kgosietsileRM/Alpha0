import { afterEach, describe, expect, it } from 'vitest';
import { mixAudio, MixStream, waveSource } from '@/engine/audio';
import { sources } from '@/engine/compositor';
import { position, type Playback } from '@/engine/playhead';
import { monitorRate as sr, Sequence } from '@/engine/queue';
import { readScope, watchScope } from '@/engine/scopes';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { val } from '@/model/interpolate';
import { insertKey } from '@/model/tracks';
import { stereo, touch } from '@/reel/mix';
import { buildPath, routeOutput } from '@/reel/routes';
import { fxKey, newUnit } from '@/reel/specs';
import { L, scene, setValue } from '@/state/access';
import { editor, patchUI, publishDraft, readUI, setFrame, workingProject } from '@/state/editor';
import { fixture } from './nodeFixture';

const source = 'live-playback-test';
const run: Playback = { scene: 'main', fps: 24, from: 8, speed: 1, direction: 1, a: 5, b: 10, loop: 'loop' };
const max = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
function audio(data = new Float32Array(sr * 2).fill(0.2)) {
  editor().replace(newProject());
  const sc = scene(),
    l = makeLayer('audio', 'Test', source, sc);
  sc.layers.push(l);
  sources[source] = waveSource([data], sr);
  editor().selectLayer(l.id);
  patchUI({ auto: false });
  return { sc, l };
}
afterEach(() => {
  delete sources[source];
  editor().replace(newProject());
});

describe('shared transport clock', () => {
  it('honours a partial first pass, reverse, ping-pong endpoints and one-shot playback', () => {
    const frames = (plan: Playback, n: number) =>
      Array.from({ length: n }, (_, i) => position(plan, i)?.frame);
    expect(frames(run, 9)).toEqual([8, 9, 5, 6, 7, 8, 9, 5, 6]);
    expect(frames({ ...run, direction: -1 }, 8)).toEqual([8, 7, 6, 5, 9, 8, 7, 6]);
    expect(frames({ ...run, loop: 'ping' }, 14)).toEqual([8, 9, 9, 8, 7, 6, 5, 5, 6, 7, 8, 9, 9, 8]);
    expect(frames({ ...run, loop: 'once', direction: -1 }, 5)).toEqual([8, 7, 6, 5, undefined]);
    expect(frames({ ...run, a: 8, b: 9, loop: 'ping' }, 4)).toEqual([8, 8, 8, 8]);
  });
  it('rounds cumulative sample boundaries over hundreds of fractional-rate turns', () => {
    const plan: Playback = { ...run, fps: 29.97, speed: 1.25, loop: 'ping' };
    const starts: [number, number, number][] = [];
    const q = new Sequence(plan, (f, speed) => {
      starts.push([q.offset, f, speed]);
      return { read: stereo };
    });
    for (let i = 0; i < 1200 && starts.length < 201; i++) {
      const n = q.next()![0].length;
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThanOrEqual(sr * 0.05);
    }
    expect(starts).toHaveLength(201);
    starts.forEach(([at, f, speed], i) => {
      const tick = i === 0 ? 0 : 2 + (i - 1) * 5;
      expect(at).toBe(Math.round((tick * sr) / (plan.fps * plan.speed)));
      expect(f).toBe(i === 0 ? 8 : i % 2 ? 9 : 5);
      expect(speed).toBe(i % 2 ? -1.25 : 1.25);
    });
  });
  it('subdivides even a single slow frame, catches up within it and ends cleanly', () => {
    const q = new Sequence({ ...run, fps: 1, b: 9, loop: 'once' }, (f) => {
      let p = (f - 8) * sr;
      return {
        read(n) {
          const a = stereo(n);
          a[0][0] = p;
          p += n;
          return a;
        },
      };
    });
    expect(q.next()![0].length).toBe(1600);
    q.catchUp(0.5625);
    expect(q.next()![0][0]).toBe(18000);
    for (let i = 0; i < 12 && q.offset < sr; i++) q.next();
    expect(q.offset).toBe(sr);
    expect(q.next()).toBeUndefined();
  });
});

describe('monitor mix and editing under a moving playhead', () => {
  it.each([23.976, 24, 59.94])('matches offline PCM through clip, group and master DSP at %s fps', (fps) => {
    const { sc, l } = audio(
      Float32Array.from({ length: 2 * sr }, (_, i) => 0.34 * Math.sin(i * 0.12) + 0.15 * Math.sin(i * 0.411))
    );
    sc.fps = fps;
    l.reel = { rack: [newUnit('avEQ', l), newUnit('avDelay', l)] };
    insertKey(l, 'level', 0, -8, 'Linear');
    insertKey(l, 'level', 20, 0, 'Linear');
    insertKey(l, 'pan', 0, -50);
    insertKey(l, 'pan', 16, 70);
    touch(sc, 'master').rack = [newUnit('avChorus'), newUnit('avCompressor'), newUnit('avRing')];
    const expected = mixAudio(sc, 0, 32),
      out = stereo(expected[0].length);
    const stream = new MixStream(sc, 0, 1);
    const queue = new Sequence({ ...run, fps, from: 0, a: 0, b: 32, loop: 'once' }, () => ({
      read: (n) => stream.read(sc, n),
    }));
    let count = 0;
    while (count++ < 80) {
      const at = queue.offset,
        sample = queue.next();
      if (!sample) break;
      sample.forEach((ch, i) => out[i].set(ch, at));
      // A harmless visual preview must not reset audio history.
      if (count === 6) publishDraft();
    }
    expect(max(out[0])).toBeGreaterThan(0.05);
    expect(stream.offset).toBe(expected[0].length);
    for (let ch = 0; ch < 2; ch++) expect(out[ch].every((v, i) => v === expected[ch][i])).toBe(true);
  });
  it('retains the return in flight through a mixer/processor adjustment and taps only a watched insert', () => {
    const data = new Float32Array(sr);
    data[0] = 0.75;
    const { sc } = audio(data),
      master = touch(sc, 'master'),
      echo = newUnit('avDelay');
    master.rack = [echo];
    Object.assign(echo.settings!, { ms: 100, cross: 0, mix: 100, feedback: 0 });
    const tap = { strip: 'master', unit: echo.id },
      stream = new MixStream(sc, 0, 1);
    expect(max(stream.read(sc, 1300)[0])).toBe(0);
    expect(readScope(tap, 0)).toBeUndefined();
    const unsubscribe = watchScope(tap);
    try {
      editor().beginEdit();
      master.level = -6;
      echo.settings!.feedback = 30;
      publishDraft();
      const read = stream.read(sc, 2000)[0];
      expect(read[1900]).toBeCloseTo(0.75 * 10 ** (-6 / 20), 6);
      const block = readScope(tap, 2)!;
      expect(max(block.input[0])).toBe(0);
      expect(max(block.output[0])).toBeCloseTo(0.75, 6);
      expect(editor().undoStack).toHaveLength(0);
    } finally {
      unsubscribe();
    }
    expect(readScope(tap, 2)).toBeUndefined();
  });
  it('retunes an echo already carrying audio without flushing its history or leaving a stale scope', () => {
    const data = new Float32Array(sr);
    data[700] = 0.7;
    const { sc, l } = audio(data),
      echo = newUnit('avDelay', l);
    l.reel = { rack: [echo] };
    for (const [port, value] of Object.entries({ ms: 100, feedback: 0, mix: 100, cross: 0 }))
      setValue(l, fxKey(echo, port), value);
    const stream = new MixStream(sc, 0, 1),
      tap = { clip: l.id, unit: echo.id };
    const stop = watchScope(tap);
    try {
      expect(max(stream.read(sc, 1700)[0])).toBe(0);
      setValue(l, fxKey(echo, 'ms'), 50);
      publishDraft();
      expect(stream.read(sc, 400)[0][0]).toBe(0);
      setValue(l, fxKey(echo, 'ms'), 60);
      publishDraft();
      const heard = stream.read(sc, 550);
      expect(heard[0][520]).toBeCloseTo(0.7);
      expect(heard[1][520]).toBeCloseTo(0.7);
      expect(readScope(tap, 1)).toBeDefined();
      echo.off = true;
      publishDraft();
      stream.read(sc, 10);
      expect(readScope(tap, 1)).toBeUndefined();
    } finally {
      stop();
    }
  });
  it('hears a new wire and changed node literals inside the very same picture frame', () => {
    const { sc, group, node, wire } = fixture();
    const tone = node('tone', { gain: -20, frequency: 320 }),
      fx = node('avDrive', { mix: 0 }),
      end = node('audioOut');
    wire(tone, 'audio', fx, 'audio');
    const stream = new MixStream(sc, 0, 1);
    expect(max(stream.read(sc, 200)[0])).toBe(0);
    const tap = { group: group.id, node: fx.id },
      stop = watchScope(tap);
    try {
      wire(fx, 'audio', end, 'audio');
      publishDraft();
      expect(max(stream.read(sc, 200)[0])).toBeCloseTo(0.1, 6);
      tone.values.pan = -100;
      tone.values.gain = -6;
      publishDraft();
      const [l, r] = stream.read(sc, 200);
      expect(max(l)).toBeCloseTo(10 ** (-6 / 20), 6);
      expect(max(r)).toBe(0);
      fx.values.mix = 100;
      publishDraft();
      expect(max(stream.read(sc, 200)[0])).toBeGreaterThan(0.8);
      expect(max(readScope(tap, 0)!.input[0])).toBeCloseTo(max(l), 6);
      end.muted = true;
      publishDraft();
      expect(max(stream.read(sc, 200)[0])).toBe(0);
    } finally {
      stop();
    }
  });
  it('previews linked clip literals and automation before commit, without double processing', () => {
    const { sc, l } = audio(),
      unit = newUnit('avDrive', l),
      k = fxKey(unit, 'mix');
    l.reel = { rack: [unit] };
    const id = buildPath(sc, l, 'audio', true)!;
    routeOutput(sc, l, 'audio', id, true);
    const n = L(l.folder)!.nodeGraph!.nodes.find((x) => x.clipFx?.unit === unit.id)!;
    const stream = new MixStream(sc, 0, 1);
    expect(stream.read(sc, 160)[0][0]).toBeGreaterThan(0.3);
    editor().beginEdit();
    setValue(l, k, 0);
    publishDraft();
    expect(n.values.mix).toBe(0);
    expect(stream.read(sc, 160)[0][0]).toBeCloseTo(0.2, 6);
    setValue(l, k, 100);
    publishDraft();
    const wet = stream.read(sc, 160)[0][0];
    expect(wet).toBeCloseTo(Math.tanh(0.2 * 10 ** (9 / 20)) / Math.tanh(10 ** (9 / 20)), 6);
    expect(editor().commitEdit()).toBeUndefined();
    editor().setPlayback(true);
    insertKey(l, k, 0, 100);
    insertKey(l, k, 24, 100);
    setFrame(8);
    editor().beginEdit();
    setValue(l, k, 0);
    publishDraft();
    expect(stream.read(sc, 160)[0][0]).toBeCloseTo(0.2, 6);
    setFrame(13);
    editor().cancelEdit();
    expect(readUI().frame).toBe(13);
    expect(stream.read(scene(), 160)[0][0]).toBeCloseTo(wet, 6);
  });
  it('reads precomp windows continuously across guard samples and accepts parent faders', () => {
    const { sc, l } = audio(Float32Array.from({ length: sr * 2 }, (_, i) => Math.sin(i / 31) * 0.5));
    const child = makeScene();
    child.layers.push(l);
    workingProject().scenes[child.id] = child;
    const comp = makeLayer('comp', 'Precomp', '', sc);
    comp.child = child.id;
    sc.layers = [comp];
    const expected = mixAudio(sc, 0, 18)[0];
    const stream = new MixStream(sc, 0, 1);
    for (let i = 0; i < 18; i++) {
      const at = stream.offset;
      expect(stream.read(sc, 1300)[0].every((v, j) => v === expected[at + j])).toBe(true);
    }
    setValue(comp, 'level', -20);
    publishDraft();
    expect(max(stream.read(sc, 512)[0])).toBeCloseTo(0.05, 3);
  });
  it('anchors a held animated value to one key, resumes the curve, and never seeks on undo or cancellation', () => {
    const { sc, l } = audio();
    insertKey(l, 'level', 0, 0);
    insertKey(l, 'level', 40, 0);
    setFrame(8);
    editor().setPlayback(true, -1);
    editor().beginEdit();
    for (const at of [8, 7, 6, 3, 0, 143, 128]) {
      setFrame(at);
      setValue(l, 'level', -12 - at / 10);
      publishDraft();
      expect(val(l, 'level', 31, sc)).toBeCloseTo(-12 - at / 10, 4);
    }
    expect(l.props.level.keys.map((t) => t.f)).toEqual([0, 8, 40]);
    expect(editor().commitEdit()).toBeUndefined();
    expect(val(l, 'level', 41, sc)).toBe(0);
    expect(editor().undoStack).toHaveLength(1);
    setFrame(77);
    expect(editor().travel(true)).toBe(true);
    expect(readUI().frame).toBe(77);
    expect(L(l.id)!.props.level.keys.map((t) => t.f)).toEqual([0, 40]);
    editor().beginEdit();
    setValue(L(l.id)!, 'level', -20);
    setFrame(65);
    editor().cancelEdit();
    expect(readUI().frame).toBe(65);
    expect(editor()).toMatchObject({ playing: true, direction: -1, pending: null });
    expect(editor().travel(false)).toBe(true);
    expect(readUI().frame).toBe(65);
    expect(L(l.id)!.props.level.keys[1]).toMatchObject({ f: 8, v: -24.8 });
  });
});
