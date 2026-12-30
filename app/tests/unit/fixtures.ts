import { makeLayer, makeScene, newProject } from '@/model/factory';
import { rawValue } from '@/model/interpolate';
import { insertKey, prop } from '@/model/tracks';
import { appendBone, channel, createRig } from '@/flat/rig';
import { registerPart } from '@/puppet/author';
import { installSpace, layerEntry } from '@/space/data';
import { frameOf, namedAngle } from '@/space/angles';
import { stagePose } from '@/space/pose';
import type { Point, Project, Stroke } from '@/model/types';

const rectStroke = (color: string): Stroke => ({
  w: 0,
  color,
  pts: [],
  art: {
    kind: 'pen',
    fill: color,
    paths: [
      {
        closed: true,
        knots: (
          [
            [-20, -14],
            [20, -14],
            [14, 16],
            [-14, 16],
          ] as Point[]
        ).map((p) => ({ p })),
      },
    ],
  },
});

/** A compact, valid project with the features unit tests need: a flat camera
 * and keyed shape + comp + tone audio + a bone rig on the main scene, and a
 * 3D stage scene with a camera and three saved views. Test-only; the app
 * itself ships no sample projects. */
export function fixtureProject(): Project {
  const p = newProject();
  p.name = 'Fixture project';
  const main = p.scenes.main;
  main.name = '01 · Fixture';
  main.n = 192;
  main.work = [0, 192];
  p.media.push({
    id: 'fixture-tone',
    name: 'Fixture tone (synth)',
    type: 'audio',
    tone: { preset: 16, pitch: 0.6, seconds: 8 },
  });

  // 3D stage scene with saved views, referenced by a comp on main.
  const stage = makeScene('03 · Stage', 1920, 1080, 24, 144);
  stage.space = { mode: 'Cinematic', shadows: true, shadowSize: 1024 };
  p.scenes[stage.id] = stage;
  p.media.push({
    id: 'fixture-stage',
    name: '03 · Stage',
    type: 'comp',
    scene: stage.id,
    w: stage.w,
    h: stage.h,
  });
  const cam = installSpace(makeLayer('camera', 'Camera', '', stage), stage, { role: 'Camera' }, { x: -1, y: 1.5, z: 6 });
  insertKey(cam, 'x', 0, -1, 'Linear');
  insertKey(cam, 'x', 143, 1, 'Linear');
  stage.layers.push(cam);
  const block = installSpace(
    makeLayer('model', 'Block', '', stage),
    stage,
    { role: 'Block', shape: 'Box' },
    { x: 0, y: 0.8, z: 0 }
  );
  stage.layers.push(block);
  stage.views = ([0, 72, 143] as const).map((f, i) => {
    const list = [layerEntry(cam, stage, f, (k) => rawValue(cam.props[k], f))];
    return namedAngle(frameOf(stage, stagePose(stage, list, f)), ['Wide', 'Close', 'Pullback'][i], f);
  });

  // Main scene layers: flat camera, keyed shape, comp, tone audio, rig.
  const flatCam = makeLayer('camera', 'Camera', '', main);
  prop(flatCam, 'x').v = 960;
  prop(flatCam, 'y').v = 540;
  insertKey(flatCam, 'zoom', 0, 100, 'Linear');
  insertKey(flatCam, 'zoom', 96, 150, 'Linear');
  main.layers.push(flatCam);

  const art = makeLayer('shape', 'Artwork', '', main, '#838eee');
  art.shape = 'Rectangle';
  insertKey(art, 'x', 0, 100, 'Linear');
  insertKey(art, 'x', 96, 300, 'Linear');
  main.layers.push(art);

  const comp = makeLayer('comp', 'Stage · 3D', 'fixture-stage', main, '#838eee');
  comp.child = stage.id;
  comp.src = 'fixture-stage';
  main.layers.push(comp);

  const tone = makeLayer('audio', 'Tone', 'fixture-tone', main, '#55d5a0');
  main.layers.push(tone);

  const rig = makeLayer('group', 'Rig · Hero', '', main, '#26314e');
  rig.open = true;
  createRig(rig);
  main.layers.push(rig);
  const pelvis = appendBone(rig, [0, 0], [0, -100])!;
  const chest = appendBone(rig, [0, -100], [0, -160], pelvis.id)!;
  appendBone(rig, [0, -160], [60, -120], chest.id);
  const partLayer = makeLayer('vector', 'Rig · Part', '', main, '#26314e');
  partLayer.drawings = { 1: { strokes: [rectStroke('#26314e')] } };
  partLayer.folder = rig.id;
  partLayer.parent = rig.id;
  partLayer.socket2 = chest.id;
  registerPart(rig, partLayer, chest.id, 'Cutout');
  main.layers.push(partLayer);
  insertKey(rig, channel(chest), 0, 0, 'Linear');
  insertKey(rig, channel(chest), 48, 18, 'Linear');

  return p;
}
