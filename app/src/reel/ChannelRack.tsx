import { usePatches, writePatches } from '@/fx/presetBank';
import { isSound, programs as studioPrograms } from '@/fx/catalog';
import { ProcessorOptions, tags, tint } from '@/fx/Families';
import { MenuItem } from '@/components/MenuItem';
import { validRack } from './guard';
import { useState, type PointerEvent } from 'react';
import { create } from 'zustand';
import { say, pop, closePop } from '@/app/overlays';
import { gesture } from '@/app/gesture';
import { Icon, tip } from '@/components/controls';
import { readLocal, storeLocal, useConfig } from '@/studio/settings';
import { countSlots, firstFree, slots, writeBank, insert, reorderSlot, createChain, title } from './insert';
import { processors, type Kind } from './specs';
import { mixPreset } from './mix';
import type { Strip, Unit, Settings } from './types';
import { stripEdit } from './desk';
import { Knob } from './Knob';
import s from './ChannelRack.module.css';

const patches: Partial<Record<Kind, Record<string, Settings>>> = {
  ...studioPrograms,
  avEQ: {
    'Air lift': { bass: -1, mid: -1, treble: 5, highHz: 6700 },
    'Low contour': { bass: 5, lowHz: 116, mid: -4, center: 410, q: 0.73, treble: 1 },
    'Phone line': { bass: -15, lowHz: 590, mid: 5, treble: -14, highHz: 3200 },
  },
  avHigh: { 'Wind cut': { hz: 130 }, Narrow: { hz: 470 } },
  avLow: { 'Behind glass': { hz: 1350 }, 'Old tape': { hz: 5600 } },
  avCompressor: {
    'Bus glue': { threshold: -12, ratio: 2, attack: 30, release: 160, makeup: 2 },
    'Lead vocal': { threshold: -24, ratio: 4, attack: 5, release: 85, makeup: 5 },
  },
  avGate: {
    'Room tone': { threshold: -38, range: 16, attack: 2, release: 300 },
    'Close mic': { threshold: -35, attack: 1, release: 73 },
  },
  avReverb: {
    'Tiled booth': { room: 14, decay: 33, damping: 23, mix: 24, spread: 70 },
    'Glass hall': { room: 92, decay: 89, damping: 21, mix: 42, spread: 148 },
    'Soft chamber': { room: 56, decay: 75, damping: 68, spread: 128 },
  },
  avDelay: {
    Slap: { ms: 85, feedback: 12, cross: 25, mix: 25, offset: 15 },
    'Ping pong': { ms: 295, offset: 35, cross: 100, feedback: 60, mix: 37 },
  },
  avEcho: {
    'Tape bloom': { ms: 280, damping: 71, feedback: 56 },
    'Short dub': { ms: 165, damping: 35, feedback: 38 },
  },
  avDrive: { Console: { drive: 3, mix: 48 }, Crush: { drive: 24, mix: 94 } },
  avWidth: { 'Sum mono': { width: 0 }, Panorama: { width: 176 } },
  avLimit: { Broadcast: { ceiling: -3, release: 215 }, Safety: { ceiling: -0.3, release: 70 } },
};
export const audioKinds = (Object.keys(processors) as Kind[]).filter((k) => processors[k].type === 'audio');
const key = 'kinetic.chains.v1';
type Chain = { name: string; rack: Unit[] };
const loaded = readLocal(key);
function valid(c: Chain) {
  return (
    typeof c?.name === 'string' &&
    !!c.name.trim() &&
    c.name.length <= 42 &&
    Array.isArray(c.rack) &&
    c.rack.length > 0 &&
    validRack(c.rack)
  );
}
interface Selection {
  channel?: string;
  effect?: string;
  clip?: Unit;
  chains: Chain[];
  dock?: boolean;
  mini?: boolean;
  box?: { x: number; y: number; w: number; h: number };
}
export const useInsert = create<Selection>(() => ({
  chains: Array.isArray(loaded) ? loaded.filter(valid).slice(0, 32) : [],
}));
export const selectEffect = useInsert.setState;
export function updateUnit(t: Strip, u: Unit, change: Partial<Unit>) {
  stripEdit(t.id, (row) => {
    const a = row.rack?.find((a) => a.id === u.id);
    if (a) Object.assign(a, change);
  });
}
export function loadPatch(t: Strip, u: Unit, name: string) {
  const a = insert(u.kind, u.slot ?? 0, { settings: patches[u.kind]?.[name] ?? {} });
  updateUnit(t, u, { settings: a.settings, sync: undefined, bpm: undefined });
}
export function PresetMenu({ u, t }: { u: Unit; t: Strip }) {
  const [q, set] = useState(''),
    [name, nameIt] = useState('');
  const programs = usePatches((a) => a.audio);
  const own = programs.filter((c) => c.rack[0].kind === u.kind);
  const write = (all: Chain[]) => {
    writePatches('audio', all);
    nameIt('');
  };
  const save = () => {
    const v = name.trim();
    if (!v) return;
    const rest = programs.filter((c) => c.name !== v || c.rack[0].kind !== u.kind);
    if (rest.length >= 96) return say('Remove a preset first');
    write([{ name: v, rack: [{ ...u, slot: 0, off: false }] }, ...rest]);
    set('');
  };
  return (
    <div className={s.pick}>
      <input
        type="search"
        aria-label="Find a preset"
        autoFocus
        value={q}
        onChange={(e) => set(e.target.value)}
        placeholder="Search presets"
      />
      {['Default', ...Object.keys(patches[u.kind] ?? {})]
        .filter((a) => a.toLowerCase().includes(q.toLowerCase()))
        .map((a) => (
          <button
            type="button"
            key={a}
            onClick={() => {
              loadPatch(t, u, a);
              closePop();
            }}
          >
            {a}
          </button>
        ))}
      {own
        .filter((c) => c.name.toLowerCase().includes(q.toLowerCase()))
        .map((c) => (
          <div key={c.name}>
            <button
              type="button"
              onClick={() => {
                const a = c.rack[0];
                updateUnit(t, u, { settings: { ...a.settings }, bpm: a.bpm, sync: a.sync, wet: a.wet });
                closePop();
              }}
            >
              <Icon name="Star" />
              {c.name}
            </button>
            <button
              type="button"
              {...tip('Delete processor preset ' + c.name)}
              onClick={() => write(programs.filter((a) => a !== c))}
            >
              <Icon name="Trash2" />
            </button>
          </div>
        ))}
      <hr />
      <div>
        <input
          type="text"
          aria-label="New processor preset"
          placeholder="Name this sound"
          value={name}
          maxLength={42}
          onChange={(e) => nameIt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              save();
            }
          }}
        />
        <button type="button" disabled={!name.trim()} onClick={save}>
          {own.some((c) => c.name === name.trim()) ? 'Update' : 'Save'}
        </button>
      </div>
    </div>
  );
}
function Chains({ t }: { t: Strip }) {
  const chains = useInsert((a) => a.chains),
    [name, set] = useState(''),
    [q, filter] = useState('');
  const save = (values: Chain[]) => {
    selectEffect({ chains: values });
    if (!storeLocal(key, values)) say('Presets available for this session only');
    set('');
  };
  const write = () => {
    const n = name.trim();
    if (n && chains.length >= 32 && !chains.some((c) => c.name === n))
      return say('Remove a chain preset first');
    if (n && t.rack?.length)
      save([{ name: n, rack: t.rack }, ...chains.filter((c) => c.name !== n)].slice(0, 32));
  };
  const choose = (rack: Unit[]) => {
    stripEdit(t.id, (s) => {
      s.rack = rack;
      s.bypassRack = false;
    });
    selectEffect({ channel: t.id, effect: rack[0]?.id, mini: false });
    closePop();
  };
  const match = (s: string) => s.toLowerCase().includes(q.toLowerCase());
  return (
    <div className={s.pick}>
      <small>REPLACE CHAIN · {t.name}</small>
      <input
        type="search"
        autoFocus
        aria-label="Search chain presets"
        placeholder="Find a chain"
        value={q}
        onChange={(e) => filter(e.target.value)}
      />
      {['Dialogue', 'Radio', 'Dream'].filter(match).map((n) => (
        <button type="button" key={n} onClick={() => choose(createChain(mixPreset(n)))}>
          <Icon name="Layers" />
          {n}
          <small>{mixPreset(n).length} FX</small>
        </button>
      ))}
      {chains
        .filter((c) => match(c.name))
        .map((c) => (
          <div key={c.name}>
            <button
              type="button"
              onClick={() => choose(c.rack.map((u, i) => insert(u.kind, u.slot ?? i, u)))}
            >
              <Icon name="Star" />
              {c.name}
            </button>
            <button
              type="button"
              {...tip('Remove preset ' + c.name)}
              onClick={() => save(chains.filter((x) => x !== c))}
            >
              <Icon name="Trash2" />
            </button>
          </div>
        ))}
      <hr />
      <div>
        <input
          type="text"
          aria-label="New chain name"
          placeholder="Name this chain"
          maxLength={42}
          value={name}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              write();
            }
          }}
          onChange={(e) => set(e.target.value)}
        />
        <button type="button" disabled={!name.trim() || !t.rack?.length} onClick={write}>
          Save
        </button>
      </div>
      <button type="button" disabled={!t.rack?.length} onClick={() => choose([])}>
        <Icon name="Trash2" />
        Clear all inserts
      </button>
    </div>
  );
}
function put(t: Strip, index: number, kind?: Kind, copy?: Partial<Unit>) {
  if (index < 0 || index > 31) return;
  const nu = kind && insert(kind, index, copy);
  stripEdit(t.id, (r) => {
    const a = slots(r);
    a[index] = nu;
    writeBank(r, a);
  });
  if (nu) selectEffect({ channel: t.id, effect: nu.id, mini: false });
  closePop();
}
function Picker({
  t,
  index,
  actions,
  nested,
}: {
  t: Strip;
  index: number;
  actions: boolean;
  nested: boolean;
}) {
  const [q, search] = useState('');
  const menu = actions;
  const u = slots(t)[index],
    clip = useInsert((st) => st.clip),
    programs = usePatches((a) => a.audio);
  const match = (a: string) => a.toLowerCase().includes(q.toLowerCase());
  const free = firstFree(t);
  return (
    <div className={s.pick}>
      <small>
        INSERT {String(index + 1).padStart(2, '0')} · {t.name}
      </small>
      {menu && u ? (
        <>
          <MenuItem build={(row) => choose(row, t, index)}>
            <Icon name="RefreshCw" />
            Replace…
          </MenuItem>
          <MenuItem
            type="button"
            onClick={() => {
              updateUnit(t, u, { off: !u.off });
              closePop();
            }}
          >
            <Icon name="Power" />
            {u.off ? 'Enable' : 'Bypass'}
          </MenuItem>
          <MenuItem type="button" disabled={free < 0} onClick={() => put(t, free, u.kind, u)}>
            <Icon name="CopyPlus" />
            Duplicate
          </MenuItem>
          <MenuItem
            type="button"
            onClick={() => {
              selectEffect({ clip: u });
              closePop();
              say('Insert copied');
            }}
          >
            <Icon name="Copy" />
            Copy insert
          </MenuItem>
        </>
      ) : (
        <>
          <input
            type="search"
            autoFocus={!nested}
            aria-label="Search effects and presets"
            placeholder="Search effects & presets"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          {audioKinds
            .filter((k) => match(title(k) + ' ' + tags[k] + ' ' + processors[k].about))
            .map((k) => (
              <MenuItem type="button" key={k} data-add-insert={k} onClick={() => put(t, index, k)}>
                <Icon name={processors[k].icon} />
                {title(k)}
                <small aria-hidden="true" style={{ color: tint[tags[k]] }}>
                  {tags[k]}
                </small>
              </MenuItem>
            ))}
          {q &&
            programs
              .filter((a) => match(a.name))
              .map((a) => (
                <MenuItem
                  type="button"
                  key={a.rack[0].kind + ':' + a.name}
                  onClick={() => put(t, index, a.rack[0].kind, a.rack[0])}
                >
                  <Icon name="Star" />
                  {a.name}
                  <small>{title(a.rack[0].kind)}</small>
                </MenuItem>
              ))}
          {q &&
            audioKinds.flatMap((k) =>
              Object.entries(patches[k] ?? {})
                .filter(([p]) => match(p))
                .map(([p, settings]) => (
                  <MenuItem type="button" key={k + p} onClick={() => put(t, index, k, { settings })}>
                    <Icon name="Star" />
                    {p}
                    <small>{title(k)}</small>
                  </MenuItem>
                ))
            )}
        </>
      )}
      <hr />
      <MenuItem type="button" disabled={!clip} onClick={() => clip && put(t, index, clip.kind, clip)}>
        <Icon name="ClipboardPaste" />
        Paste insert
      </MenuItem>
      {u && (
        <MenuItem type="button" onClick={() => put(t, index)}>
          <Icon name="Trash2" />
          Clear slot
        </MenuItem>
      )}
    </div>
  );
}
const choose = (el: HTMLElement, t: Strip, i: number, actions = false) =>
  pop(
    el,
    <Picker t={t} index={i} actions={actions} nested={!!el.closest('#popover')} />,
    253,
    'choose-insert'
  );
