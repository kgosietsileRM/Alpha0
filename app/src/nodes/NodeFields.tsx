import { isStudio, tools } from '@/fx/catalog';
import { importFiles } from '@/engine/io';
import { graphDocument } from '@/commands/nodes';
import { probeRoles, selectable } from './rigInspect';
import { asRig } from './rigFlow';
import { expressions } from '@/puppet/types';
import { drawingSpec, drawNumber, isDrawing } from './draw/catalog';
import { indexChoices } from './spatialChoices';
import { gesture } from '@/app/gesture';
import { pop } from '@/app/overlays';
import { graphEdit } from '@/commands/nodes';
import { Icon, tip } from '@/components/controls';
import { LiveColor, LiveNumber, LiveRange, useParameter } from '@/components/LiveFields';
import { Checkbox, Select, TextArea, TextInput } from '@/components/FormControls';
import { BrushPicker, FontPicker, NibPicker, type Nib } from '@/components/Pickers';
import { availableFonts } from '@/model/fonts';
import type { Tip } from '@/ink/tools';
import { L, setValue } from '@/state/access';
import { val } from '@/model/interpolate';
import { routed } from '@/reel/guard';
import { driven } from './runtime';
import { clamp, rnd } from '@/model/math';
import { types } from '@/model/constants';

import { workingProject, readUI, editFrame, editor, selectScene } from '@/state/editor';
import { mutate } from '@/state/history';
import { useRef, useState, type PointerEvent } from 'react';
import { PaintColor, paintTips } from './PaintFields';
import { activePaintPort, hasPaint, paintNumber } from './appearance';
import { meshSide, passes } from './clothMesh';
import { canSupplyShape } from './simulationInputs';
import { actionMenu } from './NodeLibrary';
import { dynamicExtraId, dynamicInputs, MAX_DYNAMIC_INPUTS, specFor, subcategoryFor } from './catalog';
import { fromDisplayUnit, inferredUnit, shownUnit, toDisplayUnit, unitChoices, unitFamily, unitSuffix } from './units';
import { channelsFor, defaultChannel, optionLabels } from './channels';
import { asRef } from './evaluate';
import { objectSignal } from './fields';
import { importNodeMedia, loadSamples, useAsset, writeFile } from './files';
import type { CardProps } from './NodeCard';
import type { Control, FieldOp, GraphNode, Port, Setting, Signal } from './types';
import type { GraphLayer } from './graph';
import type { Layer } from '@/model/types';
import s from './NodeCard.module.css';

const clothTips: Record<string, string> = {
  columns: '2–32 columns in the rest grid',
  rows: '2–32 rows in the rest grid',
  iterations: '1–10 constraint passes per step',
  shear: 'Diagonal resistance · 0 to 1',
  stiffness: 'Stretch resistance · 0.01 to 1',
};
function fieldNumber(n: GraphNode, key: string, v: number) {
  const dial = isStudio(n.kind) && tools[n.kind].params[key];
  if (dial) return clamp(dial[5] ? v : Math.round(v), dial[1], dial[2]);
  if (hasPaint(n)) return paintNumber(key, v);
  const param = drawingSpec(n.kind)?.inputs.find((p) => p.id === key);
  if (param) return param.type === 'boolean' ? +!!v : drawNumber(param, v);
  if (n.kind === 'cloth') {
    if (key === 'rows' || key === 'columns') return meshSide(v);
    if (key === 'iterations') return passes(v);
    if (key === 'shear' || key === 'stiffness') return clamp(v, key === 'shear' ? 0 : 0.01, 1);
  }
  // Authored and inferred ranges clamp every port alike (opacity 0–100,
  // counts non-negative integers…); integer slots round within theirs.
  const numbered = specFor(n).inputs.find((q) => q.id === key);
  if (numbered?.range)
    return clamp(
      numbered.range[2] || numbered.slot === 'integer' ? Math.round(v) : v,
      numbered.range[0],
      numbered.range[1]
    );
  if (numbered?.slot === 'integer') return clamp(Math.round(v), -1e7, 1e7);
  return clamp(v, -1e7, 1e7);
}
export function displayNumber(v: number) {
  if (Math.abs(v) > 999999) return v.toExponential(2);
  return String(rnd(v, 3));
}
export function display(v: Signal | undefined) {
  if (v === undefined) return '—';
  if (typeof v === 'number') return displayNumber(v);
  if (typeof v === 'string') return v;
  if (v.type === 'field') return '◇ ' + v.label;
  if (v.type === 'rig') return `${v.skeleton.bones.length} bones`;
  if (v.type === 'layer') return '';
  if (v.type === 'fluid') return `${v.recipe.cols} × ${v.recipe.rows}`;
  if (v.type === 'volume') return `${v.size}³ voxels`;
  if (v.type === 'force') return `${v.fields.length} field${v.fields.length === 1 ? '' : 's'}`;
  if (v.type === 'geometry') return `${v.paths.reduce((count, p) => count + p.points.length, 0)} pts`;
  if (v.type === 'vec2') return `(${displayNumber(v.x)}, ${displayNumber(v.y)})`;
  if (v.type === 'vec3') return `(${displayNumber(v.x)}, ${displayNumber(v.y)}, ${displayNumber(v.z)})`;
  if (v.type === 'space') return v.items.length + ' in 3D';
  if (v.type === 'surface') return v.color;
  if (v.type === 'points') {
    const n = v.strokes.reduce((sum, s) => sum + s.length, 0);
    return `${n} pt${n === 1 ? '' : 's'}`;
  }
  if (v.type === 'table') return `${v.rows.length} row${v.rows.length === 1 ? '' : 's'}`;
  if (v.type === 'bundle') return `${v.values.length} bundled`;
  if (v.type === 'closure') return 'Closure';
  if (!v.parts.length) return '—';
  return `${v.parts.length} ${v.type === 'image' ? 'image' : 'source'}${v.parts.length === 1 ? '' : 's'}`;
}

/** Linked clip processors share their track with the graph. Respect existing
 * automation and locks; disconnected copies retain their own literal. */
