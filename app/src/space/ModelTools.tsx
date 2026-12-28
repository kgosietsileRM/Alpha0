import { useState } from 'react';
import { type MeshStandardMaterial } from 'three';
import { modal, say } from '@/app/overlays';
import { run } from '@/commands/registry';
import { field, help, inputDialog, numField, two } from '@/components/Fields';
import { Info } from '@/components/PropertyFields';
import { Icon, LinkButton, cx, tip } from '@/components/controls';
import { localTime } from '@/engine/compositor';
import { val } from '@/model/interpolate';
import { clamp, copy, mix, pad, rnd } from '@/model/math';
import { prop } from '@/model/tracks';
import type { Layer } from '@/model/types';
import { driven } from '@/nodes/runtime';
import { cur, L, scene, put, setValue } from '@/state/access';
import { readUI, selectScene, useEditor } from '@/state/editor';
import { assertEditable, editLayer, mutate } from '@/state/history';
import { clipAt, type Asset3 } from './assets';
import { type FKPose, type Swatch3 } from './data';
import { boneChannel, poseEdits, takePose } from './editing';
import { pickBone } from './selection';
import { ScenePreview, Slider } from './StudioDialogs';
import d from './Dialog.module.css';
import s from './Inspector.module.css';
import { Checkbox, ColorField, Select } from '@/components/FormControls';

