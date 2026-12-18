import { magnetKey } from '@/puppet/types';
import { rigMarkers } from '@/puppet/time';
import { propertyName } from '@/nodes/channels';
import { driven } from '@/nodes/runtime';
import { ancestors, members } from '@/nodes/graph';
import { syncVertical } from '@/app/workspace';
import { Btn, Chevron, Icon, KeyButton, LinkButton, cmd, cx, styleVars, tip } from '@/components/controls';
import { drawWaveCanvas, thumbURL } from '@/engine/thumbnails';
import { types } from '@/model/constants';
import { last, pad, rnd } from '@/model/math';
import { groupKeys, isCel, trackLabel } from '@/model/tracks';
import type { DrawingLayer, Layer, Scene } from '@/model/types';
import { clock, keyAt, keyRefs } from '@/state/access';
import { selectScene, useEditor, useView } from '@/state/editor';
import { useLayoutEffect, useRef } from 'react';
import s from './Tracks.module.css';
import { pxAt, useViewport, type Axis, type Row } from './viewport';

interface RowProps {
  row: Row;
  layer: Layer;
  scene: Scene;
  selected: boolean;
  axis: Axis;
}

function ControlBadge({ layer, channel }: { layer: Layer; channel: string }) {
  const owner = useEditor((st) => {
    for (const k of groupKeys(layer, channel)) {
      const d = driven(layer, k, st.ui.frame, selectScene(st));
      if (d) return d.owner;
    }
  });
  return owner ? (
    <Btn
      act="open-nodes"
      value={owner}
      icon="Workflow"
      className={s.nodeControl}
      label="Driven by nodes · Open graph|6"
      size={13}
    />
  ) : null;
}
function LayerLabel({ row, layer: l, scene, selected }: RowProps) {
  const { mode, prop, focus, showSolo, showNumbers, showLabels, showLayerIcons, compCol } = useView(
    ({ mode, prop, focus, showSolo, showNumbers, showLabels, showLayerIcons, compCol }) => ({
      mode,
      prop,
      focus,
      showSolo,
      showNumbers,
      showLabels,
      showLayerIcons,
      compCol,
    })
  );
  const rigging = useEditor((s) => s.ui.rigLayer === l.id);
  const { p, expanded, ht } = row;
  const style = styleVars({ '--tint': l.color, height: ht });
  if (p) {
    const on = groupKeys(l, p).some((k) => l.props[k]?.keys.length);
    const id = `${l.id}:${p}`;
    return (
      <div
        style={style}
        data-l={l.id}
        data-p={p}
        className={cx(s.labelRow, s.property, selected && prop === p && focus === 'key' && s.fieldActive)}
        {...cmd('select-prop', id)}
      >
        <span className={s.indent}>{l.folder && <ControlBadge layer={l} channel={p} />}</span>
        <Btn
          act="stopwatch"
          icon="Timer"
          active={on}
          label={on ? 'Disable animation' : 'Animate property'}
          value={id}
          size={14}
        />
        <span className={s.rowTitle}>{p.startsWith('node') ? propertyName(l, p) : trackLabel(l, p)}</span>
        <Btn
          act="jump-prop"
          icon="ChevronLeft"
          label="Previous keyframe"
          value={`${id}:-1`}
          className={s.prev}
          size={13}
        />
        <KeyButton layer={l} channel={p} />
        <Btn
          act="jump-prop"
          icon="ChevronRight"
          label="Next keyframe"
          value={`${id}:1`}
          className={s.next}
          size={13}
        />
      </div>
    );
  }
  const comp = mode === 'comp',
    audio = l.type === 'audio',
    hidden = audio ? l.muted : l.hidden;
  const parent = scene.layers.find((o) => o.id === l.parent);
  const column =
    compCol === 'parent'
      ? parent?.name || 'None'
      : compCol === 'matte'
        ? scene.layers.find((o) => o.id === l.matte)?.name || 'None'
        : l.blend;
  return (
    <div
      data-l={l.id}
      data-draw-group={l.drawGroup ? true : undefined}
      data-graph-layer={l.nodeGraph ? 'true' : undefined}
      data-folder={l.folder}
      style={style}
      className={cx(s.labelRow, selected && 'selected', l.hidden && s.invisible, l.lock && s.isLocked)}
      {...cmd('select-layer', l.id)}
      draggable
      tabIndex={0}
      role="button"
      aria-pressed={selected}
    >
      <Btn
        act="layer-flag"
        icon={audio ? (hidden ? 'VolumeX' : 'Volume2') : hidden ? 'EyeOff' : 'Eye'}
        label={(audio ? (hidden ? 'Unmute ' : 'Mute ') : hidden ? 'Show ' : 'Hide ') + l.name}
        value={l.id + ':' + (audio ? 'muted' : 'hidden')}
        className={cx(s.rowVis, hidden && s.deactivated)}
        size={15}
      />
      {showSolo && (
        <Btn
          act="layer-flag"
          icon={l.solo ? 'CircleDot' : 'Circle'}
          label={'Solo ' + l.name}
          value={l.id + ':solo'}
          className={s.rowSolo}
          active={!!l.solo}
          size={l.solo ? 13 : 10}
        />
      )}
      <Btn
        act="layer-flag"
        icon={l.lock ? 'Lock' : 'LockOpen'}
        label={(l.lock ? 'Unlock ' : 'Lock ') + l.name}
        value={l.id + ':lock'}
        className={cx(s.rowLock, l.lock && 'locked')}
        size={13}
      />
      <span className={s.rowDivider} />
      {showNumbers && <span className={cx(s.rowNum, 'mono')}>{pad(scene.layers.indexOf(l) + 1)}</span>}
      <span
        className={l.folder ? s.nested : undefined}
        style={{ width: l.folder ? Math.min(4, ancestors(l, scene).length) * 13 : 0 }}
      />
      <Btn
        act="expand-layer"
        icon={expanded ? 'ChevronDown' : 'ChevronRight'}
        label={(expanded ? 'Collapse ' : 'Expand ') + l.name}
        value={l.id}
        className={s.toggler}
        size={13}
        aria-expanded={!!expanded}
      />
      {showLabels && (
        <button className={s.rowColor} {...cmd('label-color', l.id)} {...tip('Layer color')}>
          <i />
        </button>
      )}
      {showLayerIcons && (
        <span className={s.layerIco}>
          <Icon name={l.icon || types[l.type][1]} size={15} />
        </span>
      )}
      <span
        className={s.rowTitle}
        {...tip(l.name + (l.nodeGraph ? ' • Double-click to edit nodes' : ' • Double-click to rename'))}
      >
        {l.name}
      </span>
      {l.skeleton && (
        <Btn
          act="rig-toggle"
          size={15}
          icon="Bone"
          className={s.boneToggle}
          value={l.id}
          active={rigging}
          label={(rigging ? 'Hide rig · ' : 'Show rig · ') + l.name}
        />
      )}
      {l.nodeGraph && (
        <Btn
          act="open-nodes"
          value={l.id}
          className={s.openGraph}
          label="Open Node Graph|6"
          icon="ArrowUpRight"
          size={15}
        />
      )}
      {comp ? (
        <button className={s.colSelect} {...cmd('comp-col', l.id)} {...tip('Set ' + compCol)}>
          <span>{column}</span>
          <Chevron />
        </button>
      ) : l.fx.length ? (
        <button className={s.fxIndicator} {...cmd('layer-fx', l.id)}>
          fx
        </button>
      ) : parent ? (
        <span className={s.parentIcon} {...tip('Parent: ' + parent.name)}>
          <Icon name={l.socket2 ? 'Bone' : 'Link2'} size={13} />
        </span>
      ) : null}
      {!comp && (
        <>
          <button
            className={s.pickWhip}
            data-whip={l.id}
            {...tip('Drag onto a parent layer')}
            draggable={false}
          >
            <Icon name="Orbit" size={14} />
          </button>
          <Btn act="layer-menu" icon="Ellipsis" label="Layer options" value={l.id} className={s.rowMore} />
        </>
      )}
      <span className={s.rowResize} data-resize={l.id} />
    </div>
  );
}

