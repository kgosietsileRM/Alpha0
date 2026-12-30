import { buildShowcase } from '@/showcase/showcase';
import { describe, expect, it } from 'vitest';
import { copy } from '@/model/math';
import { blankGraph, createNode, validateGraph } from '@/nodes/graph';
import { installSpace } from '@/space/data';
import { histogram, normals, isolate, packScalar } from '@/surface/channels';
import { softbox, rigLamps, rigs, swivel } from '@/surface/lighting';
import { finishGrade } from '@/surface/collection';
import { layered, recipes } from '@/surface/coats';
import { swatches, ids } from '@/surface/model';
import { grades, applyGrade, addPattern, updateDraft } from '@/surface/looks';
import { directXNormal, textureSetup } from '@/nodes/textures';
import { step, studyBlock, missingMaps, type Steps, type Session } from '@/surface/shaderDraft';
import { fixture } from './nodeFixture';

function bytes(values: number[]) {
  return new Uint8ClampedArray(values);
}
describe('Material Studio · tile tools', () => {
  it('bins luminance by coverage, not black padding, and reports empty layers', () => {
    const stats = histogram(bytes([0, 0, 0, 0, 255, 255, 255, 255, 64, 64, 64, 128]));
    expect(stats).toMatchObject({ low: 64, high: 255, average: 191, coverage: 50 });
    expect(stats.bins[63]).toBe(1);
    expect(stats.bins[16]).toBeCloseTo(0.5);
    expect(histogram(bytes([128, 0, 0, 0]))).toMatchObject({ low: 0, high: 0, average: 0, coverage: 0 });
  });
  it('reveals alpha holes, reads each component and never changes RGBA in regular mode', () => {
    const raw = [32, 16, 0, 128, 0, 0, 0, 0];
    for (const [i, pass] of (['Red', 'Green', 'Blue', 'Alpha', 'Luminance'] as const).entries()) {
      const a = bytes(raw),
        n = [32, 16, 0, 128, 18][i];
      isolate(a, pass);
      expect([...a]).toEqual([n, n, n, 255, 0, 0, 0, 255]);
    }
    const same = bytes(raw);
    isolate(same, 'RGBA');
    expect([...same]).toEqual(raw);
  });
  it('wraps the Sobel stencil and preserves handedness when switching normal formats', () => {
    const rows = bytes(
      Array.from({ length: 16 }, (_, i) => {
        const t = (i >> 2) * 70 + (i % 4) * 10;
        return [t, t, t, 255];
      }).flat()
    );
    const up = rows.slice(),
      down = rows.slice(),
      inv = rows.slice(),
      flat = rows.slice();
    normals(up, 4, 2, false);
    normals(down, 4, 2, true);
    normals(inv, 4, -2, false);
    normals(flat, 4, 0, false);
    expect(up[20]).toBeLessThan(128);
    expect(up[21]).toBeGreaterThan(128);
    expect(up[1]).toBeLessThan(128);
    expect(up[0]).toBeGreaterThan(128);
    for (let j = 0; j < up.length; j += 4) {
      expect(up[j + 1] + down[j + 1]).toBe(256);
      expect(up[j]).toBe(down[j]);
      expect(up[j] + inv[j]).toBe(256);
      expect(up[j + 2]).toBe(down[j + 2]);
      expect([...flat.slice(j, j + 4)]).toEqual([128, 128, 255, 255]);
    }
  });
  it('packs occlusion/roughness/metalness with fallback values, opacity, strength and playhead biases', () => {
    const d = bytes(Array(8).fill(0)),
      a = bytes([0, 0, 0, 255, 255, 255, 255, 0]);
    packScalar(d, 0, a, 50);
    packScalar(d, 1, a, 100, -3);
    packScalar(d, 2, undefined, 80, 20);
    expect([...d]).toEqual([128, 8, 51, 255, 255, 133, 51, 255]);
  });
});