type Props = { l: Layer; asset: Asset3 };
type Slots = Record<string, Swatch3>;
function MaterialFields({ l, asset, save }: { l: Layer; asset: Asset3; save: (slots: Slots) => void }) {
  const [index, select] = useState(0),
    [slots, update] = useState<Slots>(copy(l.space?.slots ?? {}));
  const src = asset.surfaces[index] as MeshStandardMaterial,
    custom = slots[index] || {};
  const v = {
    color: '#' + (src.color?.getHexString() || 'ffffff'),
    rough: Math.round(100 * (src.roughness ?? 0.5)),
    metal: Math.round(100 * (src.metalness ?? 0)),
    glow: Math.round(100 * (src.emissive?.getHex() ? src.emissiveIntensity : 0)),
    ...custom,
  };
  const change = (patch: Swatch3 | null) => {
    const value = { ...slots };
    if (patch) value[index] = { ...custom, ...patch };
    else delete value[index];
    update(value);
    save(value);
  };
  const sc = scene();
  return (
    <div className={d.split}>
      <div className={d.column}>
        <ScenePreview
          sc={sc}
          prepare={() => ({
            ...sc,
            layers: sc.layers.map((item) =>
              item.id === l.id ? { ...l, space: { ...l.space!, slots } } : item
            ),
          })}
          caption={l.name}
        />
        <div className={d.hint}>
          <Icon name="Info" size={13} />
          Changes apply to this instance only. Texture maps are retained. Surface response depends on the
          active renderer.
        </div>
        <div className={d.row}>
          <button type="button" className={d.command} onClick={() => change(null)} disabled={!slots[index]}>
            <Icon name="RotateCcw" size={13} />
            Reset slot
          </button>
          <button
            type="button"
            className={d.command}
            onClick={() => {
              update({});
              save({});
            }}
            disabled={!Object.keys(slots).length}
          >
            Reset all
          </button>
        </div>
      </div>
      <div className={d.column}>
        <label className={d.opt}>
          Material slot
          <Select
            ariaLabel="Material slot"
            value={String(index)}
            onChange={(v) => select(+v)}
            options={asset.surfaces.map((a, i) => ({
              value: String(i),
              label: `${i} · ${a.name || 'Material ' + pad(i + 1)}${slots[i] ? ' •' : ''}`,
            }))}
          />
        </label>
        <label className={d.row}>
          Tint{' '}
          <ColorField
            ariaLabel="Slot tint"
            value={v.color}
            onChange={(color) => change({ color })}
            className={s.color}
          />
          <span className={s.hex}>{v.color}</span>
        </label>
        <Slider
          label="Roughness"
          value={v.rough}
          change={(rough) => change({ rough })}
          max={100}
          suffix="%"
        />
        <Slider
          label="Metalness"
          value={v.metal}
          change={(metal) => change({ metal })}
          max={100}
          suffix="%"
        />
        <Slider label="Emission" value={v.glow} change={(glow) => change({ glow })} max={300} suffix="%" />
        <label className={s.check}>
          <Checkbox
            ariaLabel="Hide this material"
            checked={!!v.mute}
            onChange={(mute) => change({ mute })}
          />
          Hide this material
        </label>
        <span className={s.help}>
          {asset.surfaces.length} {asset.surfaces.length === 1 ? 'material' : 'materials'} · {asset.maps}{' '}
          {asset.maps === 1 ? 'texture map' : 'texture maps'} · {Object.keys(slots).length}{' '}
          {Object.keys(slots).length === 1 ? 'override' : 'overrides'}
        </span>
      </div>
    </div>
  );
}
function materialDialog(asset: Asset3) {
  const l = cur();
  if (!assertEditable(l) || !l.space) return;
  let pending = l.space.slots || {};
  modal(
    'Model materials',
    <MaterialFields
      l={l}
      asset={asset}
      save={(value) => {
        pending = value;
      }}
    />,
    {
      width: 648,
      keepPlaying: true,
      ok: 'Apply materials',
      icon: 'Palette',
      submit: () =>
        mutate(() => {
          if (Object.keys(pending).length) l.space!.slots = pending;
          else delete l.space!.slots;
        }, 'Model materials updated'),
    }
  );
}
function AlignmentFields({ l }: { l: Layer }) {
  const sc = scene(),
    [rx, pitch] = useState(val(l, 'rx')),
    [ry, yaw] = useState(val(l, 'ry')),
    [rz, roll] = useState(val(l, 'rot')),
    [size, resize] = useState(val(l, 'modelSize'));
  return (
    <>
      <ScenePreview
        sc={sc}
        prepare={() => {
          const clone = copy(l);
          for (const [k, v] of Object.entries({ rx, ry, rot: rz, modelSize: size })) setValue(clone, k, v);
          return { ...sc, layers: sc.layers.map((item) => (item === l ? clone : item)) };
        }}
        caption={l.name}
      />
      <div className={d.lens}>
        {[
          ['Y up', 0, 0],
          ['Z up', -90, 0],
          ['X up', 0, -90],
          ['Flip', 180, 0],
        ].map(([name, p, r]) => (
          <button
            type="button"
            key={name}
            onClick={() => {
              pitch(+p);
              roll(+r);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className={d.lens}>
        {[0.25, 0.5, 0.75, 1].map((v) => (
          <button type="button" key={v} onClick={() => resize(Math.round(sc.h * v))}>
            {v * 100}% height
          </button>
        ))}
      </div>
      {two(
        <NumberInput label="Size (px)" name="modelSize" value={size} set={resize} min={0.01} />,
        <NumberInput label="Pitch X (°)" name="rx" value={rx} set={pitch} />
      )}
      {two(
        <NumberInput label="Yaw Y (°)" name="ry" value={ry} set={yaw} />,
        <NumberInput label="Roll Z (°)" name="rot" value={rz} set={roll} />
      )}
      {help(
        'Size is the longest original dimension before layer scaling. Axis presets set pitch and roll; use yaw to face the camera.'
      )}
    </>
  );
}
function NumberInput({
  label,
  name,
  value,
  min = -1e6,
  set,
}: {
  label: string;
  name: string;
  value: number;
  min?: number;
  set: (v: number) => void;
}) {
  const [raw, edit] = useState<string>();
  return (
    <label className={d.opt}>
      <span>{label}</span>
      <input
        required
        type="number"
        step="any"
        min={min}
        max={1e6}
        name={name}
        value={raw ?? rnd(value, 4)}
        onBlur={() => edit(undefined)}
        onChange={(e) => {
          edit(e.currentTarget.value);
          if (Number.isFinite(e.currentTarget.valueAsNumber)) set(e.currentTarget.valueAsNumber);
        }}
      />
    </label>
  );
}
function orient() {
  const l = cur();
  if (!assertEditable(l)) return;
  modal('Orient model', <AlignmentFields l={l} />, {
    icon: 'Axis3d',
    width: 450,
    keepPlaying: true,
    ok: 'Apply orientation',
    submit: (v) =>
      mutate(() => {
        for (const k of ['rx', 'ry', 'rot', 'modelSize'])
          if (!driven(l, k, readUI().frame, scene())) setValue(l, k, +v[k]);
      }),
  });
}
export function ModelTools({ l, asset }: Props) {
  const dimensions = asset.size;
  const edited = Object.keys(l.space?.slots || {}).length;
  return (
    <>
      <div className={s.help}>
        {asset.surfaces.length} {asset.surfaces.length === 1 ? 'material' : 'materials'} · {asset.maps}{' '}
        {asset.maps === 1 ? 'texture map' : 'texture maps'} · {rnd(dimensions, 3)} source units
      </div>
      <div className={s.row}>
        <button type="button" onClick={orient}>
          <Icon name="Axis3d" size={14} />
          Orient…
        </button>
        <LinkButton icon="ArrowDown" act="space-nav" value="ground">
          Ground
        </LinkButton>
      </div>
      <div className={s.row}>
        {!!asset.surfaces.length && (
          <button type="button" onClick={() => materialDialog(asset)}>
            <Icon name="Palette" size={14} />
            {edited ? 'Materials · ' + edited : 'Materials…'}
          </button>
        )}
        <LinkButton act="relink" value={l.src} icon="Link">
          Relink…
        </LinkButton>
      </div>
    </>
  );
}
export function ClipTools({ l, asset }: Props) {
  const sc = useEditor(selectScene),
    f = useEditor((state) => state.ui.frame),
    a = asset.clips[l.space!.clip ?? -1],
    b = asset.clips[l.space!.clipB ?? -1],
    clip = a || b;
  if (!clip) return null;
  const duration = clip.duration,
    rate = val(l, 'clipRate', f, sc),
    base = localTime(l, f, sc) / sc.fps;
  const raw = base * rate + val(l, 'clipOffset', f, sc),
    sample = clipAt(raw, duration, l.space?.loop);
  function crossfade() {
    const max = Math.min(sc.n, l.out) - 1 - f;
    if (max < 1 || f < l.in) return say('Choose an earlier frame inside the model layer', 'Info');
    modal(
      'Crossfade clips',
      <>
        {two(
          field('Transition', 'to', '100', [
            ['100', 'To clip B'],
            ['0', 'To clip A'],
          ]),
          numField('Frames', 'span', Math.min(max, Math.max(1, Math.round(sc.fps * 0.5))), 1, max, 1)
        )}
        {help(
          'Key the current blend at this frame and ease to the selected clip. This replaces blend keys inside the transition.'
        )}
      </>,
      {
        icon: 'Blend',
        keepPlaying: true,
        ok: 'Add crossfade',
        submit: (v) =>
          editLayer((obj) => {
            const end = f + Number(v.span),
              start = val(obj, 'clipBlend', f),
              track = prop(obj, 'clipBlend');
            track.keys = track.keys.filter((k) => k.f < f || k.f > end);
            put(obj, 'clipBlend', f, start, 'Ease In Out');
            put(obj, 'clipBlend', end, +v.to, 'Ease In Out');
            obj.open = true;
            obj.show = ['clipBlend'];
          }),
      }
    );
  }
  return (
    <>
      <div className={s.meter} aria-label="Clip time">
        <i style={{ width: clamp((sample / Math.max(0.001, duration)) * 100, 0, 100) + '%' }} />
        <span>
          {a ? 'A' : 'B'} · {sample.toFixed(2)} / {duration.toFixed(2)} s
        </span>
      </div>
      <div className={s.row}>
        <button
          type="button"
          onClick={() =>
            editLayer((obj) => {
              const next = rate === 0 ? 1 : 0;
              setValue(obj, 'clipOffset', raw - base * next);
              setValue(obj, 'clipRate', next);
            })
          }
        >
          <Icon name={rate === 0 ? 'Play' : 'Pause'} size={13} />
          {rate === 0 ? 'Resume' : 'Hold here'}
        </button>
        <button type="button" disabled={!a || !b || a === b} onClick={crossfade} {...tip('Crossfade clips')}>
          <Icon name="Blend" size={14} />
          Crossfade…
        </button>
      </div>
    </>
  );
}
export function BoneFinder({
  l,
  asset,
  index,
  search,
  filter,
}: {
  l: Layer;
  asset: Asset3;
  index: number;
  search: string;
  filter: (v: string) => void;
}) {
  const matches = asset.bones
    .map((name, i) => ({ name, i }))
    .filter((x) => x.name.toLowerCase().includes(search.trim().toLowerCase()) || String(x.i) === search);
  const parent = asset.parents[index],
    child = asset.parents.indexOf(index);
  return (
    <>
      <div className={s.boneBar}>
        <label className="searchbox">
          <Icon name="Search" size={13} />
          <input
            aria-label="Find bone"
            type="search"
            value={search}
            placeholder="Find a bone…"
            autoComplete="off"
            onChange={(e) => filter(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length) {
                pickBone(l.id, matches[0].i);
                filter('');
              }
            }}
          />
        </label>
        <button
          type="button"
          {...tip('Select parent bone')}
          disabled={!(parent >= 0)}
          onClick={() => {
            filter('');
            pickBone(l.id, parent);
          }}
        >
          <Icon name="ArrowUp" size={13} />
        </button>
        <button
          type="button"
          {...tip('Select first child bone')}
          disabled={child < 0}
          onClick={() => {
            filter('');
            pickBone(l.id, child);
          }}
        >
          <Icon name="ArrowDown" size={13} />
        </button>
      </div>
      {search && (
        <div className={cx(s.results, 'scroll')}>
          {!matches.length ? (
            <div className={s.help}>No matching bones</div>
          ) : (
            matches.slice(0, 64).map(({ name, i }) => (
              <button
                type="button"
                key={i}
                aria-pressed={i === index}
                onClick={() => {
                  pickBone(l.id, i);
                  filter('');
                }}
              >
                <Icon name="Bone" size={13} />
                {i} · {name}
              </button>
            ))
          )}
        </div>
      )}
    </>
  );
}
function labelTrack(obj: Layer, asset: Asset3, key: string) {
  const parts = key.match(boneChannel);
  if (!parts) return;
  prop(obj, key).label =
    `${asset.bones[+parts[1]]} · ${{ rx: 'Pitch', ry: 'Yaw', rot: 'Roll', x: 'X', y: 'Y', z: 'Z' }[parts[2]]}`;
}
export function PoseShelf({ l, asset }: Props) {
  const poses = l.space!.poses || [];
  const [choice, select] = useState(0),
    [blend, amount] = useState(100),
    [mirror, reflect] = useState(false);
  const index = Math.max(0, Math.min(choice, poses.length - 1));
  function save() {
    if (poses.length >= 32) return say('Store up to 32 poses per model', 'Info');
    inputDialog(
      'Save FK pose',
      'Pose name',
      'Pose ' + pad(poses.length + 1),
      (name) => {
        editLayer((obj) => {
          const pose = takePose(name, obj, (k) => val(obj, k));
          (obj.space!.poses ??= []).push(pose);
        });
        select(poses.length);
      },
      { icon: 'BookmarkPlus', ok: 'Save pose', attrs: { required: true, maxLength: 60 } }
    );
  }
  function apply(pose: FKPose, key: boolean) {
    const sc = scene(),
      f = readUI().frame;
    editLayer((obj) => {
      const updates = poseEdits(obj, asset, pose, mirror);
      for (const [k, v] of Object.entries(updates)) {
        if (driven(obj, k, f, sc)) continue;
        labelTrack(obj, asset, k);
        setValue(obj, k, mix(val(obj, k), v, blend / 100), f, key);
      }
    });
  }
  function whole() {
    const f = readUI().frame;
    const keys = Object.keys(l.props).filter((k) => boneChannel.test(k) && !driven(l, k, f, scene()));
    if (!keys.length) return say('Pose a bone first', 'Info');
    editLayer((obj) => {
      for (const k of keys) {
        labelTrack(obj, asset, k);
        put(obj, k, f, val(obj, k));
      }
    });
    say('Keyed ' + keys.length + ' FK channels');
  }
  return (
    <div className={s.shelf}>
      <div className={s.shelfHead}>
        FK pose library <span>{poses.length} / 32</span>
      </div>
      <div className={s.row}>
        <button type="button" onClick={save}>
          <Icon name="BookmarkPlus" size={13} />
          Save FK…
        </button>
        <button type="button" onClick={whole}>
          <Icon name="DiamondPlus" size={13} />
          Key all FK
        </button>
      </div>
      {poses.length > 0 ? (
        <>
          <div className={s.boneBar}>
            <Select
              className={s.fieldSelect}
              ariaLabel="Saved FK pose"
              value={String(index)}
              onChange={(v) => select(+v)}
              options={poses.map((p, i) => ({ value: String(i), label: `${i + 1} · ${p.name}` }))}
            />
            <button
              type="button"
              {...tip('Remove saved pose')}
              onClick={() =>
                editLayer((obj) => {
                  obj.space!.poses!.splice(index, 1);
                })
              }
            >
              <Icon name="Trash2" size={13} />
            </button>
          </div>
          <Slider label="Pose blend" change={amount} value={blend} max={100} suffix="%" />
          <label className={s.check}>
            <Checkbox
              ariaLabel="Mirror X · swap L/R"
              checked={mirror}
              onChange={(v) => reflect(v)}
            />
            Mirror X · swap L/R
          </label>
          <div className={s.row}>
            <button type="button" onClick={() => apply(poses[index], false)}>
              Apply FK
            </button>
            <button type="button" onClick={() => apply(poses[index], true)}>
              Apply & key
            </button>
          </div>
        </>
      ) : (
        <div className={s.help}>Save the model’s local bone offsets separately from clips and IK.</div>
      )}
    </div>
  );
}
export function IKLinks({ target, pole }: { target?: string; pole?: string }) {
  function key() {
    const controls = [L(target), L(pole)].filter((x): x is Layer => !!x && !x.lock);
    if (!controls.length) return say('Choose unlocked controls', 'Info');
    mutate(() => {
      for (const l of controls)
        for (const k of ['x', 'y', 'z'])
          if (!driven(l, k, readUI().frame, scene())) put(l, k, readUI().frame, val(l, k));
    }, 'IK position keys added');
  }
  return (
    <>
      <div className={s.row}>
        {target && (
          <button type="button" onClick={() => run('pick-layer', target)}>
            <Icon name="Crosshair" size={13} />
            Target
          </button>
        )}
        {pole && (
          <button type="button" onClick={() => run('pick-layer', pole)}>
            Pole
          </button>
        )}
        <button type="button" {...tip('Key IK controls')} onClick={key}>
          <Icon name="DiamondPlus" size={13} />
          Key IK
        </button>
      </div>
    </>
  );
}
export function LinkedRig({ l }: { l: Layer }) {
  const owner = useEditor((st) =>
    selectScene(st).layers.find(
      (x) =>
        x.space?.ikTarget === l.id ||
        x.space?.pole === l.id ||
        x.space?.chains?.some((c) => c.target === l.id || c.pole === l.id)
    )
  );
  if (!owner) return null;
  const chain = owner.space?.chains?.find((c) => c.target === l.id || c.pole === l.id);
  return (
    <>
      <Info label="Drives">
        <button
          type="button"
          className={s.back}
          onClick={() => {
            if (chain) pickBone(owner.id, chain.end);
            run('pick-layer', owner.id);
          }}
        >
          <Icon name="Bone" size={13} />
          {owner.name}
        </button>
      </Info>
      <IKLinks target={chain?.target || owner.space?.ikTarget} pole={chain?.pole || owner.space?.pole} />
    </>
  );
}