function KeyDots({
  layer,
  scene,
  channel,
  axis,
}: {
  layer: Layer;
  scene: Scene;
  channel?: string;
  axis: Axis;
}) {
  const keys = useEditor((s) => s.ui.keys);
  const dope = useEditor((s) => s.ui.mode === 'dope');
  const points = keyRefs(layer, channel).filter(({ f }) => f >= 0 && f < scene.n);
  if (!points.length) return null;
  const dots = [];
  let lastX = -20;
  for (const { f, ks } of points) {
    const x = pxAt(f, axis);
    if (points.length > 600 && (x < axis.windowLeft || x > axis.windowRight)) continue;
    if (points.length > 200 && x - lastX < 4) continue;
    lastX = x;
    const selected = keys.some((t) => t.l === layer.id && t.f === f && ks.includes(t.p));
    const key = keyAt(layer, ks[0], f)!;
    dots.push(
      <button
        key={f}
        className={cx(
          s.keydot,
          !channel && s.summary,
          selected && 'picked',
          key.e === 'Hold' && s.hold,
          !!key.b && s.customKey
        )}
        style={styleVars({ left: x, '--k': key.color })}
        data-key={f}
        data-props={ks.join(',')}
        {...tip(`${trackLabel(layer, ks[0])} · ${rnd(key.v, 1)} · ${clock(f, scene)}`)}
      >
        <i />
      </button>
    );
  }
  return (
    <>
      {(channel || dope) && (
        <i
          className={s.keyRail}
          style={{ left: pxAt(points[0].f, axis), width: axis.px * (last(points).f - points[0].f) }}
        />
      )}
      {dots}
    </>
  );
}

