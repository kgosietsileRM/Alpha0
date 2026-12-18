import { ids } from './model';
import { normals, isolate, packScalar, type Lab } from './channels';
import { exportIsolate, exportNormals, exportOrm, type OrmSource } from './nativeChannels';
import { strToU8 } from 'fflate';
import { exportArchive } from '@/engine/archive';
import { makeCanvas } from '@/app/dom';
import { say } from '@/app/overlays';
import { safeName } from '@/engine/io';
import { chooseDestination, writeDestination, destinationMessage } from '@/engine/saveFile';
import { skinBox, paintSkinned } from '@/engine/compositor';
import { pointBounds } from '@/nodes/contours';
import type { Material, MapID } from './model';
import type { Layer, Scene } from '@/model/types';
import { texture, transformTile } from './texture';
import { values } from './shade';
import { unionBounds, fieldFor } from '@/flat/skin';
function png(c: HTMLCanvasElement) {
  return new Promise<Blob>((done, fail) =>
    c.toBlob((blob) => (blob ? done(blob) : fail(Error('PNG'))), 'image/png')
  ).finally(() => {
    c.width = 1;
  });
}
/** Material Studio and its PNG export use identical UVs at the playhead.
 * The dock can still export an unprojected tile for use in other software. */
export function mappedTile(sc: Scene, l: Layer, f: number, m: Material, k: MapID) {
  return transformTile(
    texture(k, m, l, sc, f, { proof: true }, m.size, true),
    m.maps[k],
    m.smooth,
    l.surface,
    values(l, sc, f),
    k === 'normal'
  );
}
export async function exportMap(sc: Scene, l: Layer, f: number, m: Material, k: MapID, mapped = false) {
  try {
    const target = await chooseDestination(
      safeName(m.name) + '-' + k + '.png',
      'png',
      'image/png',
      'Material map'
    );
    if (!target) return;
    const c = mapped ? mappedTile(sc, l, f, m, k) : texture(k, m, l, sc, f, { proof: true, output: true });
    await writeDestination(target, await png(c));
    say(
      (target.kind === 'download' ? 'Download started: ' : 'Export saved: ') + destinationMessage(target),
      'FileDown'
    );
  } catch {
    say('Could not render this map', 'Info');
  }
}
/** Capture the same surface passes used by lit 3D cards, with a common
 * aspect ratio and bounds. These are object-local maps, not scene stills. */
export async function bakeCard(sc: Scene, l: Layer, f: number, m: Material) {
  try {
    const target = await chooseDestination(
      safeName(l.name) + '-maps.zip',
      'zip',
      'application/zip',
      'Surface maps'
    );
    if (!target) return;
    let box = skinBox(l, sc, f);
    if (l.skeleton?.skin) {
      const mesh = fieldFor(l, sc, f, box);
      if (mesh) box = unionBounds(box, pointBounds(mesh.vertices));
    }
    if (l.plane) box = unionBounds(box, pointBounds(l.plane.corners));
    const [x, y, w, h] = box;
    const scale = m.size / Math.max(w, h);
    const files: Record<string, Uint8Array> = {};
    const passes = ['albedo', 'normal', 'orm', 'emit'] as const;
    const maps = passes.map((map) => {
      const c = makeCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))),
        g = c.getContext('2d')!;
      g.scale(c.width / w, c.height / h);
      g.translate(-x, -y);
      paintSkinned(g, l, f, sc, { output: true, proof: true, captureMap: { layer: l.id, map } });
      return png(c);
    });
    const blobs = await Promise.all(maps);
    for (const [i, b] of blobs.entries()) files[passes[i] + '.png'] = new Uint8Array(await b.arrayBuffer());
    files['material.json'] = strToU8(
      JSON.stringify(
        {
          name: m.name,
          layer: l.name,
          frame: f,
          bounds: box,
          layout: {
            albedo: 'sRGB + opacity',
            normal: 'tangent, green up',
            orm: 'R: ambient occlusion, G: roughness, B: metalness',
            emit: 'emissive, sRGB',
          },
        },
        null,
        2
      )
    );
    const archive = await exportArchive(files);
    await writeDestination(target, new Blob([new Uint8Array(archive)], { type: 'application/zip' }));
    say(
      (target.kind === 'download' ? 'Download started: ' : 'Export saved: ') + destinationMessage(target),
      'FileDown'
    );
  } catch {
    say('Could not export the surface maps', 'Info');
  }
}

