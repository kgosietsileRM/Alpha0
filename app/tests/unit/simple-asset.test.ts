import { describe, expect, it } from 'vitest';
import { makeLayer, newProject } from '@/model/factory';
import { simpleAssetDocument, simpleAssetScene, simpleAssetMaterials } from '@/engine/simpleAsset';
import { surface } from '@/surface/model';
import { createNode } from '@/nodes/graph';
import { createRig, appendBone } from '@/flat/rig';
import { createMagnet, installMagnet, registerPart } from '@/puppet/author';
import { makeSurface } from '@/puppet/mesh';
import { validSkeleton } from '@/puppet/check';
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
    const decoded = decodeAssetArchive(bytes);
    let i = 0;
    const imported = simpleAssetScene(decoded, () => 'new' + ++i);
    expect(imported.layers[1].folder).toBe(imported.layers[0].id);
    expect(imported.layers[1].parent).toBe(imported.layers[0].id);
    expect(imported.layers[1].props.x.link?.id).toBe(imported.layers[0].id);
    expect(imported.layers[0].id).not.toBe(group.id);
  });
  it('rejects unsupported resources and links outside the selection', () => {
    const project = newProject(),
      sc = project.scenes.main;
    const shape = makeLayer('shape', 'shape', '', sc);
    const image = makeLayer('image', 'image', 'image_id', sc);
    sc.layers.push(shape, image);
    const data = { project, scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => simpleAssetDocument(data, 'main', [image.id])).toThrow('Only local image');
    shape.parent = image.id;
    expect(() => simpleAssetDocument(data, 'main', [shape.id])).toThrow('not supported');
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
      decodeAssetArchive(await encodeAssetArchive(doc)),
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
      decodeAssetArchive(await encodeAssetArchive(doc)),
      () => 'new' + ++n,
      new Map([
        ['sound', 'new-sound'],
        ['clip', 'new-clip'],
      ])
    );
    expect(imported.layers.map((layer) => layer.src)).toEqual(['new-sound', 'new-clip']);
  });
  it('remaps effect-light references and rejects references outside the selection', async () => {
    const project = newProject(),
      sc = project.scenes.main;
    const target = makeLayer('null', 'Target', '', sc);
    const layer = makeLayer('shape', 'Art', '', sc);
    layer.fx.push({ id: 'fx', type: 'Glow', light: target.id });
    sc.layers.push(layer, target);
    const data = { project, scene: 'main', frame: 0, time: 1, files: {} };
    expect(() => simpleAssetDocument(data, 'main', [layer.id])).toThrow('not supported');
    const doc = simpleAssetDocument(data, 'main', [layer.id, target.id]);
    let n = 0;
    const imported = simpleAssetScene(decodeAssetArchive(await encodeAssetArchive(doc)), () => 'new' + ++n);
    expect(imported.layers[0].fx[0].light).toBe(imported.layers[1].id);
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
    expect(() => simpleAssetDocument(data, 'main', [layer.id])).toThrow('not supported');
    const doc = simpleAssetDocument(data, 'main', [layer.id, target.id]);
    let n = 0;
    const imported = simpleAssetScene(decodeAssetArchive(await encodeAssetArchive(doc)), () => 'new' + ++n);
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
    const decoded = decodeAssetArchive(await encodeAssetArchive(doc));
    const media = new Map([['texture', 'newTexture']]),
      mats = new Map([['mat', 'newMat']]);
    const importedMaterials = simpleAssetMaterials(decoded, mats, media);
    let n = 0;
    const imported = simpleAssetScene(decoded, () => 'new' + ++n, media, mats);
    expect(imported.layers[0].surface?.id).toBe('newMat');
    expect(importedMaterials[0].maps.base.ref).toBe('newTexture');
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
    const decoded = decodeAssetArchive(await encodeAssetArchive(doc));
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
    const imported = simpleAssetScene(decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n);
    const graph = imported.layers[0].nodeGraph!;
    expect(graph.nodes[0].id).not.toBe(a.id);
    expect(graph.links[0].from).toBe(graph.nodes[0].id);
    expect(graph.links[0].to).toBe(graph.nodes[1].id);
    expect(graph.frames?.[0].members).toEqual(graph.nodes.map((node) => node.id));
    expect(graph.notes?.[0].anchor).toBe(graph.nodes[1].id);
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
    const imported = simpleAssetScene(decodeAssetArchive(await encodeAssetArchive(doc)), () => 'new' + ++n);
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
    const imported = simpleAssetScene(decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n);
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
    const imported = simpleAssetScene(decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n);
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
    const imported = simpleAssetScene(decodeAssetArchive(await encodeAssetArchive(doc)), () => 'fresh' + ++n)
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
      decodeAssetArchive(await encodeAssetArchive(doc)),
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
    const imported = simpleAssetScene(decodeAssetArchive(await encodeAssetArchive(doc)), () => 'new' + ++n);
    const next = imported.layers[0];
    expect(imported.character?.controls[0].target).toEqual({
      id: next.id,
      channel: `j2_${next.skeleton!.bones[0].id}_turn`,
    });
  });
});