function Exposures({ layer: l, axis, n }: { layer: DrawingLayer; axis: Axis; n: number }) {
  const out = Math.min(l.out, n);
  const selected = useEditor((s) => s.ui.cels);
  const cells = [];
  let lastX = -5;
  for (let i = 0; i < l.cels.length; i++) {
    const c = l.cels[i],
      end = Math.min(l.cels[i + 1]?.f ?? out, out);
    if (c.f >= out || end <= l.in) continue;
    const start = Math.max(c.f, l.in),
      x = pxAt(start, axis);
    let width = (end - start) * axis.px;
    if (width <= 0) continue;
    if (l.cels.length > 600) {
      if (x + width < axis.windowLeft || x > axis.windowRight || (x - lastX < 3 && end !== out)) continue;
      lastX = x;
      width = Math.max(4, width);
    }
    const picked = selected.some((t) => t.l === l.id && t.f === c.f),
      label = c.d ? pad(c.d) : '–';
    cells.push(
      <div
        key={`${c.f}:${i}`}
        className={cx(
          s.cel,
          picked && 'picked',
          end === out && s.finalCel,
          width < 18 && s.shortSpan,
          !c.d && s.blank,
          width < 32 && s.tiny,
          l.src === 'lines' && s.speedCell
        )}
        style={{ left: x, width: Math.max(1, width - 1.5) }}
        data-cel={c.f}
        {...tip(`${c.d ? 'Drawing ' + label : 'Blank'} · ${end - start} frames`)}
      >
        {!!c.d && (
          <>
            <i className={s.dotCell} />
            {width >= 32 && <span>{label}</span>}
          </>
        )}
        {!l.lock && (width > 11 || end === out) && (
          <i
            className={s.celEdge}
            data-trim="cel"
            {...tip(
              end === out
                ? 'Drag to resize drawing layer and extend the scene'
                : 'Drag to change drawing hold'
            )}
          />
        )}
      </div>
    );
  }
  return cells;
}

function Waveform({ layer, axis }: { layer: Layer; axis: Axis }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ready = useEditor((s) => s.ready),
    mag = useEditor((s) => s.ui.mag);
  useLayoutEffect(() => {
    if (ready && canvas.current) drawWaveCanvas(canvas.current, layer);
  }, [ready, mag, layer, axis]);
  return <canvas data-wave={layer.id} className={s.wave} ref={canvas} />;
}

