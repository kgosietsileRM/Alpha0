import { describe, expect, it } from 'vitest';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { simpleAssetDocument, simpleAssetScene, simpleAssetMaterials } from '@/engine/simpleAsset';
import { surface } from '@/surface/model';
import { createNode } from '@/nodes/graph';
import { compileGraph, evaluateGraph } from '@/nodes/evaluate';
import { instance } from '@/nodes/modules';
import type { NodeType } from '@/nodes/types';
import { createRig, appendBone } from '@/flat/rig';
import { createMagnet, installMagnet, registerPart } from '@/puppet/author';
import { makeSurface } from '@/puppet/mesh';
import { validSkeleton } from '@/puppet/check';
import { newUnit, fxKey } from '@/reel/specs';
import { reelIssue } from '@/reel/guard';
import { consoleRows, ConsoleMix, stereo } from '@/reel/mix';
import { decodeAssetArchive, encodeAssetArchive } from '@/engine/assetArchive';

describe('self-contained layer assets', () => {
  it('exports only the selection, then remaps its relationships on import', async () => {
    const project = newProject();
    const sc = project.scenes.main;
    const group = makeLayer('group', 'group', '', sc);
    const shape = makeLayer('shape', 'shape', '', sc);
    shape.folder = group.id;
    shape.parent = group.id;
    shape.props.x.link = { id: group.id, k: 'x', delay: 0, mul: 1, offset: 0 };
    const unrelated = makeLayer('text', 'private', '', sc);
    sc.layers.push(group, shape, unrelated);
    project.story = { script: 'private story', notes: '', shots: [] };
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      group.id,
    ]);
    expect(doc.project.scenes.main.layers.map((l) => l.name)).toEqual(['group', 'shape']);
    expect(doc.project.story).toBeUndefined();
    const bytes = await encodeAssetArchive(doc);
    const decoded = await decodeAssetArchive(bytes);
    let i = 0;
    const imported = simpleAssetScene(decoded, () => 'new' + ++i);
    expect(imported.layers[1].folder).toBe(imported.layers[0].id);
    expect(imported.layers[1].parent).toBe(imported.layers[0].id);
    expect(imported.layers[1].props.x.link?.id).toBe(imported.layers[0].id);
    expect(imported.layers[0].id).not.toBe(group.id);
  });
  it('rejects unsupported resources and missing layer references', () => {
    const project = newProject(),
      sc = project.scenes.main;
    const shape = makeLayer('shape', 'shape', '', sc);
    const image = makeLayer('image', 'image', 'image_id', sc);
    sc.layers.push(shape, image);
    const data = { project, scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => simpleAssetDocument(data, 'main', [image.id])).toThrow('Only local image');
    shape.parent = 'missing';
    expect(() => simpleAssetDocument(data, 'main', [shape.id])).toThrow('referenced layer is missing');
  });
  it('omits unrelated mixer data for a non-clip selection', () => {
    const project = newProject(),
      sc = project.scenes.main;
    const shape = makeLayer('shape', 'Art', '', sc);
    sc.layers.push(shape);
    sc.mix = [{ id: 'custom', name: 'Custom', kind: 'return', level: 0, pan: 0 }];
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 0, files: {} }, 'main', [
      shape.id,
    ]);
    expect(doc.project.scenes.main.mix).toBeUndefined();
  });
  it('keeps embedded drawings and only the referenced image, remapping image IDs', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'draw group', '', sc);
    group.drawGroup = { mode: 'vector' };
    const ink = makeLayer('vector', 'ink', '', sc);
    ink.folder = group.id;
    group.drawGroup.paint = ink.id;
    const picture = makeLayer('image', 'picture', 'photo1', sc);
    picture.folder = group.id;
    sc.layers.push(group, ink, picture);
    project.media.push(
      { id: 'photo1', name: 'photo', type: 'image' },
      { id: 'other', name: 'private', type: 'image' }
    );
    const data = {
      project,
      scene: 'main',
      frame: 0,
      time: 1,
      files: { photo1: 'data:image/png;base64,AA==', other: 'data:image/png;base64,BB==' },
    };
    const doc = simpleAssetDocument(data, 'main', [group.id]);
    expect(doc.project.media.map((m) => m.id)).toEqual(['photo1']);
    expect(Object.keys(doc.files)).toEqual(['photo1']);
    let n = 0;
    const imported = simpleAssetScene(
      await decodeAssetArchive(await encodeAssetArchive(doc)),
      () => 'fresh' + ++n,
      new Map([['photo1', 'newphoto']])
    );
    expect(imported.layers[0].drawGroup?.paint).toBe(imported.layers[1].id);
    expect(imported.layers[2].src).toBe('newphoto');
    expect(imported.layers[1].drawings).toEqual(ink.drawings);
  });
  it('includes and remaps local audio and video sources', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const audio = makeLayer('audio', 'Sound', 'sound', sc);
    const video = makeLayer('video', 'Clip', 'clip', sc);
    sc.layers.push(audio, video);
    project.media.push(
      { id: 'sound', name: 'Sound', type: 'audio' },
      { id: 'clip', name: 'Clip', type: 'video' }
    );
    const doc = simpleAssetDocument(
      {
        project,
        scene: 'main',
        frame: 0,
        time: 1,
        files: { sound: 'data:audio/wav;base64,AA==', clip: 'data:video/mp4;base64,AA==' },
      },
      'main',
      [audio.id, video.id]
    );
    let n = 0;
    const imported = simpleAssetScene(
      await decodeAssetArchive(await encodeAssetArchive(doc)),
      () => 'new' + ++n,
      new Map([
        ['sound', 'new-sound'],
        ['clip', 'new-clip'],
      ])
    );
    expect(imported.layers.map((layer) => layer.src)).toEqual(['new-sound', 'new-clip']);
  });
  it('includes both linked rows when audio uses the video source', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const picture = makeLayer('video', 'Picture', 'clip', sc);
    const sound = makeLayer('audio', 'Sound', 'clip', sc);
    picture.reel = { pair: sound.id, silent: true };
    sound.reel = { pair: picture.id };
    sc.layers.push(picture, sound);
    project.media.push({ id: 'clip', name: 'Clip', type: 'video' });
    const doc = simpleAssetDocument(
      { project, scene: 'main', frame: 0, time: 1, files: { clip: 'data:video/mp4;base64,AA==' } },
      'main',
      [picture.id]
    );
    let n = 0;
    const imported = simpleAssetScene(
      await decodeAssetArchive(await encodeAssetArchive(doc)),
      () => 'fresh' + ++n,
      new Map([['clip', 'new-clip']])
    );
    expect(imported.layers).toHaveLength(2);
    const [p, a] = imported.layers;
    expect([p.src, a.src]).toEqual(['new-clip', 'new-clip']);
    expect(p.reel?.pair).toBe(a.id);
    expect(a.reel?.pair).toBe(p.id);
  });
  it('round-trips mixer routing, sidechains, transitions, racks and takes without unrelated clips', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const first = makeLayer('audio', 'First', 'sound', sc);
    const next = makeLayer('audio', 'Next', 'sound', sc);
    const detector = makeLayer('audio', 'Detector', 'side', sc);
    const privateClip = makeLayer('audio', 'Private', 'private', sc);
    first.reel = { lane: 'vocal', takes: ['sound', 'take'], takeStarts: { take: 3 } };
    const unit = newUnit('avEQ', first);
    first.reel.rack = [unit];
    first.reel.react = {
      source: detector.id,
      band: 'Full',
      low: 0,
      high: 1,
      smooth: 0,
      gain: 1,
      key: fxKey(unit, 'bass'),
    };
    next.reel = {
      lane: 'vocal',
      cut: { from: first.id, via: 'Overlap', kind: 'Dissolve', picture: 0, sound: 4, curve: 'Linear' },
    };
    detector.reel = { lane: 'detector' };
    privateClip.reel = { lane: 'unrelated' };
    sc.layers.push(first, next, detector, privateClip);
    for (const id of ['sound', 'take', 'side', 'private'])
      project.media.push({ id, name: id, type: 'audio' });
    const busRack = newUnit('avDelay');
    sc.mix = [
      {
        id: 'vocal',
        kind: 'audio',
        name: 'Vocal',
        level: -2,
        pan: 1,
        route: 'voicebus',
        sends: { room: 0.3, custom: 0.5 },
      },
      { id: 'detector', kind: 'audio', name: 'Detector', level: 0, pan: 0, route: 'sidebus' },
      { id: 'unrelated', kind: 'audio', name: 'Private', level: 0, pan: 0 },
      {
        id: 'voicebus',
        kind: 'bus',
        name: 'Voice',
        level: -1,
        pan: 0,
        duck: { source: 'sidebus', depth: 7 },
        rack: [busRack],
      },
      { id: 'sidebus', kind: 'bus', name: 'Side', level: 0, pan: 0 },
      { id: 'custom', kind: 'return', name: 'Custom return', level: -1, pan: 0, rack: [newUnit('avLow')] },
      { id: 'master', kind: 'master', name: 'Master', level: -3, pan: 0 },
    ];
    const files = Object.fromEntries(
      ['sound', 'take', 'side', 'private'].map((id) => [id, 'data:audio/wav;base64,AA=='])
    );
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 0, files }, 'main', [first.id]);
    expect(doc.project.scenes.main.layers.map((l) => l.name)).toEqual(['First', 'Next', 'Detector']);
    expect(doc.project.media.map((m) => m.id).sort()).toEqual(['side', 'sound', 'take']);
    expect(doc.project.scenes.main.mix?.some((row) => row.id === 'unrelated')).toBe(false);
    const decoded = await decodeAssetArchive(await encodeAssetArchive(doc));
    let n = 0;
    const clone = () =>
      simpleAssetScene(
        decoded,
        () => 'fresh' + ++n,
        new Map([
          ['sound', 'snd'],
          ['take', 'tk'],
          ['side', 'sd'],
        ])
      );
    const one = clone(),
      two = clone();
    const [a, b, d] = one.layers;
    const voice = one.mix!.find((row) => row.name === 'Voice')!;
    const vocal = one.mix!.find((row) => row.name === 'Vocal')!;
    const side = one.mix!.find((row) => row.name === 'Side')!;
    expect(b.reel?.cut?.from).toBe(a.id);
    expect(a.reel?.react?.source).toBe(d.id);
    expect(a.reel?.react?.key).toBe(fxKey(a.reel!.rack![0], 'bass'));
    expect(a.props[a.reel!.react!.key]).toBeDefined();
    expect(a.reel?.takes).toEqual(['snd', 'tk']);
    expect(a.reel?.takeStarts).toEqual({ tk: 3 });
    expect(a.reel?.lane).toBe(vocal.id);
    expect(vocal.route).toBe(voice.id);
    const custom = one.mix!.find((row) => row.name === 'Custom return')!;
    expect(custom.id).not.toBe('custom');
    expect(vocal.sends).toEqual({ room: 0.3, [custom.id]: 0.5 });
    expect(consoleRows(one).find((row) => row.id === custom.id)).toBeDefined();
    expect(two.mix!.find((row) => row.name === 'Custom return')!.id).not.toBe(custom.id);
    expect(voice.duck?.source).toBe(side.id);
    expect(voice.rack?.[0].id).not.toBe(busRack.id);
    expect(consoleRows(one).find((row) => row.id === 'room')?.rack).toBeDefined();
    expect(two.layers[0].id).not.toBe(a.id);
    expect(two.mix!.find((row) => row.name === 'Voice')!.id).not.toBe(voice.id);
    const check = newProject();
    check.scenes = { [one.id]: one };
    check.media = decoded.project.media.map((m) => ({
      ...m,
      id: ({ sound: 'snd', take: 'tk', side: 'sd' } as Record<string, string>)[m.id],
    }));
    expect(reelIssue(check)).toBeUndefined();
    // Compare actual mixer output, not only the serialized topology.
    const render = (scene: typeof sc, signal: string, sidechain: string) => {
      const mix = new ConsoleMix(scene, 12000, 256);
      const output = stereo(256);
      mix.start(256);
      let input = mix.input();
      input[0].fill(0.2);
      input[1].fill(0.2);
      mix.send('main', signal, []);
      input = mix.input();
      input[0].fill(0.5);
      input[1].fill(0.5);
      mix.send('side', sidechain, []);
      mix.finish(output, 0);
      return output;
    };
    const before = render(sc, 'vocal', 'detector');
    const after = render(one, a.reel!.lane!, d.reel!.lane!);
    for (let i = 0; i < 256; i++) {
      expect(after[0][i]).toBeCloseTo(before[0][i], 6);
      expect(after[1][i]).toBeCloseTo(before[1][i], 6);
    }
  });
  it('preserves effect light colors without treating them as layer references', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const layer = makeLayer('shape', 'Art', '', sc);
    layer.fx.push({ id: 'fx', type: 'Glow', light: '#ffba73' });
    sc.layers.push(layer);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      layer.id,
    ]);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'new' + ++n);
    expect(imported.layers[0].fx[0].light).toBe('#ffba73');
  });
  it('remaps baked links and rejects unsupported nested bakes', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const target = makeLayer('null', 'Target', '', sc);
    const layer = makeLayer('shape', 'Art', '', sc);
    layer.props.custom = {
      v: 0,
      keys: [],
      bake: {
        ranges: [],
        original: {
          v: 0,
          keys: [],
          bake: {
            ranges: [],
            original: { v: 0, keys: [], link: { id: target.id, k: 'x', delay: 0, mul: 1, offset: 0 } },
          },
        },
      },
    };
    sc.layers.push(layer, target);
    const data = { project, scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => simpleAssetDocument(data, 'main', [layer.id, target.id])).toThrow('Nested or cyclic');
    layer.props.custom.bake!.original = {
      v: 0,
      keys: [],
      link: { id: target.id, k: 'x', delay: 0, mul: 1, offset: 0 },
    };
    const doc = simpleAssetDocument(data, 'main', [layer.id]);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'new' + ++n);
    expect(imported.layers[0].props.custom.bake?.original?.link?.id).toBe(imported.layers[1].id);
  });
  it('packages material image dependencies and remaps material and texture IDs', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const layer = makeLayer('shape', 'Art', '', sc);
    const material = surface('Ink');
    material.id = 'mat';
    material.maps.base.src = 'Image';
    material.maps.base.ref = 'texture';
    layer.surface = {
      id: 'mat',
      box: [0, 0, 64, 64],
      n: 2,
      anchors: [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      receiver: 'Scene',
      local: { kind: 'Point', color: '#ffffff' },
    };
    sc.layers.push(layer);
    project.materials = [material, surface('Denim')];
    project.media.push({ id: 'texture', type: 'image', name: 'Texture' });
    const doc = simpleAssetDocument(
      { project, scene: 'main', frame: 0, time: 1, files: { texture: 'data:image/png;base64,AAAA' } },
      'main',
      [layer.id]
    );
    expect(doc.project.materials?.map((m) => m.id)).toEqual(['mat']);
    expect(doc.project.media.map((m) => m.id)).toEqual(['texture']);
    const decoded = await decodeAssetArchive(await encodeAssetArchive(doc));
    const media = new Map([['texture', 'newTexture']]),
      mats = new Map([['mat', 'newMat']]);
    const importedMaterials = simpleAssetMaterials(decoded, mats, media);
    let n = 0;
    const imported = simpleAssetScene(decoded, () => 'new' + ++n, media, mats);
    expect(imported.layers[0].surface?.id).toBe('newMat');
    expect(importedMaterials[0].maps.base.ref).toBe('newTexture');
  });
  it('rejects missing and circular material composition sources', () => {
    const project = newProject(),
      sc = project.scenes.main,
      art = makeLayer('shape', 'Art', '', sc),
      material = surface('Ink');
    material.maps.base.src = 'Composition';
    material.maps.base.ref = 'missing';
    art.surface = {
      id: material.id,
      box: [0, 0, 64, 64],
      n: 2,
      anchors: [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      receiver: 'Scene',
      local: { kind: 'Point', color: '#ffffff' },
    };
    sc.layers.push(art);
    project.materials = [material];
    const source = { project, scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => simpleAssetDocument(source, 'main', [art.id])).toThrow(/missing/);
    material.maps.base.ref = 'main';
    expect(() => simpleAssetDocument(source, 'main', [art.id])).toThrow(/Circular/);
  });
  it('rejects missing material layer sources', () => {
    const project = newProject(),
      sc = project.scenes.main;
    const layer = makeLayer('shape', 'Art', '', sc);
    const material = surface('Ink');
    material.maps.base.src = 'Layer';
    material.maps.base.ref = 'outside';
    layer.surface = {
      id: material.id,
      box: [0, 0, 64, 64],
      n: 2,
      anchors: [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      receiver: 'Scene',
      local: { kind: 'Point', color: '#ffffff' },
    };
    project.materials = [material];
    sc.layers.push(layer);
    expect(() =>
      simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [layer.id])
    ).toThrow('referenced layer is missing');
  });
  it('rejects instance overrides with missing child layers or local tracks', () => {
    const project = newProject(),
      sc = project.scenes.main;
    const child = makeScene('Child'),
      art = makeLayer('shape', 'Art', '', child);
    child.layers.push(art);
    project.scenes[child.id] = child;
    const instance = makeLayer('comp', 'Instance', '', sc);
    instance.child = child.id;
    instance.overrides = [{ id: 'missing', k: 'x', key: 'custom' }];
    instance.props.custom = { v: 1, keys: [] };
    sc.layers.push(instance);
    const doc = { project, scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => simpleAssetDocument(doc, 'main', [instance.id])).toThrow(/override/);
    instance.overrides[0].id = art.id;
    delete instance.props.custom;
    expect(() => simpleAssetDocument(doc, 'main', [instance.id])).toThrow(/override/);
  });
  it('preserves empty nested scenes and their scene markers', async () => {
    const project = newProject(),
      sc = project.scenes.main,
      child = makeScene('Empty');
    child.markers.push({ id: 'cue', name: 'Cue', f: 3, color: '#ffffff' });
    project.scenes[child.id] = child;
    const instance = makeLayer('comp', 'Empty instance', '', sc);
    instance.child = child.id;
    sc.layers.push(instance);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      instance.id,
    ]);
    const decoded = await decodeAssetArchive(await encodeAssetArchive(doc)),
      childId = decoded.project.scenes.main.layers[0].child!;
    expect(decoded.project.scenes[childId].layers).toEqual([]);
    expect(decoded.project.scenes[childId].markers[0].name).toBe('Cue');
  });
  it('rejects missing and cyclic nested scenes rather than dropping them', () => {
    const project = newProject(),
      sc = project.scenes.main;
    const instance = makeLayer('comp', 'Recursive', '', sc);
    instance.child = 'missing';
    sc.layers.push(instance);
    const source = { project, scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => simpleAssetDocument(source, 'main', [instance.id])).toThrow(/missing/);
    instance.child = 'main';
    expect(() => simpleAssetDocument(source, 'main', [instance.id])).toThrow(/Circular/);
  });
  it('follows layer, light and track references transitively without including unrelated layers', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const art = makeLayer('shape', 'Art', '', sc),
      parent = makeLayer('null', 'Parent', '', sc);
    const matte = makeLayer('shape', 'Matte', '', sc),
      light = makeLayer('null', 'Light', '', sc);
    const controller = makeLayer('null', 'Controller', '', sc),
      unrelated = makeLayer('shape', 'Unrelated', '', sc);
    art.parent = parent.id;
    art.matte = matte.id;
    art.props.x.link = { id: controller.id, k: 'x', delay: 0, mul: 1, offset: 0 };
    parent.target = light.id;
    sc.layers.push(art, parent, matte, light, controller, unrelated);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      art.id,
    ]);
    expect(doc.project.scenes.main.layers.map((l) => l.name)).toEqual([
      'Art',
      'Parent',
      'Matte',
      'Light',
      'Controller',
    ]);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n);
    const [next, nextParent, nextMatte, nextLight, nextController] = imported.layers;
    expect(next.parent).toBe(nextParent.id);
    expect(next.matte).toBe(nextMatte.id);
    expect(nextParent.target).toBe(nextLight.id);
    expect(next.props.x.link?.id).toBe(nextController.id);
  });
  it('automatically includes and remaps layers used by materials', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const art = makeLayer('shape', 'Art', '', sc);
    const texture = makeLayer('shape', 'Texture layer', '', sc);
    const unrelated = makeLayer('shape', 'Private', '', sc);
    const material = surface('Ink');
    material.maps.base.src = 'Layer';
    material.maps.base.ref = texture.id;
    art.surface = {
      id: material.id,
      box: [0, 0, 64, 64],
      n: 2,
      anchors: [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      receiver: 'Scene',
      local: { kind: 'Point', color: '#ffffff' },
    };
    sc.layers.push(art, texture, unrelated);
    project.materials = [material];
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      art.id,
    ]);
    expect(doc.project.scenes.main.layers.map((layer) => layer.name)).toEqual(['Art', 'Texture layer']);
    expect(doc.alpha0Asset.selected).toEqual([art.id]);
    const decoded = await decodeAssetArchive(await encodeAssetArchive(doc));
    const mats = new Map([[material.id, 'freshMat']]);
    let n = 0;
    const imported = simpleAssetScene(decoded, () => 'fresh' + ++n, new Map(), mats);
    const layerIds = new Map(
      doc.project.scenes.main.layers.map((layer, i) => [layer.id, imported.layers[i].id])
    );
    const materials = simpleAssetMaterials(decoded, mats, new Map(), layerIds);
    expect(materials[0].maps.base.ref).toBe(imported.layers[1].id);
    expect(imported.layers[0].surface?.id).toBe('freshMat');
  });
  it('remaps IDs and connections in self-contained scalar graphs', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc);
    const a = createNode('value', 0, 0),
      b = createNode('math', 100, 0);
    group.nodeGraph = {
      version: 1,
      nodes: [a, b],
      links: [{ from: a.id, output: 'value', to: b.id, input: 'a' }],
      frames: [{ id: 'oldFrame', title: 'Frame', color: '#ffffff', members: [a.id, b.id] }],
      notes: [{ id: 'oldNote', x: 0, y: 0, width: 100, text: 'Note', color: '#ffffff', anchor: b.id }],
    };
    sc.layers.push(group);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      group.id,
    ]);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n);
    const graph = imported.layers[0].nodeGraph!;
    expect(graph.nodes[0].id).not.toBe(a.id);
    expect(graph.links[0].from).toBe(graph.nodes[0].id);
    expect(graph.links[0].to).toBe(graph.nodes[1].id);
    expect(graph.frames?.[0].members).toEqual(graph.nodes.map((node) => node.id));
    expect(graph.notes?.[0].anchor).toBe(graph.nodes[1].id);
  });
  it('preserves evaluation of timing and math nodes while remapping graph targets', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc),
      target = makeLayer('shape', 'Target', '', sc);
    target.folder = group.id;
    const wave = createNode('wave', 0, 0),
      math = createNode('map', 100, 0),
      output = createNode('set', 200, 0);
    output.values.layer = target.id;
    output.values.key = 'x';
    group.nodeGraph = {
      version: 1,
      nodes: [wave, math, output],
      links: [
        { from: wave.id, output: 'value', to: math.id, input: 'value' },
        { from: math.id, output: 'value', to: output.id, input: 'value' },
      ],
    };
    sc.layers.push(group, target);
    const sample = { read: () => 0 };
    const before = evaluateGraph(
      compileGraph(sc, group as typeof group & { nodeGraph: NonNullable<typeof group.nodeGraph> }),
      3,
      sample
    );
    expect(before.drivers).toHaveLength(1);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      group.id,
    ]);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n);
    const nextGroup = imported.layers[0],
      nextTarget = imported.layers[1];
    const after = evaluateGraph(
      compileGraph(
        imported,
        nextGroup as typeof nextGroup & { nodeGraph: NonNullable<typeof nextGroup.nodeGraph> }
      ),
      3,
      sample
    );
    expect(after.drivers).toHaveLength(1);
    expect(after.drivers[0]).toMatchObject({
      layer: nextTarget.id,
      key: 'x',
      value: before.drivers[0].value,
    });
  });
  it('includes and remaps layer paths referenced by graph nodes', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc),
      art = makeLayer('shape', 'Path', '', sc);
    const path = createNode('layerPath', 0, 0),
      output = createNode('setPath', 100, 0);
    path.values.layer = art.id;
    output.values.layer = art.id;
    group.nodeGraph = {
      version: 1,
      nodes: [path, output],
      links: [{ from: path.id, output: 'geometry', to: output.id, input: 'geometry' }],
    };
    sc.layers.push(group, art);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      group.id,
    ]);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n);
    expect(imported.layers[0].nodeGraph!.nodes.map((node) => node.values.layer)).toEqual([
      imported.layers[1].id,
      imported.layers[1].id,
    ]);
  });
  it('rejects missing and recursive custom-node dependencies and unhandled rig channels', () => {
    const project = newProject(),
      sc = project.scenes.main,
      group = makeLayer('group', 'Graph', '', sc);
    const def: NodeType = {
      version: 2,
      id: 'custom',
      name: 'Custom',
      category: 'Custom',
      description: '',
      inputs: [],
      outputs: [],
      body: { version: 1, nodes: [createNode('groupInput'), createNode('groupOutput')], links: [] },
    };
    group.nodeGraph = { version: 1, nodes: [instance(def)], links: [] };
    sc.layers.push(group);
    const source = { project, scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => simpleAssetDocument(source, 'main', [group.id])).toThrow(/definition is missing/);
    project.nodeTypes = [def];
    def.body.nodes.push(instance(def));
    expect(() => simpleAssetDocument(source, 'main', [group.id])).toThrow(/Circular/);
    def.body.nodes.pop();
    const read = createNode('read');
    read.values.layer = 'privateLayer';
    def.body.nodes.push(read);
    expect(() => simpleAssetDocument(source, 'main', [group.id])).toThrow(/missing/);
    read.values.layer = '';
    read.values.key = 'j2_old_turn';
    expect(() => simpleAssetDocument(source, 'main', [group.id])).toThrow(/not supported/);
  });
  it('rejects dynamic graph targets when the selected channel embeds an effect ID', () => {
    const project = newProject(),
      sc = project.scenes.main,
      group = makeLayer('group', 'Graph', '', sc),
      art = makeLayer('shape', 'Art', '', sc);
    art.folder = group.id;
    art.fx.push({ id: 'fxOld', type: 'glow' });
    const ref = createNode('ref'),
      read = createNode('read');
    ref.values.layer = art.id;
    read.values.key = 'fxOld__mix';
    group.nodeGraph = {
      version: 1,
      nodes: [ref, read],
      links: [{ from: ref.id, output: 'layer', to: read.id, input: 'layer' }],
    };
    sc.layers.push(group, art);
    expect(() =>
      simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [group.id])
    ).toThrow(/dynamic target/);
  });
  it('rejects graph nodes with external dependencies', () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc);
    group.nodeGraph = { version: 1, nodes: [createNode('imageMap', 0, 0)], links: [] };
    sc.layers.push(group);
    expect(() =>
      simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [group.id])
    ).toThrow('not supported');
  });
  it('includes graph layer references and remaps them on import', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const group = makeLayer('group', 'Graph', '', sc);
    const target = makeLayer('shape', 'Target', '', sc);
    const ref = createNode('ref', 0, 0),
      set = createNode('set', 100, 0);
    ref.values.layer = target.id;
    set.values.layer = target.id;
    group.nodeGraph = {
      version: 1,
      nodes: [ref, set],
      links: [{ from: ref.id, output: 'value', to: set.id, input: 'value' }],
    };
    sc.layers.push(group, target);
    const data = { project, scene: 'main', frame: 0, time: 1, files: {} };
    const doc = simpleAssetDocument(data, 'main', [group.id]);
    expect(doc.project.scenes.main.layers.map((l) => l.name)).toEqual(['Graph', 'Target']);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'new' + ++n);
    expect(imported.layers[0].nodeGraph?.nodes.map((node) => node.values.layer)).toEqual([
      imported.layers[1].id,
      imported.layers[1].id,
    ]);
  });
  it('remaps simple rig bones, painted weights, controls and cross-layer links', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const rig = makeLayer('shape', 'Rig', '', sc);
    createRig(rig);
    const root = appendBone(rig, [0, 0], [10, 0])!;
    const child = appendBone(rig, [10, 0], [20, 0], root.id)!;
    rig.skeleton!.weights = [{ bone: child.id, point: [15, 0], radius: 8, strength: 1 }];
    const oldKey = `j2_${child.id}_turn`;
    rig.show = [oldKey];
    const linked = makeLayer('shape', 'Linked', '', sc);
    linked.props.x.link = { id: rig.id, k: oldKey, delay: 0, mul: 1, offset: 0 };
    sc.layers.push(rig, linked);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      rig.id,
      linked.id,
    ]);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n);
    const next = imported.layers[0].skeleton!;
    expect(next.bones[0].id).not.toBe(root.id);
    expect(next.bones[1].parent).toBe(next.bones[0].id);
    expect(next.weights?.[0].bone).toBe(next.bones[1].id);
    const key = `j2_${next.bones[1].id}_turn`;
    expect(imported.layers[0].props[key]).toBeTruthy();
    expect(imported.layers[0].show).toEqual([key]);
    expect(imported.layers[1].props.x.link).toMatchObject({ id: imported.layers[0].id, k: key });
  });
  it('remaps cutout sockets to the imported parent rig bone', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const rig = makeLayer('group', 'Rig', '', sc);
    createRig(rig);
    const bone = appendBone(rig, [0, 0], [10, 0])!;
    const art = makeLayer('shape', 'Cutout', '', sc);
    art.parent = rig.id;
    art.folder = rig.id;
    art.socket2 = bone.id;
    sc.layers.push(rig, art);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      rig.id,
    ]);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n);
    expect(imported.layers[1].parent).toBe(imported.layers[0].id);
    expect(imported.layers[1].socket2).toBe(imported.layers[0].skeleton?.bones[0].id);
    expect(imported.layers[1].socket2).not.toBe(bone.id);
  });
  it('remaps rig magnets, facial bindings and stored rig poses', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const layer = makeLayer('shape', 'Rig', '', sc);
    createRig(layer);
    const root = appendBone(layer, [0, 0], [10, 0])!;
    const child = appendBone(layer, [10, 0], [20, 0], root.id)!;
    const magnet = createMagnet(layer.skeleton!, child, 'Tip', [20, 0]);
    installMagnet(layer, magnet);
    layer.skeleton!.face = [{ bone: child.id, feature: 'Left eye', amount: 15 }];
    layer.skeleton!.faceTiming = 'Blend';
    layer.skeleton!.poses = [
      { id: 'savedPose', name: 'Pose', values: { [`j2_${child.id}_turn`]: 30, [`j2_m_${magnet.id}_x`]: 20 } },
    ];
    sc.layers.push(layer);
    expect(validSkeleton(layer.skeleton!)).toBe(true);
    const doc = simpleAssetDocument({ project, scene: 'main', frame: 0, time: 1, files: {} }, 'main', [
      layer.id,
    ]);
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n)
      .layers[0];
    const rig = imported.skeleton!,
      nextBone = rig.bones[1],
      nextMagnet = rig.magnets![0];
    expect(validSkeleton(rig)).toBe(true);
    expect(nextMagnet.id).not.toBe(magnet.id);
    expect(nextMagnet.bone).toBe(nextBone.id);
    expect(nextMagnet.group).toEqual([nextBone.id, rig.bones[0].id]);
    expect(rig.face?.[0].bone).toBe(nextBone.id);
    expect(rig.poses?.[0].id).not.toBe('savedPose');
    expect(rig.poses?.[0].values).toEqual({
      [`j2_${nextBone.id}_turn`]: 30,
      [`j2_m_${nextMagnet.id}_x`]: 20,
    });
    expect(imported.props[`j2_m_${nextMagnet.id}_x`]).toBeTruthy();
  });
  it('includes rig artwork, mesh surfaces, texture media and remaps turnaround references', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const rigLayer = makeLayer('shape', 'Rig', '', sc);
    createRig(rigLayer);
    const bone = appendBone(rigLayer, [0, 0], [50, 0])!;
    const art = makeLayer('shape', 'Part', '', sc),
      variant = makeLayer('shape', 'Variant', '', sc);
    sc.layers.push(rigLayer, art, variant);
    const part = registerPart(rigLayer, art, bone.id, 'Mesh');
    part.texture = { asset: 'rigTexture', bounds: [0, 0, 100, 40], rotation: 0 };
    const rig = rigLayer.skeleton!;
    rig.symbols = [{ id: 'symbol', name: 'Variant', layer: variant.id, registration: [0, 0], frame: 0 }];
    rig.views = [
      {
        id: 'view',
        name: 'Front',
        values: { [`j2_${bone.id}_turn`]: 10 },
        hidden: [art.id],
        swaps: { [art.id]: 'symbol' },
      },
    ];
    const mesh = makeSurface(rig, [0, 0, 100, 40], 'Grid', 4);
    mesh.layer = art.id;
    mesh.keys = [{ bone: bone.id, f: 0, samples: [[0, 1]] }];
    rig.surfaces = [mesh];
    project.media.push({ id: 'rigTexture', name: 'Texture', type: 'image' });
    expect(validSkeleton(rig)).toBe(true);
    const doc = simpleAssetDocument(
      { project, scene: 'main', frame: 0, time: 1, files: { rigTexture: 'data:image/png;base64,AAAA' } },
      'main',
      [rigLayer.id]
    );
    expect(doc.project.scenes.main.layers.map((layer) => layer.name)).toEqual(['Rig', 'Part', 'Variant']);
    let n = 0;
    const imported = simpleAssetScene(
      await decodeAssetArchive(await encodeAssetArchive(doc)),
      () => 'fresh' + ++n,
      new Map([['rigTexture', 'newTexture']])
    );
    const [owner, newArt, newVariant] = imported.layers,
      out = owner.skeleton!;
    expect(validSkeleton(out)).toBe(true);
    expect(out.parts?.[0]).toMatchObject({
      layer: newArt.id,
      bone: out.bones[0].id,
      texture: { asset: 'newTexture' },
    });
    expect(out.symbols?.[0].layer).toBe(newVariant.id);
    expect(out.views?.[0].hidden).toEqual([newArt.id]);
    expect(out.views?.[0].swaps).toEqual({ [newArt.id]: out.symbols?.[0].id });
    expect(out.surfaces?.[0].layer).toBe(newArt.id);
    expect(out.surfaces?.[0].keys[0].bone).toBe(out.bones[0].id);
    expect(out.surfaces?.[0].id).not.toBe(mesh.id);
  });
  it('remaps character slider channels that target rig bones', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const rig = makeLayer('shape', 'Rig', '', sc);
    createRig(rig);
    const bone = appendBone(rig, [0, 0], [10, 0])!;
    const key = `j2_${bone.id}_turn`;
    sc.layers.push(rig);
    sc.character = {
      controls: [
        {
          key: 'a2_tilt',
          name: 'Tilt',
          kind: 'Slider',
          animate: true,
          initial: 0,
          min: -90,
          max: 90,
          states: [],
          target: { id: rig.id, channel: key },
        },
      ],
    };
    const doc = simpleAssetDocument(
      { project, scene: 'main', frame: 0, time: 1, files: {} },
      'main',
      [rig.id],
      { preserveCharacter: true }
    );
    let n = 0;
    const imported = simpleAssetScene(await decodeAssetArchive(await encodeAssetArchive(doc)), () => 'new' + ++n);
    const next = imported.layers[0];
    expect(imported.character?.controls[0].target).toEqual({
      id: next.id,
      channel: `j2_${next.skeleton!.bones[0].id}_turn`,
    });
  });
});
