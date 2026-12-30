import { describe, expect, it } from 'vitest';
import { catalog, subcategoryFor } from '@/nodes/catalog';
import { asPicture } from '@/nodes/evaluate';
import { objectSignal } from '@/nodes/fields';
import { classicEffectNames } from '@/nodes/layerEffects';
import { asRig } from '@/nodes/rigFlow';
import type { GraphResult, GraphNode, NodeSpec } from '@/nodes/types';
import { fixture } from './nodeFixture';

const get = (r: GraphResult, n: GraphNode) => r.values.get(n.id)!;
const geoPoints = (r: GraphResult, n: GraphNode) =>
  objectSignal(get(r, n).geometry, 'geometry')!.paths.map((p) => p.points);
const sectionOf = (kind: string, id: string) =>
  (catalog as Record<string, NodeSpec>)[kind].inputs.find((p) => p.id === id)?.section;

describe('whole-vector centre/position inputs', () => {
  it('sim centres take a wired Position vector over their X/Y scalars', () => {
    const { node, wire, at } = fixture();
    const vec = node('vec2Combine', { x: 123, y: -45 });
    const att = node('attractor', { x: 10, y: 20 });
    const vor = node('vortex', { x: 10, y: 20 });
    const col = node('collider', { x: 10, y: 20 });
    // Unwired position ports leave the scalar centre untouched.
    const plain = node('attractor', { x: 10, y: 20 });
    wire(vec, 'result', att, 'position');
    wire(vec, 'result', vor, 'position');
    wire(vec, 'result', col, 'position');
    const r = at(0);
    const field = (n: GraphNode) => objectSignal(get(r, n).force, 'force')!.fields[0] as any;
    expect(field(att)).toMatchObject({ kind: 'radial', x: 123, y: -45 });
    expect(field(vor)).toMatchObject({ kind: 'radial', x: 123, y: -45 });
    expect(field(col)).toMatchObject({ kind: 'collider', x: 123, y: -45 });
    expect(field(plain)).toMatchObject({ kind: 'radial', x: 10, y: 20 });
  });

  it('soft body rest ring follows a wired Position vector', () => {
    const { node, wire, at } = fixture();
    const scalar = node('softBody', { x: 200, y: 100 });
    const vec = node('vec2Combine', { x: 200, y: 100 });
    const wired = node('softBody', { x: 0, y: 0 });
    wire(vec, 'result', wired, 'position');
    const r = at(0);
    expect(geoPoints(r, wired)).toEqual(geoPoints(r, scalar));
  });

  it('fluid nozzle, vortex and obstacle centres take a wired Position vector', () => {
    const { node, wire, at } = fixture();
    const vec = node('vec2Combine', { x: -77, y: 88 });
    const inflow = node('inflow', { x: 1, y: 2 });
    wire(vec, 'result', inflow, 'position');
    const domain = node('fluidDomain');
    const vortex = node('fluidVortex', { x: 1, y: 2 });
    const obstacle = node('fluidObstacle', { x: 1, y: 2, width: 50, height: 60 });
    wire(domain, 'fluid', vortex, 'fluid');
    wire(vec, 'result', vortex, 'position');
    wire(domain, 'fluid', obstacle, 'fluid');
    wire(vec, 'result', obstacle, 'position');
    const r = at(0);
    expect(objectSignal(get(r, inflow).fluid, 'fluid')!.recipe.sources[0]).toMatchObject({
      x: -77,
      y: 88,
    });
    const fields = (n: GraphNode) => objectSignal(get(r, n).fluid, 'fluid')!.recipe.fields as any[];
    expect(fields(vortex).find((f) => f.kind === 'current')).toMatchObject({ x: -77, y: 88 });
    expect(fields(obstacle).find((f) => f.kind === 'collider')).toMatchObject({
      x: -77,
      y: 88,
      width: 50,
      height: 60,
    });
  });

  it('volume transform translation takes a wired Position vec3', () => {
    const { node, wire, at } = fixture();
    const box = node('volumeBox', { width: 200, height: 60, depth: 80 });
    const scalar = node('volumeTransform', { x: 30, y: 25, z: 10 });
    const vec = node('vec3Combine', { x: 30, y: 25, z: 10 });
    const wired = node('volumeTransform', { x: 0, y: 0, z: 0 });
    wire(box, 'volume', scalar, 'volume');
    wire(box, 'volume', wired, 'volume');
    wire(vec, 'result', wired, 'position');
    const r = at(0);
    const t = (n: GraphNode) => objectSignal(get(r, n).volume, 'volume')!;
    expect([t(wired).x, t(wired).y, t(wired).z]).toEqual([t(scalar).x, t(scalar).y, t(scalar).z]);
  });

  it('generator and Vector FX centres/steps match their scalar twins', () => {
    const { node, wire, at } = fixture();
    const rect = node('rectangle', { width: 100, height: 50 });
    const roseScalar = node('roseGeo', { x: 40, y: -30 });
    const trailScalar = node('gradientTrail', { copies: 4, x: 25, y: 10 });
    const extrudeScalar = node('instanceExtrude', { copies: 4, x: 12, y: 12 });
    wire(rect, 'geometry', trailScalar, 'geometry');
    wire(rect, 'geometry', extrudeScalar, 'geometry');
    const vec = node('vec2Combine', { x: 40, y: -30 });
    const roseWired = node('roseGeo', { x: 0, y: 0 });
    wire(vec, 'result', roseWired, 'position');
    const stepA = node('vec2Combine', { x: 25, y: 10 });
    const trailWired = node('gradientTrail', { copies: 4, x: 0, y: 0 });
    wire(rect, 'geometry', trailWired, 'geometry');
    wire(stepA, 'result', trailWired, 'position');
    const stepB = node('vec2Combine', { x: 12, y: 12 });
    const extrudeWired = node('instanceExtrude', { copies: 4, x: 0, y: 0 });
    wire(rect, 'geometry', extrudeWired, 'geometry');
    wire(stepB, 'result', extrudeWired, 'position');
    const r = at(0);
    expect(geoPoints(r, roseWired)).toEqual(geoPoints(r, roseScalar));
    expect(geoPoints(r, trailWired)).toEqual(geoPoints(r, trailScalar));
    expect(geoPoints(r, extrudeWired)).toEqual(geoPoints(r, extrudeScalar));
  });

  it('image FX centres take a wired Position vector', () => {
    const { node, wire, at, l } = fixture();
    const img = node('constImage', { layer: l.id });
    const twirl = node('avTwirl', { centerX: 80, centerY: 20 });
    const vec = node('vec2Combine', { x: 30, y: 70 });
    wire(img, 'image', twirl, 'image');
    wire(vec, 'result', twirl, 'position');
    const effect = node('layerEffect', { effect: classicEffectNames[0], centerX: 5, centerY: 6 });
    wire(img, 'image', effect, 'image');
    wire(vec, 'result', effect, 'position');
    const rays = node('avRays', { lightX: 90, lightY: 10 });
    wire(img, 'image', rays, 'image');
    wire(vec, 'result', rays, 'position');
    const r = at(0);
    const rack = asPicture(get(r, twirl).image)!.parts[0].rack![0] as any;
    expect(rack.values.centerX).toBe(30);
    expect(rack.values.centerY).toBe(70);
    const raysRack = asPicture(get(r, rays).image)!.parts[0].rack![0] as any;
    expect(raysRack.values.lightX).toBe(30);
    expect(raysRack.values.lightY).toBe(70);
    const op = asPicture(get(r, effect).image)!.parts[0].operations?.at(-1) as any;
    expect(op.details.centerX).toBe(30);
    expect(op.details.centerY).toBe(70);
  });

  it('2D rig start/end/centre vectors match their scalar twins and never move the pivot', () => {
    const { node, wire, at } = fixture('shape');
    const scalarLink = node('rigLink2', { parent: -1, x: 10, y: 20, endX: 30, endY: 40 });
    const vecA = node('vec2Combine', { x: 10, y: 20 });
    const vecB = node('vec2Combine', { x: 30, y: 40 });
    const wiredLink = node('rigLink2', { parent: -1, x: 999, y: 999, endX: 0, endY: 0 });
    wire(vecA, 'result', wiredLink, 'position');
    wire(vecB, 'result', wiredLink, 'end');
    const root = node('rigLink2', { parent: -1, x: 0, y: 0, endX: 100, endY: 0 });
    const centreVec = node('vec2Combine', { x: 5, y: 7 });
    const pivot = node('rigPivot2', { joint: 0, x: 999, y: 999, cx: 0, cy: 0 });
    wire(root, 'rig', pivot, 'rig');
    wire(centreVec, 'result', pivot, 'centre');
    const r = at(0);
    const boneOf = (n: GraphNode) => asRig(get(r, n).rig)!.skeleton.bones[0] as any;
    expect(boneOf(wiredLink).a).toEqual(boneOf(scalarLink).a);
    expect(boneOf(wiredLink).b).toEqual(boneOf(scalarLink).b);
    const pivoted = boneOf(pivot);
    expect(pivoted.centre).toEqual([5, 7]);
    expect(pivoted.pivot).toEqual([999, 999]);
  });

  it('new vector ports sit in their card sections and one-member subcategories are folded', () => {
    expect(sectionOf('collider', 'position')).toBe('Place');
    expect(sectionOf('softBody', 'position')).toBe('Start');
    expect(sectionOf('volumeTransform', 'position')).toBe('Position');
    expect(sectionOf('rigLink2', 'position')).toBe('Start');
    expect(sectionOf('rigLink2', 'end')).toBe('End');
    expect(sectionOf('layerEffect', 'position')).toBe('Shape');
    expect(sectionOf('gradientMap', 'position')).toBe('Gradient');
    expect(sectionOf('surfaceLamp', 'position')).toBe('Position');
    expect(sectionOf('control3D', 'position')).toBe('Position');
    expect(sectionOf('chain3D', 'a')).toBe('Lengths');
    expect(sectionOf('fk3D', 'position')).toBe('Offset');
    expect(sectionOf('instance3D', 'position')).toBe('Step');
    expect(sectionOf('drawCanvas', 'strokes')).toBe('Canvas');
    expect(sectionOf('moveImage', 'position')).toBe('Placement');
    expect(sectionOf('avTwirl', 'position')).toBe('Centre');
    expect(sectionOf('rigMagnet2', 'position')).toBe('Magnet');
    expect(sectionOf('fluidObstacle', 'position')).toBe('Centre');

    expect(subcategoryFor('mix')).toBe('Range & Remap');
    expect(subcategoryFor('distance')).toBe('Angles & Vectors');
    expect(subcategoryFor('angleMath')).toBe('Angles & Vectors');
    expect(subcategoryFor('layerPath')).toBe('Measure');
    expect(subcategoryFor('geometryToMesh')).toBe('Transform & Combine');
    expect(subcategoryFor('surfaceLamp')).toBe('Surfaces');

    const vecInput = (kind: string, id: string) =>
      (catalog as Record<string, NodeSpec>)[kind].inputs.find((p) => p.id === id)?.type;
    for (const k of ['attractor', 'vortex', 'collider', 'softBody', 'inflow', 'fluidObstacle', 'fluidVortex', 'rigIK2', 'rigMagnet2'])
      expect(vecInput(k, 'position'), k).toBe('vec2');
    expect(vecInput('volumeTransform', 'position')).toBe('vec3');
    expect(vecInput('rigLink2', 'end')).toBe('vec2');
    expect(vecInput('rigPivot2', 'centre')).toBe('vec2');
  });
});