function Clip({ layer: l, row, selected, scene, axis }: RowProps) {
  const { showThumbnails, showWave, mode } = useView(({ showThumbnails, showWave, mode }) => ({
    showThumbnails,
    showWave,
    mode,
  }));
  const ready = useEditor((s) => s.ready);
  const source = useEditor((s) => s.project.media.find((m) => m.id === l.src));
  const width = axis.px * (Math.min(l.out, scene.n) - l.in),
    audio = l.type === 'audio',
    comp = mode === 'comp';
  const film =
    showThumbnails &&
    (l.src === 'rider' || l.src === 'city' || (l.src && !source?.builtin && l.type === 'image'));
  const image = ready && film ? thumbURL(l) : '';
  const memberCount = l.nodeGraph || l.drawGroup ? members(scene, l.id).length : 0;
  const label = comp || l.type === 'comp' || (l.src && !l.cels && !source?.builtin && width > 60);
  return (
    <>
      <div
        className={cx(
          s.clip,
          width < 20 && s.shortSpan,
          l.type,
          selected && s.isSelected,
          (l.nodeGraph || l.drawGroup) && s.graphClip,
          l.drawGroup && s.drawClip
        )}
        style={{ left: pxAt(l.in, axis), width }}
        data-clip={l.id}
        {...tip(`${l.name} · ${l.out - l.in} frames`)}
      >
        {audio && showWave && <Waveform axis={axis} layer={l} />}
        {image && (
          <span
            className={cx(s.film, l.src === 'city' && s.panorama)}
            style={{ backgroundImage: `url(${image})` }}
          />
        )}
        {l.drawGroup ? (
          <div className={s.graphStrip}>
            <Icon name="PencilRuler" size={14} />
            <span>
              {memberCount
                ? `${memberCount} layer${memberCount > 1 ? 's' : ''} · Draw group`
                : 'Draw on the canvas'}
            </span>
            {scene.character ? (
              <button {...cmd('source-control')}>
                <Icon name="Plus" size={13} />
                Add property
              </button>
            ) : (
              <button {...cmd('asset-create', l.id)} {...tip('Convert to asset')}>
                <Icon name="PackageOpen" size={13} />
                Make asset
              </button>
            )}
          </div>
        ) : l.nodeGraph ? (
          <div className={s.graphStrip}>
            <Icon name="Workflow" size={14} />
            <span>
              {memberCount
                ? `${memberCount} layer${memberCount === 1 ? '' : 's'} · ${l.nodeGraph.nodes.length} node${l.nodeGraph.nodes.length === 1 ? '' : 's'}`
                : l.nodeGraph.nodes.some((n) =>
                      ['geometryOut', 'imageOut', 'audioOut', 'volumeOut', 'fluidOut'].includes(n.kind)
                    )
                  ? `${l.nodeGraph.nodes.length} nodes`
                  : 'Drop layers here'}
            </span>
            {l.nodeGraph.disabled && <span>Bypassed</span>}
            <button {...cmd('open-nodes', l.id)} {...tip('Open Node Graph|6')}>
              Open graph <Icon name="ArrowUpRight" size={12} />
            </button>
          </div>
        ) : (
          label && <span className={s.sourceLabel}>{l.name}</span>
        )}
        {!l.lock && (
          <>
            <i className={cx(s.trim, s.start)} data-trim="l" />
            <i
              className={cx(s.trim, s.end)}
              data-trim="r"
              {...tip('Drag to trim or extend · Shift to stretch')}
            />
          </>
        )}
      </div>
      {!audio && !comp && !row.expanded && <KeyDots layer={l} axis={axis} scene={scene} />}
    </>
  );
}

