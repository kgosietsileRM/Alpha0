import { linkStage, previewLink, type RenderPass } from './stageLink';
import { useState } from 'react';
import { Vector3 } from 'three';
import { modal, say, type FormValues } from '@/app/overlays';
import { field, help, numField, toggleField, two } from '@/components/Fields';
import { spaceItems, foregroundPass } from '@/engine/compositor';
import { val } from '@/model/interpolate';
import { copy, clamp, rnd } from '@/model/math';
import { insertKey, prop } from '@/model/tracks';
import type { Layer, Scene } from '@/model/types';
import { driven } from '@/nodes/runtime';
import { cur, scene } from '@/state/access';
import { readUI } from '@/state/editor';
import { assertEditable, mutate } from '@/state/history';
import { arcKeys } from './editing';
import { location, orientation, stagePose } from './pose';
import { ScenePreview, Slider, StageOption } from './StudioDialogs';
import s from './Dialog.module.css';

const names = {
  move: [
    'Animate camera move',
    'Move3d',
    'Add move',
    'Use positive Dolly Z to push into the scene. Truck and crane follow the parent axes if the camera is parented.',
  ],
  orbit: [
    'Orbit camera',
    'Orbit',
    'Key orbit',
    'The arc is centered on the starting position of the subject. The camera aims at it as it moves.',
  ],
  zoom: [
    'Dolly zoom',
    'Aperture',
    'Add dolly zoom',
    'Move along the optical axis and compensate with the lens. A stationary subject at the chosen distance stays the same size.',
  ],
};
type Kind = keyof typeof names;
type Apply = (layer: Layer, v: FormValues) => boolean;

/** One key writer for the preview and for the undoable change. No scene
 * mutation, frame seek or temporary keys on the actual layer while scrubbing. */
