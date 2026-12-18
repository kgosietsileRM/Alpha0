import { assets } from '@/space/assets';
import type { Layer } from '@/model/types';
import type { GraphNode, Signals } from './types';

/** Node Properties can name indices when a single source is known. The
 * underlying signal stays numeric, so cables, expressions and saved graphs
 * remain portable. Deliberately leave mixed rigs as free-form indices. */
export function indexChoices(n: GraphNode, id: string, inputs?: Signals, layer?: Layer) {
  if (
    (n.kind === 'rack3D' && ['a', 'b'].includes(id) && n.values.source !== 'Manual') ||
    (['meter3D', 'focus3D'].includes(n.kind) && id === 'index')
  ) {
    const all = inputs?.space,
      target = inputs?.target;
    const options =
      typeof target === 'object' && target.type === 'space' && target.items.length
        ? target.items
        : typeof all === 'object' && all.type === 'space'
          ? all.items.filter((e) => !['Light', 'Camera', 'World'].includes(e.o.role))
          : [];
    if (!options.length || options.length > 128) return;
    const list = options.map((e, index) => ({ index, label: `${index} · ${e.name}` }));
    const current = Number(n.values[id]);
    if (!list.some((o) => o.index === current))
      list.unshift({ index: current, label: `${current} · Unknown` });
    return list;
  }
  if (!['slot', 'pose', 'end', 'a', 'b', 'bone'].includes(id)) return;
  const key = n.kind === 'parent3D' ? 'parent' : 'space',
    signal = inputs?.[key];
  const set = typeof signal === 'object' && signal.type === 'space' ? signal.items : [];
  const models = set.filter((e) => e.o.role === 'Model');
  const source = n.kind === 'parent3D' ? set[Math.max(0, Math.round(Number(inputs?.index) || 0))] : models[0];
  if (!layer && !source) return;
  if (
    n.kind !== 'parent3D' &&
    models.some((e) => e.src !== source.src || (id === 'pose' && e.layer?.id !== source.layer?.id))
  )
    return;
  const asset = assets.get((layer?.src || source?.src) ?? '');
  if (!asset) return;
  let choices: string[] | undefined,
    none = '';
  if (n.kind === 'clip3D' && (id === 'a' || id === 'b')) {
    choices = asset.clips.map((clip, i) => clip.name || 'Clip ' + (i + 1));
    none = 'None';
  } else if (n.kind === 'pose3D' && id === 'pose') choices = source.o.poses?.map((p) => p.name);
  else if (n.kind === 'slot3D' && id === 'slot')
    choices = asset.surfaces.map((mat, i) => mat.name || 'Material ' + (i + 1));
  else if (
    (id === 'bone' || id === 'end') &&
    ['readBone', 'writeBone', 'fk3D', 'ik3D', 'parent3D'].includes(n.kind)
  ) {
    choices = asset.bones;
    if (n.kind === 'parent3D') none = 'Pivot';
  }
  if (!choices?.length) return;
  const list = choices.map((name, i) => ({ label: `${i} · ${name}`, index: i }));
  if (none) list.unshift({ label: none, index: -1 });
  const current = Number(n.values[id]);
  if (!list.some((o) => o.index === current)) list.unshift({ label: `${current} · Unknown`, index: current });
  return list;
}