function RigTiming({ layer: l, row: { p }, axis, scene }: RowProps) {
  const r = l.skeleton;
  if (p) {
    const contact = r?.magnets?.find((m) => m.span && p === magnetKey(m, 'gain'));
    if (!contact?.span) return null;
    const { start, end, release, attack = 0 } = contact.span;
    return (
      <button
        type="button"
        data-magnet-bar={contact.id}
        className={s.contact}
        style={{ left: pxAt(start, axis), width: Math.max(6, (end + 1 - start) * axis.px) }}
        {...tip(
          `${r!.bones.find((b) => b.id === contact.bone)?.name} · ${start}–${end} · drag the bar or trim its edges`
        )}
      >
        <i data-contact-edge="start" />
        <span>
          {contact.plant ? 'Plant' : contact.kind} · {start}–{end}
        </span>
        {attack > 0 && (
          <em
            data-contact-in=""
            style={{ width: attack * axis.px, left: 0, right: 'auto', transform: 'scaleX(-1)' }}
          />
        )}
        {release > 0 && <em style={{ width: release * axis.px }} />}
        <i data-contact-edge="end" />
      </button>
    );
  }
  const poses = new Set(
    Object.entries(l.props)
      .filter(([k]) => k.startsWith('j2_') || k.startsWith('motion_'))
      .flatMap(([, t]) => t.keys.map((k) => k.f))
  );
  const weights = new Set([
    ...rigMarkers(r),
    ...(l.localMotion ?? []).flatMap((m) => m.weights.flatMap((w) => w.keys.map((k) => k.f))),
  ]);
  return (
    <>
      {[poses, weights].map((group, i) => {
        let previous = -20;
        return [...group]
          .filter((f) => f >= 0 && f < scene.n)
          .sort((a, b) => a - b)
          .map((f) => {
            const x = pxAt(f, axis);
            if (group.size > 250 && (x < axis.windowLeft || x > axis.windowRight || x - previous < 5))
              return null;
            previous = x;
            return (
              <button
                key={`${i}-${f}`}
                type="button"
                data-rig-marker={f}
                data-kind={i ? 'weight' : 'pose'}
                className={cx(s.motionMark, !!i && s.weightMark)}
                style={{ left: x }}
                {...tip(`${i ? 'Weights' : 'Pose'} · frame ${f}`)}
              />
            );
          });
      })}
    </>
  );
}
function Lane(props: RowProps) {
  const {
    layer: l,
    row: { p, ht },
    scene,
    selected,
    axis,
  } = props;
  const mode = useEditor((s) => s.ui.mode);
  const range = useEditor((s) => s.ui.range);
  const dots = !!p || mode === 'dope';
  const cels = !p && isCel(l) && (mode === 'timeline' || mode === 'dope');
  return (
    <div
      data-l={l.id}
      data-p={p}
      className={cx(
        s.lane,
        selected && !p && 'selected',
        p && s.property,
        (l.hidden || l.muted) && s.quiet,
        l.lock && s.isLocked
      )}
      style={styleVars({ '--tint': l.color, height: ht })}
    >
      {p &&
        groupKeys(l, p).flatMap(
          (k) =>
            l.props[k]?.bake?.ranges
              .filter(([a]) => a < scene.n)
              .map(([a, b]) => (
                <i
                  key={`${k}:${a}`}
                  className={s.baked}
                  style={{
                    left: pxAt(a, axis),
                    width: Math.max(3, axis.px * (Math.min(scene.n, b + 1) - a)),
                  }}
                />
              )) ?? []
        )}
      {(l.skeleton || l.localMotion) && <RigTiming {...props} />}
      {dots && <KeyDots layer={l} channel={p} scene={scene} axis={axis} />}
      {cels && <Exposures layer={l} axis={axis} n={scene.n} />}
      {!cels && !dots && l.in < scene.n && <Clip {...props} />}
      {!p &&
        scene.markers
          .filter((m) => m.layer === l.id && m.f >= 0 && m.f < scene.n)
          .map((m) => (
            <i className={s.cuePin} key={m.id} style={{ left: pxAt(m.f, axis), background: m.color }} />
          ))}
      {range && (!range.ids || range.ids.includes(l.id)) && (
        <div
          className={s.selRange}
          style={{ left: pxAt(range.a, axis), width: axis.px * (range.b - range.a) }}
        />
      )}
    </div>
  );
}
/** The header column and lane column render exactly the same overscanned window. */
export function Tracks({ labels = false }: { labels?: boolean }) {
  const scene = useEditor(selectScene);
  const selection = useEditor((s) => s.ui.sel);
  const axis = useViewport();
  const { rows, start, end, rowsHeight } = axis;
  useLayoutEffect(syncVertical, [axis]);
  if (!rows.length) {
    if (!labels) return null;
    const empty = scene.layers.length === 0;
    return (
      <div className="empty">
        {empty ? 'No layers' : 'No matching layers'}
        <LinkButton act={empty ? 'add-menu' : 'reset-filters'} icon="Plus">
          {empty ? 'New layer' : 'Reset filters'}
        </LinkButton>
      </div>
    );
  }
  const before = rows[start]?.top ?? 0,
    after = rowsHeight - (rows[end]?.top ?? rowsHeight);
  const layers = new Map(scene.layers.map((l) => [l.id, l]));
  const RenderRow = labels ? LayerLabel : Lane;
  return (
    <>
      {before > 0 && <div aria-hidden style={{ height: before }} />}
      {rows.slice(start, end).map((row) => {
        const layer = layers.get(row.id);
        return layer ? (
          <RenderRow
            key={`${row.id}:${row.p ?? ''}`}
            scene={scene}
            layer={layer}
            selected={selection.includes(row.id)}
            row={row}
            axis={axis}
          />
        ) : null;
      })}
      {after > 0 && <div aria-hidden style={{ height: after }} />}
    </>
  );
}
