import type { GroupTools } from './GroupProperties';
import { boundarySide, portLimit, slotNames } from './groupSlots';
import { Thumbnail } from './draw/Preview';
import { isDrawing } from './draw/catalog';
import { SketchEditor } from './draw/SketchEditor';
import { Icon, cx, styleVars, tip } from '@/components/controls';
import { Select, TextInput } from '@/components/FormControls';
import { LiveNumber } from '@/components/LiveFields';
import { useEditor } from '@/state/editor';
import { surface } from '@/engine/fieldImages';
import type { Layer } from '@/model/types';
import { memo, useLayoutEffect, useRef, type PointerEvent, type MouseEvent } from 'react';
import { PaintPages, SourcePaint } from './PaintFields';
import { FileControls, display, nodeFields } from './NodeFields';
import type { PageMap, PaintPage } from './appearance';
import { categories, isBoundary, portColors, specFor } from './catalog';
import { socketShapeOf } from './schema';
import { asPicture } from './evaluate';
import { objectSignal, type Raster } from './fields';
import { compatible, relayDominantType, resolvedPortType, type GraphLayer } from './graph';
import {
  cardHeight,
  cardRows,
  fieldPreview,
  HEADER,
  PAD,
  ROW,
  cardWidth,
  junction,
  type Socket,
} from './layout';
import type { FieldOp, GraphNode, GraphResult, Port, PortType } from './types';
import s from './NodeCard.module.css';

const FIELD_EXPRS: [string, string][] = [
  ['x', 'Position X'],
  ['y', 'Position Y'],
  ['z', 'Position Z'],
  ['nx', 'Normal X'],
  ['ny', 'Normal Y'],
  ['index', 'Index'],
  ['count', 'Count'],
  ['factor', 'Factor'],
  ['part', 'Shape'],
  ['local', 'Local index'],
  ['u', 'U'],
  ['v', 'V'],
  ['radius', 'Radius'],
  ['angle', 'Angle'],
  ['length', 'Length (edges)'],
  ['constant', 'Constant'],
  ['noise', 'Noise'],
];
export interface CardProps {
  n: GraphNode;
  dim: boolean;
  onEnter: (n: GraphNode) => void;
  group: GraphLayer;
  members: Layer[];
  graph: GraphResult;
  selected: boolean;
  active?: { socket: Socket; type?: PortType };
  tools?: GroupTools;
  overview: boolean;
  pages: PageMap;
  onPage: (id: string, page: PaintPage) => void;
  onPreview: (n: GraphNode) => void;
  onZoomTo: (node: GraphNode) => void;
  onMove: (e: PointerEvent, n: GraphNode) => void;
  onResize: (e: PointerEvent, n: GraphNode) => void;
  wHint?: number;
  onSelect: (e: PointerEvent, n: GraphNode) => void;
  onMenu: (e: MouseEvent, n: GraphNode) => void;
  onSocket: (e: PointerEvent, port: Socket) => void;
  onRemove: (n: GraphNode) => void;
  onQuickValue: (n: GraphNode) => void;
  onDisconnect: (socket: Socket) => void;
  onPins: (n: GraphNode) => void;
  picking: boolean;
}
function FieldPreview({ raster }: { raster?: Raster }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!ref.current || !raster) return;
    const el = ref.current,
      ctx = el.getContext('2d')!;
    const scale = Math.min(el.width / raster.width, el.height / raster.height),
      w = raster.width * scale,
      h = raster.height * scale;
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.drawImage(surface(raster), (el.width - w) / 2, (el.height - h) / 2, w, h);
  }, [raster]);
  return (
    <span className={s.swatch}>
      {raster ? (
        <canvas ref={ref} data-field-preview aria-label="Field preview" width="360" height="144" />
      ) : (
        <span>No field</span>
      )}
    </span>
  );
}

