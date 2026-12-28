import { describe, it, expect } from 'vitest';
import { makeLayer, newProject } from '@/model/factory';
import type { Layer, MediaItem, Scene } from '@/model/types';
import { insertKey, prop } from '@/model/tracks';
import { copy } from '@/model/math';
import { val } from '@/model/interpolate';
import { editor, patchUI, workingProject } from '@/state/editor';
import { scene } from '@/state/access';
import { localTime, live, sources } from '@/engine/compositor';
import { mixAudio, waveSource, audibles } from '@/engine/audio';
import { validateDoc } from '@/engine/io';
import { moveClip, split, trim } from '@/commands/edit';
import {
  companions,
  partner,
  linkMatched,
  detach,
  replaceClip,
  insertClip,
  unlink,
  shiftTeam,
  squeeze,
  makeCut,
  keepOverlap,
  convertCut,
  closeRemoved,
  setReference,
  removeMixerChannel,
} from '@/reel/ops';
import {
  pair,
  tracks,
  laneId,
  handles,
  mediaActive,
  crossGain,
  cutsFor,
  videoTime,
  available,
  crossing,
} from '@/reel/timing';
import { reelIssue, syncEdits } from '@/reel/guard';
import { pass, fxKey, newUnit, processors, kinds, type Kind } from '@/reel/specs';
import { processPixels } from '@/reel/grade';
import { consoleRows, db, touch, ProcessorState, stereo } from '@/reel/mix';
import { design, sounds, wavPCM } from '@/reel/synth';
import { drawVolume } from '@/reel/move';
import { branches, buildPath, drivenPort, routeOutput } from '@/reel/routes';
import { connect, createNode, validateGraph } from '@/nodes/graph';
import { clearNodeCache, groupResult } from '@/nodes/runtime';
import { spectrum, onsets, response } from '@/reel/bands';
import { bakeResponse, detect, snapPose, snapStart, stamp, tempo } from '@/reel/cues';
import type { Placement, Reaction } from '@/reel/types';
import { selectTake, keepTake } from '@/reel/voice';

describe('timeline scene isolation', () => {
  it('extends the edited clip’s scene, not the currently active scene', () => {
    const active = newProject();
    active.scenes.main.n = 20;
    active.scenes.main.work = [0, 20];
    editor().replace(active);
    const other = newProject().scenes.main;
    other.n = 30;
    other.work = [0, 30];
    const video = makeLayer('video', 'Clip', 'source', other);
    video.in = 20;
    video.out = 30;
    video.reel = { lane: 'video' };
    other.layers.push(video);
    shiftTeam(other, video, 15);
    expect([video.in, video.out, other.n]).toEqual([35, 45, 45]);
    expect(scene().n).toBe(20);
  });
});

describe('custom mixer returns', () => {
  it('removes a custom return and its sends without deleting built-in channels', () => {
    const project = newProject();
    editor().replace(project);
    const id = 'custom',
      sc = scene();
    sc.mix = [{ id, kind: 'return', name: 'Custom', level: 0, pan: 0 }];
    expect(consoleRows(sc).find((row) => row.id === id)?.kind).toBe('return');
    sc.mix!.push({
      id: 'track',
      kind: 'audio',
      name: 'Track',
      level: 0,
      pan: 0,
      sends: { [id]: 0.6, room: 0.2 },
    });
    expect(removeMixerChannel(sc, id)).toBe(true);
    expect(sc.mix!.find((row) => row.id === 'track')!.sends).toEqual({ room: 0.2 });
    expect(consoleRows(sc).some((row) => row.id === id)).toBe(false);
    expect(removeMixerChannel(sc, 'room')).toBe(false);
    expect(consoleRows(sc).some((row) => row.id === 'room')).toBe(true);
  });
});

const sr = 12000;
const a: MediaItem = { id: 'source_a', type: 'video', name: 'Pine', w: 320, h: 180, duration: 2 };
const b: MediaItem = { ...a, id: 'source_b', name: 'Sky' };
function prepare() {
  const p = newProject();
  p.media = [copy(a), copy(b)];
  p.scenes.main.n = 120;
  p.scenes.main.work = [0, 120];
  editor().replace(p);
  patchUI({ auto: false, ripple: false });
  sources[a.id] = { ...waveSource([new Float32Array(sr * 2).fill(0.2)], sr), w: a.w, h: a.h };
  sources[b.id] = { ...waveSource([new Float32Array(sr * 2).fill(0.6)], sr), w: b.w, h: b.h };
  return scene();
}
function footage(mode: Placement = 'Linked rows', options = {}) {
  return insertClip(a, { mode, frame: 0, ...options });
}
function fx(l: Layer, k: Kind) {
  const u = newUnit(k, l);
  ((l.reel ??= {}).rack ??= []).push(u);
  return u;
}
function edit(fn: () => void) {
  editor().beginEdit();
  fn();
  expect(editor().commitEdit()).toBeUndefined();
}
const energy = (arr: Float32Array) => arr.reduce((a, b) => a + Math.abs(b), 0) / arr.length;
const sample = (sc: Scene, f = 0, i = 0) => mixAudio(sc, f, 1, 1, sr)[0][i];
const frame = (f: number) => Math.floor((f * sr) / 24);

