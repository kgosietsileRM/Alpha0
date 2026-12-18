import type { StageLink } from '@/space/stageLink';
import { makeLayer } from '@/model/factory';
import type { Layer, Scene } from '@/model/types';
import { canCard, type RenderMode } from '@/space/data';
import type { NodeKind } from './catalog';
import { blankGraph, connect, createNode, moveLayers, ownerOf, type GraphLayer } from './graph';
import { recipe, recipes } from './recipes';
import type { GraphNode } from './types';

export const spatialPresets = [
  'globe3',
  'pulse3',
  'rail3',
  'rise3',
  'relay3',
  'orrery',
  'blocks3',
  'cables3',
  'woods3',
  'rig3',
  'opal',
] as const;
export type Branch = 'selection' | 'planes' | 'ring';
export type SpatialRecipe = Branch | (typeof spatialPresets)[number];
export const examples = {
  selection: [
    'Route selected layers',
    'Layers3',
    'Keep your selected layers as editable graph members. Join them, transform the scene, and render one composited image.',
  ],
  planes: [
    'Parallax from artwork',
    'SquareStack',
    'Move the selected artwork into a depth stack. A slow camera move reveals the layers.',
  ],
  ring: [
    'Instance this prop',
    'Boxes',
    'Turn a single prop into a ring of animated instances. The original remains editable inside the graph.',
  ],
} as const;
export function spatialRecipeInfo(k: SpatialRecipe) {
  return k === 'planes' || k === 'selection' || k === 'ring' ? examples[k] : recipes[k];
}
export function eligibleSources(sc: Scene, selection: string[]) {
  return sc.layers.filter(
    (l) => selection.includes(l.id) && !l.lock && !l.guide && (l.space || canCard(l)) && !ownerOf(sc, l.id)
  );
}
/** Pack a selection into a small tree of Join 3D nodes. The timeline records
 * stay editable. No render images or intermediate scenes enter the document. */
export function fromLayers(sc: Scene, list: Layer[], kind: Branch) {
  const g = blankGraph();
  function add(k: NodeKind, x: number, y: number, values: GraphNode['values'] = {}) {
    const n = createNode(k, x, y);
    Object.assign(n.values, values);
    g.nodes.push(n);
    return n;
  }
  function link(source: GraphNode, to: GraphNode, input = 'space', output = 'space') {
    const error = connect(g, { from: source.id, output, to: to.id, input });
    if (error) throw Error(error);
  }
  if (!list.length || list.length > 48) throw Error('Select 1 to 48 member layers');
  const cards = kind === 'planes';
  let col = 0,
    layer = list.map((l, i) => {
      const n = add(cards ? 'card3D' : 'member3D', 0, i * (cards ? 290 : 158), { layer: l.id });
      n.label = l.name.slice(0, 512);
      return n;
    });
  while (layer.length > 1) {
    col += 272;
    const merged: GraphNode[] = [];
    for (let i = 0; i < layer.length; i += 4) {
      const batch = layer.slice(i, i + 4);
      const node = add('merge3D', col, (batch[0].y + batch.at(-1)!.y) / 2);
      batch.forEach((item, k) => link(item, node, 'abcd'[k]));
      merged.push(node);
    }
    layer = merged;
  }
  col += 272;
  const y = layer[0].y;
  const transform = cards
    ? add('stack3D', col, y, { gap: Math.round(sc.w * 0.24) })
    : add('transform3D', col, y, kind === 'ring' ? { sx: 45, sy: 45, sz: 45 } : {});
  link(layer[0], transform);
  const output = add('render3D', col + (kind === 'ring' ? 3 : 1) * 272, y);
  if (cards) {
    const wave = add('wave', col, y + 377, { amplitude: sc.w * 0.11, frequency: 0.13 });
    const camera = add('camera3D', col + 275, y + 351, { z: (-sc.w * 32) / 36, aim: 'Free' });
    link(wave, camera, 'x', 'value');
    link(camera, output, 'camera');
  }
  if (kind === 'ring') {
    const array = add('radial3D', col + 272, y, { plane: 'XZ', count: 9, radius: sc.h * 0.44 });
    const animate = add('animate3D', col + 544, y, { scale: 8, y: sc.h * 0.056, spin: 40 });
    const cam = add('orbitCam3D', col + 544, y + 468, {
      height: sc.h * 0.72,
      radius: sc.h * 1.65,
      lens: Math.min(44, (54 * sc.h) / sc.w),
      speed: 13,
    });
    const kit = add('kit3D', col + 272, y + 458, { look: 'Softbox', power: 132 });
    link(transform, array);
    link(array, animate);
    link(animate, output);
    link(cam, output, 'camera');
    link(kit, output, 'lights');
  } else link(transform, output);
  return g;
}
export function buildSpatialGraph(
  sc: Scene,
  kind: SpatialRecipe,
  inputs: Layer[],
  name: string,
  mode: 'Scene settings' | RenderMode,
  stage: StageLink = kind === 'selection' ? 'Timeline rig' : 'Independent'
) {
  const selected = kind === 'planes' || kind === 'selection' || kind === 'ring';
  const graph = selected ? fromLayers(sc, inputs, kind) : recipe(kind, [], '', sc);
  const group: GraphLayer = {
    ...makeLayer('group', name || spatialRecipeInfo(kind)[0], '', sc),
    nodeGraph: graph,
    open: true,
    icon: 'Workflow',
    color: '#5ac7ae',
  };
  const output = graph.nodes.find((n) => n.kind === 'render3D')!;
  output.values.mode = mode;
  output.values.stage = stage;
  sc.layers.unshift(group);
  if (selected)
    moveLayers(
      sc,
      inputs.map((l) => l.id),
      group
    );
  return group;
}
