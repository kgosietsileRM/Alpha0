import { workingProject } from '@/state/editor';
import { modal, pop, say } from '@/app/overlays';
import { field, help, numField, two } from '@/components/Fields';
import { types } from '@/model/constants';
import { pad } from '@/model/math';
import { bakeRange, bakedChannels, bakeTargets, restoreChannel } from '@/nodes/bake';
import { propertyName } from '@/nodes/channels';
import {
  activeGraph,
  ancestors,
  isGraph,
  members,
  moveLayers,
  ownerOf,
  syncBundleOuts,
  syncClosureEvals,
  syncOperationInputs,
  starterGraph,
  type GraphLayer,
} from '@/nodes/graph';
import type { NodeGraph } from '@/nodes/types';
import { L, cur, scene } from '@/state/access';
import { patchUI, readUI, selectLayer } from '@/state/editor';
import { assertEditable, mutate } from '@/state/history';
import { scrollToLayer, setMode } from '@/timeline/viewport';
import { addLayer } from './edit';
import { at } from './menus';
import { register, run, type Anchor } from './registry';

/** A definition is edited through the ordinary node tools, not a second copy. */
export function graphDocument(id: string): GraphLayer | undefined {
  const [owner, key] = id.split(':');
  const target = L(owner);
  if (!isGraph(target)) return;
  if (!key) return target;
  const type = workingProject().nodeTypes?.find((t) => t.id === key);
  return type ? { ...target, id, name: type.name, nodeGraph: type.body } : undefined;
}
export function graphEdit(
  id: string,
  edit: (g: NodeGraph, layer: GraphLayer) => void,
  message?: string,
  redraw = true
) {
  const layer = graphDocument(id);
  if (layer && assertEditable(layer))
    mutate(() => {
      edit(layer.nodeGraph, layer);
      syncClosureEvals(layer.nodeGraph);
      syncBundleOuts(layer.nodeGraph);
      syncOperationInputs(layer.nodeGraph);
    }, message, redraw);
}
export function addNodeLayer() {
  const sc = scene();
  let index = 1;
  while (sc.layers.some((l) => l.name === 'Node Graph ' + pad(index))) index++;
  mutate(() => {
    const selected = cur();
    const at = selected ? (ancestors(selected, sc).at(-1) ?? selected).id : undefined;
    const g = addLayer('group', 'Node Graph ' + pad(index), '', at);
    delete g.folder;
    g.color = '#5ac7ae';
    g.icon = 'Workflow';
    g.open = true;
    g.nodeGraph = starterGraph();
    patchUI({
      nodeOwner: g.id,
      searching: false,
      layerFilter: 'all',
      layerQ: '',
      isolate: null,
      tool: 'select',
    });
  });
  if (readUI().mode === 'graph' || readUI().mode === 'sheet') setMode('timeline');
  if (readUI().mode !== 'nodes') {
    requestAnimationFrame(() => {
      if (cur()) scrollToLayer(cur()!.id);
    });
    say('Node Graph added · Drop layers into the group', 'Workflow');
  }
}
function currentGraph() {
  return activeGraph(scene(), readUI().nodeOwner, readUI().sel[0]);
}
export function addMemberMenu(groupId: string, anchor: Anchor) {
  const group = L(groupId);
  if (!isGraph(group) || !assertEditable(group)) return;
  const blocked = new Set([group, ...ancestors(group, scene()), ...members(scene(), groupId)]);
  const options = scene().layers.filter((l) => !blocked.has(l));
  pop(
    anchor,
    [
      'Move into ' + group.name,
      ...options.map((l) => [
        l.name,
        'node-attach',
        l.icon || types[l.type][1],
        types[l.type][0],
        groupId + ':' + l.id,
      ]),
      !options.length && 'All scene layers are in this group',
      '-',
      ['New layer…', 'node-new-member', 'Plus', '', groupId],
    ],
    254
  );
}
export function showBake(id: string, selected?: string) {
  const group = L(id),
    sc = scene();
  if (!isGraph(group) || !assertEditable(group)) return;
  const targets = bakeTargets(sc, group, readUI().frame);
  if (!targets.length)
    return say('Connect an active Set Property or motion path to an unlocked member', 'Info');
  const initial = targets.findIndex((t) => t.node === selected);
  modal(
    'Bake to keyframes',
    <>
      {field('Driven channels', 'target', initial >= 0 ? String(initial) : 'all', [
        ['all', `All driven channels (${targets.length})`],
        ...targets.map(({ layer, key, motion }, i) => [
          String(i),
          `${layer.name} · ${motion ? 'Motion path (X, Y, angle)' : propertyName(layer, key)}`,
        ]),
      ])}
      {two(
        numField('First frame', 'start', sc.work[0], 0, sc.n - 1, 1),
        numField('Last frame', 'end', sc.work[1] - 1, 0, sc.n - 1, 1)
      )}
      {numField('Step (frames)', 'step', 1, 1, sc.n, 1)}
      {help(
        'Timeline keys take over inside this range. The original curves and graph stay intact. Use Restore baked channels to return to live control.'
      )}
    </>,
    {
      ok: 'Bake keys',
      icon: 'Diamond',
      submit: (v) => {
        const list = v.target === 'all' ? targets : [targets[+v.target]];
        if (+v.end < +v.start) {
          say('Last frame must follow first frame', 'Info');
          return false;
        }
        if (+v.end < group.in || +v.start >= group.out) {
          say('Choose frames inside the graph layer', 'Info');
          return false;
        }
        if (
          (Math.ceil((+v.end - +v.start) / +v.step) + 1) * list.reduce((n, t) => n + (t.motion ? 3 : 1), 0) >
          200000
        ) {
          say('Choose a smaller bake range', 'Info');
          return false;
        }
        let count = 0;
        mutate(() => {
          count = bakeRange(sc, list, Math.max(group.in, +v.start), Math.min(group.out - 1, +v.end), +v.step);
          selectLayer(list[0].layer.id);
          patchUI({ prop: list[0].motion ? 'motionX' : list[0].key });
        });
        say(`Baked ${count} keyframe${count === 1 ? '' : 's'}`, 'Diamond');
      },
    }
  );
}
export function restoreBakes(id: string) {
  const group = L(id);
  if (!isGraph(group) || !assertEditable(group)) return;
  const list = bakedChannels(scene(), group).filter(({ layer }) => !layer.lock);
  if (!list.length) return say('No unlocked baked channels', 'Info');
  modal(
    'Restore baked channels',
    <>
      {field('Restore original animation', 'target', 'all', [
        ['all', `All baked channels (${list.length})`],
        ...list.map(({ layer, key }, i) => [String(i), `${layer.name} · ${propertyName(layer, key)}`]),
      ])}
      {help(
        'Remove baked keys and any edits made to them. Connected nodes will drive the restored channels again.'
      )}
    </>,
    {
      ok: 'Restore',
      icon: 'RotateCcw',
      submit: (v) =>
        mutate(() => {
          for (const { layer, key } of v.target === 'all' ? list : [list[+v.target]])
            restoreChannel(layer, key);
        }, 'Original animation restored'),
    }
  );
}

