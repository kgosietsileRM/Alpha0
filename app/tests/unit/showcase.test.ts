import { describe, expect, it } from 'vitest';
import { validateDoc } from '@/engine/io';
import { val } from '@/model/interpolate';
import { copy } from '@/model/math';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { validateGraph, type GraphLayer } from '@/nodes/graph';
import { clearNodeCache } from '@/nodes/runtime';
import { buildShowcase } from '@/showcase/showcase';

const project = buildShowcase();
const byName = (name: string) => Object.values(project.scenes).find((s) => s.name === name)!;

describe('Aurora showcase project', () => {
  it('is a valid project file with the Finale as root', () => {
    expect(project.root).toBe('main');
    expect(project.scenes.main.name).toBe('Finale');
    expect(() => validateDoc(copy(project))).not.toThrow();
  });
  it('has five acts plus the rigged koi source, all reachable as compositions', () => {
    const names = Object.values(project.scenes).map((s) => s.name);
    for (const n of ['01 · Dawn Title', '02 · Fox Run', '03 · Koi Pond', '04 · Orbit Plaza · 3D', '05 · Node Playground', 'Koi · Source'])
      expect(names).toContain(n);
    const finale = project.scenes.main;
    const comps = finale.layers.filter((l) => l.type === 'comp');
    expect(comps).toHaveLength(5);
    for (const c of comps) expect(project.scenes[c.child!]).toBeDefined();
    expect(comps[0].in).toBe(0);
    expect(comps[4].out).toBe(624);
  });
  it('animates the fox across its scene with cycling drawings', () => {
    const fox = byName('02 · Fox Run');
    const l = fox.layers.find((x) => x.name === 'Fox')!;
    expect(l.cels!.length).toBeGreaterThan(40);
    expect(val(l, 'x', 0, fox)).toBeLessThan(val(l, 'x', 143, fox) );
    const ribbon = fox.layers.find((x) => x.name === 'Ribbon')!;
    expect(ribbon.parent).toBe(l.id);
    expect(ribbon.props.rot.link).toMatchObject({ id: l.id, k: 'rot', delay: 6 });
  });
  it('rigs the koi with bones, cutout parts, poses and instance controls', () => {
    const source = byName('Koi · Source');
    const rig = source.layers.find((l) => l.skeleton)!;
    expect(rig.skeleton!.bones.map((b) => b.name)).toEqual(['Body', 'Tail']);
    expect(rig.skeleton!.loop).toBeDefined();
    expect(rig.skeleton!.poses?.map((p) => p.name)).toEqual(['Glide', 'Sway']);
    expect(source.character!.controls.map((c) => c.kind)).toEqual(['Slider', 'Variants', 'Switch', 'Slider']);
    const pond = byName('03 · Koi Pond');
    const instances = pond.layers.filter((l) => l.type === 'comp' && l.child === source.id);
    expect(instances).toHaveLength(2);
  });
  it('drives the star with a valid node graph that evaluates cleanly over time', () => {
    const sc = byName('05 · Node Playground');
    const group = sc.layers.find((l) => l.nodeGraph)!;
    expect(() => validateGraph(group.nodeGraph!)).not.toThrow();
    expect(group.nodeGraph!.frames).toHaveLength(2);
    const star = sc.layers.find((l) => l.name.startsWith('Star'))!;
    const at = (f: number) => evaluateGraph(compileGraph(sc, group as GraphLayer), f, { read: () => 1, peak: () => 0 });
    const a0 = at(0),
      a72 = at(72);
    expect(a0.issues.size).toBe(0);
    clearNodeCache();
    expect(val(star, 'x', 0, sc)).not.toBe(val(star, 'x', 72, sc));
    expect(val(star, 'sx', 10, sc)).not.toBe(val(star, 'sx', 18, sc));
    expect(a72.drivers.some((d) => d.layer === star.id && d.key === 'x')).toBe(true);
  });
  it('stages the 3D plaza with a moving camera, lights and saved views', () => {
    const sc = byName('04 · Orbit Plaza · 3D');
    const cam = sc.layers.find((l) => l.type === 'camera')!;
    expect(cam.space?.role).toBe('Camera');
    expect(cam.props.x.keys.length).toBeGreaterThan(1);
    expect(sc.layers.some((l) => l.type === 'environment')).toBe(true);
    expect(sc.layers.filter((l) => l.type === 'light')).toHaveLength(2);
    expect(sc.views?.map((v) => v.name)).toEqual(['Opening wide', 'Orbit pass', 'Pullback']);
  });
  it('keeps materials, story and synthesized tones in the project', () => {
    expect(project.materials?.map((m) => m.name)).toEqual(['Aurora copper', 'Aurora neon']);
    expect(project.story?.shots).toHaveLength(5);
    expect(project.media.filter((m) => m.tone)).toHaveLength(3);
  });
});
