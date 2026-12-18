import { LiveColor } from '@/components/LiveFields';
import { uses as graphDocuments } from '@/nodes/modules';
import { surfaceStudio } from './FinishStudio';
import { openMaterialGraph, hasFinish } from './open';
import { useConfig } from '@/studio/settings';
import { materialPath } from './branch';
import { setMode } from '@/timeline/viewport';
import { bakeCard, exportMap } from './bake';
import { useRef, useLayoutEffect, useState, useMemo, type ReactNode } from 'react';
import { Icon, tip, KeyButton, cx } from '@/components/controls';
import { Action, Param, Name } from '@/reel/Common';
import { refresh } from '@/app/workspace';
import { pop, closePop, say } from '@/app/overlays';
import { run } from '@/commands/registry';
import {
  selectScene,
  selectCurrent,
  selectLayer,
  editor,
  readUI,
  useEditor,
  workingProject,
  patchUI,
} from '@/state/editor';
import { mutate } from '@/state/history';
import { L, cur, scene, setValue, editable } from '@/state/access';
import { val } from '@/model/interpolate';
import { clamp, copy, rnd, uid } from '@/model/math';
import { makeLayer } from '@/model/factory';
import { prop } from '@/model/tracks';
import { importFiles } from '@/engine/io';
import type { Layer, Scene } from '@/model/types';
import { reveal } from '@/studio/arrangement';
import {
  accepts,
  swatches,
  channels,
  ids,
  sources,
  surface,
  modes,
  lightLayer,
  definitions,
  styles,
  tips,
  baseColor,
  type Channel,
  type Material,
  type MapID,
  type Binding,
  type MapLayer,
  type LightType,
  type Style,
} from './model';
import { materialPreview } from './shade';
import { texture, rgb } from './texture';
import { bindMaterial } from './uv';
import { useBrush, brush, paintPad } from './tools';
import common from '@/reel/Desk.module.css';
import s from './Materials.module.css';
const labels = ['Color', 'Opacity', 'Normal', 'Bump', 'Rough', 'Metal', 'AO', 'Emit'];
const srcList = [...sources];
function lookup(id: string) {
  return workingProject().materials?.find((m) => m.id === id);
}
function edit(m: Material, fn: (a: Material) => void) {
  mutate(() => {
    const target = lookup(m.id);
    if (target) fn(target);
  });
}
function object(l: Layer, fn: (o: Layer) => void) {
  if (l.lock) return say('Unlock ' + l.name);
  mutate(() => {
    const t = L(l.id);
    if (t) fn(t);
  });
}
function binding(l: Layer, diff: Partial<Binding>) {
  object(l, (a) => Object.assign(a.surface!, diff));
}
function changeMat(m: Material, diff: Partial<Material>) {
  edit(m, (a) => Object.assign(a, diff));
}
function select(id: string) {
  selectLayer(id);
  brush({ active: undefined });
  refresh();
}
function apply(m: Material, fresh = false, one = false) {
  const layers = editable().filter(accepts);
  if (!layers.length) return say('Select unlocked artwork');
  if (fresh && (workingProject().materials?.length ?? 0) >= 256) return say('Material library full');
  mutate(() => {
    if (fresh) (workingProject().materials ??= []).push(m);
    for (const a of layers) {
      if (one && a.id !== cur()?.id) continue;
      if (a.surface) a.surface.id = m.id;
      else bindMaterial(a, m.id, scene(), readUI().frame);
    }
  }, 'Assigned ' + m.name);
  brush({ map: 'base', tab: 'Maps', active: undefined });
  closePop();
}
export function newLamp(kind: LightType = 'Point') {
  const sc = scene(),
    l = lightLayer(sc, kind),
    n = sc.layers.filter((q) => q.light2).length;
  l.name = '2D ' + kind + ' ' + String(n + 1).padStart(2, '0');
  if (n) {
    l.props.x.v = sc.w * (0.64 + (n % 3) * 0.07);
    l.props.y.v = sc.h * (0.25 + (n % 4) * 0.1);
    l.light2!.color = '#95d0ff';
    const [r, g, b] = rgb(l.light2!.color);
    l.props.lt_r.v = r;
    l.props.lt_g.v = g;
    l.props.lt_b.v = b;
  }
  mutate(() => {
    sc.layers.unshift(l);
    selectLayer(l.id);
    patchUI({ spaceOpen: false, tool: 'select' });
  }, 'Drag the light on the canvas');
  brush({ tab: 'Light', active: undefined, showLights: true });
  reveal('materials');
}
export function createPatch() {
  if ((workingProject().materials?.length ?? 0) >= 256) return say('Material library full');
  const sc = scene(),
    l = makeLayer('shape', 'Fabric sample', '', sc, '#66d5be');
  prop(l, 'width').v = sc.w * 0.32;
  prop(l, 'height').v = sc.h * 0.46;
  prop(l, 'round').v = 29;
  const m = surface('Denim');
  mutate(() => {
    sc.layers.unshift(l);
    selectLayer(l.id);
    (workingProject().materials ??= []).push(m);
    bindMaterial(l, m.id, sc, readUI().frame);
    patchUI({ spaceOpen: false, tool: 'select' });
  });
  brush({ tab: 'Maps', map: 'base', active: undefined });
  reveal('materials');
}
function nodes(l: Layer, cloth = false) {
  if (!cloth) return openMaterialGraph(l);
  if (l.lock || l.space) return say('Select unlocked flat artwork');
  let message = '';
  mutate(() => {
    message = materialPath(scene(), L(l.id)!, readUI().frame, cloth);
  });
  patchUI({ uiMode: 'studio', timelineOpen: true, tool: 'select', spaceOpen: false });
  setMode('nodes');
  say(message);
  closePop();
}
function startTool(l: Layer, tool: 'Mesh' | 'Cut' | 'Paint') {
  const active = useBrush.getState().active === tool ? undefined : tool;
  if (active) {
    patchUI({ spaceOpen: false, tool: 'select', drawer: null });
    refresh();
  }
  brush({ owner: l.id, active });
}
function Menu({ l, m }: { l?: Layer; m?: Material }) {
  const ids = new Set(
    Object.values(workingProject().scenes).flatMap((sc) => sc.layers.map((l) => l.surface?.id))
  );
  for (const g of graphDocuments(workingProject()))
    for (const n of g.nodes)
      if (n.kind === 'libraryMap' && n.values.material) ids.add(String(n.values.material));
  const free = workingProject().materials?.filter((m) => !ids.has(m.id)).length;

  return (
    <div className={s.menu}>
      <button
        type="button"
        onClick={() => {
          createPatch();
          closePop();
        }}
      >
        <Icon name="Plus" />
        New fabric sample
      </button>
      <button
        type="button"
        onClick={() => {
          newLamp();
          closePop();
        }}
      >
        <Icon name="Sun" />
        New 2D light
      </button>
      {m && l && (
        <>
          <hr />
          {!l.space && (
            <>
              <button type="button" onClick={() => nodes(l)}>
                <Icon name="Workflow" />
                Open as material nodes
              </button>
              <button type="button" onClick={() => nodes(l, true)}>
                <Icon name="Waves" />
                Build cloth from artwork
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              closePop();
              void bakeCard(scene(), L(l.id)!, readUI().frame, m);
            }}
          >
            <Icon name="FileDown" />
            Export card maps · ZIP
          </button>
          <hr />
          <button
            type="button"
            onClick={() => apply({ ...copy(m), id: uid(), name: m.name.slice(0, 86) + ' copy' }, true, true)}
          >
            <Icon name="Copy" />
            Make unique
          </button>
          <button
            type="button"
            onClick={() => {
              object(l, (t) => {
                delete t.surface;
              });
              closePop();
            }}
          >
            <Icon name="Unlink" />
            Unassign material
          </button>
          <button
            type="button"
            onClick={() => {
              object(l, (t) => bindMaterial(t, m.id, scene(), readUI().frame));
              closePop();
            }}
          >
            <Icon name="Scan" />
            Rebind at this frame
          </button>
        </>
      )}
      {free ? (
        <button
          type="button"
          onClick={() => {
            mutate(() => {
              const p = workingProject();
              p.materials = p.materials?.filter((m) => ids.has(m.id));
            });
            closePop();
          }}
        >
          <Icon name="Trash2" />
          Remove unused · {free}
        </button>
      ) : null}
      <hr />
      <button
        type="button"
        onClick={() => {
          closePop();
          run('options', 'prefs');
        }}
      >
        <Icon name="Settings" />
        Preferences
      </button>
    </div>
  );
}
function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className={s.row}>
      <span>{name}</span>
      {children}
    </div>
  );
}
function Choice({
  name,
  value,
  options,
  set,
}: {
  name: string;
  value: string;
  options: readonly string[];
  set: (v: string) => void;
}) {
  return (
    <Row name={name}>
      <select aria-label={name} value={value} onChange={(e) => set(e.target.value)}>
        {options.map((id) => (
          <option key={id}>{id}</option>
        ))}
      </select>
    </Row>
  );
}
function Tint({ name, value, set }: { name: string; value: string; set: (value: string) => void }) {
  return (
    <label className={s.tint}>
      <LiveColor aria-label={name} value={value} set={(hex) => set(hex)} />
      {name}
    </label>
  );
}
function Slide({
  title,
  value,
  on,
  min = 0,
  max = 100,
  unit = '%',
  children,
}: {
  title: string;
  value: number;
  on: (n: number) => void;
  min?: number;
  max?: number;
  unit?: string;
  children?: ReactNode;
}) {
  return (
    <Param label={title} value={rnd(value, 2)} min={min} max={max} onSet={on} unit={unit} precise>
      {children}
    </Param>
  );
}
function Track({ l, id }: { l: Layer; id: Channel }) {
  const f = useEditor((a) => a.ui.frame);
  const [label, , min, max] = definitions[id];
  return (
    <Slide
      title={label}
      value={val(l, id, f, scene())}
      unit={
        ['lt_angle', 'lt_height', 'mt_turn'].includes(id)
          ? '°'
          : ['x', 'y', 'lt_radius'].includes(id)
            ? 'px'
            : ['lt_r', 'lt_g', 'lt_b'].includes(id)
              ? ''
              : '%'
      }
      min={min}
      max={max}
      on={(n) => object(l, (t) => setValue(t, id, n))}
    >
      <KeyButton layer={l} channel={id} />
    </Slide>
  );
}
function Sphere({ m, l, sc, f, big }: { m: Material; l: Layer; sc: Scene; f: number | null; big?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    size = big ? 154 : 86;
  const tick = useEditor((t) => (big && t.playing ? Math.floor(t.ui.frame / Math.ceil(sc.fps / 12)) : 0));
  useLayoutEffect(() => {
    if (canvas.current) materialPreview(canvas.current, m, l, sc, f ?? readUI().frame);
  }, [m, l, sc, f, tick]);
  return <canvas width={size} height={size} ref={canvas} className={big ? s.preview : s.sphere} />;
}
function Shelves({ l, sc, m }: { l: Layer; sc: Scene; m?: Material }) {
  const list = useEditor((t) => t.project.materials);
  const config = useConfig((t) => t.values);
  const defaults = useMemo(() => swatches.map((key) => surface(key, config)), [config]);
  // Refresh thumbnails on each edit, the active sphere on clock ticks too.
  const f = useEditor((t) => (t.playing ? null : t.ui.frame));
  const [library, swap] = useState(!!m);
  const all = library && list?.length ? list : defaults;
  return (
    <>
      <div className={s.shelf}>
        <button type="button" onClick={() => swap(false)} data-selected={!library || !list?.length}>
          Swatches
        </button>
        <button
          type="button"
          onClick={() => swap(true)}
          disabled={!list?.length}
          data-selected={library && !!list?.length}
        >
          Project · {list?.length ?? 0}
        </button>
        <span className="flex" />
        <Action label="New material" small icon="Plus" onClick={() => apply(surface('Ink'), true)} />
      </div>
      <div className={s.samples}>
        {all.map((a) => (
          <button
            type="button"
            key={a.id}
            disabled={!!l.lock}
            {...tip('Assign ' + a.name)}
            data-assigned={m?.id === a.id}
            onClick={() => {
              const fresh = all === defaults;
              apply(fresh ? { ...copy(a), id: uid() } : a, fresh);
              swap(true);
            }}
          >
            <Sphere l={l} m={a} sc={sc} f={all === defaults ? 0 : f} />
            <span>{a.name}</span>
          </button>
        ))}
      </div>
      {m && (
        <div className={s.current}>
          <Sphere big l={l} m={m} sc={sc} f={f} />
          <div>
            <Name
              label="Material name"
              value={m.name}
              onSet={(v) => v && changeMat(m, { name: v.slice(0, 96) })}
            />
            <div className={s.line}>
              <span>
                {Object.values(editor().project.scenes).reduce(
                  (n, sc) => n + sc.layers.filter((t) => t.surface?.id === m.id).length,
                  0
                )}{' '}
                bound
              </span>
              <Action label="Assign to selection" small icon="Check" onClick={() => apply(m)}>
                Assign
              </Action>
              <Action
                label="Make unique material"
                small
                icon="Copy"
                onClick={() =>
                  apply({ ...copy(m), name: m.name.slice(0, 86) + ' copy', id: uid() }, true, true)
                }
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
function Channels({ m }: { m: Material }) {
  const id = useBrush((t) => t.map);
  return (
    <div className={s.maps}>
      {ids.map((k, i) => {
        const a = m.maps[k];
        return (
          <button
            key={k}
            type="button"
            data-map={k}
            data-enabled={a.enabled}
            {...tip(channels[k] + ' map')}
            aria-pressed={id === k}
            onClick={() => brush({ map: k, active: undefined, color: baseColor[k] })}
          >
            <i style={{ background: a.color }} />
            {labels[i]}
          </button>
        );
      })}
    </div>
  );
}
function editMap(m: Material, k: MapID, diff: Partial<MapLayer>) {
  edit(m, (o) => Object.assign(o.maps[k], { enabled: true }, diff));
}
function MapPreview({ m, l, sc, k, paint }: { m: Material; l: Layer; sc: Scene; k: MapID; paint?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tick = useEditor((st) =>
      st.playing ? Math.floor(st.ui.frame / Math.ceil(sc.fps / 12)) : st.ui.frame
    ),
    a = m.maps[k];
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const src = texture(k, m, l, sc, readUI().frame, { proof: true }, paint ? Math.min(512, m.size) : 96);
    el.width = el.height = src.width;
    el.getContext('2d')!.drawImage(src, 0, 0);
    src.width = 1;
  }, [m, l, sc, k, a, tick, paint]);
  return (
    <canvas
      ref={ref}
      data-paint-map={paint ? k : undefined}
      className={cx(paint ? s.pad : s.mapThumb, 'checker')}
      onPointerDown={paint ? (e) => paintPad(e, m, k) : undefined}
    />
  );
}
function MediaChoice({ m, k, stamp }: { m: Material; k: MapID; stamp?: boolean }) {
  const file = useRef<HTMLInputElement>(null),
    media = useEditor((a) => a.project.media);
  const ref = useBrush((a) => a.ref);
  const change = (id: string) => (stamp ? brush({ ref: id }) : editMap(m, k, { ref: id, src: 'Image' }));
  return (
    <div className={s.line}>
      <select
        aria-label={stamp ? 'Stamp image' : 'Map image'}
        value={(stamp ? ref : m.maps[k].ref) ?? ''}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">Choose image</option>
        {media
          .filter((v) => v.type === 'image')
          .map((v) => (
            <option value={v.id} key={v.id}>
              {v.name}
            </option>
          ))}
      </select>
      <Action icon="FolderOpen" label="Import map image" onClick={() => file.current?.click()} />
      <input
        hidden
        ref={file}
        type="file"
        accept="image/*"
        aria-label="Texture file"
        onChange={(e) => {
          const image = e.target.files?.[0];
          e.target.value = '';
          if (!image) return;
          void importFiles([image], (items) => {
            const a = items.find((v) => v.type === 'image');
            if (a) {
              if (stamp) brush({ ref: a.id });
              else {
                const target = lookup(m.id)?.maps[k];
                if (target) Object.assign(target, { ref: a.id, src: 'Image', enabled: true });
              }
            }
          }).then(() => reveal('materials'));
        }}
      />
    </div>
  );
}
function Maps({ m, l, sc }: { m: Material; l: Layer; sc: Scene }) {
  const k = useBrush((t) => t.map);
  const a = m.maps[k],
    set = (p: Partial<MapLayer>) => editMap(m, k, p);
  const p = useEditor((st) => st.project);
  const sceneSource = a.src === 'Composition',
    layerSource = a.src === 'Layer';
  const procedural = !['Color', 'Artwork', 'Layer', 'Composition', 'Image'].includes(a.src);
  return (
    <>
      <Channels m={m} />
      <div className={s.tile}>
        <MapPreview m={m} l={l} sc={sc} k={k} />
        <div>
          <div className={s.line}>
            <strong>{channels[k]}</strong>
            <span className="flex" />
            <button
              type="button"
              className={s.switch}
              {...tip('Enable ' + channels[k] + ' map')}
              role="switch"
              aria-checked={a.enabled}
              onClick={() => set({ enabled: !a.enabled })}
            >
              <i />
            </button>
          </div>
          <select
            value={a.src}
            aria-label="Map source"
            onChange={(e) => {
              const src = e.target.value as MapLayer['src'];
              set({ src, ref: undefined });
            }}
          >
            {srcList.map((v) => (
              <option key={v} value={v}>
                {v === 'Artwork' ? (k === 'base' ? 'Original artwork' : 'Paint only') : v}
              </option>
            ))}
          </select>
        </div>
      </div>
      {a.src === 'Image' && <MediaChoice m={m} k={k} />}
      {(sceneSource || layerSource) && (
        <select
          aria-label={sceneSource ? 'Live composition' : 'Live layer'}
          value={a.ref ?? ''}
          onChange={(e) => set({ ref: e.target.value })}
        >
          <option value="">Choose {a.src.toLowerCase()}</option>
          {(sceneSource
            ? Object.values(p.scenes).filter((t) => t.id !== sc.id)
            : sc.layers.filter((t) => accepts(t) && t.id !== l.id)
          ).map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      )}
      {(a.src === 'Color' || procedural) && (
        <div className={s.line}>
          <Tint name={procedural ? 'Color A' : 'Color'} value={a.color} set={(color) => set({ color })} />
          {procedural && <Tint name="Color B" value={a.other} set={(other) => set({ other })} />}
        </div>
      )}
      {procedural && a.src !== 'Grain' && a.src !== 'Gradient' && (
        <Slide
          title="Pattern density"
          value={a.density}
          min={1}
          max={64}
          unit=""
          on={(density) => set({ density })}
        />
      )}
      <Slide title="Map strength" value={a.strength} on={(strength) => set({ strength })} />
      <div className={s.line}>
        <Action label="Paint this map" icon="Paintbrush" onClick={() => brush({ tab: 'Paint' })}>
          Paint
        </Action>
        <Action label="Adjust map transform" icon="Move" onClick={() => brush({ tab: 'Mapping' })}>
          UV mapping
        </Action>
        <Action
          label="Export map source PNG"
          icon="FileDown"
          disabled={a.src === 'Artwork' && !a.paint?.length}
          onClick={() => void exportMap(scene(), L(l.id)!, readUI().frame, m, k)}
        >
          PNG
        </Action>
      </div>
      <details>
        <summary>Material resolution & filtering</summary>
        <Choice
          name="Resolution"
          options={['128', '256', '512', '1024']}
          value={String(m.size)}
          set={(n) => changeMat(m, { size: +n })}
        />
        <Choice
          name="Filter"
          options={['Smooth', 'Nearest']}
          value={m.smooth ? 'Smooth' : 'Nearest'}
          set={(n) => changeMat(m, { smooth: n === 'Smooth' })}
        />
      </details>
    </>
  );
}
function UV({ m, l }: { m: Material; l: Layer }) {
  const k = useBrush((t) => t.map),
    active = useBrush((t) => t.active);
  const a = m.maps[k],
    b = l.surface!,
    set = (p: Partial<MapLayer>) => editMap(m, k, p);
  return (
    <>
      <h5>
        Bound UV · {b.n} × {b.n}
      </h5>
      <div className={s.line}>
        <Action
          icon="Scan"
          label="Rebind surface"
          onClick={() => object(l, (t) => bindMaterial(t, m.id, scene(), readUI().frame))}
        >
          Rebind
        </Action>
        {!l.space && (
          <Action
            label="Edit UV mesh"
            icon="Grid2X2"
            disabled={!!l.lock}
            on={active === 'Mesh'}
            onClick={() => startTool(l, 'Mesh')}
          >
            {active === 'Mesh' ? 'Done' : 'UV mesh'}
          </Action>
        )}
        {['vector', 'shape', 'text'].includes(l.type) && !l.space && (
          <Action
            icon="Scissors"
            label="Cut textured object"
            on={active === 'Cut'}
            disabled={!!l.lock}
            onClick={() => startTool(l, 'Cut')}
          >
            Cut
          </Action>
        )}
      </div>
      <p>
        {active === 'Mesh'
          ? 'Drag a dot to stretch the texture. Shift widens the influence. Esc closes the mesh.'
          : active === 'Cut'
            ? 'Drag a line from outside one edge through the other. Esc cancels.'
            : `${rnd(b.box[2], 1)} × ${rnd(b.box[3], 1)} px at bind. Cuts inherit this area.`}
      </p>
      {b.warp && (
        <>
          <Track id="mt_warp" l={l} />
          <div className={s.line}>
            <Action
              icon="RotateCcw"
              label="Reset UV deformation"
              onClick={() => binding(l, { warp: undefined })}
            >
              Reset deformation
            </Action>
          </div>
        </>
      )}
      <Choice
        name="Alignment"
        options={['Center', 'Top left']}
        value={b.origin ?? 'Center'}
        set={(n) => binding(l, { origin: n as Binding['origin'] })}
      />
      {(['mt_scale', 'mt_turn', 'mt_u', 'mt_v', 'mt_mix'] as const).map((key) => (
        <Track l={l} key={key} id={key} />
      ))}
      <h5>Individual map · {channels[k]}</h5>
      <Channels m={m} />
      <Choice
        name="Tiling"
        value={a.tiling}
        options={modes}
        set={(v) => set({ tiling: v as MapLayer['tiling'] })}
      />
      <Slide title="Map scale" min={1} max={500} value={a.scale} on={(scale) => set({ scale })} />
      <Slide
        title="Map rotation"
        min={-180}
        max={180}
        unit="°"
        value={a.angle}
        on={(angle) => set({ angle })}
      />
      <Slide title="Map U" min={-200} max={200} value={a.u} on={(u) => set({ u })} />
      <Slide title="Map V" min={-200} max={200} value={a.v} on={(v) => set({ v })} />
      <Action
        icon="RotateCcw"
        label="Reset map transform"
        onClick={() => set({ u: 0, v: 0, scale: 100, angle: 0 })}
      >
        Reset map transform
      </Action>
    </>
  );
}
function Paint({ m, l, sc }: { m: Material; l: Layer; sc: Scene }) {
  const b = useBrush(),
    a = m.maps[b.map],
    painting = b.active === 'Paint' && b.owner === l.id;
  return (
    <>
      <Channels m={m} />
      <div className={s.line}>
        <Choice name="Tip" options={tips} value={b.tip} set={(v) => brush({ tip: v as typeof b.tip })} />
        <Tint name="Ink" value={b.color} set={(color) => brush({ color })} />
      </div>
      {b.tip === 'Image' && <MediaChoice m={m} k={b.map} stamp />}
      <Slide title="Diameter" min={1} max={65} value={b.size} on={(size) => brush({ size })} />
      <Slide title="Flow" min={1} value={b.opacity} on={(opacity) => brush({ opacity })} />
      <div className={s.line}>
        <Action
          icon="Paintbrush"
          label="Paint on artwork"
          on={painting}
          disabled={!!l.space || !!l.lock}
          onClick={() => startTool(l, 'Paint')}
        >
          {painting ? 'Finish painting' : 'Paint on artwork'}
        </Action>
        <Action
          small
          icon="Undo2"
          label="Remove last brush stroke"
          disabled={!a.paint?.length}
          onClick={() => editMap(m, b.map, { paint: a.paint?.slice(0, -1) })}
        />
        <Action
          small
          icon="Trash2"
          label="Clear map paint"
          disabled={!a.paint?.length}
          onClick={() => editMap(m, b.map, { paint: [] })}
        />
      </div>
      <p>
        Draw on this UV square{!l.space ? ' or on the object' : ''}. Edits update all users of this material.
      </p>
      <MapPreview paint l={l} m={m} sc={sc} k={b.map} />
    </>
  );
}
function LightControl({ l }: { l: Layer }) {
  const local = !l.light2,
    light = l.light2 ?? l.surface!.local;
  const f = useEditor((st) => st.ui.frame);
  const hex =
    '#' +
    ['lt_r', 'lt_g', 'lt_b']
      .map((k) =>
        clamp(Math.round(val(l, k, f, scene())), 0, 255)
          .toString(16)
          .padStart(2, '0')
      )
      .join('');
  return (
    <>
      <h5>{local ? 'Local light' : l.name}</h5>
      <Choice
        name="Light type"
        options={['Point', 'Directional', 'Ambient']}
        value={light.kind}
        set={(v) => object(l, (o) => ((o.light2 ?? o.surface!.local).kind = v as LightType))}
      />
      <Tint
        name="Light color"
        value={hex}
        set={(color) =>
          object(l, (o) => {
            (o.light2 ?? o.surface!.local).color = color;
            rgb(color).forEach((n, i) => setValue(o, ['lt_r', 'lt_g', 'lt_b'][i], n));
          })
        }
      />
      <Track l={l} id="lt_power" />
      {light.kind !== 'Ambient' && (
        <>
          <Track l={l} id={local ? 'lt_x' : 'x'} />
          <Track l={l} id={local ? 'lt_y' : 'y'} />
          <Track l={l} id="lt_height" />
          {light.kind === 'Directional' ? (
            <Track l={l} id="lt_angle" />
          ) : (
            <>
              <Track l={l} id="lt_radius" />
              <Track l={l} id="lt_falloff" />
            </>
          )}
        </>
      )}
      <details>
        <summary>Animate RGB</summary>
        {(['lt_r', 'lt_g', 'lt_b'] as const).map((k) => (
          <Track key={k} l={l} id={k} />
        ))}
      </details>
    </>
  );
}
function Lighting({ l, m, sc }: { l: Layer; m?: Material; sc: Scene }) {
  const b = l.surface,
    show = useBrush((t) => t.showLights),
    lamps = sc.layers.filter((q) => q.light2);
  const line = (
    <div className={s.line}>
      <Action icon="Sun" label="Add 2D light" onClick={() => newLamp()}>
        2D light
      </Action>
      <Action
        small
        label="Show 2D light handles"
        icon="Eye"
        on={show}
        onClick={() => brush({ showLights: !show })}
      />
      <span className="flex" />
      <Action label="Add 3D light" icon="Lightbulb" onClick={() => run('space-light', 'Point')}>
        3D light
      </Action>
    </div>
  );
  if (l.light2)
    return (
      <>
        {line}
        <LightControl l={l} />
        <p>Drag the light on the canvas. Directional lights also have an aim handle.</p>
        <h5>Receivers</h5>
        {sc.layers
          .filter((t) => t.surface)
          .map((o) => (
            <div className={s.line} key={o.id}>
              <button type="button" onClick={() => select(o.id)}>
                {o.name}
              </button>
              <span className="flex" />
              <small>{o.surface?.receiver}</small>
            </div>
          ))}
      </>
    );
  if (!b || !m)
    return (
      <>
        {line}
        <p>Assign a material to receive lighting.</p>
      </>
    );
  return (
    <>
      {line}
      <Choice
        name="Receives"
        options={['Scene', 'Only', 'Scene + local', 'Local', 'Off']}
        value={b.receiver}
        set={(v) => binding(l, { receiver: v as Binding['receiver'], light: b.light ?? lamps[0]?.id })}
      />
      {b.receiver === 'Only' && (
        <select
          aria-label="Light to receive"
          value={b.light ?? ''}
          onChange={(e) => binding(l, { light: e.target.value })}
        >
          <option value="">Select light</option>
          {lamps.map((q) => (
            <option value={q.id} key={q.id}>
              {q.name}
            </option>
          ))}
        </select>
      )}
      <Choice
        name="Shading"
        options={styles}
        value={m.style}
        set={(a) => changeMat(m, { style: a as Style })}
      />
      <Choice
        name="Object style"
        options={['Inherit', ...styles]}
        value={b.style ?? 'Inherit'}
        set={(a) => binding(l, { style: a === 'Inherit' ? undefined : (a as Style) })}
      />
      {(b.style ?? m.style) === 'Cel' && (
        <Slide
          title="Shadow bands"
          value={m.bands}
          min={2}
          max={10}
          unit=""
          on={(bands) => changeMat(m, { bands })}
        />
      )}
      <div className={s.line}>
        <Tint name="Shadow" value={m.shadow} set={(shadow) => changeMat(m, { shadow })} />
        <Tint name="Rim" value={m.rimColor} set={(rimColor) => changeMat(m, { rimColor })} />
      </div>
      {(
        [
          ['ambient', 'Ambient'],
          ['curvature', 'Roundness'],
          ['emboss', 'Bump depth'],
          ['spec', 'Highlights'],
          ['edge', 'Rim light'],
          ['glow', 'Emission'],
        ] as const
      ).map(([id, name]) => (
        <Slide
          key={id}
          title={name}
          value={m[id]}
          max={id === 'glow' ? 300 : 100}
          on={(n) => changeMat(m, { [id]: n })}
        />
      ))}
      <h5>Object overrides</h5>
      {(['mt_receive', 'mt_normal', 'mt_rough', 'mt_metal', 'mt_glow', 'mt_rim'] as const).map((k) => (
        <Track l={l} key={k} id={k} />
      ))}
      {['Local', 'Scene + local'].includes(b.receiver) && <LightControl l={l} />}
      <h5>Scene lighting</h5>
      {lamps.map((q) => (
        <Action key={q.id} label={'Edit ' + q.name} icon="Sun" onClick={() => select(q.id)}>
          {q.name}
        </Action>
      ))}
      <div className={s.line}>
        <Action
          label={l.space ? 'Return to 2D' : 'Light in 3D'}
          icon="Box"
          onClick={() => run(l.space ? 'space-flat' : 'space-card')}
        >
          {l.space ? 'Return to 2D' : 'Light in 3D'}
        </Action>
        <Action icon="Lightbulb" label="3D lighting studio" onClick={() => run('space-lighting')}>
          Studio
        </Action>
      </div>
      <p>3D cards use scene lights in Lit and Cinematic views.</p>
    </>
  );
}
export function Materials() {
  const sc = useEditor(selectScene),
    l = useEditor(selectCurrent),
    f = useEditor((st) => st.ui.frame),
    list = useEditor((t) => t.project.materials),
    tab = useBrush((t) => t.tab);
  const m = list?.find((m) => m.id === l?.surface?.id);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    brush({ visible: true });
    return () => {
      brush({ active: undefined, visible: false });
    };
  }, []);
  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
    if (l?.light2) brush({ tab: 'Light', active: undefined });
  }, [l?.id, !!l?.light2, tab]);
  return (
    <div className={cx(common.inlineBox, s.body)} data-material-panel="">
      <div className={s.selector}>
        <Icon name={l?.light2 ? 'Sun' : 'SwatchBook'} size={15} />
        <select aria-label="Surface target" value={l?.id ?? ''} onChange={(e) => select(e.target.value)}>
          <option value="" disabled>
            Select artwork
          </option>
          {sc.layers
            .filter((t) => hasFinish(t) || t.light2)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </select>
        <Action
          label="Material actions"
          small
          icon="Ellipsis"
          onClick={(e) => pop(e.currentTarget, <Menu m={m} l={l} />, 223, 'material-actions')}
        />
      </div>
      <button
        type="button"
        className={s.launch}
        {...tip('Open Material Studio')}
        onClick={() => run('map-studio')}
      >
        <Icon name="SwatchBook" size={15} />
        <b>Material Studio</b>
        {m && (
          <span>
            {m.maps.base.layers?.length ? m.maps.base.layers.length + 1 + ' layers' : m.size + ' px'}
          </span>
        )}
        <Icon name="ArrowUpRight" size={14} />
      </button>
      {l?.space?.role === 'Card' && (
        <button type="button" className={s.launch} disabled={l.lock} onClick={() => surfaceStudio(l)}>
          <Icon name="Orbit" size={15} />
          <b>3D surface study</b>
          <Icon name="ArrowUpRight" size={14} />
        </button>
      )}
      {l && hasFinish(l) && (
        <button
          type="button"
          className={cx(s.launch, s.nodes)}
          data-open-material-graph=""
          disabled={l.lock}
          onClick={() => openMaterialGraph(l)}
        >
          <Icon name="Workflow" size={15} />
          <b>Open in Node Graph</b>
          <Icon name="ArrowUpRight" size={14} />
        </button>
      )}
      {m && (
        <div className={s.tabs}>
          {(['Maps', 'Mapping', 'Paint', 'Light'] as const).map((t) => (
            <button
              type="button"
              aria-pressed={tab === t}
              key={t}
              onClick={() => {
                brush({ tab: t, active: undefined });
                if (panel.current) panel.current.scrollTop = 0;
              }}
            >
              {t}
            </button>
          ))}
        </div>
      )}
      <div className={s.content} ref={panel}>
        {l?.light2 ? (
          <Lighting sc={sc} l={l} />
        ) : l && accepts(l) ? (
          <>
            {(!m || tab === 'Maps') && <Shelves key={l.id} l={l} sc={sc} m={m} />}
            {m ? (
              tab === 'Maps' ? (
                <Maps l={l} sc={sc} m={m} />
              ) : tab === 'Mapping' ? (
                <UV l={l} m={m} />
              ) : tab === 'Paint' ? (
                <Paint l={l} m={m} sc={sc} />
              ) : (
                <Lighting l={l} sc={sc} m={m} />
              )
            ) : (
              <>
                <p>
                  {l.lock
                    ? 'Unlock this layer before assigning a surface.'
                    : 'Choose a swatch to bind a material to the selection. Use Ink to preserve the artwork’s own colors.'}
                </p>
                <div className={s.line}>
                  <Action icon="Plus" label="New fabric sample" onClick={createPatch}>
                    Fabric sample
                  </Action>
                  <Action label="New 2D light" icon="Sun" onClick={() => newLamp()}>
                    2D light
                  </Action>
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <p>
              {l?.space && hasFinish(l)
                ? 'Open Material Studio for this 3D object. Adjust the finish, link project maps or create textures.'
                : 'Select a shape, vector drawing, text or picture, or start with a fabric sample.'}
            </p>
            <Action icon="Plus" label="New fabric sample" onClick={createPatch}>
              Fabric sample
            </Action>
            <Action label="New 2D light" icon="Sun" onClick={() => newLamp()}>
              2D light
            </Action>
          </>
        )}
      </div>
      <div className={s.status}>
        <span>
          {m
            ? `${m.size} px · ${m.smooth ? 'Smooth' : 'Nearest'}`
            : l?.light2
              ? '2D light'
              : 'Material library'}
        </span>
        <span>Frame {f}</span>
      </div>
    </div>
  );
}