function clipControl(group: GraphLayer, n: GraphNode, port: string) {
  if (!n.clipFx) return;
  const sc = selectScene(editor()),
    layer = L(n.clipFx.layer, sc),
    key = `av_${n.clipFx.unit}_${port}`,
    t = layer?.props[key];
  if (!layer || !t || !(t.keys.length || t.expr || t.link || routed(sc, group.id, n.id))) return;
  const f = readUI().frame,
    react = layer.reel?.react;
  const disabled = !!(
    layer.lock ||
    t.bake ||
    t.expr ||
    t.link ||
    driven(layer, key, editFrame(), sc) ||
    (react && !react.off && react.key === key)
  );
  return {
    disabled,
    value: val(layer, key, f, sc),
    write: (v: number) => {
      const target = L(layer.id);
      if (target && !disabled && !target.lock) mutate(() => setValue(target, key, v));
    },
  };
}
/**
 * Unit selector for a numeric port. Stored values always stay in the port's
 * canonical (authored or inferred) unit; the node's `<id>Unit` setting only
 * picks the display unit, so switching never changes what wires or engines
 * see. Family units convert; a custom label displays as written.
 */
export function UnitSelect({
  n,
  p,
  change,
  locked,
}: {
  n: GraphNode;
  p: Port;
  change: (key: string, v: Setting) => void;
  locked?: boolean;
}) {
  const base = inferredUnit(p);
  if (!base) return null;
  const key = p.id + 'Unit',
    has = key in n.values,
    raw = n.values[key],
    shown = typeof raw === 'string' && raw ? raw : undefined,
    custom = has && raw === '',
    title = `${specFor(n).title} · ${p.title}`;
  return (
    <>
      {(custom || (shown && !unitFamily(shown))) && (
        <TextInput
          className={s.customUnit}
          ariaLabel={`${title} · custom unit`}
          dataSetting={key}
          disabled={locked}
          maxLength={24}
          placeholder="Custom unit"
          value={shown ?? ''}
          onChange={(v) => change(key, v)}
        />
      )}
      <Select
        className={s.unitMenu}
        ariaLabel={`${title} · unit`}
        dataSetting={key}
        value={custom ? '' : (shown ?? base)}
        disabled={locked}
        options={unitChoices(base, shown)}
        onChange={(v) => change(key, v)}
      />
    </>
  );
}

function ValueField({
  port: p,
  n,
  group,
  change,
}: {
  port: Port;
  n: GraphNode;
  group: GraphLayer;
  change: (key: string, v: Setting) => void;
}) {
  const edit = useParameter(),
    link = clipControl(group, n, p.id);
  const value = link?.value ?? Number(n.values[p.id] ?? p.initial ?? 0),
    locked = group.lock || link?.disabled;
  // Display conversion only: the stored value never leaves the port's
  // canonical unit, whichever unit the user picks here.
  const baseUnit = inferredUnit(p),
    shown = shownUnit(n.values, p.id),
    unit = shown ?? baseUnit,
    shownValue = toDisplayUnit(value, baseUnit, shown);
  const write = (v: number) => {
    const next = fieldNumber(n, p.id, fromDisplayUnit(v, baseUnit, shown));
    if (link) link.write(next);
    else change(p.id, next);
  };
  const title = `${specFor(n).title} · ${p.title}`;
  const dial = isStudio(n.kind) ? tools[n.kind].params[p.id] : undefined;
  const changeStep = p.step ?? (p.slot === 'integer' ? 1 : (dial?.[5] ?? 1));
  const auto = n.kind === 'geometryProperties' && ['sizeX', 'sizeY', 'resample'].includes(p.id);
  const ink = hasPaint(n);
  const hint =
    (p.range && `${p.range[0]} to ${p.range[1]} · Drag to adjust · Shift for precision`) ||
    (ink && paintTips[p.id]) ||
    (n.kind === 'cloth' && clothTips[p.id]) ||
    'Drag to adjust · Shift for precision';
  function drag(e: PointerEvent) {
    if (e.button !== 0 || locked) return;
    e.preventDefault();
    e.stopPropagation();
    const original = shownValue;
    gesture(
      e.nativeEvent,
      (dx, _, ev) => {
        const fine = ink
          ? p.id === 'width'
          : p.range
            ? p.id === 'turns' || p.id === 'weight'
            : Math.abs(original) < 3;
        const speed = dial ? Math.max(changeStep, (dial[2] - dial[1]) / 240) : fine ? (ink ? 0.1 : 0.05) : 1;
        const step = ev.shiftKey
          ? dial
            ? changeStep * 0.1
            : 0.01
          : ev.ctrlKey
            ? dial
              ? speed * 10
              : 10
            : speed;
        const effStep =
          p.step !== undefined ? (ev.shiftKey ? p.step / 10 : ev.ctrlKey ? p.step * 10 : p.step) : step;
        const next = rnd(clamp(original + dx * effStep, -1e7, 1e7), 4);
        edit.preview(() => write(next));
      },
      edit.finish,
      'ew-resize',
      3,
      edit.cancel
    );
  }
  return (
    <div className={s.valueField}>
      <span onPointerDown={drag} {...tip(hint)}>
        {p.title}
      </span>
      <LiveNumber
        aria-label={title}
        data-setting={p.id}
        type="text"
        inputMode="decimal"
        spellCheck={false}
        disabled={locked}
        value={shownValue}
        display={auto && shownValue === 0 ? '' : String(shownValue)}
        placeholder={auto ? 'Auto' : undefined}
        parse={auto ? (s) => Number(s) : undefined}
        arrows={changeStep}
        set={write}
      />
      {unit && <small className={s.unitTag} aria-label={`unit ${unit}`}>{unitSuffix(unit)}</small>}
      <UnitSelect n={n} p={p} change={change} locked={locked} />
    </div>
  );
}
export function TextField({
  setting,
  value,
  change,
  title,
  locked,
}: {
  setting?: string;
  value: string;
  change: (next: string) => void;
  title: string;
  locked?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  const edit = useParameter();
  return (
    <TextInput
      data-live-field=""
      disabled={locked}
      dataSetting={setting}
      maxLength={setting ? 4096 : 512}
      ariaLabel={title}
      placeholder={title}
      value={text ?? value}
      onChange={(v) => {
        setText(v);
        edit.preview(() => change(v));
      }}
      onBlur={() => {
        edit.finish();
        setText(null);
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
        e.stopPropagation();
        e.preventDefault();
        if (e.key === 'Escape') edit.cancel();
        e.currentTarget.blur();
      }}
    />
  );
}
export function FileControls({ n, group }: Pick<CardProps, 'n' | 'group'>) {
  const input = useRef<HTMLInputElement>(null);
  const data = n.kind === 'data';
  if (n.kind === 'file')
    return (
      <button type="button" className={s.action} onClick={() => void writeFile(group, n)}>
        <Icon name="FileDown" size={13} />{' '}
        {n.values.format === 'Scene export…' ? 'Export scene…' : 'Export file'}
      </button>
    );
  return (
    <div className={s.fileActions}>
      <input
        ref={input}
        hidden
        type="file"
        multiple={!data}
        accept={data ? '.json,.csv,.txt' : 'image/*,audio/*,video/*,.gltf,.glb,.bin,.obj,.mtl,.fbx,.tga'}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          const file = files[0];
          e.currentTarget.value = '';
          if (!file) return;
          if (data) void loadSamples(group.id, n.id, file);
          else void importNodeMedia(group.id, files, n.id);
        }}
      />
      <button disabled={group.lock} type="button" className={s.action} onClick={() => input.current?.click()}>
        <Icon name="FileInput" size={13} />{' '}
        {data
          ? n.samples?.length
            ? `${n.samples.length} samples · Replace`
            : 'Import CSV / JSON'
          : 'Import file'}
      </button>
      {!data && (
        <button
          type="button"
          className={s.action}
          disabled={group.lock}
          onClick={(e) => {
            const items = workingProject().media;
            actionMenu(e.currentTarget, [
              'Add library media',
              ...items.map((m) => ({
                name: m.name,
                icon: types[m.type][1],
                run: () => useAsset(group.id, m.id, n.id),
              })),
              !items.length && 'No assets in library',
            ]);
          }}
        >
          <Icon name="Image" size={13} />
          Assets
        </button>
      )}
    </div>
  );
}