describe('video sampling', () => {
  it('lands inside the requested picture even with millisecond timestamps and fractional frame rates', () => {
    for (const fps of [1, 23.976, 24, 25, 29.97, 30, 59.94, 60, 120, 240]) {
      for (let i = 1; i <= 72; i++) {
        const t = videoTime(i, fps, 100);
        expect(t).toBeGreaterThan(Math.ceil((1000 * i) / fps) / 1000);
        expect(t).toBeLessThan(Math.floor((1000 * (i + 1)) / fps) / 1000);
      }
    }
  });
  it('chooses the closest frame on a retime and never seeks past the first or last picture', () => {
    expect(videoTime(-1, 24, 2)).toBe(0);
    expect(videoTime(0, 24, 2)).toBe(0);
    expect(videoTime(7.49, 24, 2)).toBe(videoTime(7, 24, 2));
    expect(videoTime(7.5, 24, 2)).toBe(videoTime(8, 24, 2));
    expect(videoTime(72, 24, 2)).toBeGreaterThan(47 / 24);
    expect(videoTime(72, 24, 2)).toBeLessThan(2);
  });
});

describe('shared video layers and editorial rows', () => {
  it.each(['Linked rows', 'Combined', 'Sound only', 'Picture only'] as Placement[])(
    'places %s with exactly one copy of sound or none',
    (mode) => {
      const sc = prepare(),
        l = footage(mode);
      expect(l.out).toBe(48);
      expect(sc.layers).toHaveLength(mode === 'Linked rows' ? 2 : 1);
      expect(l.type).toBe(mode === 'Sound only' ? 'audio' : 'video');
      expect(sample(sc)).toBeCloseTo(mode === 'Picture only' ? 0 : 0.2, 5);
      expect(audibles(sc)).toHaveLength(mode === 'Picture only' ? 0 : 1);
      expect(workingProject().media).toHaveLength(2);
      validateDoc(copy(workingProject()));
    }
  );
  it('shares move and trim transactions with the ordinary timeline, preserves sound keys, undo and redo', () => {
    const sc = prepare(),
      l = footage(),
      mate = pair(l, sc)!;
    insertKey(mate, 'pan', 10, 14);
    edit(() => moveClip(l, 20));
    expect([mate.in, mate.out, mate.props.pan.keys[0].f]).toEqual([20, 68, 30]);
    edit(() => trim(mate, 'l', 27));
    expect([l.in, l.offset, l.out]).toEqual([27, 7, 68]);
    expect(editor().travel(true)).toBeTruthy();
    expect(scene().layers.find((t) => t.id === mate.id)?.offset).toBe(0);
    expect(editor().travel(false)).toBeTruthy();
    expect(scene().layers.find((t) => t.id === l.id)?.in).toBe(27);
  });
  it('rolls back a one-sided trim when its mate is locked', () => {
    const sc = prepare(),
      l = footage();
    pair(l, sc)!.lock = true;
    editor().beginEdit();
    trim(l, 'r', 22);
    expect(editor().commitEdit()).toMatch(/Unlock/);
    expect(scene().layers.every((t) => t.out === 48)).toBe(true);
  });
  it('splits both lanes once, copies independent clip effects and retains source time', () => {
    const sc = prepare(),
      l = footage(),
      u = fx(l, 'avGrade'),
      key = fxKey(u, 'warm');
    edit(() => {
      split(l, 18);
      split(pair(l, sc)!, 18);
    });
    const right = sc.layers.find((t) => t.in === 18 && t.type === 'video')!;
    expect(sc.layers).toHaveLength(4);
    expect(pair(right, sc)?.in).toBe(18);
    expect(pair(l, sc)?.out).toBe(18);
    expect(tracks(sc)).toHaveLength(2);
    expect(localTime(right, 19, sc)).toBe(19);
    right.props[key].v = 88;
    expect(l.props[key].v).toBe(10);
    expect(pair(right, sc)?.reel?.rack).toBeUndefined();
    expect(companions(sc, [right, l])).toHaveLength(4);
    expect(sample(sc, 18)).toBeCloseTo(0.2);
    unlink(sc, right);
    shiftTeam(sc, right, 12);
    expect(sc.layers.find((t) => t.in === 18)?.type).toBe('audio');
  });
  it('appends to a pair of lanes, keeps gaps by default and ripples exactly once when enabled', () => {
    const sc = prepare(),
      first = footage(),
      next = footage('Linked rows', { frame: 48, lane: laneId(first) });
    expect(laneId(pair(first, sc)!)).toBe(laneId(pair(next, sc)!));
    squeeze(sc, first, 'out', 34);
    expect([next.in, pair(next, sc)?.in]).toEqual([48, 48]);
    squeeze(sc, first, 'out', 25, true);
    expect([next.in, pair(next, sc)?.in]).toEqual([39, 39]);
    squeeze(sc, first, 'in', 6, true);
    expect([first.in, first.out, first.offset, next.in, pair(next, sc)?.in]).toEqual([0, 19, 6, 33, 33]);
    closeRemoved(sc, [first.id, pair(first, sc)!.id]);
    expect([next.in, pair(next, sc)?.in]).toEqual([14, 14]);
  });
  it('detaches a combined waveform with its automation and rack, without applying the audio twice', () => {
    const sc = prepare(),
      l = footage('Combined');
    fx(l, 'avKey');
    const eq = fx(l, 'avEQ');
    l.fadeIn = 2;
    insertKey(l, 'pan', 6, 10);
    const mate = detach(sc, l)!;
    expect(l.reel?.silent).toBe(true);
    expect(mate.reel?.rack).toEqual([eq]);
    expect(mate.fadeIn).toBe(2);
    expect(mate.props.pan.keys.length).toBe(1);
    expect(l.reel?.rack?.map((x) => x.kind)).toEqual(['avKey']);
    expect(pair(l, sc)).toBeUndefined();
    expect(audibles(sc)).toEqual([mate]);
    validateDoc(copy(workingProject()));
  });
  it('replaces only the selected clip and its mate and keeps the layer registration', () => {
    const sc = prepare(),
      first = footage(),
      next = footage('Combined', { frame: 48, lane: laneId(first) });
    first.props.x.v = 121;
    fx(first, 'avGrade');
    replaceClip(sc, first, { ...b, duration: 1 });
    expect([first.src, pair(first, sc)!.src, first.out, pair(first, sc)!.out]).toEqual([b.id, b.id, 24, 24]);
    expect(next.src).toBe(a.id);
    expect(first.props.x.v).toBe(121);
    expect(first.reel?.rack).toHaveLength(1);
  });
  it('keeps a tracing reference live in the viewer, but out of the image and soundtrack', () => {
    const sc = prepare(),
      l = footage();
    setReference(l, sc, true);
    expect(live(l, 8, sc)).toBe(true);
    expect(live(l, 8, sc, false, true)).toBe(false);
    expect(sample(sc, 8)).toBe(0);
    expect(audibles(sc)).toEqual([]);
    setReference(l, sc, false);
    expect(sample(sc, 8)).toBeCloseTo(0.2);
  });
});

