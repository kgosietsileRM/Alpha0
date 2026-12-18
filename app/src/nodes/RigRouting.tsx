import { useState } from 'react';
import { Icon, tip } from '@/components/controls';
import { isIn } from '@/model/tracks';
import { useEditor } from '@/state/editor';
import type { GraphNode, Port } from './types';
import { catalog } from './catalog';
import type { FieldProps } from './NodeFields';
import { asRig } from './rigFlow';
import { graphName, problemSource, routeFor, rigMember, rigDestinations } from './rigRoute';
import s from './RigProbe.module.css';

export interface RigProps extends Pick<FieldProps, 'n' | 'graph' | 'members' | 'group'> {
  onChoose: (node: GraphNode) => void;
  onRoute: (n: GraphNode, p: Port, target?: string) => void;
  onInsert: (button: HTMLElement, port: Port, side: 'in' | 'out') => void;
  edit: (change: (target: GraphNode) => void) => void;
}
export function RigRouting({ n, graph, group, members, onChoose, onRoute, onInsert }: RigProps) {
  const [choice, setChoice] = useState('');
  const hidden = useEditor((st) => group.hidden || !isIn(group, st.ui.frame));
  const g = group.nodeGraph,
    spec = catalog[n.kind],
    ins = graph.inputs.get(n.id),
    outs = graph.values.get(n.id);
  const signal = asRig(outs?.rig);
  const origin = g.links.find((w) => w.to === n.id && w.input === 'rig');
  const parent = origin && g.nodes.find((t) => t.id === origin.from);
  const bad = problemSource(g, graph, n);
  const issue = graph.issues.get(n.id);
  const rigPort = spec.inputs.find((p) => p.type === 'rig');
  const ports = spec.outputs.filter((p) => ['rig', 'geometry', 'image'].includes(p.type));
  const source = members.find((t) => t.id === signal?.source);
  const candidates = rigDestinations(g, graph, members, signal?.source);
  const dest = candidates.find((l) => l.id === choice) ?? candidates[0];
  const title = (node: GraphNode) => {
    const name = graphName(node);
    const l = node.kind === 'rigOut2' && members.find((t) => t.id === rigMember(node, graph));
    return l ? `${name} · ${l.name}` : name;
  };
  const hint = (node: GraphNode) =>
    node.muted ? 'Muted' : (graph.issues.get(node.id) ?? 'Socket has no value');
  function row(p?: Port) {
    if (p && outs?.[p.id] === undefined && n.kind === 'rigSkin2') return null;
    const path = routeFor(g, graph, n, p?.id);
    const single = ports.length < 2 || !p;
    if (path) {
      const end = path.blocked ?? path.end,
        problem = path.blocked;
      const text = problem ? hint(end) : g.disabled ? 'Graph off' : hidden ? 'Group inactive' : 'Connected';
      return (
        <div
          key={p?.id ?? 'end'}
          className={s.route}
          data-rig-route={problem ? 'blocked' : g.disabled || hidden ? 'inactive' : 'connected'}
        >
          <div className={s.status}>
            <Icon name={problem ? 'CircleAlert' : 'Link2'} size={12} />
            <span>
              {!single ? `${p.title} · ` : ''}
              {text}
            </span>
          </div>
          {n.id !== end.id ? (
            <button type="button" onClick={() => onChoose(end)} {...tip('Inspect ' + title(end))}>
              <span>{title(end)}</span>
              <Icon name="ArrowUpRight" size={13} />
            </button>
          ) : (
            <span>{title(end)}</span>
          )}
        </div>
      );
    }
    if (n.kind === 'rigOut2' || n.muted || issue) return null;
    const rig = p?.type === 'rig';
    return (
      <div key={p?.id ?? 'value'} className={s.route} data-rig-route="preview">
        <div className={s.status}>
          <Icon name="ScanEye" size={13} />
          <span>{!single ? `${p.title} · ` : ''}Preview only</span>
          {p && (
            <button
              type="button"
              disabled={group.lock}
              onClick={(ev) => onInsert(ev.currentTarget, p, 'out')}
              {...tip(`Add a node after ${p.title}`)}
            >
              <Icon name="Plus" size={13} />
              Continue
            </button>
          )}
        </div>
        {rig && signal && (
          <>
            {dest ? (
              <>
                {!source && (
                  <select
                    aria-label="Rig destination"
                    value={dest.id}
                    disabled={group.lock}
                    onChange={(ev) => setChoice(ev.currentTarget.value)}
                  >
                    {candidates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  data-add-rig-output=""
                  aria-label="Add Rig Output"
                  disabled={group.lock}
                  onClick={() => onRoute(n, p, dest.id)}
                >
                  <Icon name="ArrowUpRight" size={13} />
                  <span>Add Rig Output · {dest.name}</span>
                </button>
              </>
            ) : (
              <p>
                {source
                  ? 'Use the existing Rig Output for this member, or unlock the layer.'
                  : 'For visible links, add Skeleton drawing → Geometry Output. To drive artwork, add an unrigged member.'}
              </p>
            )}
          </>
        )}
        {p && !rig && (
          <button type="button" disabled={group.lock} onClick={() => onRoute(n, p)}>
            <Icon name="ArrowUpRight" size={13} />
            Add {p.title} Output
          </button>
        )}
        {!p && (
          <p>
            {n.kind === 'rigContact2'
              ? 'Connect Strength to a Magnet or Two-bone IK.'
              : 'Wire a coordinate or angle to a numeric input.'}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className={s.routes}>
      {bad && (
        <button type="button" className={s.warning} onClick={() => onChoose(bad)}>
          <Icon name="CircleAlert" size={13} />
          <span>
            {graphName(bad)} · {hint(bad)}
          </span>
          <Icon name="ArrowUpRight" size={12} />
        </button>
      )}
      {parent && parent !== bad && (
        <button
          type="button"
          onClick={() => onChoose(parent)}
          {...tip(`Inspect rig source · ${graphName(parent)}`)}
        >
          <Icon name="GitBranch" size={13} />
          <span>From · {graphName(parent)}</span>
          <Icon name="ArrowUpRight" size={12} />
        </button>
      )}
      {!n.muted && !parent && rigPort && n.kind !== 'rigLink2' && !asRig(ins?.rig) && (
        <>
          <p>Start with Skeleton, Bone or Rig Input.</p>
          <button
            type="button"
            disabled={group.lock}
            onClick={(ev) => onInsert(ev.currentTarget, rigPort, 'in')}
          >
            <Icon name="Plus" size={13} />
            Choose rig source
          </button>
        </>
      )}
      {!issue && !n.muted && (ports.length ? ports.map((p) => row(p)) : row())}
    </div>
  );
}