/** Nested layer path ('Group / Subgroup / Layer') for pickers. */
export function layerPathLabel(members: Layer[], l: Layer): string {
  const names = [l.name],
    seen = new Set([l.id]);
  let cur: Layer = l;
  while (cur.folder && !seen.has(cur.folder)) {
    const parent = members.find((m) => m.id === cur.folder);
    if (!parent) break;
    names.unshift(parent.name);
    seen.add(parent.id);
    cur = parent;
  }
  return names.join(' / ');
}

/** Multi-layer picker popover for collection slots: toggles write the
 * comma-joined layer id set (member order) straight back to the node. */
function CollectionList({
  title,
  members,
  ids,
  onChange,
}: {
  title: string;
  members: Layer[];
  ids: string[];
  onChange: (csv: string) => void;
}) {
  const [picked, setPicked] = useState<string[]>(ids);
  const toggle = (id: string, on: boolean) => {
    const next = members
      .filter((m) => (on ? [...picked, id] : picked.filter((x) => x !== id)).includes(m.id))
      .map((m) => m.id);
    setPicked(next);
    onChange(next.join(','));
  };
  return (
    <div className={s.collectionList} role="menu" aria-label={title + ' layers'}>
      <strong>{title} · layers</strong>
      {members.map((l) => (
        <label key={l.id} className={s.collectionRow}>
          <Checkbox ariaLabel={l.name} checked={picked.includes(l.id)} onChange={(v) => toggle(l.id, !!v)} />
          <Icon name={l.icon || types[l.type][1]} size={12} />
          <span>{layerPathLabel(members, l)}</span>
        </label>
      ))}
      {!members.length && <p>No layers</p>}
    </div>
  );
}