register({
  'open-nodes': (v) => {
    const group = ownerOf(scene(), v) || currentGraph();
    if (group) {
      selectLayer(group.id);
      patchUI({ nodeOwner: group.id });
    }
    run('mode', 'nodes');
  },
  'node-members': (id, el) => addMemberMenu(id, at(el)),
  'node-new-member': (id, el) => registerNewMemberMenu(id, at(el)),
  'node-create': (v) => {
    const [id, type] = v.split(':');
    const group = L(id);
    if (!isGraph(group) || !assertEditable(group)) return;
    selectLayer(id);
    patchUI({ nodeOwner: id });
    run('new-layer', type + ':' + id);
  },
  'node-attach': (v) => {
    const [id, member] = v.split(':'),
      group = L(id),
      layer = L(member);
    if (!isGraph(group) || !layer || !assertEditable(group)) return;
    if (ancestors(group, scene()).includes(layer) || group === layer)
      return say('Cannot create a group cycle', 'Info');
    mutate(() => {
      moveLayers(scene(), [member], group);
      patchUI({ nodeOwner: id });
      selectLayer(member);
    }, `${layer.name} added to ${group.name}`);
  },
  'node-detach': (v) => {
    const [id, member] = v.split(':'),
      group = L(id),
      layer = L(member);
    if (!isGraph(group) || !layer || !assertEditable(group)) return;
    mutate(() => {
      moveLayers(scene(), [member], group, false);
      selectLayer(group.id);
    }, 'Removed from group · layer kept on timeline');
  },
  'node-bypass': (v) =>
    graphEdit(v, (g) => {
      g.disabled = !g.disabled;
    }),
  'node-bake': (id) => showBake(id),
  'node-restore': (id) => restoreBakes(id),
});
function registerNewMemberMenu(id: string, el: Anchor) {
  pop(
    el,
    [
      'New layer in ' + (L(id)?.name || 'group'),
      ...(
        [
          'drawing',
          'vector',
          'shape',
          'solid',
          'text',
          'group',
          'null',
          'camera',
          'bone',
          'adjust',
          'guide',
        ] as const
      ).map((k) => [types[k][0], 'node-create', types[k][1], '', id + ':' + k]),
    ],
    220
  );
}