describe('non-destructive transitions', () => {
  it('limits fixed-cut duration to decoded handles and extends only the render window', () => {
    const sc = prepare(),
      left = footage('Combined', { end: 45 }),
      right = insertClip(b, { mode: 'Combined', frame: 45, lane: laneId(left), start: 5 });
    const room = available(left, right);
    expect(room).toMatchObject({ handles: 7, tail: 3, head: 5 });
    expect(handles(right).before).toBe(5);
    const cut = (right.reel!.cut = makeCut(left, right, 'Handles', 18, 4));
    expect([cut.picture, cut.sound]).toEqual([7, 4]);
    expect(crossing(sc, left, right, cut)).toMatchObject({ start: 41, end: 48 });
    expect(crossing(sc, left, right, cut, true)).toMatchObject({ start: 43, end: 47 });
    expect(mediaActive(right, 41, sc)).toBe(true);
    expect(mediaActive(right, 41, sc, true)).toBe(false);
    expect(localTime(right, 41, sc)).toBe(1);
    expect(mediaActive(left, 47, sc)).toBe(true);
    expect([left.out, right.in, right.offset]).toEqual([45, 45, 5]);
    expect(sample(sc, 44)).toBeCloseTo(0.2 * Math.cos(Math.PI / 8) + 0.6 * Math.sin(Math.PI / 8), 4);
  });
  it('turns a dragged overlap into a picture dissolve and equal-power audio, with separate adjustable spans', () => {
    const sc = prepare(),
      left = footage(),
      right = insertClip(b, { mode: 'Linked rows', frame: 48, lane: laneId(left) });
    shiftTeam(sc, right, -12);
    keepOverlap(sc, right);
    const cut = right.reel!.cut!;
    expect(cut.via).toBe('Overlap');
    expect(cut.sound).toBe(12);
    cut.picture = 4;
    cut.sound = 8;
    expect(cutsFor(left, sc)[0]).toMatchObject({ start: 40, end: 44 });
    const sound = cutsFor(pair(right, sc)!, sc, true);
    expect(sound[0]).toMatchObject({ start: 38, end: 46 });
    expect(crossGain(sound, right.id, 42)).toBeCloseTo(Math.SQRT1_2);
    expect(sample(sc, 42)).toBeCloseTo(0.8 * Math.SQRT1_2);
    cut.curve = 'Linear';
    expect(sample(sc, 42)).toBeCloseTo(0.4);
    expect(sample(sc, 37)).toBeCloseTo(0.2);
    expect(sample(sc, 46)).toBeCloseTo(0.6);
  });
  it('switches handle representation without moving outer edges, changing samples or moving unrelated shots', () => {
    const sc = prepare(),
      left = footage(),
      right = insertClip(b, { mode: 'Linked rows', frame: 36, lane: laneId(left) });
    const before = [left.in, localTime(right, 38, sc), right.out, sample(sc, 40)];
    convertCut(sc, right);
    expect([left.out, right.in, pair(left, sc)!.out, pair(right, sc)!.in]).toEqual([42, 42, 42, 42]);
    expect(right.reel?.cut?.via).toBe('Handles');
    expect([left.in, localTime(right, 38, sc), right.out, sample(sc, 40)]).toEqual(before);
    convertCut(sc, right);
    expect([left.out, right.in, right.offset]).toEqual([48, 36, 0]);
  });
  it('does not invent a transition across a gap or with exhausted handles', () => {
    const sc = prepare(),
      first = footage(),
      next = footage('Linked rows', { frame: 48, lane: laneId(first) });
    expect(available(first, next).handles).toBe(0);
    shiftTeam(sc, next, 9);
    keepOverlap(sc, next);
    expect(next.reel?.cut).toBeUndefined();
    expect(available(first, next).gap).toBe(9);
  });
});

