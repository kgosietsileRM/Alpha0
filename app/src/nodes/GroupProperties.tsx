import { LiveColor, useParameter } from '@/components/LiveFields';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { closePop, pop, say } from '@/app/overlays';
import { confirmDialog } from '@/components/Fields';
import { Icon, styleVars, tip } from '@/components/controls';
import { copy } from '@/model/math';
import type { Layer } from '@/model/types';
import { workingProject } from '@/state/editor';
import type { GraphEdit } from './Board';
import { categories, portColors, specFor } from './catalog';
import { compatible, connect } from './graph';
import {
  appendSlot,
  boundarySide,
  ends,
  exposeSlot,
  portLimit,
  removeSlot,
  retypeSlot,
  slotFlavours,
  slotKindNames,
  slotKindType,
  slotKinds,
  slotNames,
  slotWire,
  terminal,
  typeConflict,
  type End,
} from './groupSlots';
import { uses, nodeName } from './modules';
import { socketShapeNames, socketShapes } from './schema';
import type { Directory } from './Subgraph';
import type { GraphNode, NodeType, Port, PortType, Setting, SlotKind } from './types';
import s from './GroupProperties.module.css';
import { Checkbox, Select, TextArea, TextInput } from '@/components/FormControls';

const kinds = Object.keys(slotNames) as PortType[];
/** Picker entries: the ten named slot flavours first, then plain wire types. */
const slotEntries: { label: string; type: PortType; slot?: SlotKind }[] = [
  ...slotKinds.map((slot) => ({ label: slotKindNames[slot], type: slotKindType[slot], slot })),
  ...kinds
    .filter((t) => !Object.values(slotKindType).includes(t))
    .map((t) => ({ label: slotNames[t], type: t })),
];
const label = (side: End) => (side === 'inputs' ? 'input' : 'output');
const cardTitle = (side: End) => (side === 'inputs' ? 'Group Input' : 'Group Output');
const icon = (side: End) => (side === 'inputs' ? 'ArrowRightToLine' : 'ArrowUpRight');
type ActiveSlot = { side: End; id: string; rename?: boolean };

/** All ways of adding a slot, including a drag to the hollow socket, share
 * this transaction. In particular a failed connection can't leave a slot. */
export function useGroupTools(
  dir: Directory,
  edit: GraphEdit,
  select: (ids: string[]) => void,
  open: () => void
) {
  const [active, setActive] = useState<ActiveSlot>();
  const { scope, group } = dir;
  const locked = !!group.lock;
  // Memoized so the tools prop does not bust NodeCard memoization on every
  // editor render; refreshes only when the definition, lock, active slot
  // or (stable) callbacks change.
  return useMemo(() => {
    if (!scope) return;
    const t = scope,
      locked = !!group.lock;
    function change(fn: (d: NodeType) => void, redraw = true) {
      if (locked) return false;
      const current = workingProject().nodeTypes?.find((d) => d.id === t.id);
      if (!current) return false;
      try {
        // The field that just blurred may already have committed another edit.
        const draft = copy(current);
        fn(draft);
        edit(() => Object.assign(current, draft), redraw);
        return workingProject().nodeTypes?.some((d) => d === current) ?? false;
      } catch (e) {
        say(e instanceof Error ? e.message : 'Could not edit group', 'Info');
        return false;
      }
    }
    function inspect(side: End, id?: string) {
      select([terminal(t.body, side).id]);
      setActive(id ? { side, id } : undefined);
      open();
    }
    function add(side: End, at: HTMLElement, card = false) {
      if (locked) return;
      if (t[side].length >= portLimit) return say(`Use up to ${portLimit} ${side} per group`, 'Info');
      const choose = (type: PortType, slot?: SlotKind) => {
        closePop();
        let id = '';
        if (
          !change((d) => {
            id = appendSlot(d, side, type, slot).id;
          })
        )
          return;
        if (card) select([terminal(t.body, side).id]);
        setActive({ side, id, rename: true });
        open();
      };
      pop(
        at,
        <div className={s.picker} data-slot-picker={side}>
          <strong>
            <Icon name={icon(side)} size={14} />
            Add {label(side)} slot
          </strong>
          <div>
            <strong className={s.pickerGroup}>Slots</strong>
            {slotEntries.map((entry) => (
              <button
                role="menuitem"
                type="button"
                data-slot-type={entry.type}
                data-slot-kind={entry.slot}
                key={entry.slot ?? entry.type}
                onClick={() => choose(entry.type, entry.slot)}
              >
                <i style={{ backgroundColor: portColors[entry.type] }} />
                {entry.label}
              </button>
            ))}
          </div>
        </div>,
        250
      );
    }
    function expose(side: End, node: string, port: string) {
      let id = '';
      if (
        !change((d) => {
          id = exposeSlot(d, side, node, port).id;
        })
      )
        return;
      select([terminal(t.body, side).id]);
      setActive({ side, id });
    }
    function properties() {
      setActive(undefined);
      select([]);
      open();
    }
    return { t, locked, change, active, setActive, add, expose, inspect, properties };
  }, [scope, locked, active, edit, select, open]);
}
export type GroupTools = NonNullable<ReturnType<typeof useGroupTools>>;