/** These are square UV tiles, not the silhouette-cropped lit-card passes. */
export function labTile(sc: Scene, l: Layer, f: number, m: Material, k: MapID, lab: Lab) {
  const { pass } = lab;
  const c = pass === 'ORM' ? makeCanvas(m.size, m.size) : mappedTile(sc, l, f, m, k);
  if (pass === 'RGBA') return c;
  const g = c.getContext('2d')!,
    im = g.getImageData(0, 0, m.size, m.size);
  if (pass === 'ORM') {
    const { mt_rough, mt_metal } = values(l, sc, f);
    for (const [key, idx, bias] of [
      ['ao', 0, 0],
      ['rough', 1, mt_rough],
      ['metal', 2, mt_metal],
    ] as const) {
      const map = m.maps[key],
        tile = map.enabled ? mappedTile(sc, l, f, m, key) : undefined;
      const d = tile?.getContext('2d')!.getImageData(0, 0, m.size, m.size).data;
      packScalar(im.data, idx, d, map.strength, bias);
      if (tile) tile.width = 1;
    }
  } else if (pass === 'Normal') normals(im.data, m.size, lab.relief, lab.directX);
  else isolate(im.data, pass);
  g.putImageData(im, 0, 0);
  return c;
}
export function tileSheet(tile: HTMLCanvasElement) {
  const side = Math.min(512, tile.width),
    out = makeCanvas(3 * side, 3 * side),
    g = out.getContext('2d')!;
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) g.drawImage(tile, side * x, side * y, side, side);
  tile.width = 1;
  return out;
}
const suffix: Record<MapID, string> = {
  base: 'BaseColor',
  metal: 'Metallic',
  rough: 'Roughness',
  normal: 'Normal',
  alpha: 'Opacity',
  ao: 'AO',
  height: 'Height',
  emit: 'Emission',
};
export async function saveLab(sc: Scene, l: Layer, f: number, m: Material, k: MapID, lab: Lab) {
  try {
    const name =
      lab.pass === 'ORM'
        ? 'ORM'
        : lab.pass === 'Normal'
          ? 'Normal-' + (lab.directX ? 'DX' : 'GL')
          : suffix[k] + (lab.pass === 'RGBA' ? '' : '-' + lab.pass);
    const target = await chooseDestination(
      safeName(m.name) + '_' + name + '.png',
      'png',
      'image/png',
      'Material texture'
    );
    if (!target) return;
    let c: HTMLCanvasElement;
    if (lab.pass === 'Normal') {
      c = mappedTile(sc, l, f, m, k);
      const ctx = c.getContext('2d')!,
        image = ctx.getImageData(0, 0, m.size, m.size);
      await exportNormals(image.data, m.size, lab.relief, lab.directX);
      ctx.putImageData(image, 0, 0);
    } else if (lab.pass === 'ORM') {
      c = makeCanvas(m.size, m.size);
      const ctx = c.getContext('2d')!,
        image = ctx.getImageData(0, 0, m.size, m.size);
      const { mt_rough, mt_metal } = values(l, sc, f);
      const sources = (
        [
          ['ao', 0],
          ['rough', mt_rough],
          ['metal', mt_metal],
        ] as const
      ).map(([key, bias]) => {
        const map = m.maps[key],
          tile = map.enabled ? mappedTile(sc, l, f, m, key) : undefined;
        const data = tile?.getContext('2d')!.getImageData(0, 0, m.size, m.size).data;
        if (tile) tile.width = 1;
        return { data, strength: map.strength, bias };
      }) as [OrmSource, OrmSource, OrmSource];
      await exportOrm(image.data, sources);
      ctx.putImageData(image, 0, 0);
    } else if (lab.pass !== 'RGBA') {
      c = mappedTile(sc, l, f, m, k);
      const ctx = c.getContext('2d')!,
        image = ctx.getImageData(0, 0, m.size, m.size);
      await exportIsolate(image.data, lab.pass);
      ctx.putImageData(image, 0, 0);
    } else c = labTile(sc, l, f, m, k, lab);
    await writeDestination(target, await png(c));
    say(
      (target.kind === 'download' ? 'Download started: ' : 'Export saved: ') + destinationMessage(target),
      'FileDown'
    );
  } catch {
    say('Could not export this texture', 'Info');
  }
}
export async function tileArchive(sc: Scene, l: Layer, f: number, m: Material) {
  try {
    const maps = ids.filter((k) => m.maps[k].enabled);
    if (!maps.length) return say('Enable at least one map first.', 'Info');
    const target = await chooseDestination(
      safeName(m.name) + '-tiles.zip',
      'zip',
      'application/zip',
      'Texture set'
    );
    if (!target) return;
    const files: Record<string, Uint8Array> = {};
    // Freeze every pass at the same frame before yielding to PNG encoding.
    const blobs = await Promise.all(maps.map((k) => png(mappedTile(sc, l, f, m, k))));
    for (const [i, blob] of blobs.entries())
      files[suffix[maps[i]] + '.png'] = new Uint8Array(await blob.arrayBuffer());
    files['tiles.json'] = strToU8(
      JSON.stringify(
        {
          name: m.name,
          layer: l.name,
          frame: f,
          resolution: m.size,
          channels: Object.fromEntries(maps.map((k) => [k, suffix[k] + '.png'])),
          layout: 'Square UV tiles before surface lighting. Normal: tangent, green up.',
        },
        null,
        2
      )
    );
    await writeDestination(target, new Blob([await exportArchive(files)], { type: 'application/zip' }));
    say(
      (target.kind === 'download' ? 'Download started: ' : 'Export saved: ') + destinationMessage(target),
      'FileDown'
    );
  } catch {
    say('Could not export the texture set', 'Info');
  }
}