describe('offline processing and console signal flow', () => {
  it('interpolates drawn volume changes and fades between frame boundaries', () => {
    const sc = prepare(),
      l = footage('Combined');
    l.fadeIn = 2;
    expect(sample(sc, 0, 250)).toBeCloseTo(0.05, 4);
    drawVolume(l, 4, -12, 7, 0);
    expect(l.props.level.keys.map((k) => k.f)).toEqual([0, 4, 7, 47]);
    expect(sample(sc, 4)).toBeCloseTo(0.2 * db(-12));
    expect(sample(sc, 5)).toBeCloseTo(0.2 * db(-8));
    drawVolume(l, 6, -6, 4, 0);
    expect(l.props.level.keys.map((k) => k.f)).toEqual([0, 4, 6, 7, 47]);
  });
  it('runs track, bus and master faders in series and reports post-fader stereo levels', () => {
    const sc = prepare(),
      l = footage('Combined'),
      row = touch(sc, laneId(l));
    row.level = -6;
    row.pan = 50;
    row.route = 'music';
    touch(sc, 'music').level = -3;
    touch(sc, 'master').level = 3;
    const levels = new Map(),
      out = mixAudio(sc, 0, 1, 1, sr, 0, undefined, levels);
    expect(out[0][4]).toBeCloseTo(0.1 * db(-6), 5);
    expect(out[1][4]).toBeCloseTo(0.2 * db(-6), 5);
    expect(levels.get(0).music[0]).toBeCloseTo(0.1 * db(-9));
    touch(sc, 'music').mute = true;
    expect(sample(sc)).toBe(0);
    touch(sc, 'music').mute = false;
    touch(sc, 'master').mute = true;
    expect(sample(sc)).toBe(0);
  });
  it('retains a silent sidechain and isolates solo groups without a double sum', () => {
    const sc = prepare(),
      one = footage('Combined'),
      two = insertClip(b, { mode: 'Sound only', frame: 0 });
    touch(sc, laneId(one)).route = 'music';
    touch(sc, laneId(two)).route = 'dialogue';
    const music = touch(sc, 'music');
    music.solo = true;
    expect(sample(sc)).toBeCloseTo(0.2);
    music.solo = false;
    music.duck = { source: 'dialogue', depth: 20 };
    expect(sample(sc, 6, 300)).toBeCloseTo(0.62, 3);
    touch(sc, 'dialogue').mute = true;
    expect(sample(sc, 6, 300)).toBeCloseTo(0.2, 4);
  });
  it('mixes independent sends after channel gain and shares return processing', () => {
    const sc = prepare(),
      one = footage('Sound only'),
      two = insertClip(b, { mode: 'Sound only', frame: 0 });
    touch(sc, laneId(one)).sends = { room: 0.25 };
    touch(sc, laneId(two)).sends = { room: 0.5 };
    const ret = touch(sc, 'room');
    ret.rack = [];
    ret.level = 0;
    expect(sample(sc)).toBeCloseTo(1.15);
    ret.solo = true;
    expect(sample(sc)).toBeCloseTo(0.35);
    ret.solo = false;
    ret.mute = true;
    expect(sample(sc)).toBeCloseTo(0.8);
    expect(consoleRows(sc).filter((t) => t.kind === 'return')).toHaveLength(2);
  });
  it('carries effect tails after a clip and warms up a partial export without changing its duration', () => {
    const sc = prepare(),
      l = footage('Combined', { end: 1 }),
      u = fx(l, 'avDelay');
    l.props[fxKey(u, 'ms')].v = 125;
    l.props[fxKey(u, 'mix')].v = 100;
    const full = mixAudio(sc, 0, 12, 1, sr),
      span = mixAudio(sc, 3, 6, 1, sr);
    expect(full[0][0]).toBe(0);
    expect(full[0][frame(3) + 18]).toBeCloseTo(0.2);
    expect(span[0].length).toBe(frame(6));
    expect(Buffer.from(span[0].buffer).equals(Buffer.from(full[0].slice(frame(3), frame(9)).buffer))).toBe(
      true
    );
  });
  const kernel = (kind: Kind, level: number, settings: Record<string, number> = {}) => {
    const signal = stereo(12000);
    signal.forEach((data) => data.fill(level));
    new ProcessorState().apply(
      signal,
      12000,
      12000,
      pass('k', kind, (k) => settings[k])
    );
    return signal[0];
  };
  it('compresses, gates quiet noise, controls low tones and limits both stereo channels', () => {
    expect(kernel('avCompressor', 0.9)[11000]).toBeLessThan(0.35);
    expect(kernel('avGate', 0.001)[11000]).toBeLessThan(0.00004);
    expect(kernel('avHigh', 0.3)[9000]).toBeCloseTo(0, 5);
    expect(kernel('avEQ', 0.2, { bass: 6 })[11000]).toBeCloseTo(0.2 * db(6), 5);
    expect(kernel('avLimit', 1.8)[0]).toBeCloseTo(db(-1), 5);
  });
  it.each(kinds.filter((k) => processors[k].type === 'audio'))(
    '%s is stateful, finite and deterministic across block sizes',
    (kind) => {
      const unit = pass('item', kind, () => undefined),
        a = stereo(4000),
        b = stereo(4000);
      for (let j = 0; j < 4000; j++) {
        a[0][j] = Math.sin(j * 0.08);
        a[1][j] = Math.cos(j * 0.12) * 0.43;
        b[0][j] = a[0][j];
        b[1][j] = a[1][j];
      }
      const state = new ProcessorState();
      new ProcessorState().apply(a, 4000, 8000, unit);
      for (let i = 0; i < 4000; i += 250)
        state.apply(
          b.map((t) => t.subarray(i, i + 250)),
          250,
          8000,
          unit
        );
      expect(a[0].every(Number.isFinite)).toBe(true);
      expect(energy(a[0])).toBeGreaterThan(0);
      for (let i = 0; i < 2; i++)
        expect(Buffer.from(a[i].buffer).equals(Buffer.from(b[i].buffer))).toBe(true);
    }
  );
});