/** Cards and Node Properties use the same input widgets and edit transactions. */
export type FieldProps = Pick<CardProps, 'n' | 'group' | 'members' | 'graph' | 'onPage' | 'onQuickValue'>;
export function nodeFields(props: FieldProps) {
  const { n, group, members, graph } = props;
  const { kind, values } = n,
    spec = specFor(n),
    links = group.nodeGraph.links;
  const outputs = graph.values.get(n.id),
    inputs = graph.inputs.get(n.id);
  const ref = asRef(inputs?.layer);
  const layer = members.find((m) => m.id === (ref?.id || values.layer));
  const connected = (id: string) => links.some((w) => w.to === n.id && w.input === id);
  const issue = graph.issues.get(n.id);
  const ink = hasPaint(n);
  const parked = ink && links.some((l) => l.to === n.id && !activePaintPort(n, l.input));
  const edit = (fn: (node: GraphNode) => void, redraw = true) =>
    graphEdit(
      group.id,
      (g) => {
        const target = g.nodes.find((t) => t.id === n.id);
        if (target) fn(target);
      },
      undefined,
      redraw
    );
  function change(key: string, v: Setting) {
    if (key.endsWith('Unit') && typeof v === 'string') {
      const base = key.slice(0, -4);
      if (spec.inputs.some((q) => q.id === base)) {
        // Display-unit choice only: the stored value stays in the port's
        // canonical unit, so engines and wires never change meaning.
        edit((t) => {
          t.values[key] = v;
        });
        return;
      }
    }
    if (typeof v === 'number') v = fieldNumber(n, key, v);
    // A keyframed channel edits its key at the current frame instead of the
    // static value, so gizmo drags and numeric fields animate in place.
    if (typeof v === 'number' && n.keys?.[key]?.length && !connected(key)) {
      const f = readUI().frame;
      edit((t) => {
        const keys = { ...(t.keys ?? {}) },
          cur = (keys[key] ?? []).filter((q) => q.f !== f);
        cur.push({ f, v: v as number, e: 'Ease In Out' });
        cur.sort((a, b) => a.f - b.f);
        keys[key] = cur;
        t.keys = keys;
      });
      return;
    }
    if (v === graphDocument(group.id)?.nodeGraph.nodes.find((t) => t.id === n.id)?.values[key]) return;
    if (ink && key === 'style') props.onPage(n.id, v === 'As is' ? 'Transform' : 'Quick');
    edit((t) => {
      t.values[key] = v;
      if (key === 'layer') {
        if ('key' in t.values) t.values.key = '';
        if ('target' in t.values) t.values.target = 'fill';
      }
    });
  }
  const dynMeta = dynamicInputs[n.kind];
  const dynCount = dynMeta
    ? Math.max(0, Math.min(MAX_DYNAMIC_INPUTS, Math.floor(n.dyn ?? 0) || 0))
    : 0;
  const dynIds = dynMeta ? Array.from({ length: dynCount }, (_, i) => dynamicExtraId(dynMeta, i)) : [];
  const isDynamicExtra = (p: Port) => !!dynMeta && dynIds.includes(p.id);
  // Point-field operations (see applyFieldOps): stored on the node itself.
  const fieldOps = n.fieldOps ?? [];
  const setFieldOps = (ops: FieldOp[]) =>
    edit((t) => {
      if (ops.length) t.fieldOps = ops;
      else delete t.fieldOps;
    });
  function addFieldOp() {
    if (group.lock) return;
    setFieldOps([
      ...fieldOps,
      { name: `field${fieldOps.length + 1}`, mode: 'direct', domain: 'points', expr: 'x' },
    ]);
  }
  function updateFieldOp(i: number, patch: Partial<FieldOp>) {
    if (group.lock) return;
    setFieldOps(fieldOps.map((o, k) => (k === i ? { ...o, ...patch } : o)));
  }
  function removeFieldOp(i: number) {
    if (group.lock) return;
    setFieldOps(fieldOps.filter((_, k) => k !== i));
  }
  function addDynamicInput() {
    if (!dynMeta || group.lock || dynCount >= MAX_DYNAMIC_INPUTS) return;
    edit((t) => {
      t.dyn = dynCount + 1;
    });
  }
  /** Removing an extra renumbers the later extras down into its place, so
   * their cables and stored values follow the shift. */
  function removeDynamicInput(id: string) {
    if (!dynMeta || group.lock) return;
    const at = dynIds.indexOf(id);
    if (at < 0) return;
    graphEdit(group.id, (g) => {
      const t = g.nodes.find((x) => x.id === n.id);
      if (!t) return;
      for (let i = at + 1; i < dynIds.length; i++) {
        const from = dynIds[i]!,
          to = dynIds[i - 1]!;
        if (from in t.values) t.values[to] = t.values[from];
        else delete t.values[to];
        delete t.values[from];
      }
      if (at === dynIds.length - 1) delete t.values[id];
      t.dyn = dynCount - 1;
      if (!t.dyn) delete t.dyn;
      // Adopted types/shapes shift with the renumbered extras.
      for (const key of ['dynTypes', 'dynShapes', 'dynTitles'] as const) {
        const list = t[key] as unknown[] | undefined;
        if (!list) continue;
        list.splice(at, 1);
        if (!list.length) delete t[key];
      }
      if (dynMeta.outputs) {
        g.links = g.links
          .filter((w) => !(w.from === t.id && w.output === id))
          .map((w) =>
            w.from === t.id && dynIds.includes(w.output) && dynIds.indexOf(w.output) > at
              ? { ...w, output: dynIds[dynIds.indexOf(w.output) - 1]! }
              : w
          );
      } else {
        g.links = g.links
          .filter((w) => !(w.to === t.id && w.input === id))
          .map((w) =>
            w.to === t.id && dynIds.includes(w.input) && dynIds.indexOf(w.input) > at
              ? { ...w, input: dynIds[dynIds.indexOf(w.input) - 1]! }
              : w
          );
      }
    });
  }
  function layerChoice(port?: Port, labeled = false) {
    const optional = port?.optional;
    const available =
      n.kind === 'surfaceOut'
        ? members.filter((l) => l.space && ['Block', 'Card', 'Model'].includes(l.space.role))
        : optional && n.kind !== 'libraryMap'
          ? members.filter(canSupplyShape)
          : members;
    const member = available.find((l) => l.id === values.layer);
    return (
      <div className={s.layerSelect}>
        <Icon name={member?.icon || (member ? types[member.type][1] : 'Layers')} size={13} />
        <Select
          className={s.fieldSelect}
          ariaLabel={`${spec.title} · ${port?.title ?? 'Layer'}`}
          dataSetting="layer"
          value={member?.id || ''}
          disabled={group.lock || (!available.length && !(optional && values.layer))}
          onChange={(v) => change('layer', v)}
          options={[
            ...(optional
              ? [
                  {
                    value: '',
                    label:
                      values.layer && !member
                        ? 'Missing layer'
                        : labeled
                          ? 'None'
                          : `${port.title} · None`,
                  },
                ]
              : !member
                ? [
                    {
                      value: '',
                      label: !members.length
                        ? 'No member layers'
                        : values.layer
                          ? 'Missing layer'
                          : 'Choose layer…',
                    },
                  ]
                : []),
            ...available.map((l) => ({ value: l.id, label: l.name })),
          ]}
        />
      </div>
    );
  }
  /** Hand-operated XY pads, dials and sliders for the Gizmo input nodes.
   * Pointer drags write the same numeric ports the node evaluates, so a
   * gizmo pose can also be wired from another node. */
  function gizmo(c: Control) {
    const locked = group.lock;
    const num = (key: string, fallback = 0) => {
      const v = Number(values[key] ?? spec.inputs.find((p) => p.id === key)?.initial ?? fallback);
      return Number.isFinite(v) ? v : fallback;
    };
    const round1 = (v: number) => Math.round(v * 10) / 10;
    const frame = readUI().frame;
    /** Effective value at the current frame: evaluated input signal (wired,
     * keyframed or static) when present, else the stored value. */
    const eff = (key: string, fallback = 0) => {
      const v = inputs?.[key];
      return typeof v === 'number' && Number.isFinite(v) ? v : num(key, fallback);
    };
    const toggleKey = (key: string) => {
      if (group.lock || connected(key)) return;
      edit((t) => {
        const keys = { ...(t.keys ?? {}) },
          cur = [...(keys[key] ?? [])],
          at = cur.find((q) => q.f === frame);
        if (at) {
          const rest = cur.filter((q) => q.f !== frame);
          if (rest.length) keys[key] = rest;
          else {
            delete keys[key];
            t.values[key] = at.v;
          }
        } else {
          cur.push({ f: frame, v: round1(eff(key)), e: 'Ease In Out' });
          cur.sort((a, b) => a.f - b.f);
          keys[key] = cur;
        }
        if (Object.keys(keys).length) t.keys = keys;
        else delete t.keys;
      });
    };
    const keyRow = (channels: [string, string][]) => (
      <div className={s.gizmoKeys}>
        {channels.map(([key, label]) => {
          const list = n.keys?.[key],
            at = !!list?.some((q) => q.f === frame);
          return (
            <span key={key}>
              <button
                type="button"
                className={s.gizmoKey + (list?.length ? ' ' + s.keyed : '') + (at ? ' ' + s.keyAt : '')}
                disabled={group.lock || connected(key)}
                aria-pressed={!!list?.length}
                {...tip(
                  connected(key)
                    ? `${label} is wired`
                    : at
                      ? `Remove ${label} key at frame ${frame}`
                      : `Set ${label} key at frame ${frame}`
                )}
                onClick={() => toggleKey(key)}
              >
                <Icon name="Diamond" size={11} />
              </button>
              {label} {round1(eff(key))}
            </span>
          );
        })}
      </div>
    );
    const drag = (set: (nx: number, ny: number) => void) => {
      const at = (e: PointerEvent<HTMLDivElement>): [number, number] => {
        const r = e.currentTarget.getBoundingClientRect();
        return [
          Math.max(-1, Math.min(1, ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1)),
          Math.max(-1, Math.min(1, (1 - (e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1)),
        ];
      };
      return {
        onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
          if (locked) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          set(...at(e));
        },
        onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
          if (!locked && e.buttons) set(...at(e));
        },
      };
    };
    const pad = (setXY: (x: number, y: number) => void) => (
      <div
        className={s.gizmoPad}
        role="slider"
        aria-label={spec.title + ' · ' + c.title}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={Math.round(eff('x'))}
        data-setting={c.id}
        {...drag((nx, ny) => setXY(nx * 100, ny * 100))}
      >
        <i style={{ left: `${clamp(50 + eff('x') / 2, 0, 100)}%`, top: `${clamp(50 - eff('y') / 2, 0, 100)}%` }} />
      </div>
    );
    const pose = (x: number, y: number) => {
      change('x', round1(x));
      change('y', round1(y));
    };
    if (n.kind === 'gizmoDial' || n.kind === 'gizmoLinear') {
      const lo = Math.min(num('min'), num('max')),
        hi = Math.max(num('min'), num('max')),
        frac = hi > lo ? Math.max(0, Math.min(1, (eff('value') - lo) / (hi - lo))) : 0;
      if (n.kind === 'gizmoLinear')
        return (
          <div className={s.gizmo}>
            <div
              className={s.gizmoTrack}
              role="slider"
              aria-label={spec.title + ' · ' + c.title}
              aria-valuemin={lo}
              aria-valuemax={hi}
              aria-valuenow={round1(eff('value'))}
              data-setting={c.id}
              {...drag((nx) => change('value', round1(lo + ((nx + 1) / 2) * (hi - lo))))}
            >
              <i style={{ left: `${frac * 100}%` }} />
            </div>
            {keyRow([['value', 'Value']])}
          </div>
        );
      return (
        <div className={s.gizmo}>
          <div
            className={s.gizmoDial}
            role="slider"
            aria-label={spec.title + ' · ' + c.title}
            aria-valuemin={lo}
            aria-valuemax={hi}
            aria-valuenow={round1(eff('value'))}
            data-setting={c.id}
            {...drag((nx, ny) => {
              const a = Math.max(-135, Math.min(135, (Math.atan2(nx, ny) * 180) / Math.PI));
              change('value', round1(lo + ((a + 135) / 270) * (hi - lo)));
            })}
          >
            <i style={{ transform: `rotate(${-135 + frac * 270}deg)` }} />
          </div>
          <small className={s.gizmoRead}>{round1(eff('value'))}</small>
        </div>
      );
    }
    if (n.kind === 'gizmoXYZ')
      return (
        <div className={s.gizmo}>
          {pad(pose)}
          <label className={s.vecAxis}>
            <b>Z</b>
            <LiveRange
              min={-100}
              max={100}
              step={0.5}
              value={eff('z')}
              disabled={locked}
              ariaLabel={spec.title + ' · Z'}
              data-setting="z"
              set={(v) => change('z', v)}
            />
          </label>
          {keyRow([
            ['x', 'X'],
            ['y', 'Y'],
            ['z', 'Z'],
          ])}
        </div>
      );
    if (n.kind === 'gizmoTransform')
      return (
        <div className={s.gizmo}>
          {pad(pose)}
          <label className={s.vecAxis}>
            <b>Scale</b>
            <LiveRange
              min={0.05}
              max={3}
              step={0.01}
              value={eff('scale', 1)}
              disabled={locked}
              ariaLabel={spec.title + ' · Scale'}
              data-setting="scale"
              set={(v) => change('scale', v)}
            />
          </label>
          {keyRow([
            ['x', 'X'],
            ['y', 'Y'],
            ['angle', 'Angle'],
          ])}
        </div>
      );
    return (
      <div className={s.gizmo}>
        {pad(pose)}
        {keyRow([
          ['x', 'X'],
          ['y', 'Y'],
        ])}
      </div>
    );
  }
  function control(c: Control) {
    if ((c.id === 'material' && kind === 'libraryMap') || (c.id === 'asset' && kind === 'imageMap')) {
      const file = kind === 'imageMap',
        project = workingProject(),
        items = file ? project.media.filter((m) => m.type === 'image') : (project.materials ?? []);
      return (
        <div className={s.layerSelect}>
          <Select
            className={s.fieldSelect}
            dataSetting={c.id}
            value={String(n.values[c.id] || '')}
            disabled={group.lock}
            ariaLabel={spec.title + ' · ' + c.title}
            onChange={(v) => change(c.id, v)}
            options={[
              { value: '', label: file ? 'Choose image…' : 'From artwork' },
              ...(!!n.values[c.id] && !items.some((t) => t.id === n.values[c.id])
                ? [
                    {
                      value: String(n.values[c.id]),
                      label: file ? 'Missing image' : 'Missing material',
                      disabled: true,
                    },
                  ]
                : []),
              ...items.map((m) => ({ value: m.id, label: m.name })),
            ]}
          />
          {file && (
            <button
              type="button"
              disabled={group.lock}
              {...tip('Import texture image')}
              onClick={() => {
                const picker = document.createElement('input');
                picker.type = 'file';
                picker.accept = 'image/*';
                picker.onchange = () => {
                  const image = picker.files?.[0];
                  if (image)
                    void importFiles([image], (assets) => {
                      const t = graphDocument(group.id)?.nodeGraph.nodes.find((t) => t.id === n.id);
                      if (t && assets[0]?.type === 'image') t.values.asset = assets[0].id;
                    });
                };
                picker.click();
              }}
            >
              <Icon name="FileImage" size={14} />
            </button>
          )}
        </div>
      );
    }
    if (kind === 'closureEval' && c.id === 'closureId') {
      const closures = group.nodeGraph.nodes.filter((t) => t.kind === 'closureIn');
      const picked = closures.find((t) => t.id === String(values.closureId ?? ''));
      return (
        <Select
          className={s.fieldSelect}
          dataSetting="closureId"
          disabled={group.lock}
          ariaLabel={`${spec.title} · Closure`}
          value={String(values.closureId ?? '')}
          onChange={(v) => change('closureId', v)}
          options={[
            {
              value: '',
              label: closures.length ? 'Choose closure…' : 'No closures in graph',
            },
            ...(values.closureId && !picked
              ? [{ value: String(values.closureId), label: 'Missing closure', disabled: true }]
              : []),
            ...closures.map((t) => ({
              value: t.id,
              label: String(t.values.name || t.label || 'Closure'),
            })),
          ]}
        />
      );
    }
    if (c.type === 'layer') return layerChoice();
    if (c.id === 'pose') return gizmo(c);
    const title = `${spec.title} · ${c.title}`;
    let v = String(values[c.id] ?? c.initial);
    if (c.id === 'collision' && objectSignal(inputs?.collider, 'force'))
      return (
        <Select
          className={s.fieldSelect}
          disabled
          ariaLabel={title}
          dataSetting={c.id}
          dataTip="The connected Collider supplies its own obstacle or bounds settings"
          value={v}
          options={[{ value: v, label: 'From Collider' }]}
          onChange={() => {}}
        />
      );
    if (c.type === 'text')
      return <TextField locked={group.lock} value={v} title={c.title} change={(v) => change(c.id, v)} />;
    if (c.type === 'color')
      return (
        <LiveColor
          data-setting={c.id}

          disabled={group.lock}
          value={String(v)}
          aria-label={title}
          set={(hex) => change(c.id, hex)}
        />
      );
    let choices: (readonly [string, string])[] = c.options?.map((o) => [o, o]) ?? [];
    if (c.type === 'property') {
      choices = layer ? channelsFor(layer) : [];
      if (layer && ref)
        choices.unshift(['', `Ref · ${choices.find(([key]) => key === ref.channel)?.[1] || 'Property'}`]);
      else if (layer && !v) v = defaultChannel(layer);
      if (!choices.some(([key]) => key === v)) {
        choices.unshift(['', layer ? 'Choose property…' : 'Property']);
        v = '';
      }
    } else if (c.type === 'colorTarget')
      choices = [
        ['fill', 'Fill'],
        ['strokeColor', 'Stroke'],
        ...(layer?.fx
          .filter((fx) => ['tint', 'shadow', 'glow'].includes(fx.type))
          .map((fx) => [fx.id, fx.type + ' color'] as const) ?? []),
      ];
    const options = c.type === 'property' ? optionLabels(v || ref?.channel || '') : undefined;
    const indices = options?.map((name, i) => `${i}: ${name || 'None'}`).join(' · ');
    return (
      <Select
        className={s.fieldSelect}
        dataTip={indices || undefined}
        dataSetting={c.id}
        value={v}
        ariaLabel={title}
        disabled={group.lock || (c.type === 'property' && !layer)}
        onChange={(x) => change(c.id, x)}
        options={choices.map(([key, label]) => ({ value: key, label }))}
      />
    );
  }
  /** Layer/group picker writing this port's own setting (component slots and
   * layer-group slots; plain `layer` ports keep the shared values.layer). */
  function layerPortChoice(p: Port, groupsOnly: boolean) {
    const available = groupsOnly ? members.filter((l) => l.type === 'group') : members;
    const member = available.find((l) => l.id === String(values[p.id] ?? p.initial ?? ''));
    return (
      <div className={s.layerSelect}>
        <Icon
          name={member?.icon || (member ? types[member.type][1] : groupsOnly ? 'Folder' : 'Layers')}
          size={13}
        />
        <Select
          className={s.fieldSelect}
          ariaLabel={`${spec.title} · ${p.title}`}
          dataSetting={p.id}
          value={member?.id || ''}
          disabled={group.lock || !available.length}
          onChange={(v) => change(p.id, v)}
          options={[
            ...(!member
              ? [
                  {
                    value: '',
                    label: available.length
                      ? groupsOnly
                        ? 'Choose group…'
                        : 'Choose layer…'
                      : groupsOnly
                        ? 'No groups in layer'
                        : 'No member layers',
                  },
                ]
              : []),
            ...available.map((l) => ({ value: l.id, label: groupsOnly ? layerPathLabel(members, l) : l.name })),
          ]}
        />
      </div>
    );
  }
  function inlet(p: Port, labeled = false) {
    const index = Number(inputs?.[p.id]);
    const name =
      subcategoryFor(n.kind) === '2D Rig' && ['joint', 'parent', 'follow'].includes(p.id)
        ? asRig(inputs?.rig)?.skeleton.bones[Math.round(index)]?.name
        : undefined;
    if (n.kind === 'component' && p.type === 'layer') {
      if (connected(p.id))
        return (
          <>
            <span>{p.title}</span>
            <small>{members.find((m) => m.id === asRef(inputs?.[p.id])?.id)?.name ?? 'Layer'}</small>
          </>
        );
      return (
        <Select
          className={s.fieldSelect}
          disabled={group.lock}
          ariaLabel={`${spec.title} · ${p.title}`}
          dataSetting={p.id}
          value={String(values[p.id] ?? p.initial ?? '')}
          onChange={(x) => change(p.id, x)}
          options={[
            { value: '', label: `${p.title}…` },
            ...members.map((l) => ({ value: l.id, label: l.name })),
          ]}
        />
      );
    }
    if (n.kind === 'relay')
      return (
        <span>
          {p.title} · {p.type}
        </span>
      );
    if (connected(p.id))
      return p.type === 'layer' ? (
        <div className={s.linkedLayer}>
          <Icon name={layer?.icon || (layer ? types[layer.type][1] : 'Layers')} size={13} />
          <span>{layer?.name || 'Layer'}</span>
          <Icon name="Link2" size={12} />
        </div>
      ) : (
        <>
          <span>{p.title}</span>
          <small className={p.type === 'color' ? s.linkedColor : undefined}>
            {p.type === 'color' && <i style={{ backgroundColor: String(inputs?.[p.id] ?? 'transparent') }} />}
            {asRef(inputs?.[p.id])
              ? (members.find((l) => l.id === asRef(inputs?.[p.id])?.id)?.name ?? 'Layer')
              : name
                ? `${Math.round(index)}: ${name}`
                : display(inputs?.[p.id])}
          </small>
        </>
      );
    if (p.type === 'layer' && (p.slot === 'layerGroup' || p.id !== 'layer'))
      return layerPortChoice(p, p.slot === 'layerGroup');
    if (p.type === 'layer') return layerChoice(p, labeled);
    if (labeled && subcategoryFor(n.kind) === '2D Rig') {
      const inputRig = asRig(inputs?.rig),
        r = inputRig?.skeleton;
      const role = probeRoles(n).find((t) => t === p.id),
        selectedJoint = Math.round(Number(inputs?.joint ?? -1));
      const optional = p.id === 'parent' || p.id === 'follow',
        index =
          p.id === 'view' && r
            ? ['Shared', ...(r.views?.map((t) => t.name) ?? [])]
            : p.id === 'pose'
              ? r?.poses?.map((t) => t.name)
              : p.id === 'expression'
                ? expressions
                : ['joint', 'parent', 'follow'].includes(p.id) && r
                  ? [
                      ...(optional ? [p.id === 'follow' ? 'Rig plane' : 'Root'] : []),
                      ...r.bones.map((t) => t.name),
                    ]
                  : undefined;
      if (index?.length)
        return (
          <>
            <span>{p.title}</span>
            <Select
              className={`${s.fieldSelect} ${s.indexChoice}`}
              dataSetting={p.id}
              disabled={group.lock}
              value={String(values[p.id] ?? '')}
              ariaLabel={`${spec.title} · ${p.title}`}
              onChange={(x) => change(p.id, +x)}
              options={[
                ...(index[Number(values[p.id]) + Number(optional)] === undefined
                  ? [
                      {
                        value: String(values[p.id]),
                        label: `Unavailable · ${values[p.id]}`,
                        disabled: true,
                      },
                    ]
                  : []),
                ...index.map((t, i) => ({
                  value: String(i - Number(optional)),
                  label: `${i - Number(optional)}: ${t}`,
                  disabled: !!role && !selectable(n, role, i - Number(optional), inputRig, selectedJoint),
                })),
              ]}
            />
          </>
        );
    }
    if (labeled && (spec.category.startsWith('3D') || subcategoryFor(n.kind) === '3D Rig')) {
      const named = indexChoices(n, p.id, inputs, layer);
      if (named)
        return (
          <>
            <span>{p.title}</span>
            <Select
              className={`${s.fieldSelect} ${s.indexChoice}`}
              dataSetting={p.id}
              disabled={group.lock}
              value={String(values[p.id] ?? '')}
              ariaLabel={`${spec.title} · ${p.title}`}
              onChange={(x) => change(p.id, +x)}
              options={named.map(({ index, label }) => ({ value: String(index), label }))}
            />
          </>
        );
    }
    if (
      (p.type === 'text' || p.type === 'points' || p.type === 'table') &&
      (typeof p.initial === 'string' || p.slot === 'string')
    )
      return (
        <div className={s.drawingText}>
          <span>{p.title}</span>
          <TextField
            setting={p.id}
            locked={group.lock}
            title={`${spec.title} · ${p.title}`}
            value={String(values[p.id] ?? p.initial ?? '')}
            change={(v) => change(p.id, v)}
          />
        </div>
      );
    if (
      (ink ||
        isDrawing(kind) ||
        spec.category === 'Material' ||
        n.component) &&
      p.type === 'color' &&
      p.initial !== undefined
    )
      return (
        <PaintColor
          id={p.id}
          title={`${spec.title} · ${p.title}`}
          label={p.title}
          value={String(values[p.id] ?? p.initial)}
          locked={group.lock}
          onChange={(v) => change(p.id, v)}
        />
      );
    if (p.type === 'color' && p.initial !== undefined)
      return (
        <>
          <span>{p.title}</span>
          <LiveColor
            data-setting={p.id}

            disabled={group.lock}
            aria-label={`${spec.title} · ${p.title}`}
            value={String(values[p.id] ?? p.initial)}
            set={(hex) => change(p.id, hex)}
          />
        </>
      );
    if (p.type === 'boolean')
      return (
        <span className={s.check}>
          <Checkbox
            dataSetting={p.id}
            ariaLabel={`${spec.title} · ${p.title}`}
            checked={!!(values[p.id] ?? p.initial)}
            disabled={group.lock}
            onChange={(x) => change(p.id, Number(x))}
          >
            {p.title}
          </Checkbox>
        </span>
      );
    if ((p.type === 'vec2' || p.type === 'vec3') && p.axes) {
      const axes = p.type === 'vec2' ? ['X', 'Y'] : ['X', 'Y', 'Z'];
      const baseUnit = inferredUnit(p),
        shown = shownUnit(values, p.id);
      return (
        <div className={s.vecField}>
          <span>{p.title}</span>
          <UnitSelect n={n} p={p} change={change} locked={group.lock} />
          {axes.map((axis, i) => (
            <label key={axis} className={s.vecAxis}>
              <b>{axis}</b>
              <TextInput
                inputMode="decimal"
                dataSetting={p.id + axis}
                ariaLabel={`${spec.title} · ${p.title} ${axis}`}
                disabled={group.lock}
                value={String(toDisplayUnit(Number(values[p.id + axis] ?? p.axes?.[i] ?? 0), baseUnit, shown))}
                onChange={(v) => {
                  const next = Number(v);
                  change(p.id + axis, Number.isFinite(next) ? fromDisplayUnit(next, baseUnit, shown) : 0);
                  (document.activeElement as HTMLElement | null)?.blur();
                }}
              />
            </label>
          ))}
        </div>
      );
    }
    if ((p.type === 'enum' || p.type === 'menu') && p.options?.length) {
      const picked = String(values[p.id] ?? p.initial ?? p.options[0]);
      if (p.id === 'font' || p.id === 'profile' || p.id === 'nib')
        return (
          <>
            <span>{p.title}</span>
            {p.id === 'font' ? (
              <FontPicker
                className={s.fieldSelect}
                ariaLabel={`${spec.title} · ${p.title}`}
                value={picked}
                disabled={group.lock}
                options={p.options}
                onChange={(x) => change(p.id, x)}
              />
            ) : p.id === 'profile' ? (
              <BrushPicker
                className={s.fieldSelect}
                ariaLabel={`${spec.title} · ${p.title}`}
                value={picked as Tip}
                disabled={group.lock}
                onChange={(x) => change(p.id, x)}
              />
            ) : (
              <NibPicker
                className={s.fieldSelect}
                ariaLabel={`${spec.title} · ${p.title}`}
                value={picked as Nib}
                disabled={group.lock}
                onChange={(x) => change(p.id, x)}
              />
            )}
          </>
        );
      return (
        <>
          <span>{p.title}</span>
          <Select
            className={`${s.fieldSelect} ${s.indexChoice}`}
            dataSetting={p.id}
            disabled={group.lock}
            value={picked}
            ariaLabel={`${spec.title} · ${p.title}`}
            onChange={(x) => change(p.id, x)}
            options={p.options.map((o) => ({ value: o, label: o }))}
          />
        </>
      );
    }
    if (p.type === 'collection' && !connected(p.id)) {
      const ids = String(values[p.id] ?? p.initial ?? '').split(',').filter(Boolean);
      const picked = members.filter((m) => ids.includes(m.id));
      return (
        <>
          <span>{p.title}</span>
          <button
            type="button"
            className={s.collectionPick}
            disabled={group.lock}
            aria-label={`${spec.title} · ${p.title}: ${ids.length} layers linked — choose layers`}
            onClick={(e) => {
              pop(
                e.currentTarget,
                <CollectionList
                  title={p.title}
                  members={members}
                  ids={ids}
                  onChange={(csv) => change(p.id, csv)}
                />,
                250
              );
            }}
          >
            <Icon name="Layers" size={12} /> {ids.length} layer{ids.length === 1 ? '' : 's'} linked
            {picked.length ? ` · ${picked.map((l) => l.name).join(', ')}` : ''}
          </button>
        </>
      );
    }
    if (p.type === 'list')
      return (
        <div className={s.drawingText}>
          <span>{p.title}</span>
          <TextArea
            dataSetting={p.id}
            ariaLabel={`${spec.title} · ${p.title}`}
            disabled={group.lock}
            rows={3}
            value={String(values[p.id] ?? p.initial ?? '')}
            onChange={(v) => change(p.id, v)}
          />
        </div>
      );
    if (n.kind === 'set' && p.id === 'value' && String(values.key ?? '') === 'nodeFont') {
      const fonts = availableFonts();
      const idx = clamp(Math.round(Number(values[p.id] ?? p.initial ?? 0)), 0, Math.max(0, fonts.length - 1));
      return (
        <>
          <span>{p.title}</span>
          <FontPicker
            className={s.fieldSelect}
            ariaLabel={`${spec.title} · ${p.title}`}
            value={fonts[idx] ?? fonts[0]}
            disabled={group.lock}
            onChange={(name) => {
              const i = availableFonts().indexOf(name);
              if (i >= 0) change(p.id, i);
            }}
          />
        </>
      );
    }
    if (p.initial !== undefined) return <ValueField port={p} n={n} group={group} change={change} />;
    if (n.kind === 'set' && p.id === 'value')
      return (
        <>
          <span>Value</span>
          <button
            type="button"
            className={s.quick}
            disabled={group.lock}
            onClick={() => props.onQuickValue(n)}
          >
            <Icon name="Plus" size={11} />
            Value
          </button>
        </>
      );
    return (
      <>
        <span>{p.title}</span>
        {(p.id === 'time' || p.id === 'frame') && (
          <small>
            <Icon name="Timer" size={11} />
            {display(inputs?.[p.id])}
          </small>
        )}
      </>
    );
  }
  return {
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
    dynMeta,
    dynCount,
    dynMax: MAX_DYNAMIC_INPUTS,
    isDynamicExtra,
    addDynamicInput,
    removeDynamicInput,
    fieldOps: n.fieldOps ?? [],
    addFieldOp,
    updateFieldOp,
    removeFieldOp,
  };
}

/** Standalone gizmo widget (pad/dial with keyframe diamonds) for embedding a
 * gizmo node's controls outside its own card — the inspector's Gizmos
 * section and the graph-level gizmo list. */
export function GizmoControl(props: FieldProps) {
  const { control, spec } = nodeFields(props);
  const pose = spec.controls.find((c) => c.id === 'pose');
  return pose ? <>{control(pose)}</> : null;
}
