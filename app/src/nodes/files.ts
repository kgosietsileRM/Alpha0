import { isBoundary } from './catalog';
import { bundled, dependencies, cloneTypes } from './modules';
import type { NodeType } from './types';
import { makeCanvas } from '@/app/dom';
import { say } from '@/app/overlays';
import { layerFromMedia } from '@/commands/edit';
import { graphEdit, graphDocument } from '@/commands/nodes';
import { paintPicture } from '@/engine/compositor';
import { exportDialog, getExportAudioWav } from '@/engine/export';
import { requireFeature } from '@/licensing/gate';
import { renderSamples } from '@/engine/footage';
import { importFiles, safeName } from '@/engine/io';
import {
  chooseDestination,
  writeDestination,
  destinationResultMessage,
  type DestinationWriteResult,
} from '@/engine/saveFile';
import { inChildTree } from '@/engine/shapes';
import { pause } from '@/engine/transport';
import { copy, uid } from '@/model/math';
import type { MediaItem } from '@/model/types';
import { L, media, scene } from '@/state/access';
import { readUI, workingProject } from '@/state/editor';
import { upgradePaint } from './appearance';
import { asPicture } from './evaluate';
import { createNode, isGraph, MAX_NODES, members, type GraphLayer } from './graph';
import { sceneFrame } from './runtime';
import type { GraphNode, NodeGraph } from './types';

/** None of these actions are executed by the evaluator. Files are only read or
 * downloaded from a user gesture, including in projects supplied by others. */