describe('image processing and clip-to-node paths', () => {
  it('keys saturated greens while retaining gray, the foreground and transparent holes', () => {
    const pixels = new Uint8ClampedArray([
      0, 255, 0, 255, 120, 120, 120, 219, 255, 10, 0, 255, 30, 0, 190, 0,
    ]);
    processPixels(
      pixels,
      2,
      2,
      pass('k', 'avKey', () => undefined),
      0
    );
    expect([pixels[3], pixels[7], pixels[11], pixels[15]]).toEqual([0, 219, 255, 0]);
    expect(pixels[8]).toBe(255);
  });
  it('uses deterministic frame-locked grain and separate exposure, tint, warmth and contrast', () => {
    const image = (k: Kind, f: number) => {
      const data = new Uint8ClampedArray(8 * 8 * 4).fill(120);
      processPixels(
        data,
        8,
        8,
        pass('k', k, () => undefined),
        f
      );
      return data;
    };
    expect(image('avGrain', 40)).toEqual(image('avGrain', 40));
    expect(image('avGrain', 41)).not.toEqual(image('avGrain', 40));
    const graded = image('avGrade', 2);
    expect(graded[0]).toBeGreaterThan(graded[2]);
    expect(graded[3]).toBe(120);
  });
  it('requires an explicit output and suppresses double-processing on the routed source', () => {
    const sc = prepare(),
      l = footage('Combined');
    fx(l, 'avEQ');
    const raw = sample(sc, 0, 450);
    const id = buildPath(sc, l, 'audio', true)!;
    const [path] = branches(sc, l, 'audio');
    expect(path.live).toBe(false);
    expect(path.owner.nodeGraph.links).toHaveLength(1);
    expect(sample(sc, 0, 450)).toBeCloseTo(raw);
    routeOutput(sc, l, 'audio', id, true);
    validateGraph(path.owner.nodeGraph);
    clearNodeCache();
    const bus = groupResult(path.owner, sc, 0)?.audio[0];
    expect(bus?.parts[0].dry).toBe(true);
    expect(bus?.parts[0].rack).toHaveLength(1);
    expect(sample(sc, 0, 450)).toBeCloseTo(raw);
    routeOutput(sc, l, 'audio', id, false);
    expect(branches(sc, l, 'audio')[0].live).toBe(false);
  });
  it('mirrors connected values, preserves parameter wires when the rack changes and isolates copies', () => {
    const sc = prepare(),
      l = footage('Combined'),
      u = fx(l, 'avGrade'),
      ck = fxKey(u, 'contrast');
    const id = buildPath(sc, l, 'image', true)!;
    const linked = branches(sc, l, 'image')[0],
      g = linked.owner.nodeGraph;
    const disconnected = JSON.stringify(workingProject());
    linked.tail.values.contrast = 62;
    syncEdits(workingProject(), disconnected);
    expect(l.props[ck].v).toBe(10);
    const before = JSON.stringify(workingProject());
    routeOutput(sc, l, 'image', id, true);
    syncEdits(workingProject(), before);
    expect(l.props[ck].v).toBe(62);
    edit(() => (l.props[ck].v = 44));
    expect(linked.tail.values.contrast).toBe(44);
    const node = createNode('value');
    node.values.number = 9;
    g.nodes.push(node);
    connect(g, { from: node.id, output: 'value', to: linked.tail.id, input: 'contrast' });
    edit(() => {
      fx(l, 'avGrain');
      buildPath(sc, l, 'image', true);
    });
    expect(drivenPort(sc, l, u.id, 'contrast')).toBe(true);
    expect(g.links.filter((w) => w.input === 'contrast')).toHaveLength(1);
    clearNodeCache();
    const picture = groupResult(linked.owner, sc, 0)?.images[0].parts[0];
    expect(picture?.rack?.map((p) => p.kind)).toEqual(['avGrade', 'avGrain']);
    expect(picture?.rack?.[0].values.contrast).toBe(9);
    const other = buildPath(sc, l, 'image', false)!;
    const copyPath = branches(sc, l, 'image').find((p) => p.id === other)!;
    expect(copyPath.live).toBe(false);
    edit(() => (copyPath.items.find((n) => n.kind === 'avGrade')!.values.contrast = -25));
    expect(l.props[ck].v).toBe(44);
    routeOutput(sc, l, 'image', other, true);
    expect(branches(sc, l, 'image').map((p) => p.live)).toEqual([false, true]);
    validateDoc(copy(workingProject()));
  });
  it('rejects malformed effects, dangerous property keys, stale pair links and bad bus levels', () => {
    const sc = prepare(),
      l = footage();
    fx(l, 'avKey');
    const p = copy(workingProject());
    validateDoc(p);
    const first = p.scenes.main.layers.find((t) => t.id === l.id)!;
    first.reel!.pair = 'missing';
    expect(reelIssue(p)).toMatch(/link/);
    const p2 = copy(workingProject());
    p2.scenes.main.layers.find((t) => t.id === l.id)!.reel!.rack![0].kind = 'constructor' as Kind;
    expect(() => validateDoc(p2)).toThrow();
    sc.mix![0].level = Infinity;
    expect(reelIssue(workingProject())).toMatch(/mixer/);
  });
});