describe('Material Studio · library and preview', () => {
  it('builds independent, labelled swatches with complete map stacks', () => {
    expect(new Set([...recipes, ...swatches]).size).toBe(16);
    for (const name of [...recipes, ...swatches]) {
      const a = layered(name),
        b = layered(name);
      expect(a.name).toBe(name);
      expect(a.id).not.toBe(b.id);
      for (const id of ids) expect(a.maps[id]).not.toBe(b.maps[id]);
      if (recipes.some((r) => r === name)) expect(ids.some((id) => a.maps[id].layers?.length)).toBe(true);
    }
  });
  it('saves bounded literal values only, never media, arbitrary properties or graph data', () => {
    const uv = finishGrade('  Blue steel  ', {
      color: '#336688',
      roughness: -2,
      metallic: 320,
      ior: NaN,
      asset: 'id',
      frame: 25,
      label: 'other',
      shading: 'Unknown',
    });
    expect(uv).toEqual({ name: 'Blue steel', sample: '#336688', params: { roughness: 0, metallic: 100 } });
    expect(finishGrade('Violet', { color: 'not color' })).toBeUndefined();
    expect(finishGrade(' ', { color: '#aabbcc' })).toBeUndefined();
  });
  it('restores all factory finishes over a live texture network without disconnecting it', () => {
    const { node, graph } = fixture(),
      n = node('pbrSurface');
    addPattern(graph, n, 'base', 'Wood', true);
    const links = copy(graph.links);
    expect(new Set(grades.map((g) => g.name)).size).toBe(16);
    for (const grade of grades) {
      applyGrade(n, grade);
      const stored = finishGrade(grade.name, n.values)!;
      const test = createNode('pbrSurface');
      applyGrade(test, stored);
      expect(test.values).toEqual(n.values);
      validateGraph(graph);
      expect(graph.links).toEqual(links);
    }
  });
  it('limits elevation and wraps azimuth independently for every two-lamp rig', () => {
    for (const name of Object.keys(rigs) as (keyof typeof rigs)[]) {
      const rig = { ...softbox, name };
      expect(rigLamps(rig)[0].color).toBe(rigs[name].key);
      expect(rigLamps(rig)[1].color).toBe(rigs[name].fill);
      expect(swivel(rig, 3600, 920, 310)).toMatchObject({ angle: softbox.angle, height: 3 });
      expect(swivel(rig, 0, -9900, 100)).toMatchObject({ angle: softbox.angle, height: 88 });
    }
  });
});
function session() {
  const p = buildShowcase(),
    { sc, l, group, graph, node } = fixture('shape');
  installSpace(l, sc, { role: 'Block', shape: 'Sphere' });
  p.scenes[sc.id] = sc;
  const mat = node('pbrSurface');
  const s: Session = {
    owner: copy(group),
    node: mat.id,
    create: false,
    target: l.id,
    title: 'Sphere',
    scene: sc.id,
    role: 'Block',
    baseline: JSON.stringify(graph),
  };
  return { p, sc, l, s, group, graph, mat };
}
describe('Material Studio · isolated draft', () => {
  it('caps local history, keeps a stable baseline for undo and drops the redo branch on a fork', () => {
    const initial = blankGraph();
    let a: Steps = { before: [], current: initial, after: [] };
    expect(step(a, 'back')).toBe(a);
    a = step(a, copy(initial));
    const b = step(a, 'back');
    expect(b.current).toBe(initial);
    expect(step(b, 'forward').current).toBe(a.current);
    expect(step(b, blankGraph()).after).toHaveLength(0);
    for (let i = 0; i < 45; i++) a = step(a, blankGraph());
    expect(a.before).toHaveLength(32);
  });
  it('permits transforms, renames and unrelated changes but rejects missing or edited material graphs', () => {
    const { p, sc, l, s, group, graph, mat } = session();
    const g = updateDraft(graph, new Set([mat.id]), mat.id, (_, n) => applyGrade(n, grades[2]));
    const block = () => studyBlock(s, p, sc.id, g);
    l.name = 'Egg';
    group.name = 'Finish';
    l.props.x.v = 345;
    expect(block()).toBe('');
    l.lock = true;
    expect(block()).toMatch(/Unlock/);
    l.lock = false;
    expect(studyBlock(s, p, 'other', g)).toMatch(/Return/);
    mat.values.color = '#000011';
    expect(block()).toMatch(/graph changed/);
    group.nodeGraph = copy(s.owner.nodeGraph);
    expect(block()).toBe('');
    sc.layers.splice(sc.layers.indexOf(l), 1);
    expect(block()).toMatch(/target changed/);
    delete p.scenes[sc.id];
    expect(block()).toMatch(/scene was removed/);
  });
  it('does not override a graph created from elsewhere during a fresh study', () => {
    const { p, sc, l, s, graph } = session();
    s.create = true;
    expect(studyBlock(s, p, sc.id, graph)).toMatch(/changed/);
    delete l.folder;
    expect(studyBlock(s, p, sc.id, graph)).toEqual('');
  });
  it('prefers named base color files and recognizes formats before resolution suffixes', () => {
    const { graph, mat } = session();
    const added = textureSetup(
      graph,
      { x: 0, y: 0 },
      mat,
      ['Finish.jpg', 'Stone_BaseColor.png', 'Stone_NRM_DX_2K.png'].map((name, i) => ({
        id: 'img' + i,
        name,
        type: 'image',
      }))
    );
    const images = added.filter((n) => n.kind === 'imageMap');
    expect(images.map((n) => n.values.asset)).toEqual(['img1', 'img2']);
    expect(images[1].values.channel).toEqual('Normal flip Y');
    expect(directXNormal('city_normalGL_4K.png')).toBe(false);
  });
  it('distinguishes pre-existing broken links from sources lost while the study is open', () => {
    const { p, sc, s, graph } = session();
    const image = createNode('imageMap');
    image.values.asset = 'missing';
    graph.nodes.push(image);
    s.owner.nodeGraph = copy(graph);
    s.baseline = JSON.stringify(graph);
    s.missing = missingMaps(graph, p);
    expect(studyBlock(s, p, sc.id, graph)).toBe('');
    p.media.push({ id: 'missing', type: 'image', name: 'Old texture' });
    s.missing = missingMaps(graph, p);
    p.media.pop();
    expect(studyBlock(s, p, sc.id, graph)).toMatch(/texture was removed/);
  });
  it('blocks removed source data except private images owned by this draft', () => {
    const { p, sc, s } = session();
    const graph = copy(s.owner.nodeGraph);
    const image = createNode('imageMap');
    image.values.asset = 'tiles';
    graph.nodes.push(image);
    const buffer = new Map([['tiles', true]]);
    expect(studyBlock(s, p, sc.id, graph)).toMatch(/texture was removed/);
    expect(studyBlock(s, p, sc.id, graph, buffer)).toBe('');
    const link = createNode('libraryMap');
    link.values.material = 'carpet';
    graph.nodes.push(link);
    expect(studyBlock(s, p, sc.id, graph, buffer)).toMatch(/swatch was removed/);
  });
});
