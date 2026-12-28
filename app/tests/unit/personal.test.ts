import { describe, expect, it } from 'vitest';
import { copy } from '@/model/math';
import { newProject } from '@/model/factory';
import {
  coat,
  layerMask,
  materialInputs,
  surface,
  surfaceIssue,
  type Material,
  type Blend,
} from '@/surface/model';
import { copyCoat, layered, moveCoat, recipes, resetUV } from '@/surface/coats';
import { noise, pattern } from '@/surface/patterns';
import { mapUV, mapping, maskWeight, localOffset } from '@/surface/texture';
import { fitWindow, windowId } from '@/studio/windows';
import { fields, normalize, nodeButtons } from '@/studio/settings';
import { cleanKit, headerFor, menuFor, menuList, reorder, roomList, views } from '@/studio/personal';
import { cleanProfile } from '@/studio/profiles';
import { validBook, initial } from '@/studio/arrangement';
import { ratio } from '@/studio/theme';
import { arrange, fresh } from '@/desk/layout';

describe('Layered materials and old project compatibility', () => {
  function issue(m: Material) {
    const p = newProject();
    p.materials = [m];
    return surfaceIssue(p);
  }
  it('does not need a stack for a classic channel; layered recipes round-trip as data', () => {
    for (const name of ['Ink', 'Denim', 'Neon', ...recipes] as const) {
      const m = layered(name);
      expect(issue(copy(m))).toBeUndefined();
    }
    expect(surface('Denim').maps.base).not.toHaveProperty('layers');
  });
  it('deep-copies masks and strokes and can move a stable layer in both directions', () => {
    const a = layered('Patina').maps.base;
    const layer = a.layers![0];
    layer.mask!.paint = [
      {
        color: '#101010',
        tip: 'Round',
        points: [[0.2, 0.65]],
        size: 12,
        opacity: 100,
        softness: 22,
        mirror: 'Both',
      },
    ];
    const t = copyCoat(layer);
    t.mask!.paint![0].points[0][0] = 0.9;
    expect(t.key).not.toBe(layer.key);
    expect(layer.mask!.paint![0].points[0][0]).toBe(0.2);
    a.layers!.push(t);
    moveCoat(a, 2, 0);
    expect(a.layers?.[0]).toBe(t);
    moveCoat(a, 0, 1);
    expect(a.layers?.[0]).toBe(layer);
  });
  it('rejects excessive, repeated, nested or malformed layers, dab options and mask references', () => {
    const m = layered('Patina'),
      list = m.maps.base.layers!;
    list[0].blend = 'invalid' as Blend;
    expect(issue(m)).toBeTruthy();
    list[0].blend = 'Multiply';
    list[0].mask!.ref = '__proto__';
    expect(issue(m)).toBeTruthy();
    delete list[0].mask!.ref;
    list.push(copy(list[0]));
    expect(issue(m)).toBeTruthy();
    list.pop();
    list[0].paint = [
      { size: 3, points: [[0.6, 0.3]], opacity: 100, tip: 'Erase', color: '#ff00ee', softness: 800 },
    ];
    expect(issue(m)).toBeTruthy();
    delete list[0].paint;
    expect(issue(m)).toBeUndefined();
    const a = copy(m);
    Object.assign(a.maps.base.layers![0], { layers: [coat('alpha')] });
    expect(issue(a)).toBeTruthy();
    while (list.length < 17) list.push(coat('base'));
    expect(issue(m)).toBeTruthy();
  });
  it('tracks image inputs at every depth including mask stamps', () => {
    const m = layered('Patina'),
      a = m.maps.base.layers![0];
    a.src = 'Image';
    a.ref = 'foreground';
    a.mask!.ref = 'cutout';
    a.mask!.src = 'Image';
    a.mask!.paint = [
      { color: '#abcdef', size: 4, tip: 'Image', points: [[0, 0]], ref: 'stamp', opacity: 90 },
    ];
    expect(materialInputs(m).flatMap((v) => [v.ref, ...(v.paint ?? []).map((d) => d.ref)])).toEqual(
      expect.arrayContaining(['foreground', 'stamp', 'cutout'])
    );
  });
  it('uses linear mask weighting, invert after alpha and a non-destructive bypass', () => {
    const mask = layerMask('base');
    expect(maskWeight(mask, 255, 0, 0, 255)).toBeCloseTo(0.2126);
    mask.mode = 'Red';
    expect(maskWeight(mask, 255, 65, 0, 128)).toBeCloseTo(128 / 255);
    mask.mode = 'Alpha';
    mask.invert = true;
    expect(maskWeight(mask, 0, 0, 0, 255)).toBe(0);
    mask.strength = 70;
    expect(maskWeight(mask, 0, 0, 0, 255)).toBeCloseTo(0.3);
    mask.enabled = false;
    expect(maskWeight(mask, 0, 0, 0, 255)).toBe(1);
  });
  it('applies UV stretch in source space and reflections about the chosen pivot', () => {
    const a = coat('base');
    a.flipX = true;
    a.stretch = 200;
    expect(mapUV([0.25, 0.25], mapping(a))).toEqual([0.75, 0.375]);
    a.angle = 90;
    const [du, dv] = localOffset([0.1, 0], mapping(a));
    expect(du).toBeCloseTo(0);
    expect(dv).toBeCloseTo(-0.05);
    expect(mapUV([0.25, 0.25], mapping(a))[1]).toBeCloseTo(0.625);
    resetUV(a);
    a.u = 10;
    expect(mapUV([0.2, 0.2], mapping(a))[0]).toBeCloseTo(0.1);
  });
  it('procedural cells, clouds and waves tile at integer periods and react to the seed', () => {
    for (const src of ['Cells', 'Clouds', 'Waves', 'Bricks', 'Wood'] as const) {
      const v = pattern(src, 0.246, 0.93, 13, 6422);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(pattern(src, 1.246, 0.93, 13, 6422)).toBeCloseTo(v, 6);
      expect(pattern(src, 0.246, -0.07, 13, 6422)).toBeCloseTo(v, 6);
    }
    expect(noise(0.463, 0.75, 3, 400)).not.toBe(noise(0.463, 0.75, 3, 401));
  });
});
describe('Personal settings, menus and workspaces', () => {
  it('defaults to left drag for old preferences and swaps selection and pan together per profile', () => {
    const defaults = { select: 'Left', pan: 'Right' };
    expect(nodeButtons(normalize({ cables: 'Straight' }))).toEqual(defaults);
    for (const value of ['Middle', null, true, 2])
      expect(nodeButtons(normalize({ nodeSelectButton: value }))).toEqual(defaults);
    const preset = cleanProfile({ name: 'Mouse', settings: { nodeSelectButton: 'Right' } })!;
    expect(nodeButtons(preset.settings)).toEqual({ select: 'Right', pan: 'Left' });
    expect(nodeButtons(normalize({}))).toEqual(defaults);
  });
  it('filters command ids, caps toolbars, and preserves all rooms and view buttons', () => {
    const t = cleanKit({
      shelf: ['open', 'open', 'constructor', 'other'],
      headers: { Global: ['save', 'unknown'], Drawing: ['draw'] },
      rooms: ['Mixer'],
      views: ['graph', 'timeline', 'graph'],
    });
    expect(t.shelf).toEqual(['open']);
    expect(t.views[0]).toBe('graph');
    expect(new Set(t.views)).toEqual(new Set(views));
    expect(new Set(t.rooms)).toEqual(new Set(roomList));
    expect(headerFor(t, 'Animation')).toEqual(['save']);
    expect(headerFor(t, 'Drawing')).toEqual(['draw']);
    expect(reorder(['play', 'maps', 'open'], 'play', 2)).toEqual(['maps', 'open', 'play']);
  });
  it('keeps live enabled states and never substitutes a command from an imported menu label', () => {
    const t = cleanKit({
      menus: {
        File: {
          order: ['@save', '#open:', '@bad', '#run:foo'],
          hidden: ['#new:'],
          labels: { '#open:': 'Choose file' },
        },
      },
    });
    const defaults = [
      ['New', 'new'],
      ['Open', 'open', 'FolderOpen', '', '', false, true],
    ];
    expect(menuList(t, 'File', defaults)).toHaveLength(3);
    expect(menuFor(t, 'File', defaults)).toEqual([
      ['Save project', 'save', 'Save', 'Ctrl S', ''],
      ['Choose file', 'open', 'FolderOpen', '', '', false, true],
    ]);
  });
  it('accepts only hex colors and known controls and never copies a microphone id, a MIDI grant or arbitrary keys', () => {
    const p = cleanProfile(
      {
        name: ' Cut ',
        settings: {
          mic: 'a',
          midi: 'Notes 60 / 62',
          customAccent: '#bc49a0',
          baseColor: 'red',
          theme: 'Custom',
          blurDialog: 800,
          scale: NaN,
        },
        keys: { Foo: 'X', Next: 'Ctrl+,', Go: 'Shift+F4' },
        kit: { shelf: ['node', 'node', 'bad'] },
      },
      ['Next', 'Go']
    )!;
    expect(p.name).toBe('Cut');
    expect(p.keys).toEqual({ Go: 'Shift+F4' });
    expect(p.kit.shelf).toEqual(['node']);
    expect(p.settings).toMatchObject({
      customAccent: '#bc49a0',
      baseColor: '#101114',
      blurDialog: 16,
      scale: 85,
      mic: '',
      midi: 'Off',
    });
    expect(fields.length).toEqual(new Set(fields.map((f) => f.id)).size);
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21);
    expect(normalize({ accent: 'unset', glyph: 0.05 })).toMatchObject({ accent: 'Mint', glyph: 1 });
    expect(normalize({}).accent).toBe('Mint');
    expect(normalize({})).toMatchObject({ scale: 85, density: 'Compact', iconSize: 14, toolGap: 0, railSize: 34, topAdjust: -20, windowSpacing: 6 });
    expect(normalize({ scale: 110, density: 'Roomy', iconSize: 20, railSize: 0 })).toMatchObject({ scale: 110, density: 'Roomy', iconSize: 20, railSize: 0 });
    expect(normalize({ accent: 'Ember' }).accent).toBe('Ember');
    expect(normalize({ accent: 'Custom', customAccent: '#123456' })).toMatchObject({
      accent: 'Custom',
      customAccent: '#123456',
    });
  });
  it('keeps stored dialog rectangles usable when moved from a large display to a phone', () => {
    expect(fitWindow({ x: 1800, y: 910, w: 970, h: 670 }, { w: 340, h: 600 })).toEqual({
      x: 8,
      y: 8,
      w: 324,
      h: 584,
    });
    expect(fitWindow({ x: -9, y: -10, w: 12, h: 6 }, { w: 768, h: 680 })).toEqual({
      x: 8,
      y: 8,
      w: 322,
      h: 208,
    });
    expect(windowId('Private sample')).not.toContain('Private');
  });
  it('restores group visibility and permits a monitor-only Edit room on a small screen', () => {
    const a = initial();
    a.folded = { left: true };
    expect(validBook({ shared: a }).shared!.folded).toEqual({ left: true });
    const frame = arrange(
      'Cut',
      fresh('Cut'),
      { w: 365, h: 650 },
      undefined,
      'clip',
      false,
      76,
      undefined,
      true
    );
    expect(frame.lower).toBe(0);
    expect(frame.viewer.h).toBe(574);
    expect(frame.get('clip')).toBeUndefined();
    expect(frame.navY).toBe(574);
  });
});
