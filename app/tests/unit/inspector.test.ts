import { buildShowcase } from '@/showcase/showcase';
import { describe, it, expect } from 'vitest';
import { cursorGraphic, cursorFor } from '@/app/cursors';
import { toolIds, penCursor } from '@/ink/tools';
import { normalize } from '@/studio/settings';
import { createRig, fitChain, boneBranch, distance } from '@/flat/rig';
import { moveRest } from '@/puppet/handles';
import { makeLayer, makeScene } from '@/model/factory';
import { channelsFor, limitProperty } from '@/nodes/channels';
import { validateDoc } from '@/engine/io';
import { insertKey, prop } from '@/model/tracks';
import { val } from '@/model/interpolate';
import { copy } from '@/model/math';
import { testExpression, sampleFrames, samples } from '@/model/probe';
import {
  arrangeMask,
  captureFX,
  clearDetails,
  fxKey,
  matteLevels,
  restoreFX,
  stylize,
} from '@/model/finishing';
function make() {
  const scene = makeScene();
  const l = makeLayer('shape', 'Box', '', scene);
  scene.layers.push(l);
  return { scene, l };
}
describe('Precision cursors', () => {
  it('normalizes imported values independently of playhead and panel colors', () => {
    const v = normalize({
      cursorSize: 60,
      cursorStyle: 'Built in',
      cursorTint: '#xxx',
      cursorColor: '#abcedf',
    });
    expect(v).toMatchObject({
      cursorSize: 48,
      cursorStyle: 'Precision',
      cursorTint: '#ff8358',
      cursorSync: true,
      cursorColor: '#abcedf',
    });
    expect(normalize({ cursorSize: 0 }).cursorSize).toBe(20);
  });
  it('maps the visible tip to the integer hotspot, including at odd sizes', () => {
    for (const size of [20, 25, 32, 40, 48])
      for (const [id, px, py] of [
        ['default', 3, 2],
        ['vector', 3, 23],
        ['crosshair', 13, 13],
        ['connect', 6, 7],
      ] as const) {
        const g = cursorGraphic(
          id,
          normalize({ cursorSize: size, cursorSync: false, cursorTint: '#72c0de' })
        );
        const xml = decodeURIComponent(g.url);
        expect(xml).toContain('#72c0de');
        expect(xml).toContain(`width="${size}"`);
        expect(xml).toContain(`translate(${g.x} ${g.y}) scale(`);
        expect(xml).toContain(`translate(${-px} ${-py})`);
        expect(g.x).toBe(Math.round((px * size) / 28));
        expect(g.y).toBe(Math.round((py * size) / 28));
        expect(g.css).toContain(` ${g.x} ${g.y}, `);
      }
  });
  it('distinguishes ink tools and retains a valid native fallback for the board', () => {
    const v = normalize({}),
      icons = toolIds.map((k) => cursorGraphic(penCursor(k), v).css);
    expect(new Set(icons).size).toBe(toolIds.length);
    const reticle = normalize({ cursorStyle: 'Reticle' });
    expect(cursorGraphic('vector', reticle).css).toEqual(cursorGraphic('crosshair', v).css);
    expect(cursorFor('box-select')).toBe('var(--cur-box-select,default)');
    expect(cursorFor('help')).toBe('help');
  });
});
describe('Inspector model edits', () => {
  it('preserves implicit defaults without allocating tracks', () => {
    const { l, scene } = make();
    l.fx.push({ id: 's', type: 'shadow' });
    const previous = copy(l.props);
    for (const [key, n] of Object.entries({
      skewY: 0,
      follow: 100,
      followScale: 100,
      matteMix: 100,
      matteWhite: 100,
      shutter: 180,
      phaseBlur: 0,
      s__mix: 100,
      s__direction: 45,
      s__softness: 100,
    }))
      expect(val(l, key, 0, scene)).toBe(n);
    expect(l.props).toEqual(previous);
  });
  it('effect duplication preserves mix automation and color; cleanup cannot affect the original', () => {
    const { l } = make(),
      fx = { id: 'v', type: 'vignette', color: '#114477', blend: 'Screen' };
    l.fx.push(fx);
    prop(l, fx.id).v = 71;
    const channel = fxKey(fx.id, 'mix');
    expect(prop(l, channel).v).toBe(100);
    insertKey(l, channel, 18, 44);
    const stored = captureFX(l, fx);
    const other = { id: 'copy', type: fx.type };
    l.fx.push(other);
    restoreFX(l, other, stored);
    const mix = l.props[fxKey('copy', 'mix')];
    expect(mix.keys[0].v).toBe(44);
    expect(other).toMatchObject({ blend: 'Screen', color: '#114477' });
    mix.keys[0].v = 25;
    expect(l.props[channel].keys[0].v).toBe(44);
    clearDetails(l, other);
    expect(l.props.copy__mix).toBeUndefined();
    expect(l.props[channel].v).toBe(100);
  });
  it('copies and reorders mask geometry and keyed tracks without aliasing another mask', () => {
    const { l } = make();
    l.masks.push(
      {
        id: 'a',
        kind: 'Path',
        points: [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
        mode: 'Subtract',
      },
      { id: 'b', kind: 'Rectangle', mode: 'Add' }
    );
    insertKey(l, 'amorph', 5, 50);
    prop(l, 'bround').v = 21;
    arrangeMask(l, 'a', 'copy');
    const clone = l.masks[1];
    expect(clone.id).not.toBe('a');
    expect(l.props[clone.id + 'morph'].keys[0].v).toBe(50);
    clone.points![0][0] = 8;
    l.props[clone.id + 'morph'].keys[0].v = 99;
    arrangeMask(l, clone.id, 'up');
    expect(l.masks.map((m) => m.id)).toEqual([clone.id, 'a', 'b']);
    expect(l.masks[1].points![0][0]).toBe(0);
    expect(l.props.amorph.keys[0].v).toBe(50);
    expect(l.props.amorph.label).toBe('Mask 2 · Morph');
    expect(l.props.bround.v).toBe(21);
  });
  it('processes duotone luminance, poster levels and alpha coverage independently', () => {
    const pixels = new Uint8ClampedArray([0, 0, 0, 49, 255, 255, 255, 77]);
    stylize(pixels, { id: 'd', type: 'duo', color: '#091c33', light: '#fff3aa' }, 100);
    expect([...pixels]).toEqual([9, 28, 51, 49, 255, 243, 170, 77]);
    stylize(pixels, { id: 'p', type: 'poster' }, 2);
    expect([...pixels]).toEqual([0, 0, 0, 49, 255, 255, 255, 77]);
  });
  it('does not reintroduce hidden color; levels, invert and strength compose in order', () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 0, 255, 255, 255, 255]);
    matteLevels(rgba, true, 10, 70, 50, true);
    expect([rgba[3], rgba[7], rgba[11]]).toEqual([255, 255, 128]);
    matteLevels(rgba, false, 10, 90, 0, false);
    expect(rgba[11]).toBe(255);
  });
  it('fits directional chains and edits a shared rest joint without tearing the seam', () => {
    const { l } = make();
    createRig(l);
    fitChain(l, [0, 0, 100, 200], 4, 'Up', 80);
    const bones = l.skeleton!.bones;
    expect(bones).toHaveLength(4);
    expect(bones[0].a).toEqual([50, 180]);
    expect(bones[3].b).toEqual([50, 20]);
    expect(distance(bones[0].a, bones[0].b)).toBe(40);
    expect(boneBranch([...bones].reverse(), bones[1].id)).toHaveLength(3);
    expect(moveRest(l, bones[0], 'b', true)([5, 2])).toBe(true);
    expect(bones[1].a).toEqual([55, 142]);
    expect(moveRest(l, bones[0], 'b', true)([-5, 38])).toBe(false);
  });
});
describe('Inline formulas and sampling', () => {
  it('tests the real frame and channel without mutating the layer', () => {
    const { l, scene } = make();
    prop(l, 'rot').v = 10;
    const snapshot = copy(l);
    expect(testExpression(l, 'rot', 'value+sin(radians(90))*remap(frame,0,10,0,100)', 4, scene)).toEqual({
      error: '',
      value: 50,
    });
    expect(testExpression(l, 'rot', 'value * smoothstep(0, 10, 5)', 4, scene).value).toBe(5);
    expect(testExpression(l, 'rot', 'quantize(17,5)+fract(2.125)', 4, scene).value).toBe(15.125);
    expect(testExpression(l, 'rot', '1 / 0', 2, scene).error).toContain('Not a finite');
    expect(testExpression(l, 'rot', 'unknown(3)', 2, scene).error).toContain('Unknown function');
    expect(copy(l)).toEqual(snapshot);
  });
  it('includes the final visible frame exactly once and samples against the untouched source', () => {
    expect(sampleFrames(3, 12, 4)).toEqual([3, 7, 11]);
    expect(sampleFrames(4, 4, 1)).toEqual([]);
    const { l, scene } = make();
    insertKey(l, 'rot', 0, 10, 'Linear');
    insertKey(l, 'rot', 10, 110, 'Linear');
    prop(l, 'rot').expr = 'delay(2) + value';
    const result = samples(l, 'rot', sampleFrames(1, 10, 3), scene);
    expect(result.error).toBe('');
    expect(result.keys.map((k) => [k.f, k.v])).toEqual([
      [1, 30],
      [4, 80],
      [7, 140],
      [9, 180],
    ]);
    expect(l.props.rot.keys.length).toBe(2);
  });
});

