import { describe, expect, it } from 'vitest';
import { makeLayer, makeScene, newProject } from '@/model/factory';
import { buildAssetArchive } from '@/engine/assetBundle';
import { decodeLegacyAsset } from '@/engine/legacyAsset';

describe('earlier scene-based asset compatibility', () => {
  it('migrates a supported scene and its image', () => {
    const project = newProject();
    project.media.push({ id: 'photo', name: 'Photo', type: 'image' });
    project.scenes.main.layers.push(makeLayer('image', 'Picture', 'photo', project.scenes.main));
    const source = 'data:image/png;base64,AAAA';
    const { bytes } = buildAssetArchive(project, ['main'], { photo: source });
    const migrated = decodeLegacyAsset(bytes);
    expect(migrated.project.scenes.main.layers[0].src).toBe('photo');
    expect(migrated.files.photo).toBe(source);
  });
  it('preserves supported character data', () => {
    const project = newProject();
    project.scenes.main.layers.push(makeLayer('shape', 'Art', '', project.scenes.main));
    project.scenes.main.character = { controls: [] };
    const { bytes } = buildAssetArchive(project, ['main'], {});
    expect(decodeLegacyAsset(bytes).project.scenes.main.character).toEqual({ controls: [] });
  });
  it('migrates a legacy mixer and its routing', () => {
    const project = newProject(),
      sc = project.scenes.main;
    const clip = makeLayer('audio', 'Clip', 'sound', sc);
    clip.reel = { lane: 'lane' };
    sc.layers.push(clip);
    sc.mix = [
      { id: 'lane', kind: 'audio', name: 'Lane', level: 0, pan: 0, route: 'dialogue', sends: { room: 0.4 } },
      { id: 'dialogue', kind: 'bus', name: 'Dialogue', level: -2, pan: 0 },
    ];
    project.media.push({ id: 'sound', name: 'Sound', type: 'audio' });
    const { bytes } = buildAssetArchive(project, ['main'], { sound: 'data:audio/wav;base64,AAAA' });
    const migrated = decodeLegacyAsset(bytes),
      mix = migrated.project.scenes.main.mix!;
    expect(mix.find((s) => s.id === 'lane')?.route).toBe('dialogue');
    expect(mix.find((s) => s.id === 'lane')?.sends).toEqual({ room: 0.4 });
    expect(mix.find((s) => s.id === 'room')?.rack).toBeDefined();
  });
  it('migrates nested scenes and scene markers without dropping media', () => {
    const project = newProject(),
      root = project.scenes.main,
      child = makeScene('Child');
    project.scenes[child.id] = child;
    project.media.push(
      { id: 'clip', name: 'Child', type: 'comp', scene: child.id },
      { id: 'photo', name: 'Photo', type: 'image' }
    );
    const instance = makeLayer('comp', 'Instance', 'clip', root);
    instance.child = child.id;
    root.layers.push(instance);
    root.markers.push({ id: 'cue', name: 'Cue', f: 2, color: '#ffffff' });
    child.layers.push(makeLayer('image', 'Photo', 'photo', child));
    const { bytes } = buildAssetArchive(project, ['main'], { photo: 'data:image/png;base64,AAAA' });
    const migrated = decodeLegacyAsset(bytes),
      nested = migrated.project.scenes.main.layers[0].child!;
    expect(migrated.project.scenes.main.markers[0].name).toBe('Cue');
    expect(migrated.project.scenes[nested].layers[0].src).toBe('photo');
    expect(migrated.files.photo).toBe('data:image/png;base64,AAAA');
  });
});
