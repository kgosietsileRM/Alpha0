import { describe, expect, it } from 'vitest';
import { validateDoc } from '@/engine/io';
import { val } from '@/model/interpolate';
import { copy } from '@/model/math';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { validateGraph, type GraphLayer } from '@/nodes/graph';
import { clearNodeCache } from '@/nodes/runtime';
import { solve } from '@/puppet/kinematics';
import { buildShowcase } from '@/showcase/showcase';

const project = buildShowcase();
const byName = (name: string) => Object.values(project.scenes).find((s) => s.name === name)!;
const rigOf = (sc: ReturnType<typeof byName>, name: string) =>
  sc.layers.find((l) => l.name === name && l.skeleton)!;

describe('Emberfall showcase project', () => {
  it('is a valid project file with the Finale as root', () => {
    expect(project.root).toBe('main');
    expect(project.scenes.main.name).toBe('Finale');
    expect(() => validateDoc(copy(project))).not.toThrow();
  });
  it('has five acts reachable as compositions in a 34-second film', () => {
    const names = Object.values(project.scenes).map((s) => s.name);
    for (const n of ['01 · Dusk Standoff', '02 · First Exchange', '03 · Spirit Clash · 3D', '04 · Storm of Blows', '05 · Final Light'])
      expect(names).toContain(n);
    const comps = project.scenes.main.layers.filter((l) => l.type === 'comp').sort((x, y) => x.in - y.in);
    expect(comps).toHaveLength(5);
    for (const c of comps) expect(project.scenes[c.child!]).toBeDefined();
    expect(comps[0].in).toBe(0);
    expect(comps[4].out).toBe(816);
    expect(project.scenes.main.n).toBe(816);
    // The flat acts are reframed through push-in cameras; act 03 keeps its 3D camera.
    for (const n of ['01', '02', '04', '05']) {
      const sc = Object.values(project.scenes).find((x) => x.name.startsWith(n))!;
      const cam = sc.layers.find((l) => l.type === 'camera' && !l.space)!;
      expect(cam, n).toBeDefined();
      expect(Math.max(...cam.props.zoom.keys.map((k) => k.v)), n).toBeGreaterThanOrEqual(140);
    }
  });
  it('rigs both fighters with bones, cutout parts and named poses', () => {
    const sc = byName('02 · First Exchange');
    for (const name of ['Hero Rig', 'Rival Rig']) {
      const rig = rigOf(sc, name);
      expect(rig.skeleton!.bones.length).toBe(10);
      expect(rig.skeleton!.parts!.length).toBeGreaterThanOrEqual(12);
      expect(rig.skeleton!.poses!.map((p) => p.name)).toEqual(['guard', 'punchF', 'hit']);
      for (const b of rig.skeleton!.bones) {
        const keys = rig.props[`j2_${b.id}_turn`]?.keys ?? [];
        expect(keys.length).toBeGreaterThan(3);
      }
    }
    const rival = rigOf(sc, 'Rival Rig');
    expect(rival.skeleton!.parts!.length).toBeGreaterThan(0);
    const staff = sc.layers.find((l) => l.name === 'Rival · Forearm F')!;
    expect(staff.fx.some((f) => f.id === 'staffGlow')).toBe(true);
  });
  it('solves the hero punch onto its authored hand target', () => {
    const sc = byName('02 · First Exchange');
    const hero = rigOf(sc, 'Hero Rig');
    const f = 10;
    const posed = solve(hero.skeleton!, (k) => val(hero, k, f, sc));
    const elbow = hero.skeleton!.bones.find((b) => b.name === 'Elbow F')!;
    const fore = posed.find((p) => p.bone.id === elbow.id)!;
    // Beat f10: punchF hand offset [132,-116] scaled to the rig proportions
    // (x1.12/x1.1) = [148,-128] (solve works in rig space).
    expect(Math.hypot(fore.b[0] - 148, fore.b[1] + 128)).toBeLessThan(8);
    const knee = hero.skeleton!.bones.find((b) => b.name === 'Knee F')!;
    const shin = posed.find((p) => p.bone.id === knee.id)!;
    expect(Math.hypot(shin.b[0] - 59, shin.b[1] - 196)).toBeLessThan(8);
  });
  it('moves through the acts on keyed roots and bone turns', () => {
    const sc = byName('02 · First Exchange');
    const hero = rigOf(sc, 'Hero Rig');
    expect(val(hero, 'x', 0, sc)).toBeLessThan(val(hero, 'x', 102, sc));
    const sc5 = byName('05 · Final Light');
    const hero5 = rigOf(sc5, 'Hero Rig');
    const torso = hero5.skeleton!.bones.find((b) => b.name === 'Pelvis')!;
    expect(val(hero5, `j2_${torso.id}_turn`, 84, sc5)).not.toBeCloseTo(val(hero5, `j2_${torso.id}_turn`, 0, sc5), 1);
  });
  it('drives speed lines and the aura with valid node graphs', () => {
    const sc2 = byName('02 · First Exchange');
    const fxRig = sc2.layers.find((l) => l.name === 'FX Rig')!;
    expect(fxRig.nodeGraph).toBeDefined();
    expect(() => validateGraph(fxRig.nodeGraph!)).not.toThrow();
    const sc5 = byName('05 · Final Light');
    const aura = sc5.layers.find((l) => l.name === 'Aura pulse')!;
    expect(aura.nodeGraph).toBeDefined();
    expect(() => validateGraph(aura.nodeGraph!)).not.toThrow();
    const at = (f: number) =>
      evaluateGraph(compileGraph(sc5, aura as GraphLayer), f, { read: () => 1, peak: () => 0 });
    expect(at(20).issues.size).toBe(0);
    expect(at(20).drivers.some((d) => d.key === 'sx')).toBe(true);
    const ring = sc5.layers.find((l) => l.name === 'Aura ring 1')!;
    clearNodeCache();
    expect(val(ring, 'sx', 24, sc5)).not.toBe(val(ring, 'sx', 58, sc5));
  });
  it('stages the 3D spirit clash with an orbiting camera and saved views', () => {
    const sc = byName('03 · Spirit Clash · 3D');
    const cam = sc.layers.find((l) => l.type === 'camera')!;
    expect(cam).toBeDefined();
    expect((cam.props.x?.keys?.length ?? 0)).toBeGreaterThan(8);
    expect(sc.views?.map((v) => v.name)).toEqual(['Wide orbit', 'Clash close', 'Pullback']);
    expect(sc.layers.some((l) => l.type === 'light')).toBe(true);
    expect(sc.layers.filter((l) => l.name.includes('spirit')).length).toBe(2);
  });
  it('keeps materials, story, synthesized hits and afterimages', () => {
    expect(project.materials?.map((m) => m.name)).toEqual(['Emberfall copper', 'Emberfall neon']);
    const a1 = byName('01 · Dusk Standoff');
    const sun = a1.layers.find((l) => l.name === 'Sun')!;
    expect(sun.surface?.id).toBe(project.materials![0].id);
    expect(project.story?.shots).toHaveLength(5);
    for (const shot of project.story!.shots) expect(project.scenes[shot.sceneId]).toBeDefined();
    const tones = project.media!.filter((m) => m.type === 'audio');
    expect(tones.length).toBeGreaterThanOrEqual(6);
    const hits = project.scenes.main.layers.filter((l) => l.type === 'audio' && l.name.startsWith('Hit'));
    expect(hits.length).toBeGreaterThanOrEqual(10);
    const a4 = byName('04 · Storm of Blows');
    const ghost = a4.layers.find((l) => l.name.startsWith('Hero echo 1 · Torso'))!;
    expect(ghost).toBeDefined();
    expect(val(ghost, 'opacity', 79, a4)).toBeGreaterThan(20);
    expect(val(ghost, 'opacity', 110, a4)).toBe(0);
  });
});