describe('offline library, takes and optional audio response', () => {
  it('generates original deterministic, tunable PCM for each built-in sound', () => {
    expect(new Set(sounds.map((t) => t[1])).size).toBe(6);
    const waves = new Set<number>();
    sounds.forEach((_, preset) => {
      const args = { preset, pitch: 3, seconds: 0.5 },
        signal = design(args, sr),
        next = design(args, sr);
      waves.add(energy(signal.channels[0]));
      expect(energy(signal.channels[0])).toBeGreaterThan(0.001);
      const wav = wavPCM(signal);
      expect(Buffer.from(wav).equals(Buffer.from(wavPCM(next)))).toBe(true);
      expect(wav.length).toBe(sr + 44);
      expect(Buffer.from(wav.subarray(8, 12)).toString()).toBe('WAVE');
      expect(Buffer.from(wav).equals(Buffer.from(wavPCM(design({ ...args, pitch: 6 }, sr))))).toBe(false);
    });
    expect(waves.size).toBe(sounds.length);
  });
  it('keeps takes on one clip and changes the audible source, with scene timing and mute state intact', () => {
    const sc = prepare(),
      t = { first: 10, end: 34, lead: 5, count: 1, name: 'Line one', monitor: true };
    const take = keepTake(t, waveSource([new Float32Array(sr).fill(0.25)], sr), 24),
      first = take.src;
    expect(touch(sc, laneId(take)).route).toBe('dialogue');
    expect(sample(sc, 9)).toBe(0);
    expect(sample(sc, 12)).toBeCloseTo(0.25);
    keepTake({ ...t, target: take.id }, waveSource([new Float32Array(sr).fill(0.7)], sr), 24);
    expect(take.reel?.takes).toHaveLength(2);
    expect(sc.layers).toHaveLength(1);
    expect(sample(sc, 12)).toBeCloseTo(0.7);
    selectTake(take, first);
    expect(sample(sc, 12)).toBeCloseTo(0.25);
    expect([take.in, take.out]).toEqual([10, 34]);
    validateDoc(copy(workingProject()));
  });
  it.each([
    [65, 'Bass'],
    [850, 'Mid'],
    [4900, 'Treble'],
  ] as const)('separates a %i Hz signal into the %s envelope', (hz, expected) => {
    const sound = waveSource(
      [Float32Array.from({ length: sr }, (_, i) => 0.6 * Math.sin((i * 2 * Math.PI * hz) / sr))],
      sr
    );
    const { Bass, Mid, Treble } = spectrum(sound, 0.4);
    expect(Object.entries({ Bass, Mid, Treble }).sort((a, b) => b[1] - a[1])[0][0]).toBe(expected);
  });
  it('detects exact transients, keeps taps and manual cues on rescan, then bakes a live driver to editable keys', () => {
    const sc = prepare(),
      l = footage('Sound only'),
      t = makeLayer('shape', 'Pulse', '', sc);
    sc.layers.push(t);
    const data = new Float32Array(sr * 2);
    for (const beat of [0, 12, 24, 36]) data.fill(0.7, frame(beat), frame(beat + 1));
    const signal = (sources[a.id] = waveSource([data], sr));
    const times = onsets(l, sc, signal, 'Full', 0.6, 4);
    expect(times).toEqual([0, 12, 24, 36]);
    expect(tempo(times, sc.fps)).toBe(120);
    stamp(sc, 2, 'Tap');
    stamp(sc, 8, 'Cue', undefined, 'Hello');
    detect(sc, l, signal, 'Full', 0.65, 4);
    detect(sc, l, signal, 'Full', 0.65, 4);
    expect(sc.markers).toHaveLength(6);
    const spec: Reaction = {
      key: 'opacity',
      band: 'Full',
      source: l.id,
      smooth: 2,
      gain: 1,
      low: 8,
      high: 98,
    };
    t.reel = { react: spec };
    const before = Array.from({ length: 48 }, (_, i) => val(t, 'opacity', i, sc));
    expect(before[12]).toBeGreaterThan(before[14]);
    expect(before[15]).toBe(8);
    expect(before[16]).toBe(response(spec, l, 16, sc, signal));
    insertKey(t, 'opacity', 90, 58);
    expect(bakeResponse(sc, l, t, signal, spec, 0, 48, 1)).toBe(48);
    expect(t.reel?.react?.off).toBe(true);
    for (let i = 0; i < 48; i++) expect(val(t, 'opacity', i, sc)).toBe(before[i]);
    expect(prop(t, 'opacity').keys.at(-1)).toMatchObject({ v: 58, f: 90 });
  });
  it('snaps full poses without collisions, rolls a cut within spare handles and leaves outer times fixed', () => {
    const sc = prepare(),
      left = footage('Combined', { end: 20 }),
      right = footage('Combined', { frame: 20, start: 10, lane: laneId(left) });
    for (const k of ['x', 'y']) for (const f of [1, 8, 9, 15]) insertKey(left, k, f, 44, 'Linear');
    expect(snapPose(left, [0, 10, 17], 3)).toBe(3);
    expect(left.props.x.keys.map((k) => k.f)).toEqual([0, 8, 10, 17]);
    expect(left.props.y.keys).toEqual(left.props.x.keys);
    expect(snapStart(sc, right, [23], 4)).toBe(true);
    expect([left.in, left.out, right.in, right.offset, right.out]).toEqual([0, 23, 23, 13, 58]);
    expect(snapStart(sc, right, [2], 40)).toBe(false);
  });
});