describe('Inspector file compatibility', () => {
  it('lists implicit effect, constraint, matte and shutter channels without stamping defaults onto a document', () => {
    const { l } = make();
    l.motionSamples = 4;
    l.matte = 'mat';
    l.constraint = 'Look at';
    l.target = 'controller';
    l.fx.push({ id: 'shadow', type: 'shadow' });
    l.masks.push({ id: 'window', mode: 'Add', kind: 'Rectangle' });
    const initial = copy(l.props);
    const available = channelsFor(l).map(([id]) => id);
    expect(available).toEqual(
      expect.arrayContaining([
        'matteSoft',
        'followAngle',
        'shutter',
        'windowround',
        'shadow__mix',
        'shadow__direction',
      ])
    );
    expect(available).not.toContain('followScale');
    expect(l.props).toEqual(initial);
    expect(limitProperty(l, 'shadow__softness', 550)).toBe(300);
    expect(limitProperty(l, 'matteMix', -44)).toBe(0);
    expect(limitProperty(l, 'windowround', -42)).toBe(0);
  });
  it('accepts optional finishing data and rejects invalid presets or sample counts before opening', () => {
    const p = buildShowcase(),
      l = p.scenes.main.layers[1];
    const fx = { id: 'look__one', type: 'duo', light: '#edf0ab', blend: 'Overlay' };
    l.fx.push(fx);
    prop(l, fx.id).v = 55;
    expect(val(l, fxKey(fx.id, 'mix'), 1, p.scenes.main)).toBe(100);
    insertKey(l, fxKey(fx.id, 'mix'), 24, 63);
    l.motionSamples = 6;
    p.effectPresets = [{ ...captureFX(l, fx), id: 'saved', name: 'Press' }];
    expect(() => validateDoc(copy(p))).not.toThrow();
    l.motionSamples = 17;
    expect(() => validateDoc(p)).toThrow('Invalid project');
    l.motionSamples = 4;
    fx.light = '#nothex';
    expect(() => validateDoc(p)).toThrow('Invalid project');
    fx.light = '#ab87ee';
    p.effectPresets[0].extra!.mix.keys[0].v = NaN;
    expect(() => validateDoc(p)).toThrow('Invalid project');
    delete p.effectPresets[0].extra;
    expect(() => validateDoc(copy(p))).not.toThrow();
  });
});