export async function saveNodes(group: GraphLayer) {
  try {
    const target = await chooseDestination(
      safeName(group.name) + '.and',
      'and',
      'application/json',
      'Node graph'
    );
    if (!target) return;
    const data = {
      kineticNodes: 1,
      definitions: bundled(workingProject().nodeTypes ?? [], dependencies(group.nodeGraph)),
      graph: group.nodeGraph,
      bindings: members(scene(), group.id.split(':')[0]).map(({ id, name, type }) => ({ id, name, type })),
    };
    const result = await writeDestination(
      target,
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    );
    if (result !== 'cancelled') say(destinationResultMessage(target, result), 'FileDown');
  } catch (e) {
    say('Could not export node graph: ' + String(e), 'CircleAlert');
  }
}
export function parseNodes(text: string, group: GraphLayer, definitions: NodeType[] = []) {
  const data = JSON.parse(text, (key, value) =>
    ['__proto__', 'prototype', 'constructor'].includes(key) ? undefined : value
  ) as {
    kineticNodes: number;
    graph: NodeGraph;
    definitions?: NodeType[];
    bindings?: { id: string; name: string; type: string }[];
  };
  if (data?.kineticNodes !== 1) throw Error('Select an .and node graph file');
  const { list: defs } = cloneTypes(data.definitions ?? [], [data.graph]);
  definitions.push(...defs);
  upgradePaint(data.graph);
  const list = members(scene(), group.id.split(':')[0]);
  function match(id: string | number) {
    const binding = data.bindings?.find((b) => b.id === id);
    return (
      list.find((l) => l.id === id)?.id ??
      list.find((l) => l.name === binding?.name && l.type === binding?.type)?.id ??
      ''
    );
  }
  for (const d of defs)
    for (const p of d.inputs) if (p.type === 'layer' && p.initial) p.initial = match(p.initial);
  for (const n of [...data.graph.nodes, ...defs.flatMap((d) => d.body.nodes)])
    for (const key of [
      'layer',
      ...(n.component?.inputs.filter((p) => p.type === 'layer').map((p) => p.id) ?? []),
    ]) {
      const id = n.values[key];
      if (!id) continue;
      n.values[key] = match(id);
    }
  return data.graph;
}
export function attachMedia(
  group: GraphLayer,
  items: MediaItem[],
  node?: string,
  position?: { x: number; y: number }
) {
  const sc = scene();
  const owner = group.id.split(':')[0];
  if (!L(owner) || group.lock) return;
  for (const [index, item] of items.entries()) {
    if (item.scene && inChildTree(item.scene, sc.id)) {
      say('A scene cannot contain itself', 'Info');
      continue;
    }
    const layer = layerFromMedia(item, 0, owner);
    const ref = group.nodeGraph.nodes.find((n) => n.id === node);
    if (index === 0 && ref) ref.values.layer = layer.id;
    else if (position && group.nodeGraph.nodes.length < MAX_NODES) {
      const input = createNode('ref', position.x + 230 * index, position.y);
      input.values.layer = layer.id;
      group.nodeGraph.nodes.push(input);
    }
  }
}
export function importNodeMedia(
  id: string,
  files: File[],
  node?: string,
  position?: { x: number; y: number }
) {
  const g = graphDocument(id);
  if (!isGraph(g) || g.lock) return;
  return importFiles(files, (items) => attachMedia(g, items, node, position));
}
export function useAsset(id: string, asset: string, node?: string, position?: { x: number; y: number }) {
  const item = media(asset);
  if (!item) return;
  graphEdit(id, (_, group) => attachMedia(group, [item], node, position));
}
export function parseSamples(text: string) {
  const raw: unknown = text.trim().startsWith('[')
    ? JSON.parse(text)
    : text
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) =>
          line
            .split(/[,;\t]/)
            .at(-1)
            ?.trim()
        );
  if (!Array.isArray(raw)) throw Error('Use a numeric array or CSV');
  if (typeof raw[0] === 'string' && !Number.isFinite(+raw[0])) raw.shift();
  if (
    !raw.length ||
    raw.length > 36000 ||
    raw.some((x) => !['number', 'string'].includes(typeof x) || x === '' || !Number.isFinite(+x))
  )
    throw Error('Use 1–36,000 numeric rows');
  return raw.map(Number);
}
export async function loadSamples(group: string, id: string, file: File) {
  try {
    if (file.size > 2_000_000) throw Error('Use a data file smaller than 2 MB');
    const samples = parseSamples(await file.text());
    graphEdit(
      group,
      (g) => {
        const n = g.nodes.find((n) => n.id === id);
        if (n) n.samples = samples;
      },
      `${samples.length} samples loaded`
    );
  } catch {
    say('Choose a numeric CSV or JSON array with up to 36,000 rows', 'Info');
  }
}
export async function writeFile(view: GraphLayer, node: GraphNode) {
  const groupId = view.id.split(':')[0],
    path = (view.instancePath ?? '') + node.id;
  const group = L(groupId),
    sc = scene(),
    frame = readUI().frame;
  if (!isGraph(group)) return;
  pause();
  const format = node.values.format;
  if (format === 'Scene export…') {
    if (requireFeature('export')) exportDialog();
    return;
  }
  const port = format === 'PNG frame' ? 'image' : format === 'WAV work area' ? 'audio' : 'value';
  if (!view.instancePath && !view.nodeGraph.links.some((l) => l.to === node.id && l.input === port))
    return say(`Connect the ${port} input first`, 'Info');
  const name = safeName(`${workingProject().name}-${group.name}`);
  const input = (f: number) => sceneFrame(sc, f).graphs.get(groupId)?.inputs.get(path);
  try {
    const ext = port === 'image' ? 'png' : port === 'audio' ? 'wav' : 'csv';
    const filename = port === 'image' ? `${name}-${frame}.png` : `${name}.${ext}`;
    const mime = port === 'image' ? 'image/png' : port === 'audio' ? 'audio/wav' : 'text/csv';
    const target = await chooseDestination(filename, ext, mime, 'Node output');
    if (!target) return;
    let result: DestinationWriteResult;
    if (port === 'image') {
      const p = asPicture(input(frame)?.image);
      if (!p?.parts.length) return say('No image at this socket', 'Info');
      const canvas = makeCanvas(sc.w, sc.h);
      const videoFrames = new Map<string, HTMLCanvasElement>();
      await renderSamples(sc, frame, videoFrames, new Map());
      paintPicture(canvas, p, group, sc, frame, { output: true, videoFrames });
      const data = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!data) throw Error('Image encoding failed');
      result = await writeDestination(target, data);
    } else if (port === 'audio') {
      if ((sc.work[1] - sc.work[0]) / sc.fps > 600)
        return say('Choose a shorter work area (up to 10 minutes)', 'Info');
      const bytes = await getExportAudioWav(sc, sc.work[0], sc.work[1], { group: groupId, node: path });
      result = await writeDestination(target, new Blob([bytes], { type: 'audio/wav' }));
    } else {
      const rows = ['frame,value'];
      for (let i = sc.work[0]; i < sc.work[1]; i++) {
        const v = input(i)?.value;
        if (typeof v !== 'number') throw Error('Missing number');
        rows.push(`${i},${v}`);
      }
      result = await writeDestination(target, new Blob([rows.join('\n')], { type: 'text/csv' }));
    }
    if (result !== 'cancelled') say(destinationResultMessage(target, result), 'FileDown');
  } catch {
    say('Could not render this connection', 'CircleAlert');
  }
}

/** A copied subgraph has fresh local IDs but retains its member bindings. */
export function cloneSubgraph(nodes: GraphNode[], graph: NodeGraph, offset: number) {
  nodes = nodes.filter((n) => !isBoundary(n));
  const ids = new Map(nodes.map((n) => [n.id, uid()]));
  return {
    version: 1 as const,
    frames: graph.frames
      ?.filter((f) => f.members.every((k) => ids.has(k)))
      .map((f) => ({ ...f, id: uid(), members: f.members.map((id) => ids.get(id)!) })),
    notes: graph.notes
      ?.filter((a) => a.anchor && ids.has(a.anchor))
      .map((a) => ({ ...copy(a), id: uid(), anchor: ids.get(a.anchor!), x: a.x + offset, y: a.y + offset })),
    nodes: copy(nodes).map((n) => ({ ...n, id: ids.get(n.id)!, x: n.x + offset, y: n.y + offset })),
    links: graph.links
      .filter((l) => ids.has(l.from) && ids.has(l.to))
      .map((l) => ({ ...l, from: ids.get(l.from)!, to: ids.get(l.to)! })),
  };
}
