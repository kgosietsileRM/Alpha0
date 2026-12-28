import { MapTools } from './MapTools';
import { createContext, useContext, useRef, useState, type ReactNode } from 'react';
import { Icon, tip } from '@/components/controls';
import { LiveColor, LiveNumber, LiveHex, LiveRange } from '@/components/LiveFields';
import { Select, TextInput } from '@/components/FormControls';
import { rnd } from '@/model/math';
import { importFiles } from '@/engine/io';
import { say } from '@/app/overlays';
import { useEditor, workingProject } from '@/state/editor';
import { level, resetUV } from './coats';
import {
  accepts,
  blends,
  channels,
  ids,
  layerMask,
  maskModes,
  modes,
  sources,
  styles,
  tips,
  type Coat,
  type LayerMask,
  type TextureSource,
} from './model';
import { read, sourceAt, type Study, type Inspector } from './studio';
import s from './Studio.module.css';

export function B({
  text,
  icon,
  on,
  click,
  disabled,
  children,
}: {
  text: string;
  icon?: string;
  on?: boolean;
  click: () => void;
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <button type="button" {...tip(text)} disabled={disabled} aria-pressed={on} onClick={click}>
      {icon && <Icon name={icon} size={15} />}
      {children}
    </button>
  );
}
function Group({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section className={s.group}>
      <h4>{name}</h4>
      {children}
    </section>
  );
}
// 2D materials edit the live scene. 3D network studies have their own
// temporary preview and undo stack until Apply, even while playing.
export const stopPreview = createContext<(() => void) | undefined>(undefined);
export function Slider({
  name,
  value,
  on,
  min = 0,
  max = 100,
  step = 1,
  unit = '',
  label,
}: {
  name: string;
  value: number;
  on: (n: number, draft?: boolean) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  label?: string;
}) {
  const cancel = useContext(stopPreview);
  const study = cancel && { accept: (n: number) => on(n), cancel };
  const preview = (n: number) => on(n, !!study);
  return (
    <label className={s.slider}>
      <span>
        {label ?? name}
        <small>{unit}</small>
      </span>
      <LiveRange
        ariaLabel={name + ' slider'}
        min={min}
        max={max}
        step={step}
        value={value}
        set={preview}
        study={study}
        className={s.sliderRange}
      />
      <LiveNumber
        min={min}
        max={max}
        step={step}
        aria-label={name}
        value={rnd(value, 3)}
        set={preview}
        study={study}
      />
    </label>
  );
}
export function Swatch({
  name,
  value,
  on,
}: {
  name: string;
  value: string;
  on: (n: string, draft?: boolean) => void;
}) {
  const cancel = useContext(stopPreview),
    study = cancel && { accept: (v: string) => on(v), cancel };
  return (
    <label className={s.color} title={name}>
      <LiveColor value={value} aria-label={name} set={(v) => on(v, !!study)} study={study} />
      <LiveHex value={value} label={name + ' hex'} uppercase set={(v) => on(v, !!study)} study={study} />
    </label>
  );
}
function Pick<T extends string>({
  name,
  value,
  options,
  on,
}: {
  name: string;
  value: T;
  options: readonly T[];
  on: (v: T) => void;
}) {
  return (
    <label className={s.pair}>
      <span>{name}</span>
      <Select
        className={s.fieldSelect}
        ariaLabel={name}
        value={value}
        options={options.map((t) => ({ value: t, label: t }))}
        onChange={(v) => on(v as T)}
      />
    </label>
  );
}
function Picture({ p, stamp = false }: { p: Study; stamp?: boolean }) {
  const { source, update } = read(p),
    input = useRef<HTMLInputElement>(null);
  const images = useEditor((t) => t.project.media);
  const set = (ref: string) => (stamp ? p.ink({ ref }) : update({ ref }));
  return (
    <div className={s.line}>
      <Select
        className={s.fieldSelect}
        ariaLabel={stamp ? 'Studio stamp' : 'Texture image'}
        value={(stamp ? p.nib.ref : source.ref) ?? ''}
        onChange={set}
        options={[
          { value: '', label: 'Choose image' },
          ...images
            .filter((m) => m.type === 'image')
            .map((m) => ({ value: m.id, label: m.name })),
        ]}
      />
      <B text="Import image" icon="ImagePlus" click={() => input.current?.click()} />
      <input
        type="file"
        hidden
        ref={input}
        accept="image/*"
        aria-label={stamp ? 'Import stamp file' : 'Import texture file'}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (p.l.lock) return say('Unlock ' + p.l.name + ' first', 'Lock');
          if (!file.type.startsWith('image/')) return say('Choose an image', 'Info');
          const snapshot = JSON.stringify(source);
          void importFiles([file], (items) => {
            const img = items.find((t) => t.type === 'image');
            if (!img) return;
            if (stamp) {
              p.ink({ ref: img.id });
              return;
            }
            const project = workingProject(),
              target = project.scenes[p.sc.id]?.layers.find((t) => t.id === p.l.id);
            const mat = project.materials?.find((t) => t.id === p.m.id);
            if (!mat || target?.surface?.id !== mat.id || target.lock)
              return say('Target changed · Image added to Assets only', 'Info');
            const map = mat.maps[p.channel],
              t = level(map, p.id);
            if (
              (p.id && !('key' in t)) ||
              (p.mask && !t.mask) ||
              JSON.stringify(sourceAt(p, mat)) !== snapshot
            )
              return say('Source changed · Image added to Assets only', 'Info');
            map.enabled = true;
            t.enabled = true;
            Object.assign(sourceAt(p, mat), { src: 'Image', enabled: true, ref: img.id });
          });
        }}
      />
    </div>
  );
}
function Source({ p }: { p: Study }) {
  const { source: a, update } = read(p),
    other = useEditor((t) => t.project.scenes);
  const procedural = !['Color', 'Image', 'Artwork', 'Layer', 'Composition'].includes(a.src);
  return (
    <Group name={p.mask ? 'Mask source' : 'Texture source'}>
      <Select
        className={s.fieldSelect}
        ariaLabel={p.mask ? 'Mask source' : 'Texture source'}
        value={a.src}
        onChange={(v) => update({ src: v as TextureSource['src'], ref: undefined })}
        options={sources.map((src) => ({
          value: src,
          label:
            src === 'Artwork'
              ? p.id || p.mask || p.channel !== 'base'
                ? 'Paint only'
                : 'Original artwork'
              : src,
        }))}
      />
      {a.src === 'Image' && <Picture p={p} />}
      {(a.src === 'Layer' || a.src === 'Composition') && (
        <Select
          className={s.fieldSelect}
          ariaLabel={'Live ' + a.src + ' source'}
          value={a.ref ?? ''}
          onChange={(v) => update({ ref: v })}
          options={[
            { value: '', label: 'Choose ' + a.src.toLowerCase() },
            ...(a.src === 'Layer'
              ? p.sc.layers.filter((t) => t.id !== p.l.id && accepts(t))
              : Object.values(other).filter((t) => t.id !== p.sc.id)
            ).map((t) => ({ value: t.id, label: t.name })),
          ]}
        />
      )}
      {a.src === 'Artwork' && <p>Transparent areas show what’s beneath. Use Paint to add marks.</p>}
      {(a.src === 'Color' || procedural) && (
        <div className={s.line}>
          <Swatch name="First color" value={a.color} on={(color) => update({ color })} />
          {procedural && (
            <>
              <B
                icon="ArrowRightLeft"
                text="Swap colors"
                click={() => update({ color: a.other, other: a.color })}
              />
              <Swatch name="Second color" value={a.other} on={(other) => update({ other })} />
            </>
          )}
        </div>
      )}
      {procedural && !['Gradient', 'Radial', 'Grain'].includes(a.src) && (
        <Slider
          name="Pattern density"
          label="Density"
          value={a.density}
          min={1}
          max={128}
          on={(density, d) => update({ density }, d)}
        />
      )}
      {['Clouds', 'Wood', 'Grain', 'Marble', 'Cells', 'Weave'].includes(a.src) && (
        <div className={s.line}>
          <Slider
            name="Seed"
            value={a.seed ?? 743}
            min={0}
            max={65535}
            on={(seed, d) => update({ seed }, d)}
          />
          <B
            icon="Shuffle"
            text="New pattern seed"
            click={() => update({ seed: Math.floor(Math.random() * 65536) })}
          />
        </div>
      )}
      <Slider
        name="Brightness"
        value={a.brightness ?? 0}
        min={-100}
        on={(brightness, d) => update({ brightness }, d)}
      />
      <Slider
        name="Contrast"
        unit="%"
        value={a.contrast ?? 100}
        max={400}
        on={(contrast, d) => update({ contrast }, d)}
      />
    </Group>
  );
}
export function makeMask(p: Study, kind: 'Reveal' | 'Hide' | 'Gradient' | 'Radial' | 'Clouds') {
  const mask = layerMask(p.channel, kind !== 'Hide');
  if (kind !== 'Reveal' && kind !== 'Hide') mask.src = kind;
  read(p).amend((q) => (q.mask = mask));
  p.target(true);
  p.focus('Mask');
}
function MaskPanel({ p }: { p: Study }) {
  const { active, amend } = read(p),
    a = active.mask;
  const patch = (diff: Partial<LayerMask>, d?: boolean) => amend((t) => Object.assign(t.mask!, diff), d);
  if (!a)
    return (
      <Group name="Add a mask">
        <p>
          White reveals this layer. Black hides it. Paint on the mask, or drive it with another image, pattern
          or composition.
        </p>
        {(['Reveal', 'Hide', 'Gradient', 'Radial', 'Clouds'] as const).map((t) => (
          <B key={t} text={'Add ' + t.toLowerCase() + ' mask'} click={() => makeMask(p, t)}>
            <i className={s.maskSample} data-mask={t} />
            {t === 'Hide' ? 'Hide all' : t === 'Reveal' ? 'Reveal all' : t}
          </B>
        ))}
      </Group>
    );
  return (
    <>
      <Group name="Layer mask">
        <div className={s.line}>
          <B
            text="Enable mask"
            icon={a.enabled ? 'Eye' : 'EyeOff'}
            on={a.enabled}
            click={() => patch({ enabled: !a.enabled })}
          >
            {a.enabled ? 'Active' : 'Bypassed'}
          </B>
          <B text="Invert mask" icon="Contrast" on={a.invert} click={() => patch({ invert: !a.invert })}>
            Invert
          </B>
          <B
            text="Remove mask"
            icon="Trash2"
            click={() => {
              amend((t) => delete t.mask);
              p.target(false);
            }}
          />
        </div>
        <Pick name="Read mask" value={a.mode} options={maskModes} on={(mode) => patch({ mode })} />
        <Slider
          name="Mask strength"
          label="Influence"
          unit="%"
          value={a.strength}
          on={(strength, d) => patch({ strength }, d)}
        />
        <div className={s.line}>
          <B
            text="Paint mask"
            icon="Paintbrush"
            click={() => {
              p.target(true);
              p.focus('Paint');
            }}
          >
            Paint mask
          </B>
          <B
            text="Edit mask UV"
            icon="Grid3X3"
            click={() => {
              p.target(true);
              p.focus('UV');
            }}
          >
            Mask UV
          </B>
        </div>
      </Group>
      <Source p={{ ...p, mask: true }} />
    </>
  );
}
function SelectSource({ p }: { p: Study }) {
  return read(p).active.mask ? (
    <div className={s.line}>
      <B text="Target layer" on={!p.mask} click={() => p.target(false)} icon="Layers">
        Layer
      </B>
      <B text="Target mask" on={p.mask} click={() => p.target(true)} icon="Contrast">
        Mask
      </B>
    </div>
  ) : null;
}
function PaintPanel({ p }: { p: Study }) {
  const { source: a, update } = read(p),
    b = p.nib;
  return (
    <>
      <Group name={p.mask ? 'Paint mask' : 'Paint layer'}>
        <SelectSource p={p} />
        <p>
          Paint on the Source tile. Changes appear on the lit sample as you draw. Erasing removes only paint.
        </p>
        <Pick name="Brush tip" value={b.tip} options={tips} on={(tip) => p.ink({ tip })} />
        {b.tip === 'Image' ? (
          <Picture p={p} stamp />
        ) : (
          b.tip !== 'Erase' && (
            <>
              <Swatch value={b.color} name="Studio paint color" on={(color) => p.ink({ color })} />
              <div className={s.inks}>
                {['#ffffff', '#000000', '#808080', '#8080ff', '#ffb16b', '#df5e52', '#65c2b2', '#234a65'].map(
                  (c) => (
                    <button
                      type="button"
                      key={c}
                      aria-label={'Paint ' + c}
                      aria-pressed={b.color === c}
                      onClick={() => p.ink({ color: c })}
                      style={{ background: c }}
                    />
                  )
                )}
              </div>
            </>
          )
        )}
        <Slider
          name="Brush diameter"
          label="Diameter"
          value={b.size}
          min={1}
          unit="%"
          on={(size) => p.ink({ size })}
        />
        <Slider
          name="Brush opacity"
          label="Flow"
          value={b.opacity}
          min={1}
          unit="%"
          on={(opacity) => p.ink({ opacity })}
        />
        {['Round', 'Erase'].includes(b.tip) && (
          <Slider name="Softness" unit="%" value={b.softness ?? 0} on={(softness) => p.ink({ softness })} />
        )}
        <Slider
          name="Spacing"
          unit="%"
          value={b.spacing ?? 22}
          min={5}
          max={180}
          on={(spacing) => p.ink({ spacing })}
        />
        <Pick
          name="Symmetry"
          value={b.mirror ?? 'Off'}
          options={['Off', 'X', 'Y', 'Both'] as const}
          on={(x) => p.ink({ mirror: x === 'Off' ? undefined : x })}
        />
      </Group>
      <Group name={'Strokes · ' + (a.paint?.length ?? 0)}>
        <div className={s.line}>
          <B
            icon="Undo2"
            text="Lift last stroke"
            disabled={!a.paint?.length}
            click={() => update({ paint: a.paint?.slice(0, -1) })}
          >
            Lift last
          </B>
          <B
            icon="Trash2"
            text="Clear strokes"
            disabled={!a.paint?.length}
            click={() => update({ paint: [] })}
          >
            Clear paint
          </B>
        </div>
        <B text="Return to source tile" icon="Paintbrush" click={() => p.show('Source')}>
          Show paint tile
        </B>
      </Group>
    </>
  );
}
function UVPanel({ p }: { p: Study }) {
  const { source: a, update } = read(p);
  const [to, pick] = useState('');
  return (
    <Group name={p.mask ? 'Mask coordinates' : p.id ? 'Layer coordinates' : 'Channel coordinates'}>
      <SelectSource p={p} />
      <p>
        {p.mask
          ? 'Mask coordinates follow the layer.'
          : p.id
            ? 'Position this layer over the layers below.'
            : 'Foundation UV moves the entire map. Animated binding controls in Mapping still apply.'}{' '}
        Drag on Tile to offset.
      </p>
      <Pick name="Tiling" value={a.tiling} options={modes} on={(tiling) => update({ tiling })} />
      <Slider
        name="UV scale"
        label="Scale"
        value={a.scale}
        min={1}
        max={1000}
        unit="%"
        on={(scale, d) => update({ scale }, d)}
      />
      <Slider
        name="UV stretch"
        label="Stretch V"
        value={a.stretch ?? 100}
        min={1}
        max={500}
        unit="%"
        on={(stretch, d) => update({ stretch }, d)}
      />
      <Slider
        name="UV rotation"
        label="Rotation"
        value={a.angle}
        min={-360}
        max={360}
        unit="°"
        on={(angle, d) => update({ angle }, d)}
      />
      <Slider name="Offset U" value={a.u} min={-300} max={300} unit="%" on={(u, d) => update({ u }, d)} />
      <Slider name="Offset V" value={a.v} min={-300} max={300} unit="%" on={(v, d) => update({ v }, d)} />
      <div className={s.line}>
        <B text="Flip U" icon="FlipHorizontal" on={!!a.flipX} click={() => update({ flipX: !a.flipX })}>
          Flip U
        </B>
        <B text="Flip V" icon="FlipVertical" on={!!a.flipY} click={() => update({ flipY: !a.flipY })}>
          Flip V
        </B>
        <B text="Reset UV" icon="RotateCcw" click={() => p.edit((m) => resetUV(sourceAt(p, m)))} />
      </div>
      {!p.id && !p.mask && (
        <>
          <h4>Match channel transforms</h4>
          <div className={s.line}>
            <Select
              className={s.fieldSelect}
              ariaLabel="Copy UV to"
              value={to}
              onChange={pick}
              options={[
                { value: '', label: 'All other maps' },
                ...ids
                  .filter((k) => k !== p.channel)
                  .map((k) => ({ value: k, label: channels[k] })),
              ]}
            />
            <B
              text="Copy UV coordinates"
              icon="Copy"
              click={() => {
                p.edit((m) => {
                  const { scale, u, v, angle, stretch, flipX, flipY, tiling } = a;
                  for (const k of ids)
                    if (k !== p.channel && (!to || k === to))
                      Object.assign(m.maps[k], { scale, u, v, angle, stretch, flipX, flipY, tiling });
                });
                say('UV coordinates matched');
              }}
            >
              Copy
            </B>
          </div>
        </>
      )}
    </Group>
  );
}
function Finish({ p }: { p: Study }) {
  const m = p.m;
  return (
    <>
      <Group name="Material finish">
        <Pick
          name="Shading"
          options={styles}
          value={m.style}
          on={(style) => p.edit((t) => (t.style = style))}
        />
        {m.style === 'Cel' && (
          <Slider
            name="Cel bands"
            value={m.bands}
            min={2}
            max={10}
            on={(n, d) => p.edit((t) => (t.bands = n), d)}
          />
        )}
        {(
          [
            ['ambient', 'Ambient'],
            ['spec', 'Specular'],
            ['curvature', 'Roundness'],
            ['emboss', 'Bump'],
            ['edge', 'Rim'],
            ['glow', 'Glow'],
          ] as const
        ).map(([id, title]) => (
          <Slider
            name={title}
            key={id}
            value={m[id]}
            max={id === 'glow' ? 300 : id === 'emboss' ? 200 : 100}
            on={(n, d) => p.edit((t) => (t[id] = n), d)}
          />
        ))}
        <label className={s.pair}>
          Shadow
          <Swatch name="Shadow tint" value={m.shadow} on={(color) => p.edit((t) => (t.shadow = color))} />
        </label>
        <label className={s.pair}>
          Rim
          <Swatch name="Rim tint" value={m.rimColor} on={(color) => p.edit((t) => (t.rimColor = color))} />
        </label>
        <Pick
          name="Sampling"
          options={['Smooth', 'Nearest']}
          value={m.smooth ? 'Smooth' : 'Nearest'}
          on={(v) => p.edit((t) => (t.smooth = v === 'Smooth'))}
        />
        <p>
          Shared by all users. Per-object shading, animated UV and light controls are in the Materials dock.
        </p>
      </Group>
    </>
  );
}
function LayerPanel({ p }: { p: Study }) {
  const { map, active: a, amend } = read(p);
  return (
    <>
      <Group name={p.id ? 'Selected layer' : 'Foundation'}>
        {'key' in a ? (
          <>
            <TextInput
              key={a.key + a.name}
              ariaLabel="Texture layer name"
              maxLength={64}
              defaultValue={a.name}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) => {
                const name = e.currentTarget.value.trim();
                if (!name || name === a.name) e.currentTarget.value = a.name;
                else amend((t) => ((t as Coat).name = name));
              }}
            />
            <Pick
              name="Blend mode"
              options={Object.keys(blends) as Coat['blend'][]}
              value={a.blend}
              on={(v) => amend((t) => ((t as Coat).blend = v))}
            />
            <Slider
              name="Layer opacity"
              label="Opacity"
              value={a.strength}
              unit="%"
              on={(strength, d) => amend((t) => (t.strength = strength), d)}
            />
            <B
              text="Clip to below"
              icon="Layers2"
              on={!!a.clip}
              click={() => amend((t) => ((t as Coat).clip = !a.clip))}
            >
              Clip to below
            </B>
          </>
        ) : (
          <p>
            The foundation stays at the bottom of the stack. Channel strength and UV affect the complete
            stack.
          </p>
        )}
        <div className={s.line}>
          <B
            text={a.mask ? 'Edit layer mask' : 'Add layer mask'}
            on={!!a.mask}
            icon="Contrast"
            click={() => p.focus('Mask')}
          >
            {a.mask ? 'Edit mask' : 'Add mask'}
          </B>
          <B text="Paint this layer" icon="Paintbrush" click={() => p.focus('Paint')}>
            Paint
          </B>
        </div>
      </Group>
      <Source p={{ ...p, mask: false }} />
      <Group name={channels[p.channel] + ' map'}>
        <Slider
          name="Map strength"
          label="Strength"
          value={map.strength}
          unit="%"
          on={(n, d) => p.edit((t) => (t.maps[p.channel].strength = n), d)}
        />
      </Group>
    </>
  );
}
export function InspectorFields({ p }: { p: Study }) {
  return (
    <div className={s.inspect} data-material-inspector="">
      <div className={s.tabs}>
        {(['Layer', 'Mask', 'Paint', 'UV', 'Finish'] as Inspector[]).map((t) => (
          <button
            key={t}
            type="button"
            data-inspector-tab={t}
            aria-pressed={p.tab === t}
            onClick={() => p.focus(t)}
          >
            {t}
          </button>
        ))}
        <button
          type="button"
          data-inspector-tab="Tools"
          {...tip('Map tools|Channels · Histogram · Normals · ORM')}
          aria-pressed={p.tab === 'Tools'}
          onClick={() => p.focus('Tools')}
        >
          <Icon name="Wrench" size={13} />
        </button>
      </div>

      <div className={s.fields} key={p.tab + ':' + p.id + ':' + p.channel}>
        {p.tab === 'Tools' ? (
          <MapTools p={p} />
        ) : p.tab === 'Paint' ? (
          <PaintPanel p={p} />
        ) : p.tab === 'Mask' ? (
          <MaskPanel p={p} />
        ) : p.tab === 'UV' ? (
          <UVPanel p={p} />
        ) : p.tab === 'Finish' ? (
          <Finish p={p} />
        ) : (
          <LayerPanel p={p} />
        )}
      </div>
    </div>
  );
}
