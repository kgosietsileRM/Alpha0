import { describe, expect, it } from 'vitest';
import * as icons from '@/components/icons';
import { mixAudio, waveSource } from '@/engine/audio';
import { sources } from '@/engine/compositor';
import { baseValue, val } from '@/model/interpolate';
import { copy } from '@/model/math';
import { insertKey } from '@/model/tracks';
import { bakeRange, bakeTargets, restoreChannel } from '@/nodes/bake';
import { catalog, categories, nodeKinds, portColors } from '@/nodes/catalog';
import { shaderNodes } from '@/surface/shaderNodes';
import { surfaceNodes } from '@/surface/nodes';
import { mediaNodes } from '@/reel/nodes';
import { fieldNodes } from '@/nodes/fieldCatalog';
import { rigNodes } from '@/nodes/rigCatalog';
import { drawingNodes } from '@/nodes/draw/catalog';
import { spaceNodes } from '@/nodes/spaceCatalog';
import { audioNodes, fluidNodes, physicsNodes, volumeNodes } from '@/nodes/dynamicsCatalog';
import { arrayNodes, convertNodes, mathExtNodes, vectorFxNodes } from '@/nodes/nodeExtCatalog';
import {
  arrayGenNodes,
  convert2Nodes,
  fieldExtNodes,
  flowNodes,
  mathExt2Nodes,
  measureNodes,
  vectorFx2Nodes,
} from '@/nodes/nodeExt2Catalog';
import { asPicture, compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { objectSignal } from '@/nodes/fields';
import { domain, flowAt, flowGrid } from '@/nodes/flowSolver';
import { connect, validateGraph } from '@/nodes/graph';
import { recipe as preset, recipes } from '@/nodes/recipes';
import { clearNodeCache, sampleAudioGraph } from '@/nodes/runtime';
import type { GraphResult, GraphNode, NodeSpec } from '@/nodes/types';
import { densityAt } from '@/nodes/volume';
import { fixture } from './nodeFixture';

const get = (r: GraphResult, n: GraphNode) => r.values.get(n.id)!;
const volume = (r: GraphResult, n: GraphNode) => objectSignal(get(r, n).volume, 'volume')!;
const flow = (r: GraphResult, n: GraphNode) => objectSignal(get(r, n).fluid, 'fluid')!;
const geometry = (r: GraphResult, n: GraphNode, key = 'geometry') =>
  objectSignal(get(r, n)[key], 'geometry')!;
const raster = (r: GraphResult, n: GraphNode) => asPicture(get(r, n).image)!.parts[0].raster!;
const bytes = (pixels: Uint8ClampedArray) => Buffer.from(pixels);
const alpha = (pixels: Uint8ClampedArray) => pixels.reduce((v, p, i) => (i % 4 === 3 ? v + p : v), 0);

describe('field nodes, sockets and document data', () => {
  it('registers distinct nodes with complete icons, controls, socket colors and bindings', () => {
    const count = (name: string) => nodeKinds.filter((k) => catalog[k].category === name).length;
    expect(nodeKinds.length).toBe(641);
    // Exact-duplicate aliases stay evaluable for saved projects but leave
    // the library: their canonical twins (text, ref, constColor, member3D)
    // are the ones offered in Add Node.
    for (const k of ['constString', 'constLayer', 'color', 'constObject']) {
      const spec = (catalog as Record<string, NodeSpec>)[k];
      expect(spec?.hidden, k).toBe(true);
      expect(nodeKinds as string[], k).not.toContain(k);
      expect(spec, k).toBeDefined();
    }
    // Long port lists are grouped into card sections by the registry in
    // catalog.ts (plus spec-side sections on reordered outputs).
    const sectionOf = (kind: string, id: string) =>
      (catalog as Record<string, NodeSpec>)[kind].inputs.find((p) => p.id === id)?.section;
    const outputSectionOf = (kind: string, id: string) =>
      (catalog as Record<string, NodeSpec>)[kind].outputs.find((p) => p.id === id)?.section;
    expect(sectionOf('rigid', 'position')).toBe('Motion');
    expect(sectionOf('rope', 'length')).toBe('Chain');
    expect(sectionOf('softBody', 'radius')).toBe('Body');
    expect(sectionOf('collider', 'bounce')).toBe('Bounce');
    expect(sectionOf('inflow', 'rate')).toBe('Jet');
    expect(sectionOf('fluidSolver', 'swirl')).toBe('Flow');
    expect(sectionOf('ocean', 'chop')).toBe('Waves');
    expect(sectionOf('foam', 'count')).toBe('Foam');
    expect(sectionOf('volumeTransform', 'ry')).toBe('Rotation');
    expect(sectionOf('effector3D', 'dx')).toBe('Move');
    expect(sectionOf('effector3D', 'radius')).toBe('Reach');
    expect(sectionOf('materialMaps', 'base')).toBe('Maps');
    expect(sectionOf('surfaceLamp', 'power')).toBe('Light');
    expect(sectionOf('object3D', 'wide3')).toBe('Size');
    expect(sectionOf('handheld3D', 'pan')).toBe('Drift');
    expect(sectionOf('world3D', 'fog3')).toBe('Atmosphere');
    expect(sectionOf('rigLink2', 'endX')).toBe('End');
    expect(sectionOf('checkerMap', 'cells')).toBe('Pattern');
    expect(sectionOf('noiseMap', 'seed')).toBe('Noise');
    expect(sectionOf('gradeMap', 'gamma')).toBe('Levels');
    expect(outputSectionOf('measure3D', 'position')).toBe('Position');
    expect(outputSectionOf('measure3D', 'rotation')).toBe('Rotation');
    expect(outputSectionOf('measure3D', 'scale')).toBe('Scale');
    expect(outputSectionOf('measure3D', 'x')).toBe('Position');
    expect(count('Material')).toBe(66);
    expect([count('Audio'), count('Video & Image')]).toEqual([33, 49]);
    expect(count('Rig')).toBe(32);
    expect(count('Create')).toBe(168);
    expect(Object.keys(categories)).toHaveLength(13);
    expect([count('Simulate'), count('Vector FX'), count('Math'), count('Flow & Time')]).toEqual([52, 89, 58, 32]);
    for (const k of nodeKinds) {
      const spec = catalog[k];
      expect(icons, spec.title).toHaveProperty(spec.icon);
      for (const rows of [[...spec.controls, ...spec.inputs], spec.outputs]) {
        expect(new Set(rows.map((p) => p.id)).size, k).toBe(rows.length);
      }
      for (const port of [...spec.inputs, ...spec.outputs])
        expect(portColors[port.type]).toMatch(/^#[\da-f]{6}$/i);
    }
    for (const [, icon] of Object.values(recipes)) expect(icons).toHaveProperty(icon);
  });
  it('catalog sources register disjoint kind ids that survive the merge (plan 0.4)', () => {
    // The catalog object spreads ~20 family sources; a duplicate id would
    // silently overwrite one kind with another. Pin disjointness and that
    // every source spec reaches the merged catalog by reference.
    const sources: Record<string, Record<string, unknown>> = {
      shaderNodes, fieldNodes, surfaceNodes, mediaNodes, rigNodes, drawingNodes, spaceNodes,
      physicsNodes, fluidNodes, volumeNodes, audioNodes, arrayNodes, convertNodes,
      mathExtNodes, vectorFxNodes, arrayGenNodes, convert2Nodes, fieldExtNodes, flowNodes,
      mathExt2Nodes, measureNodes, vectorFx2Nodes,
    };
    const seen = new Map<string, string>();
    const merged = catalog as Record<string, unknown>;
    for (const [name, obj] of Object.entries(sources))
      for (const [k, spec] of Object.entries(obj)) {
        expect(seen.has(k), `${k} registered by both ${seen.get(k)} and ${name}`).toBe(false);
        seen.set(k, name);
        expect(merged[k], `${k} from ${name} lost in catalog merge`).toBe(spec);
      }
  });
  it('rejects mismatched field links, cycles and embedded solver data, and bounds chains', () => {
    const { node, wire, graph, at } = fixture();
    const wind = node('wind'),
      input = node('inflow'),
      volume = node('volumeOut');
    expect(connect(graph, { from: wind.id, output: 'force', to: input.id, input: 'fluid' })).toMatch(
      /force to fluid/
    );
    expect(connect(graph, { from: input.id, output: 'fluid', to: volume.id, input: 'volume' })).toMatch(
      /fluid to volume/
    );
    let prev = wind;
    for (let i = 0; i < 12; i++) {
      const next = node('wind');
      wire(prev, 'force', next, 'force');
      prev = next;
    }
    expect(connect(graph, { from: prev.id, output: 'force', to: wind.id, input: 'force' })).toMatch(/cycle/);
    let jet = input;
    for (let i = 0; i < 8; i++) {
      const next = node('inflow');
      wire(jet, 'fluid', next, 'fluid');
      jet = next;
    }
    const shape = Array.from({ length: 8 }, () => node('volumeSphere', { detail: 10000 }));
    const r = at(6);
    expect(r.issues.get(prev.id)).toMatch(/12 forces/);
    expect(r.issues.get(jet.id)).toMatch(/eight inflows/);
    expect(r.issues.get(shape.at(-1)!.id)).toMatch(/voxels/);
    expect(objectSignal(get(r, shape[0]).volume, 'volume')?.size).toBe(60);
    expect(() => validateGraph(copy(graph))).not.toThrow();
    input.values.fluid = 2;
    expect(() => validateGraph(graph)).toThrow();
    delete input.values.fluid;
    shape[0].values.grid = 10;
    expect(() => validateGraph(graph)).toThrow();
  });
});

describe('physics signals and live drivers', () => {
  it('accumulates directional, damping and radial fields in an immutable chain', () => {
    const { node, wire, at } = fixture();
    const wind = node('wind', { strength: 100, gust: 0 }),
      drag = node('dragField', { drag: 1, friction: 0 }),
      pull = node('attractor', { radius: 200, strength: 80 }),
      spin = node('vortex', { radius: 200, strength: 60, pull: 0 }),
      wall = node('collider', { y: 0 }),
      sample = node('sampleForce', { x: 100, y: 0, vx: 10 });
    const fields = [wind, drag, pull, spin, wall, sample];
    for (let i = 1; i < fields.length; i++) wire(fields[i - 1], 'force', fields[i], 'force');
    const r = at(0);
    expect(objectSignal(get(r, wind).force, 'force')?.fields).toHaveLength(1);
    expect(objectSignal(get(r, wall).force, 'force')?.fields).toHaveLength(5);
    expect(get(r, sample)).toMatchObject({ ax: 50, ay: 30, hit: 1 });
    expect(get(r, sample).value).toBeCloseTo(Math.hypot(50, 30));
    expect(geometry(r, wall).paths[0].closed).toBe(false);
  });
  it('resolves floor contact without penetrating, honors mass and fixed time, and bakes Add to the original keys', () => {
    const { sc, l, group, at, node, wire } = fixture('shape');
    insertKey(l, 'y', 0, 100, 'Linear');
    insertKey(l, 'y', 72, 172, 'Linear');
    const original = copy(l.props.y);
    const wind = node('wind', { strength: 60, gust: 0 }),
      floor = node('collider', { y: 100, bounce: 0.5, friction: 0 });
    const ball = node('rigid', { radius: 10, y: 0, gravity: 0, mass: 2, vx: 0, vy: 180 });
    wire(wind, 'force', floor, 'force');
    wire(floor, 'force', ball, 'force');
    const set = node('set', { layer: l.id, key: 'y', mode: 'Add' });
    wire(ball, 'y', set, 'value');
    const fixed = node('rigid', { gravity: 0, y: 5, vx: 0, vy: 12 });
    wire(node('value', { number: 1.5 }), 'value', fixed, 'time');
    const hit = at(12);
    expect(get(hit, ball)).toMatchObject({ hit: 1, vy: -90, y: 90 });
    expect(get(hit, ball).vx).toBeCloseTo(15);
    expect(get(at(50), fixed).y).toBeCloseTo(23);
    expect(get(at(13), ball).y).toBeLessThan(90);
    expect(val(l, 'y', 12, sc)).toBe(202);
    expect(baseValue(l, 'y', 12, sc)).toBe(112);
    expect(bakeRange(sc, bakeTargets(sc, group, 12), 10, 14)).toBe(5);
    group.nodeGraph.disabled = true;
    clearNodeCache();
    expect(val(l, 'y', 12, sc)).toBe(202);
    restoreChannel(l, 'y');
    expect(l.props.y).toEqual(original);
  });
  it('resolves solid circles, boxes and containing bounds, including a contact pulse', () => {
    for (const shape of ['Circle', 'Box', 'Bounds']) {
      const { node, wire, at } = fixture();
      const wall = node('collider', { shape, width: 100, height: 100, y: 0, bounce: 1 }),
        bound = shape === 'Bounds';
      const ball = node('rigid', {
        x: bound ? 39 : 61,
        vx: bound ? 96 : -96,
        vy: 0,
        y: 0,
        radius: 10,
        gravity: 0,
      });
      wire(wall, 'force', ball, 'force');
      const r = at(1);
      expect(get(r, ball)).toMatchObject({ hit: 1, vx: bound ? -96 : 96, x: bound ? 37 : 63 });
      expect(geometry(r, wall).paths[0].closed).toBe(true);
    }
  });
  it('replays cloth pins, a hanging rope, a soft ring and seeded particle trails after seeking out of order', () => {
    const { node, wire, at } = fixture();
    const wind = node('turbulence', { seed: 6, strength: 170 }),
      wall = node('collider', { y: 160 });
    wire(wind, 'force', wall, 'force');
    const cloth = node('cloth'),
      rope = node('rope', { pin: 'Both ends' }),
      ring = node('softBody'),
      dots = node('particles', { count: 25 }),
      burst = node('particles', { mode: 'Burst', life: 1 });
    for (const n of [cloth, rope, ring, dots, burst]) wire(wall, 'force', n, 'force');
    wire(burst, 'geometry', node('geometryOut'), 'geometry');
    const later = at(47);
    const grid = geometry(later, cloth).paths;
    expect(grid).toHaveLength(21);
    expect(grid[0].points[0]).toEqual([-190, -105]);
    expect(grid[0].points.at(-1)).toEqual([190, -105]);
    expect(geometry(later, cloth, 'outline').paths[0].closed).toBe(true);
    const points = geometry(later, rope).paths[0].points;
    expect(points).toHaveLength(19);
    expect(points[0]).toEqual([-112.5, 0]);
    expect(points.at(-1)![0]).toBeCloseTo(112.5);
    expect(geometry(later, ring).paths[0].points.every(([, y]) => y <= 160)).toBe(true);
    expect(geometry(later, dots, 'trails').paths).toHaveLength(25);
    expect(get(later, burst).count).toBe(0);
    expect(get(at(0), burst).count).toBe(52);
    expect(later.issues.size).toBe(0);
    expect(geometry(at(3), dots)).not.toEqual(geometry(later, dots));
    clearNodeCache();
    at(62);
    at(17);
    for (const n of [cloth, rope, ring, dots]) expect(get(at(47), n)).toEqual(get(later, n));
  });
  it('estimates motion from a source and follows a curve without reading its own writes', () => {
    const { node, wire, at, sc, l } = fixture();
    insertKey(l, 'x', 0, 5, 'Linear');
    insertKey(l, 'x', 90, 185, 'Linear');
    const ref = node('ref', { layer: l.id }),
      velocity = node('velocity'),
      follow = node('follow', { layer: l.id, delay: 5 });
    wire(ref, 'layer', velocity, 'layer');
    wire(follow, 'x', node('set', { key: 'x', layer: l.id }), 'value');
    const r = at(41);
    expect(get(r, velocity)).toMatchObject({ vx: 48, vy: 0, ax: 0, ay: 0, speed: 48, angle: 0 });
    expect(get(r, follow).dx).toBeLessThan(-9);
    expect(get(r, follow).x).toBeGreaterThan(55);
    expect(val(l, 'x', 41, sc)).toBe(get(r, follow).x);
    expect(baseValue(l, 'x', 41, sc)).toBe(87);
  });
});

describe('fluid domains and procedural water', () => {
  it('transports dye, samples the velocity, couples physics and respects a solid obstacle', () => {
    const { node, wire, at } = fixture();
    const box = node('fluidDomain', { resolution: 50, width: 500, height: 300 }),
      jet = node('inflow', { x: -130, y: 0, vx: 98, vy: 0, radius: 45 });
    const block = node('fluidObstacle', { width: 80 }),
      lift = node('buoyancy'),
      wind = node('wind', { strength: 72, gust: 0 }),
      apply = node('flowForce'),
      solve = node('fluidSolver'),
      sample = node('flowSample', { x: -130 }),
      lines = node('streamlines');
    const chain = [box, jet, block, lift, apply, solve, sample];
    for (let i = 1; i < chain.length; i++) wire(chain[i - 1], 'fluid', chain[i], 'fluid');
    wire(wind, 'force', apply, 'force');
    wire(solve, 'fluid', lines, 'fluid');
    const r = at(32),
      initial = at(0),
      f = flow(r, solve);
    expect(f.recipe).toMatchObject({ cols: 50, rows: 30, lift: 210 });
    expect(flow(r, box).recipe.sources).toHaveLength(0);
    expect(flow(r, jet).recipe.fields).toHaveLength(0);
    expect(f.recipe.fields).toHaveLength(2);
    expect(flowAt(f, 0, 0)).toEqual({ density: 0, vx: 0, vy: 0 });
    expect(flowAt(f, 400, 0)).toEqual({ density: 0, vx: 0, vy: 0 });
    expect(geometry(r, block).paths[0].closed).toBe(true);
    expect(geometry(r, lines).paths.length).toBeGreaterThan(3);
    expect(get(r, sample).speed).toBeGreaterThan(1);
    expect(get(r, sample).density).toBeGreaterThan(0.02);
    const away = (data: Float32Array) => data.filter((_, k) => k % 50 > 16).reduce((a, b) => a + b, 0);
    expect(away(flowGrid(f).dye)).toBeGreaterThan(away(flowGrid(flow(initial, solve)).dye));
  });
  it('matches checkpoints, interpolation, backward seeks and a cold simulation with the same recipe', () => {
    const { sc, group } = fixture();
    group.nodeGraph = preset('vortex', [], '');
    const program = compileGraph(sc, group);
    const read = (frame: number) => evaluateGraph(program, frame, { read: () => 0 });
    const solver = group.nodeGraph.nodes.find((n) => n.kind === 'fluidSolver')!;
    const image = (frame: number) => bytes(read(frame).images[0].parts[0].raster!.pixels());
    const at48 = image(48);
    expect(alpha(read(48).images[0].parts[0].raster!.pixels())).toBeGreaterThan(40000);
    expect(at48.equals(image(119))).toBe(false);
    image(0);
    image(6);
    image(66);
    expect(at48.equals(image(48))).toBe(true);
    for (let i = 0; i < 6; i++) flowGrid({ type: 'fluid', time: 0.1, recipe: domain(80 + i, 40, 24) });
    image(76);
    image(24);
    expect(at48.equals(image(48))).toBe(true);
    const f = flow(read(21), solver),
      recipe = { ...f.recipe, speed: 1 };
    const a = flowGrid({ ...f, recipe, time: 1.2 }),
      b = flowGrid({ ...f, recipe, time: 1.25 }),
      c = flowGrid({ ...f, recipe, time: 1.225 });
    const at = b.dye.findIndex((v, k) => Math.abs(a.dye[k] - v) > 0.01);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(c.dye[at]).toBeCloseTo((a.dye[at] + b.dye[at]) * 0.5, 5);
  });
  it('applies Loop, Hold and Ping-pong to dye and the animated volume lifted from it', () => {
    const { node, wire, at } = fixture();
    const jet = node('inflow');
    const pairs = [
      ['Loop', 6, 30],
      ['Hold', 24, 45],
      ['Ping-pong', 15, 33],
    ] as const;
    const taps = pairs.map(([mode]) => {
      const solve = node('fluidSolver', { duration: 1, mode }),
        lift = node('fluidVolume', { detail: 19 }),
        out = node('volumeOut');
      wire(jet, 'fluid', solve, 'fluid');
      wire(solve, 'fluid', lift, 'fluid');
      wire(lift, 'volume', out, 'volume');
      return out;
    });
    pairs.forEach(([, a, b], i) => {
      const p = raster(at(a), taps[i]).pixels();
      expect(alpha(p)).toBeGreaterThan(1000);
      expect(bytes(p).equals(bytes(raster(at(b), taps[i]).pixels()))).toBe(true);
    });
  });
  it('handles cold starts, drains and disabled routes, and passes all fluid styles into picture filters', () => {
    const { node, wire, at } = fixture();
    const jet = node('inflow', { mode: 'Burst', x: 0, y: 0, vx: 0, vy: 0 }),
      drain = node('inflow', { mode: 'Drain', x: 0, y: 0, rate: 50 });
    wire(jet, 'fluid', drain, 'fluid');
    const spin = node('fluidVortex');
    wire(jet, 'fluid', spin, 'fluid');
    const styles = ['Ink', 'Water', 'Mist', 'Velocity'].map((style) => {
      const out = node('fluidOut', { style, route: 'Image only' });
      wire(spin, 'fluid', out, 'fluid');
      return out;
    });
    const filter = node('filter');
    wire(styles[1], 'image', filter, 'image');
    wire(filter, 'image', node('imageOut'), 'image');
    const r = at(3);
    expect(flowAt(flow(r, drain), 0, 0).density).toBeLessThan(flowAt(flow(r, jet), 0, 0).density);
    expect(r.images).toHaveLength(1);
    expect(r.images[0].parts[0].filters).toHaveLength(1);
    const signatures = styles.map((n) => {
      const surface = raster(r, n),
        p = surface.pixels();
      expect(surface.pixels()).toBe(p);
      expect(alpha(p)).toBeGreaterThan(500);
      return bytes(p).toString('base64');
    });
    expect(new Set(signatures).size).toBe(4);
  });
  it('returns matching wave heights at the crest, foam, expanding ripples, splash droplets and impacts', () => {
    const { node, wire, at } = fixture();
    const wave = node('ocean'),
      foam = node('foam', { count: 12 }),
      rings = node('ripples'),
      splash = node('splash');
    wire(wave, 'crest', foam, 'geometry');
    const r = at(5);
    expect(geometry(r, wave, 'crest').paths[0].points[192]).toEqual([0, get(r, wave).y]);
    expect(geometry(r, wave).paths[0].closed).toBe(true);
    expect(geometry(r, foam).paths).toHaveLength(12);
    expect(geometry(r, rings).paths).toHaveLength(5);
    expect(get(at(0), splash).pulse).toBe(1);
    expect(get(r, splash).pulse).toBe(0);
    expect(geometry(r, splash).paths.length).toBeGreaterThan(5);
    expect(geometry(r, splash, 'rings').paths.length).toBeGreaterThan(0);
    expect(get(at(7), wave).angle).not.toBe(get(r, wave).angle);
  });
});

describe('density grids, cross-sections and projection', () => {
  it('samples a rotated box in world space, combines different resolutions and preserves its inputs', () => {
    const { node, wire, at } = fixture();
    const ball = node('volumeSphere', { detail: 25, radius: 70 }),
      box = node('volumeBox', { detail: 21, width: 200, height: 60, depth: 80 });
    const turn = node('volumeTransform', { rz: 90, x: 30, z: 10 }),
      carve = node('volumeMix', { op: 'Subtract' }),
      probe = node('sampleVolume', { x: 30, y: 25, z: 10 });
    wire(box, 'volume', turn, 'volume');
    wire(ball, 'volume', carve, 'a');
    wire(turn, 'volume', carve, 'b');
    wire(carve, 'volume', probe, 'volume');
    const r = at(11),
      v = volume(r, turn),
      mixed = volume(r, carve);
    expect(v.width).toBeCloseTo(60);
    expect(v.height).toBeCloseTo(200);
    expect(mixed.size).toBe(25);
    expect(densityAt(v, 30, 68, 10)).toBeCloseTo(1);
    expect(densityAt(v, -34, 0, 10)).toBe(0);
    expect(densityAt(mixed, -17, 0, 0)).toBeGreaterThan(0.9);
    expect(get(r, probe).density).toBeLessThan(0.04);
    expect(densityAt(volume(r, ball), 0, 0, 0)).toBeCloseTo(1);
    expect(densityAt(volume(r, box), 1000, 0, 0)).toBe(0);
  });
  it('turns shapes and vertices into density and extracts closed contours, shaded slices and point clouds', () => {
    const { node, wire, at } = fixture();
    const rect = node('rectangle', { width: 100, height: 70 }),
      solid = node('extrudeVolume', { detail: 25 }),
      corners = node('pointsVolume', { detail: 25, radius: 25 }),
      dots = node('volumePoints', { count: 15 });
    wire(rect, 'geometry', solid, 'geometry');
    wire(rect, 'geometry', corners, 'geometry');
    wire(corners, 'volume', dots, 'volume');
    const slices = ['XY', 'XZ', 'YZ'].map((axis) => {
      const cut = node('volumeSlice', { axis });
      wire(solid, 'volume', cut, 'volume');
      return cut;
    });
    const r = at(0);
    expect(densityAt(volume(r, solid), 0, 0, 0)).toBeCloseTo(1);
    expect(densityAt(volume(r, corners), 0, 0, 0)).toBe(0);
    expect(densityAt(volume(r, corners), 50, -35, 0)).toBeGreaterThan(0.8);
    expect(geometry(r, dots).paths).toHaveLength(15);
    for (const cut of slices) {
      const image = raster(r, cut);
      expect(alpha(image.pixels())).toBeGreaterThan(0);
      expect(geometry(r, cut).paths).toHaveLength(1);
      expect(geometry(r, cut).paths[0].closed).toBe(true);
    }
    expect(r.images).toHaveLength(0);
  });
  it('modifies density, softens in three axes, moves internal noise, and shades without copying the grid', () => {
    const { node, wire, at } = fixture();
    const ball = node('volumeSphere', { detail: 23, radius: 90 }),
      gain = node('volumeDensity', { cutoff: 0, gain: 2 }),
      blur = node('volumeBlur'),
      noise = node('volumeNoise', { mode: 'Displace' }),
      scatter = node('scatter'),
      absorb = node('absorption'),
      glow = node('emission');
    const chain = [ball, gain, blur, noise, scatter, absorb, glow];
    for (let i = 1; i < chain.length; i++) wire(chain[i - 1], 'volume', chain[i], 'volume');
    const taps = [ball, noise, scatter, absorb, glow].map((source) => {
      const out = node('volumeOut', { exposure: 0.6, opacity: 60 });
      wire(source, 'volume', out, 'volume');
      return out;
    });
    const r = at(12);
    expect(densityAt(volume(r, gain), 0, 0, 0)).toBeCloseTo(2);
    expect(densityAt(volume(r, blur), 0, 0, 90)).toBeGreaterThan(densityAt(volume(r, ball), 0, 0, 90));
    expect(volume(r, glow).grid()).toBe(volume(r, noise).grid());
    expect(r.images).toHaveLength(5);
    const base = raster(r, taps[0]),
      pixels = base.pixels();
    expect(pixels.length).toBe(base.cols * base.rows * 4);
    expect(pixels[3]).toBe(0);
    expect(pixels[((base.cols * base.rows - 1) / 2) * 4 + 3]).toBeGreaterThan(100);
    expect(pixels.every((v, i) => i % 4 !== 3 || v <= 153)).toBe(true);
    const shots = taps.map((n) => bytes(raster(r, n).pixels()).toString('base64'));
    expect(new Set(shots).size).toBe(5);
    expect(shots[1]).not.toBe(bytes(raster(at(23), taps[1]).pixels()).toString('base64'));
  });
  it('reconstructs animated clouds, banks and plumes from JSON with no cached pixels or voxels', () => {
    const { sc, group, graph, node, wire } = fixture();
    const taps = ['Cloud', 'Fog bank', 'Smoke plume'].map((mode) => {
      const cloud = node('cloud', { mode, detail: 24, seed: 37 }),
        carve = node('volumeNoise'),
        out = node('volumeOut');
      wire(cloud, 'volume', carve, 'volume');
      wire(carve, 'volume', out, 'volume');
      return out;
    });
    const json = JSON.stringify(graph),
      read = (f: number) => evaluateGraph(compileGraph(sc, group), f, { read: () => 0 });
    const initial = read(24),
      samples = taps.map((n) => bytes(raster(initial, n).pixels()));
    expect(new Set(samples.map((s) => s.toString('base64'))).size).toBe(3);
    expect(samples[0].equals(bytes(raster(read(32), taps[0]).pixels()))).toBe(false);
    expect(JSON.stringify(graph)).toBe(json);
    group.nodeGraph = JSON.parse(json);
    validateGraph(group.nodeGraph);
    const again = read(24);
    taps.forEach((n, i) => expect(samples[i].equals(bytes(raster(again, n).pixels()))).toBe(true));
  });
});

describe('volume automation and audio graph isolation', () => {
  it('sets gain, fades at scene time and passes a true mute through replacement routing', () => {
    const { sc, l, node, wire, at } = fixture('audio');
    l.src = 'test-fade-track';
    sources[l.src] = waveSource([new Float32Array(8000).fill(0.5)], 2000);
    try {
      const ref = node('ref', { layer: l.id }),
        level = node('fader', { level: 50 }),
        fade = node('fadeAudio', { curve: 'Linear', attack: 1, release: 1, start: 0, end: 3 }),
        out = node('audioOut');
      wire(ref, 'audio', level, 'audio');
      wire(level, 'audio', fade, 'audio');
      wire(fade, 'audio', out, 'audio');
      expect(get(at(12), fade).gain).toBe(0.5);
      expect(get(at(24), fade).gain).toBe(1);
      const samples = mixAudio(sc, 0, 96, 1, 2400)[0];
      expect([0, 12, 24, 48, 60, 72].map((i) => samples[i * 100])).toEqual([0, 0.125, 0.25, 0.25, 0.125, 0]);
      level.values.level = 0;
      clearNodeCache();
      expect(mixAudio(sc, 24, 2, 1, 2400)[1].every((v) => v === 0)).toBe(true);
    } finally {
      delete sources[l.src];
    }
  });
  it('ducks an independent bus, exposes the decibel cut and converts between dB and linear gain', () => {
    const { node, wire, at } = fixture('audio');
    const tone = node('tone', { gain: -12 }),
      key = node('tone', { gain: -4 }),
      duck = node('duck', { threshold: -24, ratio: 2, max: 18 });
    wire(tone, 'audio', duck, 'audio');
    wire(key, 'audio', duck, 'key');
    wire(duck, 'audio', node('audioOut'), 'audio');
    const log = node('decibel', { value: 0.5 }),
      linear = node('decibel', { direction: 'dB to gain' });
    wire(log, 'value', linear, 'value');
    const r = at(10);
    expect(get(r, duck).db).toBeCloseTo(10);
    expect(r.audio[0].parts[0].gain).toBeCloseTo(10 ** (-22 / 20));
    expect(get(r, log).value).toBeCloseTo(-6.0206);
    expect(get(r, linear).value).toBeCloseTo(0.5);
  });
  it('keeps visual solves out of the audio pass while honoring audio drivers with field dependencies', () => {
    const { sc, group, l, node, wire, at } = fixture('audio');
    const cloud = node('cloud'),
      probe = node('sampleVolume'),
      level = node('set', { key: 'level', layer: l.id });
    wire(cloud, 'volume', probe, 'volume');
    wire(probe, 'density', level, 'value');
    wire(node('cloth'), 'geometry', node('geometryOut'), 'geometry');
    wire(node('inflow'), 'fluid', node('fluidOut'), 'fluid');
    expect(compileGraph(sc, group, true).order.map((n) => n.kind)).toEqual(['cloud', 'sampleVolume', 'set']);
    const before = at(20),
      audio = sampleAudioGraph(() => at(20));
    expect(audio.images).toHaveLength(0);
    expect(audio.drivers).toEqual(before.drivers);
    expect(at(20)).toBe(before);
    expect(at(20).images).toHaveLength(2);
  });
});