/** Commit once, not once per character. Tab and clicks commit. Escape cancels
 * only the field rather than accidentally leaving a nested group. */
function Text({
  value,
  title,
  name,
  max = 64,
  empty = false,
  hint,
  number = false,
  live = false,
  multiline = false,
  disabled = false,
  onSave,
}: {
  value: string;
  title: string;
  name?: string;
  max?: number;
  empty?: boolean;
  hint?: string;
  number?: boolean;
  live?: boolean;
  multiline?: boolean;
  disabled?: boolean;
  onSave: (v: string) => void;
}) {
  const [draft, set] = useState<string>();
  const cancel = useRef(false),
    edit = useParameter();
  const valid = (v: string) => (empty || v.length > 0) && (!number || Number.isFinite(+v));
  const onChange = (raw: string) => {
      const v = raw.trim();
      set(raw);
      if (live && v !== value && valid(v)) edit.preview(() => onSave(v));
    },
    onBlur = (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const txt = e.currentTarget.value.trim();
      if (live) {
        if (cancel.current || !valid(txt)) edit.cancel();
        else edit.finish();
      } else if (!cancel.current && txt !== value && valid(txt)) onSave(txt);
      cancel.current = false;
      set(undefined);
    },
    onKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (
        e.nativeEvent.isComposing ||
        (e.key !== 'Enter' && e.key !== 'Escape') ||
        (multiline && e.key === 'Enter' && e.shiftKey)
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      cancel.current = e.key === 'Escape';
      e.currentTarget.blur();
    };
  return multiline ? (
    <TextArea
      rows={2}
      disabled={disabled}
      data-live-field={live ? '' : undefined}
      name={name}
      ariaLabel={title}
      placeholder={hint}
      value={draft ?? value}
      maxLength={max}
      onChange={onChange}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    />
  ) : (
    <TextInput
      disabled={disabled}
      type={number ? 'number' : 'text'}
      step={number ? 'any' : undefined}
      data-live-field={live ? '' : undefined}
      name={name}
      ariaLabel={title}
      placeholder={hint}
      value={draft ?? value}
      maxLength={max}
      onChange={onChange}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    />
  );
}
function Identity({ tools }: { tools: GroupTools }) {
  const { t, change } = tools;
  const [other, setOther] = useState(false);
  const project = workingProject();
  const options = [
    ...new Set(['Custom', ...Object.keys(categories), ...(project.nodeTypes ?? []).map((d) => d.category)]),
  ];
  const count = uses(project).reduce((a, g) => a + g.nodes.filter((n) => n.component?.id === t.id).length, 0);
  const frozen = !!t.exported;
  return (
    <section className={s.meta}>
      <div className={s.shared}>
        <Icon name="Component" size={14} />
        Custom node<small>{count} linked</small>
        {frozen && <small>Exported — metadata locked</small>}
      </div>
      <label>
        <span>Name</span>
        <Text
          title="Node name"
          name="title"
          disabled={frozen}
          value={t.name}
          onSave={(v) =>
            change((d) => {
              d.name = v;
            }, false)
          }
        />
      </label>
      <label>
        <span>Category</span>
        <Select
          className={s.fieldSelect}
          name="section"
          disabled={frozen}
          ariaLabel="Add Node category"
          value={other ? '' : t.category}
          onChange={(v) => {
            setOther(!v);
            if (v)
              change((d) => {
                d.category = v;
              }, false);
          }}
          options={[
            ...options.map((o) => ({ value: o, label: o })),
            { value: '', label: 'New category…' },
          ]}
        />
      </label>
      {other && (
        <label>
          <span>New</span>
          <Text
            title="Category name"
            name="category"
            hint="My tools"
            max={32}
            value=""
            onSave={(v) => {
              change((d) => {
                d.category = v;
              }, false);
              setOther(false);
            }}
          />
        </label>
      )}
      <label>
        <span>Subcategory</span>
        <Text
          title="Node subcategory"
          name="subcategory"
          max={32}
          empty
          disabled={frozen}
          hint="Optional, e.g. Stylize"
          value={t.subcategory ?? ''}
          onSave={(v) =>
            change((d) => {
              if (v) d.subcategory = v;
              else delete d.subcategory;
            }, false)
          }
        />
      </label>
      <label className={s.description}>
        <span>Description</span>
        <Text
          title="Node description"
          name="description"
          max={420}
          multiline
          empty
          hint="Shown in Add Node"
          disabled={frozen}
          value={t.description}
          onSave={(v) =>
            change((d) => {
              d.description = v;
            }, false)
          }
        />
      </label>
      <label>
        <span>Color</span>
        <LiveColor
          aria-label="Node color"
          disabled={frozen}
          value={t.color ?? '#61549b'}
          set={(hex) => {
            if (!frozen)
              change((d) => {
                d.color = hex;
              }, false);
          }}
        />
        <span className={s.swatches}>
          {['#61549b', '#3f7fbf', '#2f9e6e', '#d97706', '#b0413e', '#0e9594', '#9333a6', '#64748b'].map(
            (hex) => (
              <button
                key={hex}
                type="button"
                className={s.swatch}
                style={{ background: hex }}
                aria-label={'Node color ' + hex}
                aria-pressed={(t.color ?? '#61549b') === hex}
                disabled={frozen}
                onClick={() => {
                  if (!frozen)
                    change((d) => {
                      d.color = hex;
                    }, false);
                }}
              />
            ),
          )}
        </span>
      </label>
      <label>
        <span>Default width</span>
        <Text
          title="Node default width"
          name="width"
          number
          empty
          disabled={frozen}
          hint="Auto"
          value={t.width ? String(t.width) : ''}
          onSave={(v) =>
            change((d) => {
              const n = +v;
              if (v && Number.isFinite(n)) d.width = Math.max(120, Math.min(800, Math.round(n)));
              else delete d.width;
            }, false)
          }
        />
      </label>
      <label>
        <span>Show in library</span>
        <Checkbox
          ariaLabel="Show in node library"
          disabled={frozen}
          checked={!t.hidden}
          onChange={(v) =>
            change((d) => {
              if (v) delete d.hidden;
              else d.hidden = true;
            }, false)
          }
        />
      </label>
      <details className={s.description}>
        <summary>Developer metadata</summary>
        {(['author', 'version', 'license', 'website', 'tags', 'dependencies', 'compatibility'] as const).map(
          (field) => (
            <label key={field}>
              <span>{field[0].toUpperCase() + field.slice(1)}</span>
              <Text
                title={'Node ' + field}
                name={'metadata-' + field}
                disabled={frozen}
                max={500}
                empty
                value={t.metadata?.[field] ?? ''}
                onSave={(v) =>
                  change((d) => {
                    (d.metadata ??= {})[field] = v;
                  }, false)
                }
              />
            </label>
          )
        )}
      </details>
    </section>
  );
}
function DefaultValue({
  p,
  members,
  set,
  axes,
}: {
  p: Port;
  members: Layer[];
  set: (v: Setting | undefined) => void;
  axes?: (a: number[]) => void;
}) {
  const name = 'Default for ' + p.title;
  if (p.type === 'layer')
    return (
      <Select
        ariaLabel={name}
        value={String(p.initial ?? '')}
        onChange={set}
        options={[
          { value: '', label: 'None' },
          ...members.map((l) => ({ value: l.id, label: l.name })),
        ]}
      />
    );
  if (p.type === 'boolean')
    return (
      <Checkbox ariaLabel={name} checked={!!p.initial} onChange={(v) => set(Number(v))} />
    );
  if (p.type === 'color')
    return <LiveColor aria-label={name} value={String(p.initial ?? '#ffffff')} set={(hex) => set(hex)} />;
  if (p.type === 'enum' || p.type === 'menu')
    return (
      <Select
        ariaLabel={name}
        value={String(p.initial ?? p.options?.[0] ?? '')}
        onChange={set}
        options={(p.options ?? []).map((o) => ({ value: o, label: o }))}
      />
    );
  if (p.type === 'list')
    return <Text live title={name} max={4096} empty multiline value={String(p.initial ?? '')} onSave={set} />;
  if ((p.type === 'vec2' || p.type === 'vec3') && axes) {
    const count = p.type === 'vec2' ? 2 : 3,
      cur = Array.from({ length: count }, (_, i) => p.axes?.[i] ?? 0);
    return (
      <span>
        {cur.map((v, i) => (
          <Text
            key={i}
            title={`${name} ${'XYZ'[i]}`}
            number
            live
            empty
            hint="0"
            value={v === 0 ? '' : String(v)}
            onSave={(raw) => {
              const next = [...cur];
              next[i] = raw && Number.isFinite(+raw) ? +raw : 0;
              axes(next);
            }}
          />
        ))}
      </span>
    );
  }
  if (p.type === 'text')
    return <Text live title={name} max={4096} empty value={String(p.initial ?? '')} onSave={set} />;
  return (
    <Text
      title={name}
      value={String(p.initial ?? '')}
      empty
      number
      live
      hint="Auto"
      onSave={(v) => {
        if (!v) set(undefined);
        else if (Number.isFinite(+v)) set(Math.max(-1e7, Math.min(1e7, +v)));
      }}
    />
  );
}
interface SlotProps {
  tools: GroupTools;
  side: End;
  p: Port;
  members: Layer[];
  index: number;
}
function Details({ tools, side, p, members, index }: SlotProps) {
  const { t, change } = tools,
    g = t.body,
    input = side === 'inputs';
  const boundary = terminal(g, side);
  const name = `Public ${label(side)} ${index + 1}`;
  const update = (f: (q: Port) => void) => change((d) => f(d[side].find((q) => q.id === p.id)!));
  const links = g.links.filter((w) =>
    input ? w.from === boundary.id && w.output === p.id : w.to === boundary.id && w.input === p.id
  );
  const options = g.nodes.flatMap((n, i) =>
    n.id === boundary.id
      ? []
      : specFor(n)[side].flatMap((pin) => {
          if (input ? !compatible(p.type, pin.type) : !compatible(pin.type, p.type)) return [];
          const occupied = input && g.links.some((w) => w.to === n.id && w.input === pin.id);
          const linked = links.some((w) =>
            input ? w.to === n.id && w.input === pin.id : w.from === n.id && w.output === pin.id
          );
          return [{ id: n.id, port: pin.id, name: `${nodeName(n)} · ${pin.title}`, i, occupied, linked }];
        })
  );
  function rangeEnd(idx: 0 | 1, v: string) {
    update((q) => {
      const n = v === '' ? undefined : +v;
      if (n !== undefined && !Number.isFinite(n)) return;
      const lo = idx === 0 ? n : q.range?.[0],
        hi = idx === 1 ? n : q.range?.[1];
      if (lo === undefined && hi === undefined) delete q.range;
      else q.range = [lo ?? -1e7, hi ?? 1e7, q.range?.[2] ?? false];
      if (q.range && q.range[0] > q.range[1]) {
        const swap = q.range[0];
        q.range = [q.range[1], swap, q.range[2]];
      }
    });
  }
  function join(j: number) {
    const a = options[j];
    if (!a) return;
    change((d) => {
      const issue = connect(d.body, slotWire(d, side, p.id, a.id, a.port));
      if (issue) throw Error(issue);
    });
  }
  return (
    <div className={s.details}>
      <label>
        <span>Type</span>
        <Select
          className={s.fieldSelect}
          value={p.type}
          ariaLabel={name + ' type'}
          onChange={(v) => {
            const type = v as PortType;
            const why = typeConflict(t, side, p.id, type, uses(workingProject()));
            if (why) say(why, 'Info');
            else update((q) => retypeSlot(q, side, type));
          }}
          options={kinds.map((k) => ({ value: k, label: slotNames[k] }))}
        />
      </label>
      <label>
        <span>Section header</span>
        <TextInput
          value={p.section ?? ''}
          placeholder="Optional divider / accordion title"
          ariaLabel={name + ' section'}
          onChange={(v) => update((q) => { q.section = v || undefined; })}
        />
      </label>
      <label>
        <span>Description</span>
        <TextInput
          value={p.description ?? ''}
          maxLength={256}
          placeholder="Help shown on the socket…"
          ariaLabel={name + ' description'}
          onChange={(v) => update((q) => { q.description = v || undefined; })}
        />
      </label>
      <label>
        <span>Socket shape</span>
        <Select
          className={s.fieldSelect}
          value={p.shape ?? ''}
          ariaLabel={name + ' shape'}
          onChange={(v) =>
            update((q) => {
              if (v) q.shape = v as Port['shape'];
              else delete q.shape;
            })
          }
          options={[
            { value: '', label: 'Auto by type' },
            ...socketShapes.map((sh) => ({ value: sh, label: socketShapeNames[sh] })),
          ]}
        />
      </label>
      {(p.type === 'enum' || p.type === 'menu') && (
        <label>
          <span>Options (comma separated)</span>
          <TextInput
            value={(p.options ?? []).join(', ')}
            placeholder="Option A, Option B"
            ariaLabel={name + ' options'}
            onChange={(v) =>
              update((q) => {
                q.options = v.split(',').map((s) => s.trim()).filter(Boolean);
              })
            }
          />
        </label>
      )}
      {slotFlavours[p.type] && (
        <label>
          <span>Slot kind</span>
          <Select
            className={s.fieldSelect}
            value={p.slot ?? ''}
            ariaLabel={name + ' slot kind'}
            onChange={(v) =>
              update((q) => {
                if (v) q.slot = v as SlotKind;
                else delete q.slot;
              })
            }
            options={slotFlavours[p.type]!.map(([v, l]) => ({ value: v, label: l }))}
          />
        </label>
      )}
      {(p.type === 'value' || p.type === 'vec2' || p.type === 'vec3') && (
        <label>
          <span>Sub type / unit</span>
          <TextInput
            value={p.unit ?? ''}
            placeholder="%, °, mm, custom…"
            ariaLabel={name + ' sub type'}
            onChange={(v) => update((q) => { q.unit = v || undefined; })}
          />
        </label>
      )}
      {(p.type === 'value' || p.type === 'field') && (
        <>
          <label>
            <span>Min</span>
            <Text
              title={name + ' minimum'}
              name="min"
              number
              live
              empty
              hint="No minimum"
              value={p.range ? String(p.range[0]) : ''}
              onSave={(v) => rangeEnd(0, v)}
            />
          </label>
          <label>
            <span>Max</span>
            <Text
              title={name + ' maximum'}
              name="max"
              number
              live
              empty
              hint="No maximum"
              value={p.range ? String(p.range[1]) : ''}
              onSave={(v) => rangeEnd(1, v)}
            />
          </label>
          <label>
            <span>Step</span>
            <Text
              title={name + ' step'}
              name="step"
              number
              live
              empty
              hint="Drag / arrow increment"
              value={p.step !== undefined ? String(p.step) : ''}
              onSave={(v) =>
                update((q) => {
                  const n = +v;
                  if (v && Number.isFinite(n) && n > 0) q.step = n;
                  else delete q.step;
                })
              }
            />
          </label>
        </>
      )}
      {p.type === 'field' && (
        <label>
          <span>Default attribute</span>
          <TextInput
            value={p.defaultAttribute ?? ''}
            placeholder="Attribute read when unwired (e.g. weight)"
            ariaLabel={name + ' default attribute'}
            onChange={(v) =>
              update((q) => {
                q.defaultAttribute = v.replace(/\s+/g, '') || undefined;
              })
            }
          />
        </label>
      )}
      {input && ['value', 'boolean', 'color', 'field', 'layer', 'text', 'enum', 'menu', 'vec2', 'vec3', 'list'].includes(p.type) && (
        <label>
          <span>Default</span>
          <DefaultValue
            p={p}
            members={members}
            axes={(a) => update((q) => { q.axes = a; })}
            set={(v) =>
              update((q) => {
                if (v === undefined) delete q.initial;
                else q.initial = v;
              })
            }
          />
        </label>
      )}
      <label>
        <span>{input ? 'Feeds' : 'Source'}</span>
        <Select
          className={s.fieldSelect}
          value=""
          ariaLabel={`Connect ${label(side)} ${p.title}`}
          onChange={(v) => join(+v)}
          options={[
            {
              value: '',
              label: options.some((a) => !a.linked)
                ? input
                  ? 'Connect to…'
                  : links.length
                    ? 'Replace source…'
                    : 'Choose source…'
                : links.length
                  ? 'Connected'
                  : 'No matching pins',
              disabled: true,
            },
            ...options.map((a, j) => ({ value: String(j), label: `${a.i + 1} · ${a.name}`, disabled: a.linked })),
          ]}
        />
      </label>
      {options.map(
        (a, j) =>
          a.linked && (
            <div key={j} className={s.connection}>
              <Icon name="Link2" size={13} />
              <span>{a.name}</span>
              <button
                type="button"
                {...tip(`Disconnect ${a.name}`)}
                onClick={() =>
                  change((d) => {
                    d.body.links = d.body.links.filter((w) =>
                      input
                        ? !(w.to === a.id && w.input === a.port)
                        : !(w.to === boundary.id && w.input === p.id)
                    );
                  })
                }
              >
                <Icon name="Unlink" size={12} />
              </button>
            </div>
          )
      )}
    </div>
  );
}
function SlotRow(props: SlotProps) {
  const { tools, side, p, index } = props;
  const { t, active, setActive, change } = tools;
  const expanded = active?.side === side && active.id === p.id;
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!expanded || !ref.current) return;
    if (active?.rename) {
      const field = ref.current.querySelector('input');
      field?.focus({ preventScroll: true });
      field?.select();
    }
    ref.current.scrollIntoView({ block: 'nearest' });
  }, [active, expanded]);
  const name = `Public ${label(side)} ${index + 1}`;
  const count = t[side].length;
  function move(delta: number) {
    change((d) => {
      const list = d[side],
        i = list.findIndex((q) => q.id === p.id);
      list.splice(i + delta, 0, ...list.splice(i, 1));
    }, false);
  }
  function remove() {
    const id = terminal(t.body, side).id,
      input = side === 'inputs';
    const inUse =
      t.body.links.some((w) =>
        input ? w.from === id && w.output === p.id : w.to === id && w.input === p.id
      ) ||
      uses(workingProject()).some((g) =>
        g.nodes.some(
          (n) =>
            n.component?.id === t.id &&
            ((input && n.values[p.id] !== undefined) ||
              g.links.some((w) =>
                input ? w.to === n.id && w.input === p.id : w.from === n.id && w.output === p.id
              ))
        )
      );
    const apply = () => {
      change((d) => removeSlot(d, side, p.id));
      if (expanded) setActive(undefined);
    };
    if (inUse)
      confirmDialog(
        `Remove ${label(side)} slot`,
        `Remove “${p.title}” and disconnect it inside this group and on all linked instances?`,
        'Remove slot',
        apply
      );
    else apply();
  }
  return (
    <div
      ref={ref}
      className={s.item}
      data-public-port={p.id}
      data-active={expanded || undefined}
      style={styleVars({ '--pin': portColors[p.type] })}
    >
      <div className={s.row}>
        <button
          type="button"
          className={s.type}
          aria-expanded={expanded}
          {...tip(`Edit ${label(side)} ${index + 1} · ${slotNames[p.type]}`)}
          onClick={() => setActive(expanded ? undefined : { side, id: p.id })}
        >
          <Icon name={expanded ? 'ChevronDown' : 'ChevronRight'} size={13} />
          <i />
        </button>
        <Text
          value={p.title}
          title={`${name} name`}
          onSave={(v) =>
            change((d) => {
              d[side].find((q) => q.id === p.id)!.title = v;
            }, false)
          }
        />
        <button
          type="button"
          disabled={!index}
          {...tip(`Move ${label(side)} ${index + 1} up`)}
          onClick={() => move(-1)}
        >
          <Icon name="ChevronUp" size={14} />
        </button>
        <button
          type="button"
          disabled={index === count - 1}
          {...tip(`Move ${label(side)} ${index + 1} down`)}
          onClick={() => move(1)}
        >
          <Icon name="ChevronDown" size={14} />
        </button>
        <button
          type="button"
          className={s.remove}
          {...tip(`Remove ${label(side)} ${index + 1}`)}
          onClick={remove}
        >
          <Icon name="X" size={13} />
        </button>
      </div>
      {expanded && <Details {...props} />}
    </div>
  );
}
export function GroupProperties({
  tools,
  members,
  boundary,
  zoom,
}: {
  tools: GroupTools;
  members: Layer[];
  boundary?: GraphNode;
  zoom: (n: GraphNode) => void;
}) {
  const { t, locked } = tools;
  return (
    <div className={s.box} data-group-properties={t.id}>
      <fieldset disabled={locked}>
        {!boundary && <Identity tools={tools} />}
        {ends
          .filter((k) => !boundary || k === boundarySide(boundary))
          .map((side) => (
            <section key={side} className={s.ports} data-slots={side}>
              <div className={s.heading}>
                <Icon name={icon(side)} size={14} />
                <strong>{boundary ? cardTitle(side) : side === 'inputs' ? 'Inputs' : 'Outputs'}</strong>
                <small>{t[side].length}</small>
                <button
                  type="button"
                  {...tip('Focus ' + cardTitle(side))}
                  onClick={() => zoom(terminal(t.body, side))}
                >
                  <Icon name="Focus" size={13} />
                </button>
                <button
                  type="button"
                  className={s.add}
                  disabled={t[side].length >= portLimit}
                  {...tip('Add ' + label(side) + ' slot')}
                  onClick={(e) => tools.add(side, e.currentTarget)}
                >
                  <Icon name="Plus" size={15} />
                </button>
              </div>
              {t[side].map((p, index) => (
                <SlotRow key={p.id} tools={tools} side={side} members={members} p={p} index={index} />
              ))}
              {!t[side].length && (
                <button type="button" className={s.empty} onClick={(e) => tools.add(side, e.currentTarget)}>
                  <i />
                  Drag {side === 'inputs' ? 'an input' : 'an output'} to {cardTitle(side)} or use +
                </button>
              )}
            </section>
          ))}
      </fieldset>
      {boundary && (
        <button type="button" className={s.back} onClick={tools.properties}>
          <Icon name="Component" size={14} />
          Group properties
          <Icon name="ChevronRight" size={13} />
        </button>
      )}
    </div>
  );
}