function MotionFields({
  sc,
  kind,
  l,
  f,
  initial,
  max,
  apply,
  targets,
  pass,
}: {
  pass?: RenderPass;
  sc: Scene;
  kind: Kind;
  l: Layer;
  f: number;
  initial: FormValues;
  max: number;
  apply: Apply;
  targets: Layer[];
}) {
  const [values, set] = useState(initial),
    [progress, scrub] = useState(65);
  const [useGraph, enable] = useState(true);
  const duration = clamp(Math.round(+values.n), 1, max);
  const frame = f + Math.round((duration * progress) / 100);
  const preview = () => {
    const draft = copy(l);
    apply(draft, { ...values, n: String(duration) });
    draft.hidden = false;
    const result = { ...sc, layers: [draft, ...sc.layers.filter((t) => t.id !== draft.id)] };
    return useGraph ? previewLink(result, pass, 'camera') : result;
  };
  const frames = numField('Frames', 'n', +initial.n, 1, max, 1);
  const ease = toggleField('Ease in and out', 'ease', true);
  return (
    <div className={s.split}>
      <div
        className={s.column}
        onChange={(ev) => {
          const el = ev.target as HTMLInputElement;
          if (!el.name) return;
          const value = el.type === 'checkbox' ? (el.checked ? '1' : '') : el.value;
          set((v) => ({ ...v, [el.name]: value }));
        }}
      >
        {kind === 'orbit' ? (
          <>
            {field('Orbit around', 'target', initial.target, [
              ['', 'Camera target point'],
              ...targets.map((t) => [t.id, t.name]),
            ])}
            {two(numField('Arc (°)', 'turn', +initial.turn, -1440, 1440), frames)}
            {numField('Crane Y (px)', 'crane', 0)}
            {ease}
            {!!values.target && toggleField('Track focus on the chosen object', 'track', !!values.track)}
          </>
        ) : kind === 'zoom' ? (
          <>
            {two(numField('End lens (mm)', 'lens', +initial.lens, 1, 800), frames)}
            {numField('Subject distance (px)', 'distance', +initial.distance, 1)}
            {ease}
          </>
        ) : (
          <>
            {two(numField('Truck X', 'x', +initial.x), numField('Crane Y', 'y', 0))}
            {two(numField('Dolly Z', 'z', +initial.z), frames)}
            {ease}
          </>
        )}
        {help(names[kind][3])}
      </div>
      <div className={s.column}>
        <div className={s.heading}>
          Shot preview{' '}
          <small>
            F {f}–{f + duration} · {(duration / sc.fps).toFixed(2)} s
          </small>
        </div>
        <ScenePreview sc={sc} frame={frame} prepare={preview} caption={l.name + '  ·  F ' + frame} />
        <Slider label="Test move" max={100} suffix="%" value={progress} change={scrub} />
        <div className={s.lens}>
          {['Start', 'Middle', 'End'].map((t, i) => (
            <button key={t} type="button" aria-pressed={progress === i * 50} onClick={() => scrub(i * 50)}>
              {t}
            </button>
          ))}
        </div>
        <StageOption pass={pass} source="camera" enabled={useGraph} change={enable} />
        {help('Replaces keys on the affected channels inside this move. Keys outside the interval are kept.')}
      </div>
    </div>
  );
}
export function cameraMove(kind: Kind) {
  const l = cur(),
    sc = scene(),
    f = readUI().frame;
  if (!assertEditable(l) || l.space?.role !== 'Camera') return;
  if (kind !== 'move' && l.parent) return say('Choose an unparented camera first', 'Info');
  if (kind === 'zoom' && l.space.projection === 'Orthographic')
    return say('Choose a perspective camera', 'Info');
  const max = Math.min(sc.n, l.out) - 1 - f;
  if (max < 1 || f < l.in) return say('Choose a frame in this shot, before its last frame', 'Info');
  const keys = [
    'x',
    'y',
    'z',
    ...(kind === 'zoom' ? ['lens', ...(l.space.focusTarget ? [] : ['focus'])] : []),
  ];
  if (keys.some((k) => driven(l, k, f, sc) || l.props[k]?.expr || l.props[k]?.link))
    return say('Bypass camera drivers and expressions first', 'Info');
  const pose = stagePose(sc, spaceItems(sc, f), f),
    a = pose.actors.get(l.id)!;
  const pos = location(a.pivot),
    dir = new Vector3(0, 0, -1).applyQuaternion(orientation(a.pivot));
  const subject = pose.actors.get(l.space.focusTarget || l.space.target || '');
  const distance = subject ? location(subject.pivot).sub(pos).dot(dir) : val(l, 'focus');
  const lens = clamp(val(l, 'lens'), 1, 800);
  const targets = sc.layers.filter((x) => x.space && !['Camera', 'World'].includes(x.space.role));
  const target = targets.some((t) => t.id === l.space!.target) ? l.space.target! : '';
  const base = { x: val(l, 'x'), y: val(l, 'y'), z: val(l, 'z') };
  const initial: FormValues = {
    target,
    turn: '90',
    crane: '0',
    ease: '1',
    track: '1',
    n: String(Math.min(max, Math.round(sc.fps * (kind === 'orbit' ? 3 : 2)))),
    x: String(Math.round(sc.w * 0.12)),
    y: '0',
    z: String(Math.round(sc.w * 0.08)),
    lens: String(Math.max(1, Math.round(lens > 42 ? lens * 0.6 : lens * 1.65))),
    distance: String(rnd(Math.max(1, distance), 4)),
  };
  const point = (id: string) => {
    const subject = pose.actors.get(id);
    if (!subject) return { x: val(l, 'tx3'), z: val(l, 'tz3') };
    const p = location(subject.pivot);
    return { x: sc.w / 2 + p.x, z: -p.z };
  };
  const write: Apply = (obj, v) => {
    const end = f + Number(v.n);
    if (kind === 'orbit') {
      const p = point(v.target);
      if (Math.hypot(base.x - p.x, base.z - p.z) < 0.001) return false;
      Object.assign(obj.space!, { targetMode: 'Target', target: v.target, constraint: 'None' });
      if (v.track && v.target) obj.space!.focusTarget = v.target;
      arcKeys(obj, f, end, p, base, +v.turn, +v.crane, !!v.ease);
    } else {
      let offsets: Record<string, number> = { x: +v.x, y: +v.y, z: +v.z };
      if (kind === 'zoom') {
        const factor = clamp(+v.lens, 1, 800) / lens;
        const delta = dir.clone().multiplyScalar(+v.distance * (1 - factor));
        offsets = { x: delta.x, y: -delta.y, z: -delta.z, lens: +v.lens - lens };
        if (!obj.space!.focusTarget) offsets.focus = +v.distance * (factor - 1);
      }
      const ease = v.ease ? 'Ease In Out' : 'Linear';
      for (const [k, delta] of Object.entries(offsets)) {
        if (kind === 'move' && !delta) continue;
        const start = k === 'focus' ? +v.distance : val(l, k, f, sc),
          track = prop(obj, k);
        track.keys = track.keys.filter((key) => key.f < f || key.f > end);
        insertKey(obj, k, f, start, ease);
        insertKey(obj, k, end, start + delta, ease);
      }
    }
    return true;
  };
  const pass = foregroundPass(sc, f);
  const [title, icon, ok] = names[kind];
  modal(
    title,
    <MotionFields
      sc={sc}
      kind={kind}
      f={f}
      initial={initial}
      l={l}
      max={max}
      apply={write}
      targets={targets}
      pass={pass}
    />,
    {
      icon,
      ok,
      width: 690,
      submit: (v) => {
        const draft = copy(l);
        if (!write(draft, v)) {
          say('Move the camera away from the target first', 'Info');
          return false;
        }
        mutate(
          () => {
            if (pass && v.useGraph) linkStage(pass, 'camera', f);
            l.props = draft.props;
            l.space = draft.space;
            l.open = true;
            l.show = undefined;
          },
          `${title} · Frames ${f}–${f + Number(v.n)}`
        );
      },
    }
  );
}