export function ChannelRack({ t }: { t: Strip }) {
  const capacity = useConfig((a) => +a.values.slots),
    selected = useInsert((a) => a.effect),
    [over, mark] = useState(-1);
  const bank = slots(t),
    n = countSlots(t, capacity),
    free = firstFree(t);
  const move = (e: PointerEvent, index: number) => {
    e.preventDefault();
    let to = -1;
    const scroller = e.currentTarget.closest('aside');
    gesture(
      e.nativeEvent,
      (_x, _y, ev) => {
        const r = scroller?.getBoundingClientRect();
        if (scroller && r)
          scroller.scrollTop += ev.clientY < r.top + 24 ? -13 : ev.clientY > r.bottom - 24 ? 13 : 0;
        const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-slot]');
        to = row ? Number(row.dataset.slot) - 1 : -1;
        mark(to);
      },
      (did) => {
        mark(-1);
        if (did && to >= 0 && to !== index) stripEdit(t.id, (a) => reorderSlot(a, index, to));
      },
      'grabbing',
      3,
      () => mark(-1)
    );
  };
  return (
    <section className={s.rack} data-channel-rack="">
      <div className={s.heading}>
        <strong>INSERTS</strong>
        <small>
          {t.rack?.length ?? 0}/{n}
        </small>
        <button
          type="button"
          {...tip('Chain presets')}
          onClick={(e) => pop(e.currentTarget, <Chains t={t} />, 246, 'chains')}
        >
          <Icon name="Layers" size={13} />
          Chain
          <Icon name="ChevronDown" size={11} />
        </button>
        <button
          type="button"
          aria-pressed={!!t.bypassRack}
          {...tip('Bypass all inserts')}
          onClick={() => stripEdit(t.id, (r) => (r.bypassRack = !r.bypassRack))}
        >
          <Icon name="Power" size={14} />
        </button>
      </div>
      <div data-muted={!!t.bypassRack} className={s.slots}>
        {bank.slice(0, n).map((u, i) => {
          const name = u ? title(u.kind) : 'Empty',
            no = String(i + 1).padStart(2, '0');
          const primary = u && isSound(u.kind) ? Object.entries(processors[u.kind].params)[0] : undefined;
          return (
            <div
              key={i}
              className={s.slot}
              data-slot={i + 1}
              data-insert={u?.kind}
              data-focus={!!u && u.id === selected}
              data-over={i === over}
              onContextMenu={(e) => {
                e.preventDefault();
                choose(e.currentTarget, t, i, true);
              }}
            >
              <button
                type="button"
                className={s.led}
                disabled={!u}
                {...tip('Bypass slot ' + (i + 1))}
                aria-pressed={!!u?.off}
                onClick={() => u && updateUnit(t, u, { off: !u.off })}
              >
                <i />
              </button>
              <button
                type="button"
                {...tip('Move slot ' + (i + 1))}
                disabled={!u}
                className={s.drag}
                onPointerDown={(e) => move(e, i)}
                onKeyDown={(e) => {
                  if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return;
                  e.stopPropagation();
                  e.preventDefault();
                  const to = i + (e.key === 'ArrowUp' ? -1 : 1);
                  if (to < 0 || to >= n) return;
                  stripEdit(t.id, (r) => reorderSlot(r, i, to));
                  requestAnimationFrame(() =>
                    document
                      .querySelector<HTMLElement>(`[data-slot="${to + 1}"] button[aria-label^="Move slot"]`)
                      ?.focus()
                  );
                }}
              >
                {no}
                <Icon name="GripVertical" size={12} />
              </button>
              <button
                type="button"
                className={s.title}
                {...tip(u ? `Edit ${name} · ${no}` : 'Add effect to slot ' + (i + 1))}
                onClick={(e) =>
                  u
                    ? selectEffect({ channel: t.id, effect: u.id, mini: false })
                    : choose(e.currentTarget, t, i)
                }
              >
                {u ? (
                  <>
                    <Icon name={processors[u.kind].icon} size={13} />
                    <span>{name}</span>
                  </>
                ) : (
                  <>
                    ＋ <span>Insert</span>
                  </>
                )}
              </button>
              {u && primary && (
                <Knob
                  small
                  spec={primary[1]}
                  tone={tint[tags[u.kind]]}
                  label={`Slot ${i + 1} ${primary[1][0]}`}
                  value={u.settings?.[primary[0]] ?? primary[1][3]}
                  set={(v) => updateUnit(t, u, { settings: { ...u.settings, [primary[0]]: v } })}
                />
              )}
              {u && (
                <Knob
                  small
                  label={'Slot ' + (i + 1) + ' wet'}
                  value={u.wet ?? 100}
                  spec={['Wet', 0, 100, 100, '%']}
                  set={(wet) => updateUnit(t, u, { wet })}
                />
              )}
              <button
                type="button"
                {...tip('Slot ' + (i + 1) + ' menu')}
                onClick={(e) => choose(e.currentTarget, t, i, true)}
              >
                <Icon name="ChevronDown" size={13} />
              </button>
            </div>
          );
        })}
      </div>
      <div className={s.footer}>
        <select
          aria-label="Add audio effect"
          value=""
          disabled={free < 0}
          onChange={(e) => put(t, free, e.target.value as Kind)}
        >
          <option value="">＋ Quick add…</option>
          <ProcessorOptions domain="audio" label={title} />
        </select>
        <button
          type="button"
          {...tip('Add insert slot')}
          disabled={n >= 32}
          onClick={() => stripEdit(t.id, (r) => (r.capacity = n + 1))}
        >
          <Icon name="Plus" />
          Slot
        </button>
        <button
          type="button"
          {...tip('Expand to 32 slots')}
          disabled={n === 32}
          onClick={() => stripEdit(t.id, (r) => (r.capacity = 32))}
        >
          32
        </button>
        {n > capacity && (
          <button
            type="button"
            {...tip('Trim empty slots')}
            onClick={() => stripEdit(t.id, (r) => delete r.capacity)}
          >
            <Icon name="Minus" size={13} />
          </button>
        )}
      </div>
    </section>
  );
}