function NodeCardView(props: CardProps) {
  const { n, group, active, selected } = props;
  const { kind, muted } = n,
    links = group.nodeGraph.links;
  const {
    spec,
    outputs,
    inputs,
    connected,
    issue,
    ink,
    parked,
    edit,
    control,
    inlet,
    dynCount,
    dynMax,
    isDynamicExtra,
    removeDynamicInput,
    dynMeta,
    fieldOps,
    addFieldOp,
    updateFieldOp,
    removeFieldOp,
  } = nodeFields(props);
  const drawing = isDrawing(kind);
  const boundary = isBoundary(n);
  const completing = useRef(false);
  const face = boundarySide(n),
    entry = face === 'inputs',
    name = entry ? 'input' : 'output';
  // Resolve the tint from the live definition, not only the face snapshot
  // copied onto the instance: editing the definition color must repaint
  // existing headers even though their cards are memoized.
  const defColor = useEditor(
    (st) => st.project.nodeTypes?.find((t) => t.id === n.component?.id)?.color,
  );
  const header = boundary
    ? entry
      ? '#306759'
      : '#65508d'
    : defColor || n.component?.color || categories[spec.category as keyof typeof categories][1];
  function socket(p: Port, side: 'in' | 'out', phantom = false) {
    const address = { id: n.id, port: p.id, side };
    const empty = boundary && !p.id;
    // Open sockets (boundary slots and dynamic phantoms) accept any
    // dragged wire: dropping one grows the real socket to match it.
    const open = empty || phantom;
    const wired = side === 'in' ? connected(p.id) : links.some((l) => l.from === n.id && l.output === p.id);
    const match =
      active &&
      active.socket.side !== side &&
      active.socket.id !== n.id &&
      (open
        ? !!active.socket.port
        : !active.type ||
          (side === 'out' ? compatible(p.type, active.type) : compatible(active.type, p.type)));
    const text = `${p.title} ${side === 'in' ? 'input' : 'output'}`;
    const shape = socketShapeOf(p, isDynamicExtra(p));
    const shapeClass =
      shape === 'diamond'
        ? s.socketDiamond
        : shape === 'rectangle'
          ? s.socketRectangle
          : shape === 'square'
            ? s.socketSquare
            : shape === 'triangle'
              ? s.socketTriangle
              : shape === 'grid'
                ? s.socketGrid
                : undefined;
    const accepts = p.type === 'collider' ? 'geometry, layer or Collider force' : p.type;
    return (
      <button
        type="button"
        key={side + p.id}
        data-socket={side}
        data-port={p.id}
        data-id={n.id}
        data-signal={empty ? undefined : p.type}
        data-slot-new={empty ? face : undefined}
        data-dyn-new={phantom ? side : undefined}
        data-wired={wired || undefined}
        className={cx(
          s.socket,
          shapeClass,
          side === 'in' ? s.left : s.right,
          match && s.match,
          !!active && !match && active.socket.id !== n.id && s.unavailable
        )}
        style={styleVars({
          '--socket': open
            ? active?.type
              ? portColors[active.type]
              : '#bbc0cf'
            : // The bundle socket is always the bundle type — gold,
              // whatever the bundle happens to carry this frame.
              portColors[
                p.type === 'bundle'
                  ? 'bundle'
                  : p.type === 'any'
                    ? n.kind === 'relay'
                      ? relayDominantType(group.nodeGraph, n)
                      : resolvedPortType(group.nodeGraph, n.id, p.id, side)
                    : p.type
              ],
        })}
        {...tip(
          phantom
            ? `Drag a wire here to add an ${side === 'in' ? 'input' : 'output'} — it takes the wire's type and shape`
            : empty
              ? `Drag a wire here to add a group ${name}`
              : `${text} · ${accepts}${p.description ? ' · ' + p.description : ''}${wired && side === 'in' ? ' · Click to disconnect' : ' · Drag or click to connect'}`
        )}
        aria-label={open ? `${spec.title} · Empty socket` : `${spec.title} · ${text}`}
        disabled={group.lock || (empty && (n.slots?.length ?? 0) >= portLimit)}
        onPointerDown={(e) => props.onSocket(e, address)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (wired) props.onDisconnect(address);
        }}
      />
    );
  }
  const title = n.label || spec.title;
  const height = cardHeight(n, props.pages);
  const card = {
    className: cx(
      s.node,
      (ink || drawing) && s.paintCard,
      props.overview && s.overview,
      selected && s.selected,
      muted && s.muted,
      n.collapsed && s.collapsed
    ),
    'data-node': n.id,
    'data-node-kind': kind,
    'data-selected': selected || undefined,
    'data-secondary': props.dim || undefined,
    'data-instance': n.component?.id,
    'data-boundary': boundary ? face : undefined,
    style: styleVars({
      left: n.x,
      top: n.y,
      width: props.wHint ?? cardWidth(n),
      height,
      '--heading': header,
      '--node-color': n.component ? header : '#42464d',
      '--row': ROW + 'px',
      '--header': HEADER + 'px',
      '--pad': PAD + 'px',
    }),
    onContextMenu: (e: MouseEvent) => props.onMenu(e, n),
  };
  const preview =
    !n.collapsed && drawing ? (
      <Thumbnail
        n={n}
        group={group}
        outputs={outputs}
        inputs={inputs}
        issue={issue}
        open={props.overview ? undefined : () => props.onPreview(n)}
      />
    ) : (
      !n.collapsed && fieldPreview(n) && <FieldPreview raster={asPicture(outputs?.image)?.parts[0]?.raster} />
    );
  if (junction(n))
    return (
      <article
        {...card}
        data-junction=""
        {...tip(
          (n.label || 'Reroute') +
            ' · ' +
            relayDominantType(group.nodeGraph, n) +
            ' · Double-click to expand'
        )}
        onPointerDown={(e) => props.onMove(e, n)}
        onDoubleClick={() =>
          edit((t) => {
            t.x -= 84;
            t.collapsed = false;
          }, false)
        }
      >
        {socket(spec.inputs[0], 'in')}
        <Icon name="GripHorizontal" size={15} />
        {socket(spec.outputs[0], 'out')}
      </article>
    );
  if (props.overview)
    return (
      <button type="button" {...card} aria-label={`Zoom to ${title}`} onClick={() => props.onZoomTo(n)}>
        {height >= 150 && (
          <span className={cx(s.compactHeader, issue && s.issue)}>
            <Icon name={issue ? 'CircleAlert' : spec.icon} size={50} />
          </span>
        )}
        <strong>{title}</strong>
        {preview}
      </button>
    );
  return (
    <article {...card} onPointerDown={(e) => props.onSelect(e, n)}>
      <header className={s.header} onPointerDown={(e) => props.onMove(e, n)}>
        <button
          type="button"
          {...tip(n.collapsed ? 'Expand node' : 'Collapse node')}
          onClick={() =>
            edit((t) => {
              if (t.kind === 'relay') t.x += t.collapsed ? -84 : 84;
              t.collapsed = !t.collapsed;
            }, false)
          }
        >
          <Icon name={n.collapsed ? 'ChevronRight' : 'ChevronDown'} size={14} />
        </button>
        <Icon name={spec.icon} size={14} />
        <strong
          {...tip(spec.description)}
          onDoubleClick={() => (n.component ? props.onEnter(n) : props.onZoomTo(n))}
        >
          {title}
        </strong>
        {n.component && (
          <button type="button" {...tip('Edit custom network|Enter')} onClick={() => props.onEnter(n)}>
            <Icon name="CornerDownRight" size={14} />
          </button>
        )}
        {issue && !muted && (
          <span className={s.issue} {...tip(issue)}>
            <Icon name="CircleAlert" size={14} />
          </span>
        )}
        {boundary ? (
          <button
            type="button"
            {...tip(`Edit ${spec.title} slots`)}
            onClick={() => props.tools?.inspect(face)}
          >
            <Icon name="SlidersHorizontal" size={13} />
          </button>
        ) : (
          <>
            <button
              type="button"
              {...tip(muted ? 'Enable node' : 'Mute node')}
              aria-pressed={!muted}
              onClick={() =>
                edit((t) => {
                  t.muted = !t.muted;
                })
              }
            >
              <Icon name="Power" size={12} />
            </button>
            <button type="button" {...tip('Delete node|Del')} onClick={() => props.onRemove(n)}>
              <Icon name="X" size={13} />
            </button>
          </>
        )}
      </header>
      {n.collapsed ? (
        <>
          {spec.inputs[0] && socket(spec.inputs[0], 'in')}
          {spec.outputs[0] && socket(spec.outputs[0], 'out')}
        </>
      ) : (
        <div className={s.body}>
          {cardRows(n, props.pages).map((row, i) => {
            if (row.part === 'pages')
              return (
                <PaintPages
                  drawing={drawing}
                  key="pages"
                  {...row}
                  connected={connected}
                  onPage={(page) => props.onPage(n.id, page)}
                />
              );
            if (row.part === 'inherited')
              return <SourcePaint key="inputInk" geometry={objectSignal(inputs?.geometry, 'geometry')} />;
            if (row.part === 'pins')
              return (
                <div key="pins" className={s.row}>
                  <button
                    type="button"
                    data-pick-pins
                    className={s.pins}
                    disabled={group.lock || !props.graph.cloth.has(n.id)}
                    aria-pressed={props.picking}
                    onClick={() => props.onPins(n)}
                    {...tip(props.picking ? 'Finish picking pins' : 'Pick pins in viewport')}
                  >
                    <Icon name="Pin" size={13} /> {props.picking ? 'Done picking' : 'Pick pins in viewport'}
                    {!!n.pins?.length && <small>{n.pins.length}</small>}
                  </button>
                </div>
              );
            if (row.part === 'action')
              return (
                <div key="actions" className={s.row}>
                  <FileControls n={n} group={group} />
                </div>
              );
            if (row.part === 'field') {
              const labeled =
                ink ||
                drawing ||
                ['collision', 'emitFrom', 'mapping'].includes(row.field.id) ||
                (kind === 'cloth' && row.field.id === 'pin');
              return (
                <div key={row.field.id + i} className={cx(s.row, labeled && s.labeled, row.field.id === 'pose' && s.rowAuto)}>
                  {labeled && <span>{row.field.title}</span>}
                  {ink && row.field.id === 'style' && parked && (
                    <i className={s.parked} {...tip('Dashed wires are inactive in this style')} />
                  )}
                  {control(row.field)}
                </div>
              );
            }
            if (row.part === 'section') {
              const folded = n.secClosed?.includes(row.title);
              return (
                <button
                  key={'sec' + row.title}
                  type="button"
                  className={cx(s.row, s.sectionDivider)}
                  aria-expanded={!folded}
                  aria-label={`${row.title} section, ${folded ? 'expand' : 'collapse'}`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() =>
                    edit((t) => {
                      const cur = t.secClosed ?? [];
                      t.secClosed = folded ? cur.filter((x) => x !== row.title) : [...cur, row.title];
                      if (!t.secClosed.length) delete t.secClosed;
                    })
                  }
                >
                  <Icon name={folded ? 'ChevronRight' : 'ChevronDown'} size={11} />
                  <span>{row.title}</span>
                </button>
              );
            }
            if (row.part === 'dynamic') {
              // Open dotted socket: dropping a wire here grows a real
              // socket in its place, typed and shaped by that wire, and
              // this open socket reappears below it. (Bundle Output has
              // no such row — its outputs are generated.)
              if (!dynMeta || n.kind === 'bundleOut' || dynCount >= dynMax) return null;
              const side = dynMeta.outputs ? 'out' : 'in';
              return (
                <div
                  key="dyn-add"
                  className={cx(s.row, s.append)}
                  data-dyn-drop={side}
                  data-match={
                    (!!active?.socket.port && active.socket.side !== side) || undefined
                  }
                >
                  {socket({ id: '', title: 'Empty', type: 'value' }, side, true)}
                </div>
              );
            }
            if (row.part === 'sketch')
              return (
                <div key="sketch" className={cx(s.row, s.rowAuto)}>
                  <SketchEditor {...props} />
                </div>
              );
            if (row.part === 'fields') {
              const op = fieldOps[row.index];
              if (!op) return null;
              return (
                <div key={'f' + row.index} className={cx(s.row, s.fieldOp)}>
                  <div className={s.fieldOpMain}>
                    <TextInput
                      value={op.name}
                      disabled={group.lock}
                      ariaLabel="Point field name"
                      onChange={(v) => updateFieldOp(row.index, { name: v })}
                    />
                    <Select
                      value={op.mode}
                      disabled={group.lock}
                      ariaLabel="Field operation"
                      onChange={(v) => updateFieldOp(row.index, { mode: v as FieldOp['mode'] })}
                      options={[
                        { value: 'direct', label: 'Direct' },
                        { value: 'indirect', label: 'Indirect' },
                        { value: 'delete', label: 'Delete' },
                      ]}
                    />
                    <button
                      type="button"
                      disabled={group.lock}
                      onClick={() => removeFieldOp(row.index)}
                      {...tip('Remove field operation')}
                    >
                      <Icon name="X" size={12} />
                    </button>
                  </div>
                  <div className={s.fieldOpSrc}>
                    <Select
                      value={op.domain ?? 'points'}
                      disabled={group.lock}
                      ariaLabel="Field domain"
                      onChange={(v) =>
                        updateFieldOp(row.index, { domain: v as FieldOp['domain'] })
                      }
                      options={[
                        { value: 'points', label: 'Points' },
                        { value: 'edges', label: 'Edges' },
                        { value: 'shapes', label: 'Shapes' },
                      ]}
                    />
                    {op.mode === 'direct' && (
                      <Select
                        value={op.expr ?? 'x'}
                        disabled={group.lock}
                        ariaLabel="Direct field expression"
                        onChange={(v) => updateFieldOp(row.index, { expr: v })}
                        options={FIELD_EXPRS.map(([value, label]) => ({ value, label }))}
                      />
                    )}
                    {op.mode === 'indirect' && (
                      <TextInput
                        value={op.source ?? ''}
                        disabled={group.lock}
                        ariaLabel="Source field"
                        placeholder="Source field"
                        onChange={(v) => updateFieldOp(row.index, { source: v })}
                      />
                    )}
                    {op.mode === 'direct' &&
                      (op.expr === 'constant' || op.expr === 'noise') && (
                        <LiveNumber
                          aria-label={op.expr === 'noise' ? 'Noise scale' : 'Field value'}
                          value={op.value ?? 0}
                          disabled={group.lock}
                          set={(v) => updateFieldOp(row.index, { value: v })}
                        />
                      )}
                  </div>
                </div>
              );
            }
            if (row.part === 'fields-add')
              return (
                <div key="field-add" className={cx(s.row, s.append)}>
                  <button
                    type="button"
                    disabled={group.lock}
                    onClick={() => addFieldOp()}
                    {...tip('Write a point field on this node’s geometry output')}
                  >
                    <Icon name="Plus" size={14} />
                    Add point field
                  </button>
                </div>
              );
            const p = row.port;
            if (boundary) {
              const value = (entry ? outputs : inputs)?.[p.id];
              const shown =
                typeof value === 'object' && value.type === 'layer'
                  ? (props.members.find((l) => l.id === value.id)?.name ?? 'Layer')
                  : value === undefined
                    ? slotNames[p.type]
                    : p.type === 'boolean'
                      ? value
                        ? 'True'
                        : 'False'
                      : display(value);
              return (
                <div
                  key={p.id}
                  className={cx(s.row, s.slotRow)}
                  data-group-slot={p.id}
                  data-result={entry ? p.id : undefined}
                >
                  {socket(p, entry ? 'out' : 'in')}
                  <button
                    type="button"
                    className={s.slotName}
                    {...tip(`Edit ${name} · ${p.title}|${slotNames[p.type]}`)}
                    onClick={() => props.tools?.inspect(face, p.id)}
                  >
                    <span>{p.title}</span>
                    <small
                      style={p.type === 'color' && value !== undefined ? { color: String(value) } : undefined}
                    >
                      {shown}
                    </small>
                  </button>
                </div>
              );
            }
            const output = outputs?.[p.id];
            return row.part === 'input' ? (
              <div key={'i' + p.id} className={cx(s.row, (p.type === 'vec2' || p.type === 'vec3') && s.rowVec)}>
                {socket(p, 'in')}
                {inlet(p)}
                {isDynamicExtra(p) && (
                  <button
                    type="button"
                    className={s.dynRemove}
                    disabled={group.lock}
                    onClick={() => removeDynamicInput(p.id)}
                    {...tip(`Remove ${p.title}`)}
                    aria-label={`Remove ${p.title}`}
                  >
                    <Icon name="X" size={12} />
                  </button>
                )}
              </div>
            ) : (
              <div
                key={'o' + p.id}
                className={cx(s.row, s.out, (p.type === 'vec2' || p.type === 'vec3') && s.rowVec)}
                data-result={p.id}
              >
                {socket(p, 'out')}
                {output !== undefined && (
                  <small style={p.type === 'color' ? { color: String(output) } : undefined}>
                    {p.type === 'boolean' ? (output ? 'True' : 'False') : display(output)}
                  </small>
                )}
                <span>{p.title}</span>
              </div>
            );
          })}
          {boundary && (
            <div
              className={cx(s.row, s.append)}
              data-slot-drop={face}
              data-match={
                (!!active?.socket.port && active.socket.side === (entry ? 'in' : 'out')) || undefined
              }
            >
              {socket({ id: '', type: 'value', title: 'Empty' }, entry ? 'out' : 'in')}
              <button
                type="button"
                {...tip(`Add group ${name}|Choose a type or drag to the open socket`)}
                disabled={group.lock || (n.slots?.length ?? 0) >= portLimit}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  completing.current = !!active;
                  if (active) props.onSocket(e, { id: n.id, port: '', side: entry ? 'out' : 'in' });
                }}
                onClick={(e) => {
                  if (!active && (!completing.current || !e.detail))
                    props.tools?.add(face, e.currentTarget, true);
                }}
              >
                <Icon name="Plus" size={14} />
                {active?.socket.port && active.socket.side === (entry ? 'in' : 'out')
                  ? 'Drop to add'
                  : 'Add'}{' '}
                {name}
              </button>
            </div>
          )}
          {boundary && !n.slots?.length && (
            <div className={cx(s.row, s.helpSlot)}>Or drag a wire to the open socket</div>
          )}
          {preview}
        </div>
      )}
      {!junction(n) && !group.lock && !props.overview && (
        <div className={s.resize} data-node-resize="">
          <i
            role="separator"
            {...tip('Drag to resize · width only')}
            aria-label={`${spec.title} · resize width`}
            onPointerDown={(e) => {
              e.stopPropagation();
              props.onResize(e, n);
            }}
          />
        </div>
      )}
    </article>
  );
}

