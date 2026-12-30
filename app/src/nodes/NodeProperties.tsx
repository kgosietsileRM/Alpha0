import { Launch } from '@/fx/Launch';
import { GroupProperties, type GroupTools } from './GroupProperties';
import { surfaceStudio } from '@/surface/FinishStudio';
import { SignalProof } from './SignalProof';
import { RigProbe } from './RigProbe';
import { DrawingPreview } from './draw/Preview';
import { drawingSpec } from './draw/catalog';
import { SketchEditor, sketchSectionTitle } from './draw/SketchEditor';
import { sketchKinds } from './draw/sketch';
import { run } from '@/commands/registry';
import { SpaceProbe } from './SpaceProbe';
import { Icon, cx, styleVars, tip } from '@/components/controls';
import type { ReactNode } from 'react';
import { FileControls, GizmoControl, display, nodeFields, type FieldProps } from './NodeFields';
import { actionMenu, type MenuAction } from './NodeLibrary';
import { SourcePaint } from './PaintFields';
import { activePaintPort, propertyPages } from './appearance';
import { isBoundary, specFor, categories, portColors, subcategoryFor } from './catalog';
import { spaceNodes } from './spaceCatalog';
import { atPin } from './clothMesh';
import { objectSignal } from './fields';
import { asRef } from './evaluate';
import { canSupplyShape } from './simulationInputs';
import { compatible, MAX_PINS } from './graph';
import { finishPages, type Socket } from './layout';
import type { Control, GraphNode, Port } from './types';
import c from './NodeCard.module.css';
import s from './NodeProperties.module.css';
import { Select } from '@/components/FormControls';

interface Props extends Omit<FieldProps, 'n'> {
  selected: GraphNode[];
  prefix: string;
  custom: ReactNode;
  tools?: GroupTools;
  multi: ReactNode;
  picking: boolean;
  onChoose: (n: GraphNode) => void;
  onClose: () => void;
  onZoom: (n: GraphNode) => void;
  onRender: (n: GraphNode) => void;
  onRoute: (n: GraphNode, p: Port, target?: string) => void;
  onPins: (n: GraphNode) => void;
  onDisconnect: (s: Socket) => void;
  onLink: (from: Socket, to: Socket) => void;
  onInsert: (anchor: HTMLElement, to: Socket) => void;
  onMember: (id: string, to: Socket) => void;
}
const nameOf = (n: GraphNode) => n.label || specFor(n).title;
function badge(n: GraphNode) {
  const spec = specFor(n);
  return (
    <i className={s.badge} style={{ background: categories[spec.category as keyof typeof categories][1] }}>
      <Icon name={spec.icon} size={14} />
    </i>
  );
}
/** Single selection is the shared target for cards, the inspector and the
 * viewport pin tool. When zoomed far out, the node list is a selection aid. */
