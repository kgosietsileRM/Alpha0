import { LiveColor } from '@/components/LiveFields';
import { DepthTools } from '@/inspector/Placement';
import { surfaceStudio } from '@/surface/FinishStudio';
import { openMaterialGraph } from '@/surface/open';
import { useState } from 'react';
import { ModelTools, BoneFinder, PoseShelf, ClipTools, IKLinks, LinkedRig } from './ModelTools';
import { driven } from '@/nodes/runtime';
import { scene } from '@/state/access';
import { Info, Property, Section } from '@/components/PropertyFields';
import { type Choices } from '@/components/Fields';
import { LinkButton, Btn, Icon } from '@/components/controls';
import { setParent } from '@/engine/compositor';
import { val } from '@/model/interpolate';
import { prop } from '@/model/tracks';
import type { Layer } from '@/model/types';
import { put, setValue } from '@/state/access';
import { readUI, selectScene, useEditor } from '@/state/editor';
import { editLayer } from '@/state/history';
import { assets, type Asset3 } from './assets';
import { addIK } from './commands';
import { boneKey, lights, shapes, skies, settings, type Spatial } from './data';
import { pickBone, useBone } from './selection';
import s from './Inspector.module.css';
import { Checkbox, Select as FormSelect } from '@/components/FormControls';
type Props = { l: Layer };
function Select({
  name,
  value,
  items,
  set,
}: {
  name: string;
  value: string | number;
  items: Choices;
  set: (l: Layer, v: string) => void;
}) {
  return (
    <Info label={name}>
      <FormSelect
        className={s.fieldSelect}
        ariaLabel={name}
        value={String(value)}
        onChange={(v) => editLayer((l) => set(l, v))}
        options={items.map((item) => {
          const [key, label] = Array.isArray(item) ? item : [item, item];
          return { value: String(key), label: String(label) };
        })}
      />
    </Info>
  );
}
function Option({
  l,
  k,
  name,
  items,
  empty,
}: {
  l: Layer;
  k: keyof Spatial;
  name: string;
  items: Choices;
  empty?: string;
}) {
  return (
    <Select
      name={name}
      value={String(l.space?.[k] ?? empty ?? items[0])}
      items={items}
      set={(l, v) => Object.assign(l.space!, { [k]: v })}
    />
  );
}
function Toggle({ l, k, label, init = true }: { l: Layer; k: keyof Spatial; label: string; init?: boolean }) {
  return (
    <label className={s.check}>
      <Checkbox
        ariaLabel={label}
        checked={!!(l.space![k] ?? init)}
        onChange={(v) => editLayer((l) => Object.assign(l.space!, { [k]: v }))}
      />
      {label}
    </label>
  );
}
function Color({ l, ground = false, label = 'Color' }: Props & { ground?: boolean; label?: string }) {
  const value = (ground ? l.space?.ground : l.fill) || '#ffffff';
  return (
    <Info label={label}>
      <span className={s.hex}>{value}</span>
      <LiveColor
        className={s.color}

        aria-label={label}
        value={value}
        set={(v) => {
          editLayer((l) => {
            if (ground) l.space!.ground = v;
            else l.fill = v;
          });
        }}
      />
    </Info>
  );
}
function channel(l: Layer) {
  return (k: string, label?: string, unit?: string, max?: number) => (
    <Property key={k} layer={l} channel={k} label={label} unit={unit} range={max ? [0, max] : undefined} />
  );
}
function Aim({ l, refs }: Props & { refs: Choices }) {
  const p = channel(l);
  return (
    <>
      <Option l={l} name="Aim mode" k="targetMode" items={['Free', 'Target']} />
      {l.space!.targetMode === 'Target' && (
        <>
          <Option l={l} name="Look at" k="target" items={[['', 'Target point'], ...refs]} empty="" />
          {!l.space!.target && (
            <>
              {p('tx3', 'Target X')}
              {p('ty3', 'Target Y')}
              {p('tz3', 'Target Z')}
            </>
          )}
        </>
      )}
    </>
  );
}
function Clips({ l, asset }: Props & { asset: Asset3 }) {
  const p = channel(l),
    o = l.space!;
  const clips: Choices = [
    [-1, 'None'],
    ...asset.clips.map((c, i) => [i, `${c.name || 'Clip ' + (i + 1)} · ${c.duration.toFixed(2)} s`]),
  ];
  return (
    <Section id="clip3" title="Animation clips">
      <Select name="Clip A" value={o.clip ?? -1} items={clips} set={(l, v) => (l.space!.clip = +v)} />
      <Select name="Clip B" value={o.clipB ?? -1} items={clips} set={(l, v) => (l.space!.clipB = +v)} />
      {p('clipBlend', 'Blend B', '%', 100)}
      <Option l={l} name="Playback" k="loop" items={['Loop', 'Once', 'Ping-pong']} />
      {p('clipRate', 'Speed', '×')}
      {p('clipOffset', 'Offset', 's')}
      <ClipTools l={l} asset={asset} />
      <div className={s.help}>
        Clips start at the layer in-point. Key Blend B to crossfade. Set Speed to 0 to scrub with Offset.
      </div>
    </Section>
  );
}
function Bones({ l, asset, refs }: Props & { asset: Asset3; refs: Choices }) {
  const [search, filter] = useState('');
  const index = useBone((b) => (b.id === l.id && b.index < asset.bones.length ? b.index : -1));
  const p = channel(l),
    list = asset.bones.map((name, i) => [i, `${i} · ${name}`]),
    mid = asset.parents[index],
    base = asset.parents[mid],
    chain = l.space!.chains?.find((c) => c.end === index);
  const fk = ['rx', 'ry', 'rot', 'x', 'y', 'z'];
  function pose(key: boolean) {
    editLayer((obj) => {
      for (const [j, k] of fk.entries()) {
        const id = boneKey(index, k);
        prop(obj, id).label = `${asset.bones[index]} · ${['Pitch', 'Yaw', 'Roll', 'X', 'Y', 'Z'][j]}`;
        if (key) put(obj, id, readUI().frame, val(obj, id));
        else setValue(obj, id, 0);
      }
      if (key) {
        obj.open = true;
        obj.show = fk.map((k) => boneKey(index, k));
      }
    });
  }
  return (
    <Section id="bones3" title={`Skeleton · ${list.length} bones`}>
      <BoneFinder l={l} asset={asset} index={index} search={search} filter={filter} />
      <Info label="FK bone">
        <FormSelect
          className={s.fieldSelect}
          ariaLabel="FK bone"
          value={String(index)}
          onChange={(v) => pickBone(l.id, +v)}
          options={[[-1, 'Pick a bone…'], ...list].map(([k, label]) => ({
            value: String(k),
            label: String(label),
          }))}
        />
      </Info>
      {index < 0 ? (
        <div className={s.help}>
          Choose a bone or click a joint in the working view. FK offsets are applied after the clips.
        </div>
      ) : (
        <>
          {fk.map((k, i) =>
            p(
              boneKey(index, k),
              ['Pitch', 'Yaw', 'Roll', 'Local X', 'Local Y', 'Local Z'][i],
              i < 3 ? '°' : undefined
            )
          )}
          <div className={s.row}>
            <button type="button" onClick={() => pose(true)}>
              <Icon name="DiamondPlus" size={14} />
              Key pose
            </button>
            <button type="button" onClick={() => pose(false)}>
              Reset FK
            </button>
          </div>
          {base >= 0 ? (
            <>
              <div className={s.help}>{[base, mid, index].map((i) => asset.bones[i]).join(' → ')}</div>
              {!chain ? (
                <button className={s.action} onClick={() => editLayer((obj) => addIK(obj, index))}>
                  <Icon name="Bone" size={14} />
                  Add IK & pole
                </button>
              ) : (
                <>
                  <Select
                    name="IK target"
                    value={chain.target}
                    items={[['', 'None'], ...refs]}
                    set={(obj, v) => (obj.space!.chains!.find((c) => c.end === index)!.target = v)}
                  />
                  <Select
                    name="Pole"
                    value={chain.pole || ''}
                    items={[['', 'Auto'], ...refs]}
                    set={(obj, v) => (obj.space!.chains!.find((c) => c.end === index)!.pole = v)}
                  />
                  <IKLinks target={chain.target} pole={chain.pole} />
                  <button
                    className={s.action}
                    onClick={() =>
                      editLayer(
                        (obj) => (obj.space!.chains = obj.space!.chains!.filter((c) => c.end !== index))
                      )
                    }
                  >
                    Remove IK
                  </button>
                </>
              )}
            </>
          ) : (
            <div className={s.help}>To create IK, select an end bone two or more links from the root.</div>
          )}
        </>
      )}
      {!!l.space!.chains?.length && (
        <>
          {p('ikMix', 'IK mix', '%', 100)}
          {p('twist', 'Twist', '°')}
        </>
      )}
      <PoseShelf l={l} asset={asset} />
    </Section>
  );
}
function Lenses({ l }: Props) {
  const lens = useEditor((st) => val(l, 'lens', st.ui.frame, selectScene(st)));
  return (
    <div className={s.quick}>
      {[18, 24, 35, 50, 85].map((v) => (
        <button
          type="button"
          key={v}
          aria-label={v + ' mm lens'}
          aria-pressed={Math.abs(v - lens) < 0.01}
          disabled={!!driven(l, 'lens', readUI().frame, scene())}
          onClick={() => editLayer((obj) => setValue(obj, 'lens', v))}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
const finishes = { Matte: [88, 0, 0], Chrome: [16, 100, 0], Gloss: [21, 12, 0], Neon: [32, 15, 145] };
function Finishes() {
  return (
    <div className={s.quick}>
      {Object.entries(finishes).map(([k, arr]) => (
        <button
          type="button"
          key={k}
          aria-label={k + ' material'}
          onClick={() =>
            editLayer((obj) => {
              ['rough', 'metal', 'glow'].forEach((k, i) => {
                if (!driven(obj, k, readUI().frame, scene())) setValue(obj, k, arr[i]);
              });
            })
          }
        >
          {k}
        </button>
      ))}
    </div>
  );
}
export function SpatialInspector({ layer: l }: { layer: Layer }) {
  const sc = useEditor(selectScene),
    images = useEditor((st) => st.project.media),
    o = l.space!,
    r = o.role,
    p = channel(l);
  const refs = sc.layers
    .filter((v) => v.id !== l.id && v.space && v.space.role !== 'World')
    .map((v) => [v.id, v.name]);
  const asset = r === 'Model' ? assets.get(l.src) : undefined;
  const parent = sc.layers.find((a) => a.id === l.parent);
  const skeleton = parent?.space?.role === 'Model' ? assets.get(parent.src) : undefined;
  const camera = r === 'Camera',
    light = r === 'Light',
    card = r === 'Card',
    visual = card || r === 'Block' || r === 'Model';
  if (r === 'World')
    return (
      <Section id="spatial" title="3D Environment">
        <Option l={l} k="sky" name="Backdrop" items={[...skies]} />
        {o.sky === 'Gradient' || o.sky === 'Solid' ? <Color l={l} label="Sky color" /> : null}
        <Color l={l} ground label="Fog color" />
        <Select
          name="Panorama"
          items={[
            ['', 'Built-in sky'],
            ...images.filter((m) => m.type === 'image' && !m.builtin).map((m) => [m.id, m.name]),
          ]}
          value={l.src || ''}
          set={(obj, id) => {
            obj.src = id;
            if (id) obj.space!.sky = 'Sky';
          }}
        />
        {p('skyAngle', 'Rotation', '°')}
        {p('ambient3', 'Ambient')}
        {p('fog3', 'Fog', '%', 100)}
        <div className={s.sub}>Cinematic</div>
        {p('reflect3', 'Reflection')}
        {p('exposure3', 'Exposure')}
        {p('bloom3', 'Bloom', '%', 200)}
        {p('contrast3', 'Contrast', '%', 200)}
        {p('saturation3', 'Saturation', '%', 200)}
        <Property layer={l} channel="warmth3" label="Warmth" range={[-100, 100]} unit="%" />
        {p('vignette3', 'Vignette', '%', 100)}
        {settings(sc).mode !== 'Cinematic' && (
          <LinkButton act="space-cinema" icon="Sparkles">
            Enable Cinematic
          </LinkButton>
        )}
        <LinkButton act="space-lighting" icon="Sun">
          Lighting studio
        </LinkButton>
        <LinkButton act="space-render" icon="Aperture">
          Render settings
        </LinkButton>
      </Section>
    );
  return (
    <>
      <Section
        id="spatial"
        title={
          card
            ? '2.5D artwork'
            : r === 'Control'
              ? '3D Controller'
              : r === 'Block'
                ? '3D Block'
                : r === 'Joint'
                  ? '3D Bone'
                  : `3D ${r}`
        }
        actions={
          <>
            <Btn size={14} act="space-frame" icon="Focus" label="Frame in working view|Shift F" />
            <Btn size={14} act="space-render" icon="Aperture" label="3D render settings" />
            <Btn size={14} act="space-actions" icon="Ellipsis" label="3D object actions" />
          </>
        }
      >
        {camera && (
          <>
            <Option l={l} k="projection" name="Projection" items={['Perspective', 'Orthographic']} />
            {o.projection !== 'Orthographic' && p('lens', 'Lens', 'mm')}
            {o.projection !== 'Orthographic' && <Lenses l={l} />}
            {p('zoom', 'Zoom', '%')}
            <Aim l={l} refs={refs} />
            <div className={s.row}>
              <LinkButton act="camera-cut" icon="Video">
                Cut here
              </LinkButton>
              <LinkButton act="space-animate" icon="Move3d">
                Move…
              </LinkButton>
            </div>
            <div className={s.row}>
              <LinkButton act="space-orbit" icon="Orbit">
                Orbit…
              </LinkButton>
              {o.projection !== 'Orthographic' && (
                <LinkButton act="space-dolly" icon="Aperture">
                  Dolly zoom…
                </LinkButton>
              )}
            </div>
            <div className={s.row}>
              <LinkButton act="space-director" icon="Film">
                Director
              </LinkButton>
              <LinkButton act="space-lens" icon="Crosshair">
                Focus tools
              </LinkButton>
            </div>
            {p('shake', undefined, 'px')}
            <Option
              l={l}
              name="Focus target"
              k="focusTarget"
              empty=""
              items={[['', 'Manual distance'], ...refs]}
            />
            {o.focusTarget ? p('focusBias', 'Offset', 'px') : p('focus', 'Focus', 'px')}
            {p('dof', 'DOF blur', 'px', 60)}
            {settings(sc).mode !== 'Cinematic' ? (
              <LinkButton act="space-cinema" icon="Sparkles">
                Enable Cinematic DOF
              </LinkButton>
            ) : (
              <div className={s.help}>
                Set a blur above zero to see depth of field. A target follows its animated distance.
              </div>
            )}
          </>
        )}
        {r === 'Block' && (
          <>
            <Option l={l} k="shape" name="Primitive" items={[...shapes]} />
            {p('wide3', 'Width')}
            {p('high3', 'Height')}
            {o.shape !== 'Plane' && p('deep3', 'Depth')}
            <Color l={l} />
            <div className={s.row}>
              {o.shape !== 'Floor' && (
                <LinkButton act="space-nav" value="ground" icon="ArrowDown">
                  Ground
                </LinkButton>
              )}
              <LinkButton act="space-graph" icon="Workflow">
                Nodes…
              </LinkButton>
            </div>
          </>
        )}
        {r === 'Model' && (
          <>
            <div className={s.help}>
              {asset
                ? `${asset.name} · ${asset.triangles.toLocaleString()} triangles · ${asset.bones.length} bones · ${asset.clips.length} clips`
                : 'Missing model · Relink from Assets'}
            </div>
            {p('modelSize', 'Size', 'px')}
            {!!asset?.warnings.length && (
              <div className={s.warn}>
                Missing: {asset.warnings.join(', ')}. Relink with the model and all local textures selected
                together.
              </div>
            )}
            {asset ? (
              <ModelTools key={l.src} l={l} asset={asset} />
            ) : (
              <LinkButton act="relink" value={l.src} icon="Link">
                Relink model…
              </LinkButton>
            )}
          </>
        )}
        {r === 'Control' && (
          <>
            <Color l={l} label="Handle" />
            <LinkedRig l={l} />
            <div className={s.help}>
              Parent layers to this controller or use it as a target. Controls never appear in the render.
            </div>
          </>
        )}
        {card && (
          <>
            {p('z', 'Depth Z', 'px')}
            {p('parallax', 'Parallax', '%', 200)}
            <DepthTools layer={l} />
            <Toggle l={l} k="keepSize" label="Preserve framing at depth" init={false} />
            <Option l={l} k="billboard" name="Billboard" items={['Off', 'Full', 'Upright']} />
            <Option l={l} k="shading" name="Shading" items={['Unlit', 'Standard']} />
            <MaterialActions l={l} />
            <LinkButton act="multiplane" icon="SquareStack">
              Adjust multiplane…
            </LinkButton>
            <LinkButton act="space-flat" icon="Layers">
              Return to flat 2D
            </LinkButton>
          </>
        )}
        {light && (
          <>
            <LinkButton act="space-lighting" icon="Sun">
              Lighting studio
            </LinkButton>
            <Option l={l} k="light" name="Light type" items={[...lights]} />
            <Color l={l} />
            {p('power3', 'Intensity')}
            {o.light === 'Hemisphere' && <Color l={l} ground label="Ground" />}
            {(o.light === 'Spot' || o.light === 'Point') && p('range3', 'Distance')}
            {o.light === 'Spot' && p('spot3', 'Cone', '°')}
            {(o.light === 'Spot' || o.light === 'Directional') && (
              <>
                <Aim l={l} refs={refs} />
                <Toggle l={l} k="cast" label="Cast shadows" />
              </>
            )}
          </>
        )}
        {r === 'Joint' && (
          <>
            {p('tip', 'Length', 'px')}
            <Option l={l} k="ikTarget" name="IK target" empty="" items={[['', 'FK only'], ...refs]} />
            {o.ikTarget && (
              <>
                <Option l={l} k="pole" name="Pole" empty="" items={[['', 'Auto'], ...refs]} />
                <IKLinks target={o.ikTarget} pole={o.pole} />
                {p('ikMix', 'IK mix', '%', 100)}
                {p('twist', 'Twist', '°')}
              </>
            )}
            <LinkButton act="space-extend" icon="Bone">
              Extend chain
            </LinkButton>
          </>
        )}
      </Section>
      {!!asset?.clips.length && <Clips l={l} asset={asset} />}
      {!!asset?.bones.length && <Bones key={l.id} l={l} asset={asset} refs={refs} />}
      <Section
        id="transform3"
        title={l.parent ? 'Local transform' : '3D transform'}
        actions={
          <>
            <Btn act="space-key" icon="DiamondPlus" label="Key selected transforms|Shift K" size={14} />
            <Btn act="reset-transform" icon="RotateCcw" label="Reset transform" size={14} />
            <Btn act="transform-menu" icon="Ellipsis" label="Transform options" />
          </>
        }
      >
        <Property layer={l} channel="x" paired />
        {!card && p('z', 'Depth Z', 'px')}
        {!(o.targetMode === 'Target' && (camera || light)) && (
          <>
            {p('rx', 'Pitch X', '°')}
            {p('ry', 'Yaw Y', '°')}
          </>
        )}
        {p('rot', 'Roll Z', '°')}
        {!light && !camera && (
          <>
            <Property layer={l} channel="sx" paired unit="%" />
            {!card && p('sz', undefined, '%')}
            {visual && p('opacity', undefined, '%', 100)}
          </>
        )}
      </Section>
      {(r === 'Block' || r === 'Model') && (
        <Section id="material3" title="Material">
          <MaterialActions l={l} />
          <Option
            l={l}
            k="shading"
            name="Shading"
            items={r === 'Model' ? ['Original', 'Standard', 'Unlit'] : ['Standard', 'Unlit']}
          />
          {r === 'Model' && o.shading === 'Standard' && <Color l={l} label="Tint" />}
          {r === 'Block' && (
            <>
              <Select
                name="Color texture"
                value={l.src || ''}
                items={[
                  ['', 'None'],
                  ...images.filter((m) => m.type === 'image' && !m.builtin).map((m) => [m.id, m.name]),
                ]}
                set={(obj, id) => {
                  if (id && !obj.src) obj.fill = '#ffffff';
                  obj.src = id;
                }}
              />
              <div className={s.help}>
                {l.src
                  ? 'Color tints the texture. Use white for the original colors.'
                  : 'Import an image to use it as a texture.'}
              </div>
            </>
          )}
          {(o.shading === 'Standard' || (!o.shading && r === 'Block')) && (
            <>
              <Finishes />
              {p('rough', 'Rough', '%', 100)}
              {p('metal', 'Metal', '%', 100)}
              {p('glow', 'Emission', '%', 300)}
            </>
          )}
          <Toggle l={l} k="cast" label="Cast shadows" />
          <Toggle l={l} k="receive" label="Receive shadows" />
        </Section>
      )}
      <Section id="rig3" title="Parent & constraints">
        <Select
          name="3D parent"
          items={[['', 'None'], ...refs]}
          value={l.parent ?? ''}
          set={(obj, v) => setParent(obj, v, true)}
        />
        {!!skeleton?.bones.length && (
          <Select
            name="Attach bone"
            value={o.socket ?? -1}
            items={[[-1, 'Model root'], ...skeleton.bones.map((name, i) => [i, `${i} · ${name}`])]}
            set={(obj, v) => setParent(obj, obj.parent!, true, +v < 0 ? undefined : +v)}
          />
        )}
        {l.parent && (
          <LinkButton act="space-snap" icon="Crosshair">
            Snap to parent
          </LinkButton>
        )}
        {!(o.targetMode === 'Target' && (camera || light)) && (
          <>
            <Option
              l={l}
              k="constraint"
              name="Constraint"
              items={['None', 'Aim', 'Follow', 'Copy transform']}
            />
            {!!o.constraint && o.constraint !== 'None' && (
              <>
                <Option l={l} k="target" name="Target" empty="" items={[['', 'Choose target…'], ...refs]} />
                {p('weight3', 'Influence', '%', 100)}
              </>
            )}
          </>
        )}
        {!light && !camera && (
          <>
            <Property layer={l} channel="ax" paired label="Pivot" />
            {p('az', 'Pivot Z')}
          </>
        )}
      </Section>
    </>
  );
}

function MaterialActions({ l }: { l: Layer }) {
  return (
    <>
      <button
        type="button"
        className="button"
        data-open-finish=""
        disabled={l.lock}
        onClick={() => surfaceStudio(l)}
      >
        <Icon name="SwatchBook" size={14} />
        Material Studio
      </button>
      <button
        className="button"
        type="button"
        data-open-material-graph=""
        disabled={l.lock}
        onClick={() => openMaterialGraph(l)}
      >
        Open in Node Graph
      </button>
    </>
  );
}
