import { describe, it, expect } from 'vitest';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { insertKey } from '@/model/tracks';
import { buildShowcase } from '@/showcase/showcase';
import { copy } from '@/model/math';
import { validateDoc } from '@/engine/io';
import { createEditorStore, editor } from '@/state/editor';
import { scene } from '@/state/access';
import { layerFromMedia, moveClip, stretchLayer, trim } from '@/commands/edit';
import { editFrame, growScene, includeTime, MAX_FRAMES, resizeScene, secondsAt } from '@/timeline/duration';

describe('scene length', () => {
  it('changes the viewing window, not the document timing, even across a project round trip', () => {
    const p = newProject(),
      sc = p.scenes.main;
    sc.layers.push(makeLayer('image', 'Backdrop', '', sc));
    const keyed = makeLayer('image', 'Rider', '', sc);
    sc.layers.push(keyed);
    insertKey(keyed, 'x', 0, 100);
    insertKey(keyed, 'x', 143, 200);
    const original = copy(sc);
    expect(resizeScene(sc, 1)).toBe(true);
    expect(sc.work).toEqual([0, 1]);
    const file = JSON.parse(JSON.stringify(p));
    validateDoc(file);
    const reopened = file.scenes.main;
    resizeScene(reopened, 144);
    expect(reopened).toEqual(original);
  });
  it('never infers growth from untouched items outside a manually shortened scene', () => {
    const sc = newProject().scenes.main;
    sc.layers.push(makeLayer('image', 'Backdrop', '', sc));
    const keyed = makeLayer('image', 'Rider', '', sc);
    sc.layers.push(keyed);
    insertKey(keyed, 'x', 0, 100);
    insertKey(keyed, 'x', 143, 200);
    resizeScene(sc, 30);
    const before = copy(sc.layers);
    includeTime(sc, sc.layers[1], 42);
    expect(sc.n).toBe(42);
    expect(sc.layers).toEqual(before);
    expect(growScene(sc, 12)).toBe(false);
    expect(sc.n).toBe(42);
    includeTime(sc, sc.layers[1], 172);
    expect(sc.work).toEqual([0, 172]);
    before[1].out = 172;
    expect(sc.layers).toEqual(before);
  });
  it('follows a playback end pinned to the last frame, but respects a shorter loop', () => {
    const sc = makeScene();
    sc.work = [5, 144];
    growScene(sc, 200);
    expect(sc.work).toEqual([5, 200]);
    sc.work = [6, 32];
    growScene(sc, 240);
    expect(sc.work).toEqual([6, 32]);
    resizeScene(sc, 17);
    expect(sc.work).toEqual([6, 17]);
    resizeScene(sc, 4);
    expect(sc.work).toEqual([0, 4]);
  });
  it('respects whole frames, fractional fps and the exclusive hard limit', () => {
    const sc = makeScene(),
      before = copy(sc);
    for (const v of [0, -1, 1.2, Infinity, NaN, MAX_FRAMES + 1]) expect(resizeScene(sc, v)).toBe(false);
    expect(sc).toEqual(before);
    expect(editFrame(45000)).toBe(MAX_FRAMES - 1);
    expect(editFrame(-2)).toBe(0);
    growScene(sc, 50000);
    expect([sc.n, ...sc.work]).toEqual([MAX_FRAMES, 0, MAX_FRAMES]);
    for (const fps of [1, 23.976, 24, 29.97, 59.94, 240])
      for (const n of [1, 24, 59, 999, 3580, 36000]) expect(Math.round(secondsAt(n, fps) * fps)).toBe(n);
  });
  it('clamps the playhead and releases hidden selections, not their underlying items', () => {
    const fixture = newProject(),
      fsc = fixture.scenes.main;
    fsc.layers.push(makeLayer('image', 'Backdrop', '', fsc));
    const rider = makeLayer('image', 'Rider', '', fsc);
    fsc.layers.push(rider);
    insertKey(rider, 'x', 0, 652);
    insertKey(rider, 'x', 143, 652);
    const st = createEditorStore(fixture).getState;
    st().patchUI({
      frame: 120,
      keys: [{ l: 'r', p: 'x', f: 98 }],
      cels: [{ l: 's', f: 72 }],
      mark: 'm3',
      range: { a: 12, b: 101, ids: ['s'] },
    });
    st().beginEdit();
    resizeScene(st().workingProject().scenes.main, 48);
    st().commitEdit();
    expect(st().ui).toMatchObject({
      frame: 47,
      keys: [],
      cels: [],
      mark: null,
      range: { a: 12, b: 48, ids: ['s'] },
    });
    expect(st().travel(true)).toBe(true);
    expect(st().ui.frame).toBe(120);
    expect(st().project.scenes.main.layers[1].props.x.keys.at(-1)?.f).toBe(143);
    expect(st().travel(false)).toBe(true);
    expect(st().ui.frame).toBe(47);
  });
  it('grows on a trim, stretch or move and never shrinks on a later trim', () => {
    const show = buildShowcase();
    editor().replace(
      show,
      Object.values(show.scenes).find((x) => x.name.startsWith('01'))!.id
    );
    const sc = scene(),
      l = sc.layers[1],
      other = copy(sc.layers[0]),
      original = copy(l.props);
    trim(l, 'r', 240);
    expect([l.out, sc.n]).toEqual([240, 240]);
    expect(l.props).toEqual(original);
    trim(l, 'r', 120);
    expect(sc.n).toBe(240);
    stretchLayer(l, 264);
    expect([l.out, sc.n]).toEqual([264, 264]);
    moveClip(l, 24);
    expect([l.in, l.out, sc.n]).toEqual([24, 288, 288]);
    moveClip(l, -8);
    expect([l.in, l.out, sc.n]).toEqual([16, 280, 288]);
    expect(sc.layers[0]).toEqual(other);
    moveClip(l, MAX_FRAMES);
    expect([sc.n, l.out, l.out - l.in]).toEqual([MAX_FRAMES, MAX_FRAMES, 264]);
  });
  it('keeps full audio and video spans at the requested placement frame, including partial frames', () => {
    editor().replace(newProject());
    const sc = scene();
    const a = layerFromMedia({ id: 'a', type: 'audio', name: 'Tone', duration: 3 }, 120);
    expect([a.in, a.out, sc.n]).toEqual([120, 192, 192]);
    const v = layerFromMedia({ id: 'v', type: 'video', name: 'Test', duration: 1.01 }, 210);
    expect([v.in, v.out, sc.n]).toEqual([210, 235, 235]);
    expect(sc.work).toEqual([0, 235]);
    expect(a.out).toBe(192);
    const long = layerFromMedia({ id: 'long', type: 'video', name: 'Long', duration: 2000 }, 9);
    expect(long.srcLength).toBe(48000);
    expect([long.in, long.out, sc.n]).toEqual([9, MAX_FRAMES, MAX_FRAMES]);
  });
});
