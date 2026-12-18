import { describe, expect, it } from 'vitest';
import { mixAudio } from '@/engine/audio';
import { copy } from '@/model/math';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { validateGraph } from '@/nodes/graph';
import { recipe } from '@/nodes/recipes';
import { fixture } from './nodeFixture';

const sample = { read: () => 1, peak: () => 0 };
describe('creative graph starters', () => {
  it('produces audible procedural audio and changes pitch over time', () => {
    const { sc, group } = fixture();
    group.nodeGraph = recipe('soundDesign', [], '', sc);
    validateGraph(group.nodeGraph);
    const at = (f: number) => evaluateGraph(compileGraph(sc, group), f, sample);
    const a = at(0),
      b = at(24);
    expect(a.issues.size).toBe(0);
    expect(a.audio[0].parts).toHaveLength(2);
    expect(a.audio[0].parts[0].frequency).not.toBe(b.audio[0].parts[0].frequency);
    const pcm = mixAudio(sc, 0, 3, 1, 8000)[0];
    expect(Math.max(...pcm.map((v) => Math.abs(v)))).toBeGreaterThan(0.01);
  });
  it('grades a linked source without mutating the source and routes a replacement', () => {
    const { sc, group, l } = fixture();
    const original = copy(l);
    group.nodeGraph = recipe('photoDevelop', [l], l.id, sc);
    const run = () => evaluateGraph(compileGraph(sc, group), 0, sample);
    const result = run();
    expect(result.issues.size).toBe(0);
    expect(result.replaceImage.has(l.id)).toBe(true);
    expect(result.images[0].parts[1].drawing?.sources.mask).toBeDefined();
    expect(result.images[0].parts[1].drawing?.sources.image.parts[0].filters?.map((f) => f.name)).toEqual([
      'Brightness (%)',
      'Contrast (%)',
      'Saturation (%)',
    ]);
    const contrast = group.nodeGraph.nodes.find((n) => n.label === 'Contrast')!;
    contrast.values.amount = 150;
    expect(run().images[0].parts[1].drawing?.sources.image.parts[0].filters?.[1].amount).toBe(150);
    expect(l).toEqual(original);
  });
  it('produces editable repeated vector geometry and changes over time', () => {
    const { sc, group } = fixture();
    group.nodeGraph = recipe('vectorMotion', [], '', sc);
    const run = (f: number) => evaluateGraph(compileGraph(sc, group), f, sample);
    const a = run(0),
      b = run(15);
    expect(a.issues.size).toBe(0);
    const first = a.images[0].parts[0].geometry!;
    const later = b.images[0].parts[0].geometry!;
    expect(first.paths.length).toBe(8);
    const deformation = group.nodeGraph.nodes.find((n) => n.label === 'Deformation amount')!;
    deformation.values.b = 0;
    expect(run(0).images[0].parts[0].geometry!.paths[0].points).not.toEqual(first.paths[0].points);
    expect(first.paths[0].points).not.toEqual(later.paths[0].points);
  });
});