export function NodeProperties(props: Props) {
  const { selected, group, graph } = props;
  const n = selected.length === 1 ? selected[0] : undefined;
  const nodes = selected.length ? selected : group.nodeGraph.nodes;
  const panel = props.tools && (!selected.length || (n && isBoundary(n)));
  const gizmoNodes = panel
    ? []
    : group.nodeGraph.nodes.filter((x) => specFor(x).controls.some((c) => c.id === 'pose'));
  return (
    <aside id="node-properties" className={s.panel} aria-label="Node Properties" data-property-for={n?.id} data-inspector-panel="">
      <div className={s.head}>
        <Icon name={panel ? 'Component' : 'SlidersHorizontal'} size={15} />
        <strong>{panel ? (n ? 'Slot Properties' : 'Group Properties') : 'Node Properties'}</strong>
        <button type="button" className="btn" {...tip('Close node properties')} onClick={props.onClose}>
          <Icon name="X" size={15} />
        </button>
      </div>
      {n && !panel ? (
        <Inspector key={n.id} {...props} n={n} />
      ) : (
        <div className={s.scroll} key={n?.id ?? 'list'}>
          {panel && props.tools && (
            <GroupProperties tools={props.tools} members={props.members} boundary={n} zoom={props.onZoom} />
          )}
          {!panel && (
            <div className={s.indexHeading}>
              {selected.length ? `${selected.length} selected` : 'Select a node'}
              <small>{selected.length ? 'Inspect one' : nodes.length}</small>
            </div>
          )}
          {props.multi}
          {!panel && gizmoNodes.length > 0 && (
            <section className={s.gizmos} aria-label="Graph gizmos">
              <h4>Gizmos</h4>
              {gizmoNodes.map((gn) => (
                <div key={gn.id} className={s.gizmoItem}>
                  <span>{gn.label || specFor(gn).title}</span>
                  <GizmoControl {...props} n={gn} />
                </div>
              ))}
            </section>
          )}
          {!panel &&
            nodes.map((item) => (
            <button
              className={s.choose}
              type="button"
              key={item.id}
              onClick={() => props.onChoose(item)}
              {...tip(`Inspect ${nameOf(item)}`)}
            >
              {badge(item)}
              <span>{nameOf(item)}</span>
              {item.muted ? (
                <Icon name="Power" size={13} />
              ) : graph.issues.has(item.id) ? (
                <i className={s.warning}>
                  <Icon name="CircleAlert" size={13} />
                </i>
              ) : (
                <small>{specFor(item).category}</small>
              )}
            </button>
          ))}
          {!panel && !nodes.length && <p className={s.info}>Use Add Node to start a graph.</p>}
        </div>
      )}
    </aside>
  );
}
function Inspector(props: Props & { n: GraphNode }) {
  const { n, group, members, graph, picking } = props;
  const {
    spec,
    control,
    inlet,
    outputs,
    inputs,
    issue,
    edit,
    ink,
    dynMeta,
    dynCount,
    dynMax,
    isDynamicExtra,
    addDynamicInput,
    removeDynamicInput,
  } = nodeFields(props);
  const { nodes, links } = group.nodeGraph;
  const drawing = drawingSpec(n.kind);
  const mesh = graph.cloth.get(n.id);
  const port = (id: string): Socket => ({ id: n.id, port: id, side: 'in' });
  const gizmoPose = spec.controls.find((c) => c.id === 'pose');
  function connections(el: HTMLElement, p: Port) {
    const target = port(p.id);
    const actions: (string | MenuAction)[] = [
      `Connect ${p.title}`,
      { name: 'Add compatible node…', icon: 'Plus', run: () => props.onInsert(el, target) },
    ];
    if (props.tools)
      actions.push({
        name: 'Expose as group input',
        icon: 'ArrowRightToLine',
        run: () => props.tools?.expose('inputs', n.id, p.id),
      });
    if (p.type === 'collider' && members.length) {
      const available = members.filter(canSupplyShape);
      if (available.length) actions.push('Member layers');
      for (const l of available) {
        const ref = nodes.find((item) => asRef(graph.values.get(item.id)?.layer)?.id === l.id);
        actions.push({
          name: l.name,
          icon: l.icon || 'Layers',
          run: () =>
            ref
              ? props.onLink({ id: ref.id, port: 'layer', side: 'out' }, target)
              : props.onMember(l.id, target),
        });
      }
    }
    const sources: MenuAction[] = [];
    for (const item of nodes) {
      if (item.id === n.id) continue;
      const def = specFor(item);
      for (const pin of def.outputs) {
        if (!compatible(pin.type, p.type)) continue;
        if (p.type === 'collider' && pin.type === 'layer' && asRef(graph.values.get(item.id)?.layer))
          continue;
        if (
          p.type === 'collider' &&
          pin.type === 'force' &&
          !objectSignal(graph.values.get(item.id)?.force, 'force')?.fields.some((f) => f.kind === 'collider')
        )
          continue;
        const detail = members.find((l) => l.id === item.values.layer)?.name;
        const label = item.kind === 'ref' && detail ? detail : nameOf(item);
        sources.push({
          name: `${label} · ${pin.title}`,
          icon: def.icon,
          run: () => props.onLink({ id: item.id, port: pin.id, side: 'out' }, target),
        });
      }
    }
    if (sources.length) actions.push('Existing outputs', ...sources);
    actionMenu(el, actions, 246);
  }
  function property(field: Control) {
    return (
      <div key={field.id} className={cx(c.row, s.row, s.labeled)}>
        <span>{field.title}</span>
        {control(field)}
      </div>
    );
  }
  function input(p: Port) {
    const wire = links.find((l) => l.to === n.id && l.input === p.id);
    const from = wire && nodes.find((item) => item.id === wire.from);
    const empty =
      !wire &&
      p.initial === undefined &&
      p.type !== 'layer' &&
      p.type !== 'boolean' &&
      !['time', 'frame'].includes(p.id) &&
      !(n.kind === 'set' && p.id === 'value');
    const member = p.type === 'layer';
    const hint =
      p.type === 'collider'
        ? 'Geometry, layer or Collider force'
        : p.description?.trim()
          ? `${p.title} — ${p.description}`
          : p.title;
    return (
      <div
        key={'i' + p.id}
        data-node-input={p.id}
        className={cx(c.row, s.row, member && s.labeled)}
        style={styleVars({ '--port': portColors[p.type] })}
      >
        <button
          type="button"
          className={s.port}
          data-linked={wire ? true : undefined}
          disabled={group.lock}
          {...tip(`Connect ${hint}`)}
          onClick={(e) => connections(e.currentTarget, p)}
        >
          <i />
        </button>
        {member && <span>{p.title}</span>}
        {empty ? (
          <>
            <span>{p.title}</span>
            <button
              type="button"
              className={s.connect}
              disabled={group.lock}
              onClick={(e) => connections(e.currentTarget, p)}
              {...tip(`Choose source for ${p.title}`)}
            >
              <Icon name="Link2" size={12} />
              Connect
            </button>
          </>
        ) : (
          inlet(p, true)
        )}
        {isDynamicExtra(p) && (
          <button
            type="button"
            className={s.unlink}
            disabled={group.lock}
            {...tip(`Remove ${p.title}`)}
            aria-label={`Remove ${p.title}`}
            onClick={() => removeDynamicInput(p.id)}
          >
            <Icon name="X" size={12} />
          </button>
        )}
        {wire && (
          <button
            type="button"
            className={s.unlink}
            disabled={group.lock}
            onClick={() => props.onDisconnect(port(p.id))}
            {...tip(`Disconnect ${p.title}${from ? ' · ' + nameOf(from) : ''}`)}
          >
            <Icon name="Unlink" size={13} />
          </button>
        )}
      </div>
    );
  }
  function section(name: string, items: ReactNode[], key?: string) {
    if (!items.length) return null;
    return (
      <details key={key ?? name} className={s.section} open>
        <summary>{name}</summary>
        {items}
      </details>
    );
  }
  /** Consecutive runs sharing a declared section render under that header;
   * unsectioned runs keep the given fallback title. */
  function grouped<T extends { section?: string }>(
    items: T[],
    render: (x: T) => ReactNode,
    fallback: string
  ): ReactNode[] {
    const out: ReactNode[] = [];
    let current: string | undefined,
      run: ReactNode[] = [],
      title = fallback,
      n = 0;
    const flush = () => {
      if (run.length) out.push(section(title, run, `${title}:${n++}`));
      run = [];
    };
    for (const item of items) {
      const sec = item.section;
      if (sec !== current) {
        flush();
        current = sec;
        title = sec ?? fallback;
      }
      run.push(render(item));
    }
    flush();
    return out;
  }
  const fields = (ids: string[]) =>
    ids.flatMap((id) => {
      const p = spec.inputs.find((p) => p.id === id);
      if (p) return [input(p)];
      const f = spec.controls.find((c) => c.id === id);
      return f ? [property(f)] : [];
    });
  function cloth() {
    const pins = n.pins ?? [];
    return (
      <>
        <section className={s.section}>
          <h4>
            Pin position
            <small>
              {pins.length} / {MAX_PINS}
            </small>
          </h4>
          {fields(['pin'])}
          <button
            disabled={group.lock || !mesh}
            data-pick-pins
            type="button"
            aria-pressed={picking}
            className={s.pick}
            onClick={() => props.onPins(n)}
          >
            <Icon name="Pin" size={14} />
            {picking ? 'Finish picking pins' : 'Pick pins in viewport'}
          </button>
          {!!pins.length && (
            <div className={s.pins}>
              {pins.map((p, i) => {
                const point = mesh ? atPin(mesh.box, p) : undefined;
                const off = mesh?.ignored.includes(i);
                return (
                  <div key={i} data-pin-row={i} className={off ? s.warning : undefined}>
                    <span>Pin {i + 1}</span>
                    <small>
                      {off ? 'Outside' : point ? `${+point[0].toFixed(1)}, ${+point[1].toFixed(1)}` : '—'}
                    </small>
                    <button
                      type="button"
                      disabled={group.lock}
                      {...tip(`Remove pin ${i + 1}`)}
                      onClick={() => edit((t) => t.pins?.splice(i, 1))}
                    >
                      <Icon name="X" size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {n.values.pin !== 'Custom' && pins.length > 0 && (
            <p className={s.note}>Choose Custom to use these pins.</p>
          )}
          {n.values.pin === 'Custom' && !pins.length && (
            <p className={s.note}>No pins. The cloth is free to fall.</p>
          )}
        </section>
        {section('Mesh', [
          ...fields(['columns', 'rows', 'iterations', 'shear', 'stiffness', 'tearing', 'strength']),
          mesh && (
            <div key="stats" className={s.counts}>
              <Icon name="Grid3X3" size={13} />
              {mesh.vertices.length} vertices · {mesh.faces.length / 3} faces{' '}
              {n.values.tearing === 'Tear' && ' · ' + (mesh.tears ?? 0) + ' tears'}
            </div>
          ),
        ])}
        {section('Shape & artwork', [
          ...fields(['geometry', 'layer', 'image', 'mapping']),
          <p className={s.note} key="size">
            {inputs?.geometry
              ? 'Resize the cloth on the connected geometry node.'
              : inputs?.layer || n.values.layer || inputs?.image
                ? 'The source sets the cut. Connect Geometry to use a different contour.'
                : 'Using the default panel. Connect Geometry or select a layer to set its shape and size.'}
          </p>,
        ])}
        {section('Dynamics', fields(['collider', 'collision', 'force', 'time', 'gravity', 'damping']))}
      </>
    );
  }
  function paint() {
    const inactive = links.filter((l) => l.to === n.id && !activePaintPort(n, l.input));
    return (
      <>
        {section('Appearance', fields(['geometry', 'style']))}
        {n.values.style === 'As is' && <SourcePaint geometry={objectSignal(inputs?.geometry, 'geometry')} />}
        {!!inactive.length && (
          <p className={s.note}>
            {inactive.length} inactive {inactive.length === 1 ? 'link' : 'links'} in this style.
          </p>
        )}
        {propertyPages(n).map((p) => section(p.name === 'Quick' ? 'Paint' : p.name, fields(p.keys)))}
      </>
    );
  }
  return (
    <>
      <div className={s.current}>
        {badge(n)}
        <Select
          className={s.fieldSelect}
          ariaLabel="Inspect node"
          value={n.id}
          onChange={(v) => props.onChoose(nodes.find((x) => x.id === v)!)}
          options={nodes.map((item) => ({ value: item.id, label: nameOf(item) }))}
        />
        <button type="button" className="btn" onClick={() => props.onZoom(n)} {...tip('Focus this node')}>
          <Icon name="Focus" size={14} />
        </button>
        <button
          type="button"
          className="btn"
          aria-pressed={!n.muted}
          disabled={group.lock}
          onClick={() =>
            edit((t) => {
              t.muted = !t.muted;
            })
          }
          {...tip(n.muted ? 'Enable selected node' : 'Mute selected node')}
        >
          <Icon name="Power" size={14} />
        </button>
      </div>
      <div className={s.scroll}>
        {n.muted ? (
          <p className={s.note}>Muted · outputs are off.</p>
        ) : (
          issue && (
            <div className={s.problem}>
              <Icon name="CircleAlert" size={14} />
              <span>{issue}</span>
            </div>
          )
        )}
        {props.custom}
        <Launch scope="node" owner={group.id} unit={n.id} kind={n.kind} prefix={props.prefix} />
        {n.kind === 'pbrSurface' && (
          <button
            type="button"
            disabled={group.lock}
            className={s.surface}
            data-open-finish=""
            onClick={() => surfaceStudio(undefined, { owner: group, node: n })}
          >
            <Icon name="SwatchBook" size={15} />
            Material Studio
            <Icon name="ArrowUpRight" size={14} />
          </button>
        )}
        {['Material', 'Custom'].includes(spec.category) && (
          <SignalProof key={n.id} n={n} group={group} result={graph} index={0} inline />
        )}
        {subcategoryFor(n.kind) === '2D Rig' && (
          <RigProbe
            key={n.id}
            n={n}
            group={group}
            graph={graph}
            members={members}
            onChoose={props.onChoose}
            onRoute={props.onRoute}
            onInsert={(el, p, side) => props.onInsert(el, { id: n.id, port: p.id, side })}
            edit={edit}
          />
        )}
        {Object.hasOwn(spaceNodes, n.kind) && (
          <SpaceProbe
            key={n.id}
            n={n}
            group={group}
            outputs={outputs}
            onRender={() => props.onRender(n)}
            onChoose={props.onChoose}
          />
        )}
        {n.kind === 'savedCam3D' && (
          <button type="button" className="link-button" onClick={() => run('space-director', 'Saved views')}>
            <Icon name="BookmarkPlus" size={14} />
            Manage saved views
          </button>
        )}
        {drawing ? (
          <>
            {sketchKinds.has(n.kind) &&
              section(sketchSectionTitle(n.kind), [<SketchEditor key="sketch" {...props} />])}
            <DrawingPreview
              n={n}
              group={group}
              inputs={inputs}
              outputs={outputs}
              issue={issue}
              onRoute={props.onRoute}
              onChoose={props.onChoose}
            />
            {drawing.pages.map((p) => section(p.name === 'Quick' ? drawing.title : p.name, fields(p.keys)))}
          </>
        ) : n.kind === 'pbrSurface' ? (
          finishPages.map((p) => section(p.name, fields(p.keys)))
        ) : n.kind === 'cloth' ? (
          cloth()
        ) : ink ? (
          paint()
        ) : (
          <>
            {sketchKinds.has(n.kind) &&
              section(sketchSectionTitle(n.kind), [<SketchEditor key="sketch" {...props} />])}
            {section('Gizmos', gizmoPose ? [<div key="pose">{control(gizmoPose)}</div>] : [])}
            {grouped(
              spec.controls.filter((c) => c !== gizmoPose),
              property,
              'Settings'
            )}
            {grouped(spec.inputs, input, 'Inputs')}
            {dynMeta &&
              section('Inputs', [
                <button
                  key="dyn-add"
                  type="button"
                  className={s.pick}
                  disabled={group.lock || dynCount >= dynMax}
                  onClick={() => addDynamicInput()}
                  {...tip('Add another input')}
                >
                  <Icon name="Plus" size={13} />
                  Add input
                </button>,
              ])}
          </>
        )}
        {['data', 'media', 'file'].includes(n.kind) && (
          <div className={s.files}>
            <FileControls n={n} group={group} />
          </div>
        )}
        {section(
          'Outputs',
          spec.outputs.map((p) => {
            const value = outputs?.[p.id];
            const text =
              typeof value === 'object' && value.type === 'layer'
                ? (members.find((l) => l.id === value.id)?.name ?? 'Layer')
                : value !== undefined && p.type === 'boolean'
                  ? value
                    ? 'True'
                    : 'False'
                  : display(value);
            return (
              <div key={p.id} className={s.out}>
                <i style={{ background: portColors[p.type] }} />
                <span>{p.title}</span>
                <small>{text}</small>
                {props.tools && (
                  <button
                    className={s.publish}
                    type="button"
                    disabled={group.lock}
                    {...tip('Expose ' + p.title + ' as group output')}
                    onClick={() => props.tools?.expose('outputs', n.id, p.id)}
                  >
                    <Icon name="Plus" size={13} />
                  </button>
                )}
              </div>
            );
          })
        )}
        <p className={s.info}>{spec.description}</p>
      </div>
    </>
  );
}
