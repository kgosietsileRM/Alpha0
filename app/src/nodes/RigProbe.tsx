import { useState } from 'react';
import { Icon, tip } from '@/components/controls';
import { swallowed } from '@/app/gesture';
import { rnd, clamp } from '@/model/math';
import type { Point } from '@/model/types';
import { restJoints } from '@/puppet/handles';
import { deformed } from '@/puppet/mesh';
import { contactGain } from '@/puppet/time';
import { asRig, previewJoints, type RigSignal } from './rigFlow';
import { catalog } from './catalog';
import { graphName } from './rigRoute';
import { probeRoles, probeMarks, probeGrip, selectable, frameRig, dragProbe, type Role } from './rigInspect';
import { RigRouting, type RigProps } from './RigRouting';
import s from './RigProbe.module.css';

export function RigProbe(props: RigProps) {
  const { n, graph } = props,
    inputs = graph.inputs.get(n.id),
    outputs = graph.values.get(n.id);
  const signal = asRig(outputs?.rig) ?? asRig(inputs?.rig);
  return (
    <>
      {signal && !n.muted && <Skeleton {...props} signal={signal} />}
      {n.kind === 'rigContact2' && inputs && typeof outputs?.value === 'number' && <Contact {...props} />}
      <RigRouting {...props} />
    </>
  );
}
function Contact({ n, graph }: RigProps) {
  const ins = graph.inputs.get(n.id)!;
  const window = {
    start: Number(ins.start),
    end: Number(ins.end),
    release: Math.max(0, Number(ins.fade)),
    attack: Math.max(0, Number(ins.attack ?? 0)),
  };
  const at = Number(ins.frame),
    length = Math.max(2, window.end - window.start + 2);
  const x = (200 * (at - window.start + 1)) / length;
  const path = Array.from({ length: 101 }, (_, i) => {
    const t = window.start - 1 + (i * length) / 100;
    return `L${i * 2} ${43 - 36 * contactGain(window, t)}`;
  }).join(' ');
  const gain = Number(graph.values.get(n.id)?.value);
  return (
    <div className={s.probe} data-contact-probe="">
      <div className={s.head}>
        <Icon name="Timer" size={13} />
        <strong>Contact · {Math.round(gain * 100)}%</strong>
        <span>F {rnd(at, 1)}</span>
      </div>
      <svg className={s.envelope} viewBox="0 0 200 48" role="img" aria-label="Contact envelope">
        <path d={`M0 43 ${path} L200 43Z`} stroke="#77d4b8" fill="#78d8c123" />
        {x >= 0 && x <= 200 && (
          <>
            <path d={`M${x} 4v40`} stroke="#ffa16b" />
            <circle cx={x} cy={43 - gain * 36} r={3} fill="#ffa16b" />
          </>
        )}
      </svg>
      <div className={s.foot}>
        <span>In · {window.start}</span>
        <span>Out · {window.end}</span>
      </div>
    </div>
  );
}
function Skeleton({ n, group, graph, onChoose, edit, signal }: RigProps & { signal: RigSignal }) {
  const [chosen, choose] = useState(-1),
    [hover, point] = useState(-1),
    [ghost, show] = useState(true),
    [large, expand] = useState(false);
  const [frozen, freeze] = useState<ReturnType<typeof frameRig>>();
  const inputs = graph.inputs.get(n.id) ?? {},
    outputs = graph.values.get(n.id) ?? {},
    input = asRig(inputs.rig);
  const roles = probeRoles(n);
  const [r, set] = useState<Role | undefined>(roles[0]);
  const role = roles.find((t) => t === r),
    index = role ? Math.round(Number(inputs[role] ?? -1)) : chosen;
  const joint = Math.round(Number(inputs.joint ?? -1));
  const spec = catalog[n.kind],
    roleName = (r: Role) =>
      r === 'parent'
        ? 'Parent'
        : r === 'follow'
          ? 'Follow'
          : spec.inputs.find((t) => t.id === r)?.title === 'Tip index'
            ? 'Tip'
            : 'Bone';
  const { nodes, links } = group.nodeGraph;
  const wired = (key: string) => {
    const wire = links.find((t) => t.to === n.id && t.input === key);
    return wire && nodes.find((t) => t.id === wire.from);
  };
  const wire = role && wired(role);
  const rest = n.kind === 'rigPin2' || n.kind === 'rigWeight2';
  const joints = rest ? restJoints(signal.skeleton.bones) : previewJoints(signal);
  const surface = signal.skeleton.surfaces?.find((t) => !t.layer);
  const mesh = surface
    ? deformed(
        surface,
        joints,
        rest ? 0 : n.kind === 'rigSkin2' ? clamp(Number(inputs.gain ?? 1), 0, 1) : 1,
        signal.frame
      )
    : undefined;
  const marks = rest ? [] : probeMarks(signal, joints);
  const grip = graph.issues.has(n.id) ? undefined : probeGrip(n, inputs, marks, joints[joint]);
  const blocks = grip ? (grip.kind === 'angle' ? ['rotation'] : ['x', 'y']).filter(wired) : [];
  const movable = grip && !group.lock && blocks.length < (grip.kind === 'angle' ? 1 : 2);
  const points = joints.flatMap(({ a, b, bone }) => (ghost ? [a, b, bone.a, bone.b] : [a, b]));
  if (mesh) points.push(...mesh.vertices);
  for (const m of marks) points.push(m.goal);
  if (grip) points.push(grip.p);
  const view = frozen ?? frameRig(points, large),
    { px, box } = view;
  const valid = (i: number) => selectable(n, role, i, input, joint);
  const editable = !(role && (wire || group.lock));
  const pick = (i: number) => {
    if (i === index || !valid(i) || !editable) return;
    if (role)
      edit((t) => {
        t.values[role] = i;
      });
    else choose(i);
  };
  const selected = joints[hover] ?? joints[index];
  const atLimit = selected?.bone.limits?.some((v) => Math.abs(v - selected.angle) < 1e-4);
  const showMissing = !!role && !valid(index);
  const linkedAxis = blocks[0] ? wired(blocks[0]) : undefined;
  const special = role === 'parent' ? 'New root' : role === 'follow' ? 'Rig plane' : 'Inspect a bone';
  const hint = group.lock
    ? 'Graph locked'
    : wire
      ? `Wired · ${graphName(wire)}`
      : linkedAxis && !movable
        ? `Wired · ${blocks.map((k) => (k === 'rotation' ? 'Angle' : k.toUpperCase())).join(' / ')}`
        : movable && grip
          ? grip.kind === 'angle'
            ? 'Pick a bone · drag its tip to turn'
            : grip.kind === 'goal'
              ? `Drag target${blocks.length ? ` · ${blocks[0].toUpperCase()} wired` : ''}`
              : 'Drag the crosshair in rest space'
          : role
            ? `Click a link to set ${roleName(role).toLowerCase()}`
            : 'Click a link to inspect it';
  const gap = typeof outputs.error === 'number' ? outputs.error : undefined;
  const metric =
    gap !== undefined
      ? `Gap ${rnd(gap, 1)} px`
      : rest && n.kind === 'rigWeight2'
        ? `${outputs.count ?? 0} touched`
        : mesh
          ? `${mesh.vertices.length} vertices`
          : `${signal.written.length} ${signal.written.length === 1 ? 'driver' : 'drivers'}`;
  return (
    <div className={s.probe} data-rig-probe="" data-binding={role ?? 'inspect'}>
      <div className={s.head}>
        <Icon name="Bone" size={14} />
        <strong>
          {joints.length} {joints.length === 1 ? 'bone' : 'bones'}
        </strong>
        <span className={gap != null && gap > 0.5 ? s.warning : undefined}>{metric}</span>
        {!rest && (
          <button
            type="button"
            aria-pressed={ghost}
            {...tip('Show rest skeleton')}
            onClick={() => show(!ghost)}
          >
            <Icon name="Layers2" size={13} />
          </button>
        )}
        <button
          type="button"
          aria-pressed={large}
          {...tip(large ? 'Shrink rig preview' : 'Expand rig preview')}
          onClick={() => expand(!large)}
        >
          <Icon name={large ? 'Shrink' : 'Expand'} size={13} />
        </button>
      </div>
      <svg
        viewBox={box}
        className={s.stage}
        data-large={large}
        role="group"
        aria-label="Isolated rig preview"
        onPointerLeave={() => point(-1)}
      >
        {mesh && (
          <path
            d={mesh.faces
              .map((i, j) => (j % 3 ? 'L' : 'M') + mesh.vertices[i].join(' ') + (j % 3 === 2 ? 'Z' : ''))
              .join('')}
            fill="none"
            stroke="#98b4d45c"
            strokeWidth={px * 0.58}
            pointerEvents="none"
          />
        )}
        {mesh &&
          n.kind === 'rigWeight2' &&
          joints[joint] &&
          mesh.vertices.map(([x, y], i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={px * 1.45}
              fill="#ffb476"
              opacity={mesh.weights[i][joint] ?? 0}
              pointerEvents="none"
            />
          ))}
        {ghost &&
          !rest &&
          joints.map(({ bone: b }) => (
            <line
              key={b.id}
              x1={b.a[0]}
              y1={b.a[1]}
              x2={b.b[0]}
              y2={b.b[1]}
              stroke="#8991a5"
              strokeDasharray={`${px * 3} ${px * 3}`}
              strokeWidth={px * 1.15}
              pointerEvents="none"
            />
          ))}
        {joints.map(({ a, b, bone }, i) => {
          const on = index === i,
            ok = valid(i) && editable;
          return (
            <g
              key={bone.id}
              data-probe-bone={i}
              className={s.joint}
              aria-label={`Select ${bone.name} · ${i}`}
              role="button"
              aria-pressed={on}
              aria-disabled={!ok}
              tabIndex={ok ? 0 : -1}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  e.preventDefault();
                  pick(i);
                }
              }}
              onPointerEnter={() => point(i)}
              onPointerLeave={() => point(-1)}
              onFocus={() => point(i)}
              onBlur={() => point(-1)}
              onClick={(e) => {
                e.stopPropagation();
                if (!swallowed) pick(i);
              }}
              stroke={on ? '#ff985f' : !valid(i) ? '#83929d' : '#81dfd0'}
            >
              <title>{`${i}: ${bone.name}${valid(i) ? '' : ' · unavailable'}`}</title>
              <line
                x1={a[0]}
                y1={a[1]}
                x2={b[0]}
                y2={b[1]}
                strokeWidth={px * (on ? 5.3 : 3.8)}
                strokeLinecap="round"
              />
              {[a, b].map(([x, y], j) => (
                <circle
                  key={j}
                  cx={x}
                  cy={y}
                  r={px * (on ? 4.4 : 3.3)}
                  fill="#1a1c24"
                  strokeWidth={px * 1.6}
                />
              ))}
              <line
                x1={a[0]}
                y1={a[1]}
                x2={b[0]}
                y2={b[1]}
                strokeWidth={16}
                vectorEffect="non-scaling-stroke"
                stroke="transparent"
                strokeLinecap="round"
              />
            </g>
          );
        })}
        {mesh &&
          surface?.pins.map(({ index, strength }) => {
            const [x, y] = mesh.vertices[index];
            return (
              <circle
                key={index}
                cx={x}
                cy={y}
                r={px * 3.3}
                stroke="#16191f"
                strokeWidth={px}
                fill="#ffd77f"
                opacity={0.5 + 0.5 * strength}
                pointerEvents="none"
              >
                <title>
                  Pin {index} · {Math.round(strength * 100)}%
                </title>
              </circle>
            );
          })}
        {marks.map(({ m, start, goal: [x, y], active }) => (
          <g key={m.id} stroke={active ? '#ffca88' : '#8993a4'} strokeWidth={px * 1.4} pointerEvents="none">
            <line x1={start[0]} y1={start[1]} x2={x} y2={y} strokeDasharray={`${px * 3} ${px * 2}`} />
            <path
              d={`M${x} ${y - 5 * px}l${5 * px} ${5 * px} -${5 * px} ${5 * px} -${5 * px} -${5 * px}Z`}
              fill="#191c23"
            >
              <title>{m.plant ? 'Scene plant' : `${m.kind} · ${m.mode}`}</title>
            </path>
          </g>
        ))}
        {grip && (
          <Handle
            {...{
              grip,
              px,
              movable: !!movable,
              radius: n.kind === 'rigWeight2' ? clamp(Number(inputs.radius), 0.01, 16000) : 0,
            }}
            down={(ev) => {
              if (!movable) return;
              ev.preventDefault();
              ev.stopPropagation();
              dragProbe(ev.nativeEvent, ev.currentTarget.ownerSVGElement!, group.id, n.id, grip, (active) =>
                freeze(active ? view : undefined)
              );
            }}
          />
        )}
      </svg>
      <div className={s.picker}>
        {roles.length > 1 ? (
          <select
            className={s.short}
            aria-label="Preview edits"
            value={role}
            onChange={(e) => {
              set(e.currentTarget.value as Role);
              e.currentTarget.blur();
            }}
          >
            {roles.map((t) => (
              <option key={t} value={t}>
                {roleName(t)}
              </option>
            ))}
          </select>
        ) : (
          <span>{role ? roleName(role) : 'Inspect'}</span>
        )}
        <select
          aria-label="Preview bone"
          value={showMissing ? 'missing' : joints[index] ? index : -1}
          disabled={!editable}
          onChange={(e) => {
            pick(Number(e.currentTarget.value));
            e.currentTarget.blur();
          }}
        >
          {showMissing && (
            <option value="missing" disabled>
              Unavailable · {index}
            </option>
          )}
          <option value={-1} disabled={!valid(-1) || !role}>
            {special}
          </option>
          {joints.map(({ bone }, i) => (
            <option key={bone.id} disabled={!valid(i)} value={i}>
              {i}: {bone.name}
            </option>
          ))}
        </select>
      </div>
      {selected ? (
        <div
          className={s.foot}
          data-rig-reading=""
          title={`Tip · ${selected.b.map((x) => rnd(x, 2)).join(', ')}`}
        >
          <strong>{selected.bone.name}</strong>
          <span className={atLimit ? s.warning : undefined}>
            {atLimit ? 'Limit · ' : ''}
            {rnd(selected.angle, 1)}°
          </span>
          <span>
            {rnd(selected.b[0], 1)}, {rnd(selected.b[1], 1)}
          </span>
        </div>
      ) : (
        <div className={s.foot}>
          <strong>{role ? special : 'Hover for angle and tip'}</strong>
        </div>
      )}
      {wire || linkedAxis ? (
        <button
          type="button"
          className={s.wire}
          {...tip('Inspect driver · ' + graphName(wire || linkedAxis!))}
          onClick={() => onChoose(wire || linkedAxis!)}
        >
          <Icon name="Link2" size={12} />
          <span>{hint}</span>
          <Icon name="ArrowUpRight" size={12} />
        </button>
      ) : (
        <p>{hint}</p>
      )}
      {gap !== undefined && gap > 0.5 && (
        <p className={s.warning}>
          {inputs.lock ? 'Unlock the effector to solve.' : 'Check reach, joint limits and strength.'}
        </p>
      )}
      {n.kind === 'rigWeight2' && outputs.count === 0 && (
        <p className={s.warning}>No weights changed. Check the brush radius, coverage and strength.</p>
      )}
    </div>
  );
}
function Handle({
  grip,
  px,
  movable,
  radius,
  down,
}: {
  grip: { p: Point; kind: string; title: string };
  px: number;
  movable: boolean;
  radius: number;
  down: (e: React.PointerEvent<SVGGElement>) => void;
}) {
  const [x, y] = grip.p;
  return (
    <g
      data-probe-grip={grip.kind}
      data-active={movable}
      className={s.handle}
      transform={`translate(${x} ${y})`}
      stroke={movable ? '#ffb376' : '#abb2c4'}
      pointerEvents={movable ? 'auto' : 'none'}
      onPointerDown={down}
    >
      <title>{grip.title}</title>
      {radius > 0 && (
        <circle
          pointerEvents="none"
          r={radius}
          fill="#ffc98212"
          strokeWidth={px}
          strokeDasharray={`${px * 3} ${px * 3}`}
        />
      )}
      <g transform={`scale(${px})`} strokeWidth="1.7">
        {grip.kind === 'goal' ? (
          <path d="M-7 0 0-7 7 0 0 7Z" fill="#281f21" />
        ) : (
          <circle r="6" fill="#241e1f" />
        )}
        {grip.kind === 'point' ? (
          <path d="M-9 0H9 M0-9V9" />
        ) : (
          <circle r="2.2" fill="#ffb176" stroke="none" />
        )}
        <circle r="10.5" fill="transparent" stroke="none" />
      </g>
    </g>
  );
}