describe('media timing and repeatable delivery', () => {
  it('shares a remap curve between rows without sharing track objects, and re-links after a deliberate match', () => {
    const sc = prepare(),
      l = footage(),
      mate = pair(l, sc)!;
    edit(() => {
      l.remap = true;
      insertKey(l, 'source', 0, 2, 'Linear');
      insertKey(l, 'source', 47, 37, 'Linear');
    });
    expect(mate.remap).toBe(true);
    expect(mate.props.source).not.toBe(l.props.source);
    edit(() => insertKey(mate, 'source', 10, 28, 'Linear'));
    expect(localTime(l, 10, sc)).toBe(28);
    edit(() => unlink(sc, l));
    edit(() => shiftTeam(sc, mate, 4));
    expect(partner(sc, l)).toBeUndefined();
    edit(() => shiftTeam(sc, mate, -4));
    expect(partner(sc, l)).toBe(mate);
    edit(() => linkMatched(sc, l));
    edit(() => moveClip(mate, 6));
    expect(l.in).toBe(6);
    expect(localTime(l, 16, sc)).toBe(28);
    expect(localTime(mate, 16, sc)).toBe(28);
  });
  it('reverses through the final sample and interpolates fractional source speeds', () => {
    const sc = prepare(),
      l = footage('Combined');
    const data = Float32Array.from({ length: 2 * sr }, (_, i) => i / (2 * sr));
    sources[l.src] = waveSource([data], sr);
    l.reverse = true;
    expect(sample(sc, 0)).toBeCloseTo(data.at(-1)!, 7);
    expect(sample(sc, 47, 499)).toBeCloseTo(data[0], 7);
    l.reverse = false;
    l.rate = 0.5;
    expect(sample(sc, 0, 1)).toBeCloseTo((data[0] + data[1]) / 2, 8);
  });
  it('keeps beat cues on the right source segment after splitting and moving a linked clip', () => {
    const sc = prepare(),
      l = footage(),
      mate = pair(l, sc)!;
    stamp(sc, 3, 'Beat', mate.id);
    stamp(sc, 30, 'Beat', mate.id);
    const tail = split(l, 24)!;
    shiftTeam(sc, tail, 8);
    expect(sc.markers.map((m) => [m.f, m.layer])).toEqual([
      [3, mate.id],
      [38, pair(tail, sc)?.id],
    ]);
  });
  it('moves beat labels in other views, retires trimmed attacks, and leaves manual taps alone', () => {
    const sc = prepare(),
      l = footage(),
      mate = pair(l, sc)!;
    stamp(sc, 3, 'Beat', mate.id);
    stamp(sc, 16, 'Beat', mate.id);
    stamp(sc, 26, 'Tap');
    edit(() => moveClip(l, 8));
    expect(sc.markers.map((t) => t.f)).toEqual([11, 24, 26]);
    edit(() => squeeze(sc, l, 'in', 14, true));
    expect(sc.markers.map((t) => t.f)).toEqual([18, 26]);
    edit(() => {
      sc.layers = [];
    });
    expect(sc.markers.map((t) => t.sync)).toEqual(['Tap']);
  });
  it('retains a tuned transition through a move and clamps only the exhausted span', () => {
    const sc = prepare(),
      l = footage('Combined'),
      r = footage('Combined', { frame: 32, lane: laneId(l) });
    const c = r.reel!.cut!;
    c.kind = 'Iris';
    c.picture = 4;
    c.sound = 12;
    c.curve = 'Linear';
    shiftTeam(sc, r, 6);
    keepOverlap(sc, r);
    expect(r.reel?.cut).toMatchObject({ kind: 'Iris', picture: 4, sound: 10, curve: 'Linear' });
  });
  it('keeps the original trim when switching between full takes and a cropped retake', () => {
    const sc = prepare(),
      t = { first: 10, end: 34, lead: 0, count: 0, name: 'Line two', monitor: false };
    const stack = keepTake(t, waveSource([new Float32Array(sr).fill(0.22)], sr), 24),
      original = stack.src;
    squeeze(sc, stack, 'in', 18);
    expect(stack.offset).toBe(8);
    keepTake(
      { ...t, first: 18, target: stack.id },
      waveSource([new Float32Array((sr * 2) / 3).fill(0.7)], sr),
      16
    );
    const short = stack.src;
    expect(stack.offset).toBe(0);
    expect(sample(sc, 33)).toBeCloseTo(0.7);
    selectTake(stack, original);
    expect(stack.offset).toBe(8);
    expect(sample(sc, 33)).toBeCloseTo(0.22);
    selectTake(stack, short);
    expect(stack.offset).toBe(0);
    expect(sample(sc, 18)).toBeCloseTo(0.7);
    validateDoc(copy(workingProject()));
  });
  it('places new linked processing cards before the output while keeping user-arranged cards in place', () => {
    const sc = prepare(),
      l = footage('Combined');
    fx(l, 'avEQ');
    buildPath(sc, l, 'audio', true);
    const branch = () => branches(sc, l, 'audio')[0];
    const eq = branch().tail;
    eq.y = 88;
    fx(l, 'avLow');
    buildPath(sc, l, 'audio', true);
    expect(eq.y).toBe(88);
    expect(branch().out!.x).toBeGreaterThan(branch().tail.x);
  });
  it('preserves the final requested sample in a sparse animation bake', () => {
    const sc = prepare(),
      l = footage('Sound only'),
      t = makeLayer('shape', 'Pulse', '', sc);
    const spec: Reaction = {
      key: 'opacity',
      band: 'Full',
      source: l.id,
      smooth: 2,
      gain: 1,
      low: 8,
      high: 98,
    };
    bakeResponse(sc, l, t, sources[l.src], spec, 1, 20, 7);
    expect(t.props.opacity.keys.map((k) => k.f)).toEqual([1, 8, 15, 19]);
  });
});
