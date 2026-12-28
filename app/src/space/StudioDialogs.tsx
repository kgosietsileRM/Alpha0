import { foregroundPass } from '@/engine/compositor';
import { linkIssue, linked, previewLink, type RenderPass, type StageSource } from './stageLink';
import { looks, type Look } from './lighting';
import { useState, type ReactNode } from 'react';
import { Icon, cx } from '@/components/controls';
import { field, help, numField, toggleField, two, type Choices } from '@/components/Fields';
import { useRenderProof } from '@/engine/proof';
import type { PaintOptions } from '@/engine/types';
import { clamp, copy, pad } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import { clock } from '@/state/access';
import { readUI } from '@/state/editor';
import { activeShot, depthPreview, lightRig, planDepth, type DepthSpacing } from './editing';
import { engineName } from './paint';
import { focalDistance, modes, settings, type RenderMode, type SpaceSettings } from './data';
import { starter } from './starter';
import s from './Dialog.module.css';
import { Checkbox, Range, Select as FormSelect, TextInput } from '@/components/FormControls';

/** Local, disposable render. It never seeks the timeline, touches the live
 * scene, or replaces the selection when cancelling a dialog. */
export function ScenePreview({
  sc,
  prepare,
  frame = readUI().frame,
  caption,
  options = {},
}: {
  sc: Scene;
  prepare?: () => Scene;
  frame?: number;
  caption?: string;
  options?: PaintOptions;
}) {
  const c = useRenderProof(frame, prepare ?? (() => sc), options);
  const w = Math.max(4, Math.round(Math.min(576, (340 * sc.w) / sc.h))),
    h = Math.max(4, Math.round((w * sc.h) / sc.w));
  return (
    <div className={cx(s.preview, 'checker')}>
      <canvas data-composition-preview="" ref={c} width={w} height={h} aria-label="Shot preview" />
      <small>Preview unavailable</small>
      {caption && <span className={s.caption}>{caption}</span>}
    </div>
  );
}
function Select({
  name,
  label,
  value,
  list,
  onChange,
}: {
  name: string;
  label: string;
  value: string | number;
  list: Choices;
  onChange: (v: string) => void;
}) {
  return (
    <label className={s.opt}>
      <span>{label}</span>
      <FormSelect
        name={name}
        ariaLabel={label}
        value={String(value)}
        onChange={onChange}
        options={list.map((item) => {
          const [key, lab] = Array.isArray(item) ? item : [item, item];
          return { value: String(key), label: String(lab) };
        })}
      />
    </label>
  );
}
function Tip({ children }: { children: ReactNode }) {
  return (
    <div className={s.hint}>
      <Icon size={13} name="Info" />
      {children}
    </div>
  );
}
export function Slider({
  label,
  name,
  value,
  max,
  min = 0,
  suffix = '',
  change,
}: {
  label: string;
  name?: string;
  value: number;
  max: number;
  min?: number;
  suffix?: string;
  change: (v: number) => void;
}) {
  return (
    <label className={s.slider}>
      <span>{label}</span>
      <Range
        className={s.fieldRange}
        ariaLabel={label}
        name={name}
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={change}
      />
      <output>
        {value}
        {suffix}
      </output>
    </label>
  );
}
const starts = {
  'Camera only': ['Camera', 'A clean stage with a perspective camera. Add your own props, cards and lights.'],
  Studio: ['Lightbulb', 'A floor, key light, cool rim and a studio backdrop. Ready for your first prop.'],
  'Orbit plaza': [
    'Orbit',
    'A moving camera and animated shapes in a sunset plaza. All the objects are editable.',
  ],
  'Sky courier': [
    'Film',
    'A short film in three shots. Open Director (Shift D) to trim cuts, reuse the three saved views or record the tracking cameras as keys.',
  ],
  'Signal arm': [
    'Bone',
    'A working two-link rig with an animated target, pole and tracked focus. Select Signal · Target to change its path.',
  ],
};
type Starter = keyof typeof starts;
export function SceneSetup({ sc, name, demo }: { sc: Scene; name: string; demo?: boolean }) {
  const [start, choose] = useState<Starter>(demo ? 'Sky courier' : 'Studio'),
    [frame, scrub] = useState(0);
  return (
    <>
      {field('Name', 'name', name, 'text', { focus: true, required: true, maxLength: 60 })}
      <Select
        name="start"
        label="Starting point"
        value={start}
        list={Object.keys(starts)}
        onChange={(v) => choose(v as Starter)}
      />
      <ScenePreview
        sc={sc}
        prepare={() => starter(sc, 'Preview', start)}
        frame={start === 'Sky courier' ? frame : 0}
        caption={start + '  ·  ' + sc.w + ' × ' + sc.h + '  ·  ' + sc.fps + ' fps'}
      />
      <div className={s.tabs}>
        {Object.entries(starts).map(([k, [icon]]) => (
          <button
            type="button"
            key={k}
            className={s.chip}
            onClick={() => choose(k as Starter)}
            aria-pressed={k === start}
          >
            <Icon name={icon} size={14} />
            {k}
          </button>
        ))}
      </div>
      {start === 'Sky courier' && (
        <Slider label="Preview frame" value={frame} change={scrub} max={sc.n - 1} />
      )}
      {help(starts[start][1])}
      {toggleField('Nest as a layer in the current composition', 'nest', true)}
      <Tip>
        Each scene has its own cameras and is reusable from Assets. Return with the arrow next to its name.
      </Tip>
    </>
  );
}
export function DepthSetup({ sc, all, selected }: { sc: Scene; all: Layer[]; selected: Layer[] }) {
  const [which, choose] = useState(selected.length > 1 ? 'Selected' : 'All');
  const [skip, exclude] = useState<string[]>([]),
    [custom, override] = useState<Record<string, string>>({});
  const [move, slide] = useState(35),
    [spacing, spread] = useState<DepthSpacing>('Even'),
    [reverse, flip] = useState(false);
  const [front, place] = useState(0),
    [gap, space] = useState(Math.round(sc.w * 0.24));
  const [keep, preserve] = useState(true),
    [face, billboard] = useState(false),
    [add, addCam] = useState(true);
  const [dx, truck] = useState(Math.round(sc.w * 0.13)),
    [dz, push] = useState(Math.round(sc.w * 0.055));
  const list = which === 'Selected' ? selected : all,
    chosen = list.filter((l) => !skip.includes(l.id));
  const depths = planDepth(chosen.length, front, gap, spacing, reverse);
  const cards = chosen.map((l, i) => ({ id: l.id, z: custom[l.id] == null ? depths[i] : +custom[l.id] }));
  const min = -Math.round(focalDistance(sc) * 0.9),
    max = Math.max(1, ...cards.map((k) => k.z));
  const keyed = chosen.some((l) => l.space?.role === 'Card' && l.props.z?.keys.length);
  const moving = add && sc.work[1] - sc.work[0] > 1;
  return (
    <div className={s.split}>
      <div className={s.column}>
        <Select
          name="which"
          label="Artwork"
          value={which}
          list={[
            ['All', `All unlocked layers (${all.length})`],
            ...(selected.length ? [['Selected', `Selection (${selected.length})`]] : []),
          ]}
          onChange={choose}
        />
        <div
          onInput={(e) => {
            const t = e.target as HTMLInputElement;
            if (t.name === 'front') place(+t.value);
            if (t.name === 'gap') space(+t.value);
          }}
        >
          {two(
            numField('Front Z', 'front', 0, min),
            numField('Spacing (px)', 'gap', Math.round(sc.w * 0.24), 0, 50000)
          )}
        </div>
        {two(
          <Select
            name="spread"
            label="Distribution"
            value={spacing}
            list={['Even', ['Near', 'Tight near'], ['Far', 'Tight far']]}
            onChange={(v) => spread(v as DepthSpacing)}
          />,
          <Select
            name="order"
            label="Timeline order"
            value={reverse ? 'reverse' : 'normal'}
            list={[
              ['normal', 'Front to back'],
              ['reverse', 'Back to front'],
            ]}
            onChange={(v) => flip(v === 'reverse')}
          />
        )}
        <div className={s.heading}>
          <span>{chosen.length} cards · Z in px</span>
          <button
            type="button"
            className={s.inline}
            onClick={() => {
              override({});
              exclude([]);
            }}
          >
            Reset overrides
          </button>
        </div>
        <div className={cx('scroll', s.depths)}>
          {list.map((l) => {
            const card = cards.find((k) => k.id === l.id),
              z = card?.z ?? 0,
              edited = custom[l.id] !== undefined;
            return (
              <div key={l.id} className={s.depth}>
                <span style={{ width: clamp((100 * z) / max, 0, 100) + '%' }} />
                <span style={{ background: l.color }} />
                <label>
                  <Checkbox
                    name={'use_' + l.id}
                    ariaLabel={'Use ' + l.name}
                    checked={!!card}
                    onChange={() => exclude(card ? [...skip, l.id] : skip.filter((k) => k !== l.id))}
                  />
                  <span className={s.ell}>{l.name}</span>
                </label>
                <TextInput
                  name={'depth_' + l.id}
                  ariaLabel={'Depth of ' + l.name}
                  type="number"
                  disabled={!card}
                  required
                  min={min}
                  max={1e7}
                  step="any"
                  data-custom={edited || undefined}
                  value={String(custom[l.id] ?? z)}
                  onChange={(v) => override({ ...custom, [l.id]: v })}
                />
                <button
                  type="button"
                  aria-label={'Reset depth of ' + l.name}
                  disabled={!edited}
                  onClick={() => {
                    const a = { ...custom };
                    delete a[l.id];
                    override(a);
                  }}
                >
                  <Icon name="RotateCcw" size={13} />
                </button>
              </div>
            );
          })}
        </div>
        {keyed && (
          <div className={s.warn}>
            New depths replace the included cards’ Z keys. Deselect a keyed card to leave it unchanged.
          </div>
        )}
        <Tip>
          Check only the layers to move. Enter a custom Z to pin it when the spacing changes. Locked layers
          stay unchanged.
        </Tip>
      </div>
      <div className={s.column}>
        <div className={s.heading}>
          Camera preview <small>Artwork at frame {readUI().frame}</small>
        </div>
        <ScenePreview
          sc={sc}
          prepare={() =>
            depthPreview(
              sc,
              cards,
              keep,
              face,
              moving ? (dx * move) / 100 : 0,
              moving ? (dz * move) / 100 : 0,
              add
            )
          }
          caption={add ? (moving ? 'Camera travel · ' + move + '%' : 'Static camera') : 'Existing shot'}
        />
        <div
          onChange={(e) => {
            const t = e.target as HTMLInputElement;
            if (t.name === 'keep') preserve(t.checked);
            if (t.name === 'face') billboard(t.checked);
            if (t.name === 'camera') addCam(t.checked);
          }}
          className={s.column}
        >
          {toggleField('Preserve screen size at the starting camera', 'keep', true)}
          {toggleField('Turn cards to face the camera', 'face', false)}
          {toggleField('Add a new 3D camera', 'camera', true)}
        </div>
        {moving && (
          <>
            <div
              onInput={(e) => {
                const t = e.target as HTMLInputElement;
                if (t.name === 'truck') truck(+t.value);
                if (t.name === 'push') push(+t.value);
              }}
            >
              {two(numField('Truck X (px)', 'truck', dx), numField('Dolly Z (px)', 'push', dz))}
            </div>
            <Slider label="Test move" value={move} max={100} suffix="%" change={slide} />
            {cards.some((c) => c.z + focalDistance(sc) <= dz) && (
              <div className={s.warn}>
                The camera travels through the nearest card. Reduce Dolly Z to keep it visible.
              </div>
            )}
            {help(
              'The new shot moves across the work area (' +
                sc.work[0] +
                '–' +
                (sc.work[1] - 1) +
                '). Use zero for both distances to keep it still.'
            )}
          </>
        )}
      </div>
    </div>
  );
}
export function LookSetup({ sc, pass }: { sc: Scene; pass?: RenderPass }) {
  const [useGraph, enable] = useState(true);
  const [look, set] = useState<Look>('Softbox'),
    [angle, rotate] = useState(0),
    [power, dim] = useState(100),
    [sky, backdrop] = useState(true),
    [mute, replace] = useState(true),
    [mode, render] = useState<RenderMode>(settings(sc).mode === 'Lit' ? 'Lit' : 'Cinematic');
  return (
    <>
      <ScenePreview
        sc={sc}
        prepare={() => {
          const draft = {
            ...sc,
            layers: sc.layers.map((l) =>
              l.space?.role === 'Light' || l.space?.role === 'World' ? copy(l) : l
            ),
            space: { ...sc.space, mode },
          };
          lightRig(draft, look, sky, mute, angle, power / 100);
          return useGraph ? previewLink(draft, pass, 'lighting') : draft;
        }}
        caption={look + '  ·  ' + mode}
      />
      <div className={s.tabs}>
        {Object.entries(looks).map(([name, data]) => (
          <button
            key={name}
            className={s.chip}
            type="button"
            aria-pressed={name === look}
            onClick={() => {
              set(name as Look);
              if (name === 'Noir') render('Cinematic');
            }}
          >
            <span className={s.strip}>
              {data.colors.map((c, i) => (
                <i key={i} style={{ background: c }} />
              ))}
            </span>
            {name}
          </button>
        ))}
      </div>
      <input type="hidden" name="look" value={look} />
      <div className={s.split}>
        <div className={s.column}>
          <Slider name="angle" label="Angle" min={-180} max={180} value={angle} suffix="°" change={rotate} />
          <Slider name="power" label="Light" min={0} max={300} value={power} suffix="%" change={dim} />
          <Select
            label="Preview renderer"
            name="mode"
            value={mode}
            list={['Lit', 'Cinematic']}
            onChange={(v) => render(v as RenderMode)}
          />
        </div>
        <div
          className={s.column}
          onChange={(e) => {
            const t = e.target as HTMLInputElement;
            if (t.name === 'sky') backdrop(t.checked);
            if (t.name === 'mute') replace(t.checked);
          }}
        >
          {toggleField('Add matching environment', 'sky', true)}
          {toggleField('Hide other unlocked lights', 'mute', true)}
          {help(
            'Cinematic adds color grading, reflections and bloom. Unlit cards keep their original lighting.'
          )}
        </div>
      </div>
      <StageOption pass={pass} source="lighting" enabled={useGraph} change={enable} />
      <Tip>
        Adds editable key, fill and rim lights. Reapplying updates the kit, not your own lights. Existing keys
        take priority.
      </Tip>
    </>
  );
}
const explanations = {
  Wireframe: 'Check object placement and depth without surface shading.',
  Solid: 'Block a scene with quick neutral lighting and solid colors.',
  Unlit: 'Check original texture colors without lights or shadows.',
  Lit: 'Light materials and textures with shadows, a sky and haze.',
  Cinematic:
    'Add reflections, filmic grading, focus blur and glow. Adjust the camera and environment layers.',
};
export function RenderSetup({ sc }: { sc: Scene }) {
  const [v, change] = useState(settings(sc)),
    [proof, output] = useState(false);
  function set(o: SpaceSettings) {
    change({ ...v, ...o });
  }
  const engine = proof && v.output !== 'Match preview' ? v.output : v.mode;
  return (
    <div className={s.split}>
      <div className={s.column}>
        <div className={s.lens}>
          <button type="button" aria-pressed={!proof} onClick={() => output(false)}>
            Preview
          </button>
          <button type="button" aria-pressed={proof} onClick={() => output(true)}>
            Export look
          </button>
        </div>
        <ScenePreview
          sc={sc}
          prepare={() => ({ ...sc, space: v })}
          caption={engine + '  ·  ' + engineName()}
          options={{ output: proof }}
        />
        <Tip>{explanations[engine]}</Tip>
        {engineName().includes('CPU') && (
          <div className={s.warn}>
            WebGL 2 unavailable. This device uses a basic preview without shadows or cinematic effects.
          </div>
        )}
        {help(
          'This preview is scaled down. Exports always use the active shot, without any editor overlays.'
        )}
      </div>
      <div className={s.column}>
        <Select
          label="Preview renderer"
          name="mode"
          value={v.mode}
          list={[...modes]}
          onChange={(m) => {
            set({ mode: m as RenderMode });
            output(false);
          }}
        />
        <Select
          label="Export renderer"
          name="output"
          value={v.output}
          list={['Match preview', ...modes]}
          onChange={(m) => {
            set({ output: m as typeof v.output });
            output(true);
          }}
        />
        <Select
          label="Preview resolution"
          name="quality"
          value={v.quality}
          list={[
            [0.5, 'Draft · 50%'],
            [0.75, 'Balanced · 75%'],
            [1, 'Full · 100%'],
            [1.5, 'Fine · 150%'],
          ]}
          onChange={(q) => {
            set({ quality: +q });
            output(false);
          }}
        />
        <Select
          label="Shadow map"
          name="shadowSize"
          value={v.shadowSize}
          list={[
            [0, 'Auto · by renderer'],
            [256, 'Fast · 256 px'],
            [512, 'Soft · 512 px'],
            [1024, 'Detail · 1024 px'],
            [2048, 'High · 2048 px'],
          ]}
          onChange={(m) => set({ shadowSize: +m })}
        />
        <div
          className={s.column}
          onChange={(e) => {
            const t = e.target as HTMLInputElement;
            set({ [t.name]: t.checked });
          }}
        >
          {toggleField('Cast shadows in lit and cinematic views', 'shadows', v.shadows)}
          {toggleField('Supersample exports when resolution permits', 'aa', v.aa)}
        </div>
      </div>
    </div>
  );
}
export function StageOption({
  pass,
  source,
  enabled,
  change,
}: {
  pass?: RenderPass;
  source: StageSource;
  enabled: boolean;
  change: (on: boolean) => void;
}) {
  if (!pass || linked(pass, source)) return null;
  const name = pass.group.name;
  const reason = linkIssue(pass, source);
  if (reason) return <div className={s.warn}>{reason}</div>;
  return (
    <label className={s.link}>
      <Checkbox
        name="useGraph"
        ariaLabel={`Use timeline ${source === 'camera' ? 'cameras' : 'lighting'} in “${name}”`}
        checked={enabled}
        onChange={change}
      />
      <span>
        Use timeline {source === 'camera' ? 'cameras' : 'lighting'} in “{name}”
      </span>
    </label>
  );
}
export function ShotBoard({ sc, cameras, pass }: { sc: Scene; cameras: Layer[]; pass?: RenderPass }) {
  const f = readUI().frame,
    active = activeShot(sc, f);
  const independent = pass && !linked(pass, 'camera'),
    node = pass && (independent || !active);
  const [id, select] = useState(node ? '' : active?.id || cameras[0]?.id),
    [frame, scrub] = useState(f);
  const source = cameras.find((l) => l.id === id),
    reason = pass && linkIssue(pass, 'camera'),
    locked = pass?.group.lock || reason;
  const label = source
    ? source.name + ' · ' + (source.space?.projection || 'Perspective')
    : pass?.group.name + ' · Graph';
  const message = !source
    ? `Match the framing at preview frame ${frame} with a new camera starting at frame ${f}. Earlier frames stay unchanged. The node camera remains connected.`
    : independent
      ? `The preview uses the selected camera. Only a cut links “${pass.group.name}” to the timeline. The original camera is preserved.`
      : `Preview a camera even outside its range. A cut adds an independent camera at frame ${f}, keeping the original intact.`;
  const choices: Choices = source
    ? [
        ['jump', 'Jump to preview frame'],
        ['select', 'Select without moving'],
        ...(!independent || !locked
          ? [['duplicate', independent ? 'Link & cut to a copy here' : 'Cut to a copy here']]
          : []),
      ]
    : [...(!locked ? [['match', 'Match framing & cut here']] : []), ['render', 'Open Render 3D node']];
  return (
    <div className={s.split}>
      <div className={s.column}>
        <div className={s.heading}>
          Cameras <small>In-point · last frame</small>
        </div>
        <div className={cx('scroll', s.shots)}>
          {node && (
            <button
              type="button"
              className={s.shot}
              data-camera-id="graph"
              aria-pressed={!source}
              onClick={() => {
                select('');
                scrub(f);
              }}
            >
              <Icon name="Workflow" size={15} />
              <span>
                <b className={s.ell}>{pass.group.name}</b>
                <small>Render 3D · Node camera</small>
              </span>
              <strong>LIVE</strong>
            </button>
          )}
          {cameras.map((l, i) => (
            <button
              key={l.id}
              type="button"
              className={s.shot}
              data-camera-id={l.id}
              aria-pressed={id === l.id}
              onClick={() => {
                select(l.id);
                scrub(clamp(l.in, 0, sc.n - 1));
              }}
            >
              <Icon name={l.hidden ? 'CameraOff' : 'Camera'} size={15} />
              <span>
                <b className={s.ell}>
                  {pad(i + 1)} · {l.name}
                </b>
                <small>
                  {l.in} – {l.out - 1} {l.hidden ? ' · hidden' : ''}
                </small>
              </span>
              {!node && active?.id === l.id && <strong>LIVE</strong>}
            </button>
          ))}
        </div>
        <input type="hidden" name="shot" value={id} />
        <div key={source ? 'timeline' : 'node'}>
          {field('Action', 'action', source ? 'jump' : locked ? 'render' : 'match', choices)}
        </div>
      </div>
      <div className={s.column}>
        <div className={s.heading}>
          Shot preview <small>{clock(frame, sc)}</small>
        </div>
        <ScenePreview
          sc={sc}
          frame={frame}
          prepare={() =>
            source
              ? previewLink(
                  {
                    ...sc,
                    layers: [
                      { ...source, hidden: false, in: 0, out: sc.n },
                      ...sc.layers.filter((l) => l.id !== id),
                    ],
                  },
                  foregroundPass(sc, frame),
                  'camera'
                )
              : sc
          }
          caption={label}
        />
        <Slider label="Preview frame" name="frame" value={frame} max={sc.n - 1} change={scrub} />
        <Tip>{reason || message}</Tip>
      </div>
    </div>
  );
}