/** Memoized: the editor re-renders on pan/zoom/drag/selection, and cards
 * are memoized on stable props so only affected cards re-render. */
export const NodeCard = memo(NodeCardView);

export interface RelayDotProps {
  n: GraphNode;
  group: GraphLayer;
  selected: boolean;
  dim: boolean;
  active?: { socket: Socket; type?: PortType };
  pages: PageMap;
  onMove: (e: PointerEvent, n: GraphNode) => void;
  onSocket: (e: PointerEvent, port: Socket) => void;
}
/**
 * A reroute drawn as a dot in the dominant socket's shape and colour: both
 * sockets live at its centre, so wires attach from any direction. Hover
 * reveals the move handle above the dot (dragging the dot itself starts a
 * wire, by halves); dropping a wire on the dot completes it on the fitting
 * side. See the drop resolver in NodeEditor.
 */
export function RelayDot({ n, group, selected, dim, active, pages, onMove, onSocket }: RelayDotProps) {
  const spec = specFor(n),
    inPort = spec.inputs[0];
  const dominant = relayDominantType(group.nodeGraph, n);
  const shape = socketShapeOf({ ...inPort, type: dominant });
  const shapeClass =
    shape === 'diamond'
      ? s.socketDiamond
      : shape === 'rectangle'
        ? s.socketRectangle
        : shape === 'square'
          ? s.socketSquare
          : shape === 'triangle'
            ? s.socketTriangle
            : shape === 'grid'
              ? s.socketGrid
              : undefined;
  const match =
    !!active &&
    active.socket.id !== n.id &&
    (!active.type || compatible(dominant, active.type) || compatible(active.type, dominant));
  return (
    <div
      className={s.relayDot}
      data-relay-dot={n.id}
      data-node={n.id}
      data-active={selected || undefined}
      style={{
        left: n.x + cardWidth(n) / 2,
        top: n.y + cardHeight(n, pages) / 2,
        opacity: dim ? 0.45 : undefined,
      }}
    >
      <button
        type="button"
        data-relay-grip=""
        className={s.relayGrip}
        aria-label={`Move ${spec.title}`}
        onPointerDown={(e) => onMove(e, n)}
      >
        <Icon name="Move" size={11} />
        <span>{spec.title}</span>
      </button>
      <button
        type="button"
        data-socket="out"
        data-port="out"
        data-id={n.id}
        data-signal={dominant}
        className={cx(
          s.socket,
          s.relaySocket,
          shapeClass,
          match && s.match,
          !!active && !match && active.socket.id !== n.id && s.unavailable
        )}
        style={styleVars({ '--socket': portColors[dominant] })}
        aria-label={`${spec.title} · ${dominant} reroute socket`}
        disabled={group.lock}
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const side = e.clientX - rect.left < rect.width / 2 ? 'in' : 'out';
          onSocket(e, { id: n.id, port: side, side });
        }}
      />
    </div>
  );
}
