import { useState } from 'react';
import { Icon, tip } from '@/components/controls';
import { safeName } from '@/engine/io';
import { exportFile } from '@/engine/exportFile';
import { readUI, useEditor, workingProject } from '@/state/editor';
import { mutate } from '@/state/history';
import { ColorField, Range, Select } from '@/components/FormControls';
import { StylePresets } from '@/components/Swatches';
import {
  snapshot,
  usePanes,
  initial,
  isNodePane,
  labels,
  panels,
  type Dock,
  type Named,
  type Panel,
  type SetName,
  type Layout,
} from './arrangement';
import { cleanKit, type Kit } from './personal';
import { cleanProfile, useProfiles, keepProfiles, maxProfiles, type Profile, type Keys } from './profiles';
import { accent, palette, type Settings } from './settings';
import s from './PersonalPages.module.css';

export function deviceSnapshot() {
  const a = snapshot('Current workspace', readUI().timelineOpen);
  return a;
}
const themes: Record<string, [string, string]> = {
  Graphite: ['#1c1d21', '#ff8052'],
  Midnight: ['#182437', '#72bdff'],
  Ash: ['#39383d', '#fbb95c'],
  Plum: ['#302235', '#fc85ab'],
  Forest: ['#1d2d28', '#62d7c2'],
  Cobalt: ['#20233d', '#be9aff'],
};
export function Looks({ v, change }: { v: Settings; change: (id: string, value: string) => void }) {
  const project = useEditor((st) => st.project);
  return (
    <div className={s.themes}>
      <div className={s.cards}>
        {Object.entries(themes).map(([name, [bg, fg]]) => (
          <button
            type="button"
            key={name}
            aria-label={'Preview ' + name + ' theme'}
            aria-pressed={v.theme === name}
            onClick={() => change('theme', name)}
          >
            <svg viewBox="0 0 120 71" aria-hidden="true">
              <rect width="120" height="71" rx="3" fill={bg} />
              <path d="M0 0h120v10H0zM0 50h120v21H0z" fill="#05071535" />
              <path d="M5 4h10v3H5zM87 4h7v3h-7zM5 54h18v3H5zM5 61h13v3H5z" fill="#fff5" />
              <rect x="26" y="13" width="67" height="33" rx="2" fill="#0003" />
              <path
                d="M5 15h16v5H5zM5 23h13v4H5zM5 31h15v4H5zM98 15h17v7H98zM98 26h17v4H98zM98 34h17v4H98z"
                fill="#fff2"
              />
              <circle cx="67" cy="24" r="7" fill={fg} />
              <path d="M29 44L46 23L66 44L74 30L90 44Z" fill={fg} opacity=".55" />
              <path d="M99 3h16v5H99zM27 54h74v4H27zM40 61h52v4H40z" fill={fg} />
              <path d="M58 50v18" stroke="white" />
            </svg>
            {name}
          </button>
        ))}
      </div>
      <div className={s.swatches}>
        {Object.entries({ ...palette, Custom: String(v.customAccent) }).map(([name, hex]) => (
          <button
            type="button"
            key={name}
            aria-label={'Use ' + name + ' accent'}
            title={name}
            aria-pressed={v.accent === name}
            style={{ background: hex }}
            onClick={() => change('accent', name)}
          >
            {v.accent === name && <Icon name="Check" size={14} />}
          </button>
        ))}
        <span>Live preview</span>
      </div>
      <StylePresets
        project={project}
        onPick={(c) => change('customAccent', c)}
        onSaveProject={(preset) =>
          mutate(() => {
            const p = workingProject();
            p.stylePresets = [...(p.stylePresets ?? []), preset].slice(-64);
          }, 'Style preset saved')
        }
      />
    </div>
  );
}
export function swatch(id: string, title: string, value: string, set: (v: string) => void) {
  return (
    <span className={s.color} data-setting={id}>
      <ColorField value={value} onChange={set} ariaLabel={title} />
    </span>
  );
}
const builtins: [string, string, Settings, string[]][] = [
  [
    'Illustration',
    'Brush',
    { theme: 'Plum', accent: 'Rose', density: 'Roomy', organization: 'Independent' },
    ['open', 'save', 'draw', 'ink', 'shape', 'text', 'maps', 'studio', 'onion'],
  ],
  [
    'Motion',
    'Diamond',
    { theme: 'Midnight', accent: 'Sky', density: 'Regular', organization: 'Shared + overrides' },
    ['open', 'save', 'key', 'auto', 'graph', 'nodes', 'marker', 'fit', 'export'],
  ],
  [
    'Post',
    'SlidersVertical',
    { theme: 'Forest', accent: 'Mint', density: 'Compact', meterMode: 'Compact', editRow: 64 },
    ['open', 'save', 'import', 'Cut', 'Effects', 'Mixer', 'Sync', 'timeline', 'export'],
  ],
];
export function profileData(
  settings: Settings,
  kit: Kit,
  keys: Keys,
  panels: Named,
  name = 'My setup'
): Profile {
  return cleanProfile({ name, settings, kit, keys, panels })!;
}
export function exportProfile(profile: Profile) {
  exportFile(
    new Blob([JSON.stringify({ format: 'kinetic-preferences-1', ...profile }, null, 2)], {
      type: 'application/json',
    }),
    safeName(profile.name) + '.preferences.json'
  );
}
export function ProfileEditor({
  current,
  use,
  message,
}: {
  current: Profile;
  use: (p: Profile) => void;
  message: (s: string) => void;
}) {
  const profiles = useProfiles((t) => t.list),
    [name, set] = useState(''),
    [editing, rename] = useState(''),
    [deleting, ask] = useState('');
  const label = name.trim(),
    duplicate = profiles.find((p) => p.name === label);
  const commit = (list: Profile[], s: string) => {
    const local = keepProfiles(list);
    message(s + (local ? ' · On this device' : ' · Session only'));
    set('');
    rename('');
    ask('');
  };
  function save() {
    if (!label || (editing && duplicate && duplicate.name !== editing)) return;
    const src = profiles.find((p) => p.name === editing) ?? current;
    if (profiles.length >= maxProfiles && !duplicate && !editing) return message('Remove a profile first');
    commit(
      [{ ...src, name: label }, ...profiles.filter((p) => p.name !== editing && p.name !== label)],
      editing ? 'Renamed profile' : 'Profile saved'
    );
  }
  return (
    <div className={s.profiles}>
      <h4>Starting points</h4>
      <div className={s.starts}>
        {builtins.map(([title, icon, settings, items]) => (
          <button
            type="button"
            key={title}
            onClick={() => {
              const kit = cleanKit();
              kit.headers.Global = items;
              use({ ...current, kit, name: title, settings: { ...current.settings, ...settings } });
            }}
          >
            <Icon name={icon} size={17} />
            {title}
            <i style={{ background: accent(settings) }} />
          </button>
        ))}
      </div>
      <h4>
        Saved profiles · {profiles.length} / {maxProfiles}
      </h4>
      <div className={s.save}>
        <input
          aria-label="Profile name"
          placeholder="Name this setup"
          value={name}
          maxLength={42}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              save();
            }
          }}
        />
        <button
          className="button"
          type="button"
          disabled={!label || !!(editing && duplicate && duplicate.name !== editing)}
          onClick={save}
        >
          <Icon name="Save" size={14} />
          {editing ? 'Rename' : duplicate ? 'Overwrite' : 'Save profile'}
        </button>
        {editing && (
          <button
            type="button"
            onClick={() => {
              rename('');
              set('');
            }}
          >
            Stop
          </button>
        )}
      </div>
      <small>
        Save stores this draft in your profile library. Apply changes the current workspace. Import a profile
        using Import below.
      </small>
      {profiles.map((p) => (
        <div className={s.row} key={p.name}>
          <i style={{ background: accent(p.settings) }} />
          <button type="button" aria-label={'Load profile ' + p.name} onClick={() => use(p)}>
            <b>{p.name}</b>
            <small>
              {p.settings.theme} · {p.settings.density} · {p.settings.scale}%
            </small>
          </button>
          {deleting === p.name ? (
            <>
              <button type="button" onClick={() => ask('')}>
                Keep
              </button>
              <button
                type="button"
                onClick={() =>
                  commit(
                    profiles.filter((r) => r !== p),
                    'Profile deleted'
                  )
                }
              >
                Delete
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                {...tip('Rename profile ' + p.name)}
                onClick={() => {
                  rename(p.name);
                  set(p.name);
                }}
              >
                <Icon name="Pencil" size={14} />
              </button>
              <button type="button" {...tip('Export profile ' + p.name)} onClick={() => exportProfile(p)}>
                <Icon name="FileDown" size={15} />
              </button>
              <button type="button" {...tip('Delete profile ' + p.name)} onClick={() => ask(p.name)}>
                <Icon name="Trash2" size={14} />
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
export function PanelEditor({ p, set, v }: { p: Named; set: (x: Named) => void; v: Settings }) {
  const active = usePanes((s) => s.stage);
  const override = v.organization === 'Shared + overrides' && p.overrides.includes(active);
  const stage: SetName = override || v.organization === 'Independent' ? active : 'shared';
  const a = p.book[stage] ?? (v.organization === 'Independent' ? initial() : (p.book.shared ?? initial()));
  const update = (params: Partial<Layout>) =>
    set({ ...p, book: { ...p.book, [stage]: { ...a, ...params } } });
  function assign(id: Panel, to: string) {
    if (to === 'hidden') {
      update({ closed: [...a.closed, id] });
      return;
    }
    const d = to as Dock,
      side = d === 'left' || d === 'right';
    update({
      pos: { ...a.pos, [id]: d },
      closed: a.closed.filter((t) => t !== id),
      front: side ? { ...a.front, [d]: id } : a.front,
      folded: side ? { ...a.folded, [d]: false } : a.folded,
    });
  }
  const ratio = (n: number) => `${Math.min(33, Math.round(((n || 278) * 100) / 1340))}%`;
  return (
    <div className={s.panels}>
      <div className={s.save}>
        <h4>{stage === 'shared' ? 'Shared layout' : stage + ' layout'}</h4>
        {v.organization === 'Shared + overrides' && (
          <button
            type="button"
            aria-pressed={override}
            onClick={() =>
              set({
                ...p,
                overrides: override ? p.overrides.filter((t) => t !== active) : [...p.overrides, active],
              })
            }
          >
            <Icon name={override ? 'Check' : 'Square'} size={14} />
            Only {active}
          </button>
        )}
      </div>
      <div
        className={s.sketch}
        style={{
          gridTemplateColumns: `${a.folded.left ? '0px' : ratio(a.left)} minmax(0,1fr) ${a.folded.right ? '0px' : ratio(a.right)}`,
          gridTemplateRows: p.timeline === false ? '1fr 0px' : `${a.split * 100}% 1fr`,
        }}
      >
        <span>{labels[a.front.left][0]}</span>
        <b>
          <Icon name="Monitor" size={18} />
        </b>
        <span>{labels[a.front.right][0]}</span>
        <span>Timeline</span>
      </div>
      <div className={s.three}>
        {(['left', 'right', 'bottom'] as const).map((side) => (
          <button
            type="button"
            key={side}
            aria-pressed={side === 'bottom' ? p.timeline !== false : !a.folded[side]}
            onClick={() =>
              side === 'bottom'
                ? set({ ...p, timeline: p.timeline === false })
                : update({ folded: { ...a.folded, [side]: !a.folded[side] } })
            }
          >
            {side}
          </button>
        ))}
      </div>
      {(['left', 'right', 'split'] as const).map((d) => (
        <label key={d}>
          <span>{d === 'split' ? 'Viewer height' : d === 'left' ? 'Left width' : 'Right width'}</span>
          <Range
            ariaLabel={d === 'split' ? 'Viewer height' : d === 'left' ? 'Left width' : 'Right width'}
            min={d === 'split' ? 0.2 : 0}
            max={d === 'split' ? 0.79 : 620}
            step={d === 'split' ? 0.01 : 1}
            value={a[d]}
            onChange={(v) => update({ [d]: v })}
          />
          <output>{d === 'split' ? Math.round(a[d] * 100) + '%' : a[d] ? a[d] + ' px' : 'Auto'}</output>
          <button type="button" {...tip('Default ' + d)} onClick={() => update({ [d]: initial()[d] })}>
            <Icon name="RotateCcw" size={13} />
          </button>
        </label>
      ))}
      <div className={s.places}>
        {panels
          .filter((t) => !isNodePane(t) || stage === 'Nodes' || stage === 'shared')
          .map((id) => (
            <label key={id}>
              {labels[id][0]}
              <Select
                ariaLabel={labels[id][0] + ' placement'}
                value={a.closed.includes(id) ? 'hidden' : a.pos[id]}
                options={[
                  { value: 'left', label: 'Left' },
                  { value: 'right', label: 'Right' },
                  { value: 'float', label: 'Float' },
                  ...(isNodePane(id) ? [{ value: 'graph', label: 'In graph' }] : []),
                  { value: 'hidden', label: 'Hidden' },
                ]}
                onChange={(v) => assign(id, v)}
              />
            </label>
          ))}
      </div>
      <small>
        Panel widths fit the available space. Edit rooms use their own splitters. Apply to arrange the
        workspace.
      </small>
      <button
        type="button"
        className="button"
        onClick={() => {
          update(initial());
        }}
      >
        <Icon name="RotateCcw" size={13} />
        Reset {stage} panels
      </button>
    </div>
  );
}
