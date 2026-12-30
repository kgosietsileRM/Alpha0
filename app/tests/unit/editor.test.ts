import { buildShowcase } from '@/showcase/showcase';
import { describe, expect, it } from 'vitest';
import { makeLayer, newProject } from '@/model/factory';
import { insertKey } from '@/model/tracks';
import { createEditorStore, selectCurrent, selectScene } from '@/state/editor';

describe('editor store', () => {
  it('starts on a blank untitled project', () => {
    const state = createEditorStore().getState();
    expect(state.project.name).toBe('Untitled');
    expect(selectScene(state)).toMatchObject({ w: 1920, h: 816, n: 144, fps: 24, work: [0, 144] });
    expect(selectScene(state).layers).toHaveLength(0);
    expect(state.ui.frame).toBe(48);
  });
  it('scrubs on the integer clock without copying the document or recording edits', () => {
    const get = createEditorStore().getState;
    const { project, setFrame, setPlayback } = get();
    setPlayback(true, -1);
    for (const [input, want] of [
      [-2, 0],
      [7.6, 8],
      [200, 143],
      [NaN, 143],
    ]) {
      setFrame(input);
      expect(get().ui.frame).toBe(want);
    }
    expect(get().direction).toBe(-1);
    expect(get().project).toBe(project);
    expect(get().undoStack).toEqual([]);
    expect(get().dirty).toBe(false);
  });
  it('synchronizes layer selection, grouped graph channels and the common playhead', () => {
    const fixture = newProject(),
      fsc = fixture.scenes.main;
    const mk = (type: string, id: string, name: string) => {
      const l = makeLayer(type as never, name, '', fsc);
      l.id = id;
      fsc.layers.push(l);
      return l;
    };
    const rider = mk('image', 'r', 'Rider');
    insertKey(rider, 'x', 0, 100);
    insertKey(rider, 'y', 0, 100);
    mk('drawing', 's', 'Scarf');
    mk('video', 'v', 'Video');
    mk('audio', 'a', 'Audio');
    const get = createEditorStore(fixture).getState;
    const { selectLayer, setMode, setFrame } = get();
    setFrame(19);
    setMode('graph');
    expect(get().ui.graph.channels).toEqual(['x', 'y']);
    selectLayer('a');
    expect(get().ui.graph.channels).toEqual(['level']);
    selectLayer('v', true);
    expect(get().ui.sel).toEqual(['v', 'a']);
    selectLayer('r', false, true);
    expect(get().ui.sel).toEqual(['r', 's', 'v']);
    setMode('sheet');
    expect(get().ui.frame).toBe(19);
    expect(selectCurrent(get())?.name).toBe('Rider');
  });
  it('publishes draft previews and commits a whole drag as one undoable edit', () => {
    const fixture = newProject(),
      fsc = fixture.scenes.main;
    fsc.layers.push(makeLayer('image', 'Backdrop', '', fsc));
    const riderL = makeLayer('image', 'Rider', '', fsc);
    riderL.id = 'r';
    fsc.layers.push(riderL);
    const get = createEditorStore(fixture).getState;
    get().selectLayer('r');
    const initial = get();
    const { beginEdit, commitEdit, workingProject, publishDraft, travel, setFrame } = initial;
    const rider = workingProject().scenes.main.layers[1];
    beginEdit();
    rider.name = 'Preview';
    publishDraft();
    expect(selectCurrent(initial)?.name).toBe('Rider');
    expect(selectCurrent(get())?.name).toBe('Preview');
    expect(get().undoStack).toHaveLength(0);
    expect(workingProject().scenes.main.layers[1]).toBe(rider);
    beginEdit();
    rider.name = 'Final';
    setFrame(71);
    commitEdit();
    expect(get().undoStack).toHaveLength(1);
    expect(get().pending).toBeNull();
    expect(travel(true)).toBe(true);
    expect(selectCurrent(get())?.name).toBe('Rider');
    expect(get().ui.frame).toBe(48);
    expect(travel(false)).toBe(true);
    expect(selectCurrent(get())?.name).toBe('Final');
    expect(get().ui.frame).toBe(71);
  });
  it('rolls back an interrupted transaction and clears redo after a new edit', () => {
    const get = createEditorStore().getState;
    const { beginEdit, commitEdit, cancelEdit, travel, workingProject } = get();
    beginEdit();
    workingProject().name = 'Not saved';
    cancelEdit();
    expect(workingProject().name).toBe('Untitled');
    beginEdit();
    workingProject().name = 'Version A';
    commitEdit();
    travel(true);
    beginEdit();
    workingProject().name = 'Version B';
    commitEdit();
    expect(travel(false)).toBe(false);
    expect(get().project.name).toBe('Version B');
  });
  it('repairs stale keys, holds and work bounds when layers or duration change', () => {
    const fixture = newProject(),
      fsc = fixture.scenes.main;
    for (const id of ['cam', 'r', 's']) {
      const layer = makeLayer('image', id, '', fsc);
      layer.id = id;
      fsc.layers.push(layer);
    }
    const get = createEditorStore(fixture).getState;
    const { workingProject, beginEdit, commitEdit, patchUI } = get();
    patchUI({ keys: [{ l: 'r', p: 'x', f: 48 }], cels: [{ l: 's', f: 12 }] });
    beginEdit();
    const sc = workingProject().scenes.main;
    sc.layers = sc.layers.filter((l) => !['r', 's'].includes(l.id));
    sc.n = 12;
    sc.work = [34, 144];
    commitEdit();
    expect(selectScene(get()).work).toEqual([11, 12]);
    expect(get().ui).toMatchObject({ frame: 11, keys: [], cels: [], sel: ['cam'] });
  });
  it('bounds history, isolates instances and replaces projects without losing bindings', () => {
    const first = createEditorStore(newProject()).getState;
    const second = createEditorStore(newProject()).getState;
    const { beginEdit, commitEdit, workingProject, replace, patchUI } = first();
    for (let i = 0; i < 104; i++) {
      beginEdit();
      workingProject().name = String(i);
      commitEdit();
    }
    expect(first().undoStack).toHaveLength(100);
    expect(second().project.name).toBe('Untitled');
    patchUI({ shortcutMap: { Play: 'P' } });
    replace(buildShowcase(), 'missing-scene', 48);
    expect(first().undoStack).toHaveLength(0);
    expect(first().ui).toMatchObject({ scene: 'main', shortcutMap: { Play: 'P' } });
    expect(first().dirty).toBe(false);
  });
});
