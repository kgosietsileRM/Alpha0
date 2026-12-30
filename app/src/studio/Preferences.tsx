import { installCursors } from '@/app/cursors';
import { CursorSamples } from './CursorSamples';
import { clearWindows } from './windows';
import { cleanKit, kit, previewKit, commitKit, customize, useTools } from './personal';
import { restore, type Named } from './arrangement';
import { cleanProfile, type Profile } from './profiles';
import { Looks, swatch, ProfileEditor, profileData, deviceSnapshot, PanelEditor } from './PersonalPages';
import { ToolBuilder } from './ToolBuilder';
import { AssetFoldersEditor } from './AssetFolders.tsx';
import { UsersPanel } from '@/components/UserManager';
import { LicensePanel } from '@/components/LicenseManager';
import { applyLook, ratio } from './theme';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Badge, Icon, styleVars, tip } from '@/components/controls';
import { useAttention } from '@/app/attention';
import { Range, Select, TextInput } from '@/components/FormControls';
import { modal, say, closeDialog, overlays } from '@/app/overlays';
import {
  settings,
  sections,
  fields,
  nodeButtons,
  useLook,
  accent,
  readLocal,
  normalize,
  storeLocal,
  settingsKey,
  useConfig,
  navTree,
  resolvePageId,
  type Settings,
  type Field,
} from './settings';
import { editor, readUI, patchUI, useEditor, selectScene } from '@/state/editor';
import { invalidate } from '@/engine/compositor';
import { store, recovery, replaceProject, clearSaveTimer } from '@/engine/io';
import { exportFile } from '@/engine/exportFile';
import { workLayout, refresh } from '@/app/workspace';
import { hotList, keyName } from '@/commands/shortcuts';
import { run } from '@/commands/registry';
import { go, play, pause } from '@/engine/transport';
import { newProject } from '@/model/factory';
import { desk, useDesk } from '@/reel/desk';
import { pref, useLayout } from '@/desk/prefs';
import { defaults } from '@/state/view';
import { showManager } from './Workbench';
import s from './Preferences.module.css';
import { RuntimeOpsPanel } from './RuntimeOps';
let midi: MIDIAccess | undefined;
let startup = false;
let midiGeneration = 0;
const artKeys = ['response', 'minimum', 'steady', 'snapPoints', 'snapStep'];
function apply(v: Settings) {
  const next = { ...readUI().art };
  for (const k of artKeys) Object.assign(next, { [k]: v[k] });
  patchUI({
    ...Object.fromEntries(Object.entries(v).filter(([k]) => Object.hasOwn(defaults, k))),
    art: next,
    options2: { ...readUI().options2, smoothing: +v.smoothing },
  });
  if (!v.autosave) clearSaveTimer();
}
function current() {
  const u = readUI();
  const v = { ...settings() };
  for (const k of Object.keys(v)) {
    if (Object.hasOwn(defaults, k)) v[k] = u[k as keyof typeof u] as Settings[string];
    if (artKeys.includes(k)) v[k] = u.art[k as keyof typeof u.art] as Settings[string];
  }
  v.smoothing = u.options2.smoothing;
  v.editRow = useDesk.getState().size;
  v.meterMode = useLayout.getState().meter === 'wide' ? 'Wide' : 'Compact';
  return normalize(v);
}
function listen(access: MIDIAccess) {
  midi = access;
  const hook = () =>
    access.inputs.forEach((input) => {
      input.onmidimessage = (m) => {
        const [status, n, v] = m.data ?? [],
          mode = settings().midi;
        if (mode === 'Off' || overlays().dialog || !v || (status & 240) !== 144) return;
        const start = mode === 'Notes 60 / 62' ? 60 : 36;
        if (n === start) play();
        if (n === start + 2) {
          pause();
          go(0);
        }
      };
    });
  access.onstatechange = hook;
  hook();
  say(`MIDI · ${access.inputs.size} inputs`, 'AudioLines');
}
export function activatePreferences() {
  if (startup) return;
  startup = true;
  const v = settings();
  apply(v);
  desk({ size: +v.editRow });
  if (v.startup === 'Blank project') {
    const p = newProject();
    Object.assign(p.scenes.main, {
      w: +v.newW,
      h: +v.newH,
      n: +v.newFrames,
      work: [0, +v.newFrames],
      fps: +v.newRate,
      space: spaceDefaults(),
    });
    replaceProject(p);
  }
  if (v.startup === 'Offer recovery') void recovery(true);
  // Reconnect only when permission is already granted. Never prompt on launch.
  if (v.midi !== 'Off' && navigator.requestMIDIAccess && navigator.permissions) {
    const gen = midiGeneration;
    void navigator.permissions
      .query({ name: 'midi' as PermissionName })
      .then(async (p) => {
        if (p.state === 'granted' && gen === midiGeneration) {
          const access = await navigator.requestMIDIAccess();
          if (gen === midiGeneration) listen(access);
        }
      })
      .catch(() => {});
  }
}
export function spaceDefaults() {
  const v = settings();
  return {
    mode: v.render3 as import('@/space/data').SpaceSettings['mode'],
    quality: +v.quality3,
    shadows: !!v.shadows,
    shadowSize: +v.shadowSize,
  };
}
export function Theme() {
  const v = useLook();
  // Apply the metrics before App measures its first split. A passive effect
  // left the initial divider sized against the unthemed mobile header.
  useLayoutEffect(() => {
    applyLook(document.documentElement, v);
    // On startup useStudio performs the measurement after the child layout
    // effects. Later preference changes must remeasure before the next paint.
    if (editor().ready) {
      workLayout();
      refresh();
    }
  }, [v]);
  useLayoutEffect(() => {
    const contrast = matchMedia('(forced-colors: active)');
    const set = () => installCursors(v, contrast.matches);
    set();
    contrast.addEventListener('change', set);
    return () => contrast.removeEventListener('change', set);
  }, [v]);
  const frame = useEditor((st) => (v.diagnostics ? st.ui.frame : 0));
  return v.diagnostics ? (
    <div className={s.diag}>
      F {frame} · {v.prevQuality} · {v.cacheEnabled ? `${v.cacheMB} MB` : 'Cache off'} · {devicePixelRatio}×
    </div>
  ) : null;
}
function Control({
  f,
  value,
  set,
  devices,
}: {
  f: Field;
  value: Settings[string];
  set: (v: Settings[string]) => void;
  devices: MediaDeviceInfo[];
}) {
  const label = { 'aria-label': f.title, 'data-setting': f.id };
  if (f.color) return swatch(f.id, f.title, String(value), set);
  if (f.id === 'mic')
    return (
      <Select
        className={s.pick}
        dataSetting={f.id}
        ariaLabel={f.title}
        value={String(value)}
        options={[
          { value: '', label: 'System microphone' },
          ...devices.map((d, i) => ({ value: d.deviceId, label: d.label || 'Input ' + (i + 1) })),
        ]}
        onChange={(v) => set(v)}
      />
    );
  if (f.options)
    return (
      <Select
        className={s.pick}
        dataSetting={f.id}
        ariaLabel={f.title}
        value={String(value)}
        options={f.options.map((v) => ({ value: String(v), label: String(v) }))}
        onChange={(v) => set(typeof f.init === 'number' ? +v : v)}
      />
    );
  if (typeof f.init === 'boolean')
    return (
      <button
        type="button"
        role="switch"
        {...label}
        aria-checked={!!value}
        className={s.toggle}
        onClick={() => set(!value)}
      >
        <i />
      </button>
    );
  return (
    <div className={s.num}>
      {f.max! <= 520 && (
        <Range
          ariaLabel={f.title + ' slider'}
          min={f.min!}
          max={f.max!}
          step={typeof f.step === 'number' ? f.step : 0}
          value={Number(value)}
          onChange={(v) => set(v)}
        />
      )}
      <span>
        <TextInput
          dataSetting={f.id}
          type="number"
          ariaLabel={f.title}
          min={f.min}
          max={f.max}
          step={f.step}
          value={String(value)}
          onChange={(v) => set(v === '' ? '' : +v)}
          onBlur={() => set(normalize({ [f.id]: value })[f.id])}
        />
      </span>
    </div>
  );
}
function SettingsPage({ page }: { page: string }) {
  const [v, update] = useState(current),
    [tab, choose] = useState(() => resolvePageId(page)),
    [closed, collapse] = useState<string[]>(() =>
      navTree.flatMap((e) =>
        e.kind === 'group' && !e.group.pages.some((pg) => pg.id === tab) ? [e.group.id] : []
      )
    ),
    [q, search] = useState(''),
    [result, message] = useState(''),
    [devices, load] = useState<MediaDeviceInfo[]>([]),
    [keys, bind] = useState(() => readUI().shortcutMap),
    [capture, record] = useState(''),
    [tools, setTools] = useState(kit),
    [arrange, stage] = useState<Named>(),
    [live, preview] = useState(true),
    [stars, mark] = useState<string[]>(() => {
      const a = readLocal('kinetic.settings.pins');
      return fields.filter((f) => Array.isArray(a) && a.includes(f.id)).map((f) => f.id);
    });
  const [profileName, nameProfile] = useState('My setup');
  const config = profileData(v, tools, keys, arrange ?? deviceSnapshot(), profileName);
  function replace(p: Profile) {
    update({ ...p.settings, mic: v.mic, midi: v.midi });
    nameProfile(p.name);
    setTools(p.kit);
    stage(p.panels);
    const clean = cleanProfile(
      p,
      hotList({}).map((a) => a[0])
    );
    bind(clean?.keys ?? {});
    record('');
    message('Previewing ' + p.name + ' · Apply to keep');
  }
  useLayoutEffect(() => {
    useConfig.setState({ preview: live ? normalize(v) : undefined });
    if (live) previewKit(tools);
    else useTools.setState({ live: undefined });
  }, [live, v, tools]);
  useLayoutEffect(
    () => () => {
      useConfig.setState({ preview: undefined });
      useTools.setState({ live: undefined });
    },
    []
  );
  const pinned = tab === 'Starred' && !q.trim(),
    modified = tab === 'Changed' && !q.trim();
  const attention = useAttention(),
    sc = useEditor(selectScene),
    ref = useRef<HTMLInputElement>(null),
    keyrows = hotList({});
  const query = q.toLowerCase().trim();
  const match = (s: string) => query.split(/\s+/).every((word) => s.toLowerCase().includes(word));
  const groups = sections
    .map((g) => ({
      ...g,
      fields: g.fields.filter((f) =>
        pinned
          ? stars.includes(f.id)
          : modified
            ? v[f.id] !== f.init
            : match(g.name + ' ' + f.title + ' ' + f.info + ' ' + (f.options?.join(' ') ?? ''))
      ),
    }))
    .filter((g) =>
      pinned || modified
        ? g.fields.length
        : !query
          ? g.id === tab
          : g.fields.length ||
            match(g.name) ||
            (g.id === 'shortcuts' && keyrows.some((k) => match(k[0])))
    );
  useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((list) => load(list.filter((d) => d.kind === 'audioinput' && !!d.deviceId)))
      .catch(() => {});
  }, []);
  const change = (id: string, value: Settings[string]) => {
    const related: Settings =
      id === 'customAccent'
        ? { accent: 'Custom' }
        : id === 'cursorTint'
          ? { cursorSync: false }
          : ['matteColor', 'cursorColor'].includes(id)
            ? { proofColors: true }
            : fields.find((f) => f.id === id)?.color
              ? { theme: 'Custom' }
              : {};
    update((prev) => ({ ...prev, ...related, [id]: value }));
    message('');
  };
  useLayoutEffect(() => {
    document
      .querySelector<HTMLElement>('[data-preferences] nav button[aria-pressed=true]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);
  const toggleGroup = (id: string) =>
    collapse((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const select = (name: string) => {
    choose(name);
    search('');
    record('');
    message('');
    for (const e of navTree)
      if (e.kind === 'group' && e.group.pages.some((pg) => pg.id === name))
        collapse((c) => c.filter((x) => x !== e.group.id));
  };
  function save(exit = false) {
    const data = normalize(v);
    useConfig.setState({ values: data });
    const savedTools = commitKit(tools);
    const ok = storeLocal(settingsKey, data) && savedTools;
    if (arrange) {
      patchUI({
        leftOpen: true,
        rightOpen: true,
        drawer: null,
        uiMode: 'studio',
        timelineOpen: arrange.timeline ?? readUI().timelineOpen,
      });
      const { left, right, split } = restore(arrange);
      patchUI({ left, right, split });
      stage(undefined);
    }
    apply(data);
    update(data);
    desk({ size: +data.editRow });
    pref({ meter: data.meterMode === 'Wide' ? 'wide' : 'tight' });
    patchUI({ shortcutMap: keys });
    store('shortcuts', keys).catch(() => {});
    invalidate();
    workLayout();
    refresh();
    const gen = ++midiGeneration;
    if (data.midi !== 'Off' && !midi) {
      if (navigator.requestMIDIAccess)
        navigator
          .requestMIDIAccess()
          .then((a) => {
            if (gen === midiGeneration) listen(a);
          })
          .catch(() => say('MIDI permission unavailable', 'Info'));
      else say('This browser does not support MIDI', 'Info');
    } else if (midi && data.midi === 'Off') {
      midi.inputs.forEach((m) => (m.onmidimessage = null));
      midi.onstatechange = null;
      midi = undefined;
    }
    const text = ok ? 'Preferences saved' : 'Applied for this session';
    if (exit) {
      closeDialog();
      say(text);
    } else message(text);
  }
  const reset = (name?: string) => {
    let a = { ...v };
    for (const g of sections) if (!name || g.id === name) for (const f of g.fields) a[f.id] = f.init;
    update(a);
    if (!name || name === 'shortcuts') bind({});
    if (!name || name === 'toolbars') setTools(cleanKit());
    if (!name || name === 'workspace')
      stage({ name: 'Standard', book: {}, overrides: [], edit: {}, timeline: true });
    record('');
    message('Defaults ready · Apply to keep');
  };
  const loadFile = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 500000) throw Error();
      const cfg = JSON.parse(await file.text());
      if (cfg?.format !== 'kinetic-preferences-1') throw Error();
      const p = cleanProfile(
        { ...cfg, name: cfg.name || 'Imported', kit: cfg.kit ?? tools },
        keyrows.map((t) => t[0])
      );
      if (!p) throw Error();
      replace(p);
      message('Imported · Review, then Apply. Devices unchanged.');
    } catch {
      message('Not an Alpha0 preferences file');
    }
  };
  const effective = (row: string[]) =>
    Object.hasOwn(keys, row[0]) ? keys[row[0]] : Object.values(keys).includes(row[1]) ? '' : row[1];
  return (
    <div
      className={s.screen}
      data-preferences=""
      style={styleVars({ '--accent': live ? accent(v) : accent(settings()) })}
      onKeyDown={(e) => {
        if (capture) {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape') {
            record('');
            return;
          }
          if (['Alt', 'Shift', 'Control', 'Meta'].includes(e.key)) return;
          const v = keyName(e.nativeEvent);
          const clash = keyrows.find((r) => effective(r) === v && r[0] !== capture);
          if (clash || v === 'Ctrl+,') {
            message(`${v} · Used by ${clash?.[0] ?? 'Preferences'}`);
            return;
          }
          bind({ ...keys, [capture]: v });
          record('');
          message('Shortcut assigned');
        } else if (e.key === 'Enter' && !e.altKey && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
    >
      <div className={s.body}>
        <aside>
          <div className={s.search}>
            <Icon name="Search" />
            <TextInput
              dataFocus
              placeholder="Search settings"
              ariaLabel="Search settings"
              value={q}
              onChange={search}
            />
          </div>
          <nav aria-label="Preference categories">
            <div className={s.filters}>
              <button type="button" aria-pressed={pinned} onClick={() => select('Starred')}>
                <Icon name="Star" size={13} />
                Starred
              </button>
              <button type="button" aria-pressed={modified} onClick={() => select('Changed')}>
                <Icon name="ListFilter" size={13} />
                Changed
              </button>
            </div>
            {navTree.map((entry) =>
              entry.kind === 'page' ? (
                <button
                  type="button"
                  key={entry.page.id}
                  aria-pressed={!query && entry.page.id === tab}
                  onClick={() => select(entry.page.id)}
                >
                  <Icon name={entry.page.icon} />
                  {entry.page.name}
                </button>
              ) : (
                <Fragment key={entry.group.id}>
                  <button
                    type="button"
                    className={s.groupHead}
                    aria-expanded={!closed.includes(entry.group.id)}
                    onClick={() => toggleGroup(entry.group.id)}
                  >
                    <Icon name={entry.group.icon} />
                    {entry.group.name}
                    <Icon
                      name={closed.includes(entry.group.id) ? 'ChevronRight' : 'ChevronDown'}
                      size={13}
                      className={s.groupChevron}
                    />
                    {entry.group.id === 'account' && attention && (
                      <span className={s.navBadge}>
                        <Badge tone={attention.tone} label={attention.label}>
                          {attention.pill}
                        </Badge>
                      </span>
                    )}
                  </button>
                  {!closed.includes(entry.group.id) &&
                    entry.group.pages.map((pg) => (
                      <button
                        type="button"
                        key={pg.id}
                        className={s.treePage}
                        aria-pressed={!query && pg.id === tab}
                        onClick={() => select(pg.id)}
                      >
                        <Icon name={pg.icon} />
                        {pg.name}
                        {pg.id === 'license' && attention && (
                          <span className={s.navBadge}>
                            <Badge tone={attention.tone} label={attention.label}>
                              {attention.pill}
                            </Badge>
                          </span>
                        )}
                      </button>
                    ))}
                </Fragment>
              )
            )}
          </nav>
        </aside>
        <article key={tab + query}>
          {(pinned || modified) && (
            <>
              <h3>{pinned ? 'Starred settings' : 'Non-default settings'}</h3>
              <p>
                {pinned
                  ? 'Use the star next to a field to keep it here.'
                  : 'Values different from factory defaults.'}
              </p>
              {!groups.length && <small>{pinned ? 'No settings pinned yet.' : 'No changed fields.'}</small>}
            </>
          )}
          {query && <h3>{groups.length ? 'Search results' : 'No matching preferences'}</h3>}
          {tab === 'current' && !query && (
            <>
              <h3>{sc.name}</h3>
              <p>
                {sc.w} × {sc.h} px · {sc.fps} fps · {sc.n} frames
              </p>
              <p>
                Project settings travel with your file. Application preferences stay on this device. Apply
                your preferences before opening a different dialog.
              </p>
              {[
                ['Scene dimensions & timing', 'scene-settings'],
                ['Work area', 'work-area'],
                ['3D render settings', 'space-render'],
              ].map(([title, cmd]) => (
                <button
                  type="button"
                  className={s.launch}
                  key={title}
                  onClick={() => {
                    closeDialog();
                    run(cmd);
                  }}
                >
                  {title}
                  <Icon name="ArrowUpRight" />
                </button>
              ))}
            </>
          )}
          {groups.map((g) => (
            <section key={g.id}>
              <div className={s.title}>
                <h3>{g.name}</h3>
                {g.id !== 'profiles' && g.id !== 'assets' && g.id !== 'license' && (
                  <button
                    type="button"
                    {...tip('Reset ' + g.name + ' defaults')}
                    onClick={() => reset(g.id)}
                  >
                    <Icon name="RotateCcw" size={13} /> Reset section
                  </button>
                )}
              </div>
              <p>{g.info}</p>
              {!query && !pinned && !modified && g.id === 'cursors' && <CursorSamples values={v} />}
              {!query && !modified && !pinned && g.id === 'theme' && <Looks v={v} change={change} />}
              {!query && !pinned && !modified && g.id === 'theme' && (
                <div className={s.proof}>
                  <b>Ab 0123</b>
                  <span>
                    Panel contrast · {ratio(String(v.copyColor), String(v.panelColor)).toFixed(1)} : 1
                  </span>
                  <button
                    type="button"
                    onClick={() => change('theme', 'Custom')}
                    aria-pressed={v.theme === 'Custom'}
                  >
                    Use custom theme
                  </button>
                </div>
              )}
              {!query && !modified && !pinned && g.id === 'profiles' && (
                <>
                  <UsersPanel />
                  <ProfileEditor current={config} use={replace} message={message} />
                </>
              )}
              {!query && !modified && !pinned && g.id === 'license' && <LicensePanel />}
              {!query && !modified && !pinned && g.id === 'assets' && (
                <AssetFoldersEditor message={message} />
              )}
              {!query && !modified && !pinned && g.id === 'toolbars' && (
                <>
                  <button
                    type="button"
                    className={s.launch}
                    onClick={() => {
                      save(true);
                      customize();
                    }}
                  >
                    <Icon name="Wrench" size={14} />
                    Apply & customize on workspace
                  </button>
                  <ToolBuilder value={tools} change={setTools} />
                </>
              )}
              {!query && !modified && !pinned && g.id === 'workspace' && (
                <PanelEditor p={arrange ?? deviceSnapshot()} v={v} set={stage} />
              )}
              {!query && !modified && !pinned && g.id === 'windows' && (
                <button
                  type="button"
                  className={s.launch}
                  onClick={() => {
                    clearWindows();
                    message('Window locations reset for next open');
                  }}
                >
                  <Icon name="RotateCcw" size={14} />
                  Forget window positions
                </button>
              )}
              {query &&
                ['profiles', 'license', 'assets', 'toolbars', 'workspace', 'theme'].includes(g.id) && (
                  <button type="button" className={s.launch} onClick={() => select(g.id)}>
                    Open {g.name}
                    <Icon name="ArrowUpRight" size={13} />
                  </button>
                )}
              {!query &&
                !pinned &&
                !modified &&
                ['general', 'workspace', 'nodes', 'drawing', 'materials', 'mixer', 'lighting', 'timeline', 'interface'].includes(
                  g.id
                ) && <Sample id={g.id} v={v} />}
              {g.fields.map((f) => (
                <div key={f.id} className={s.line} data-custom-value={f.init !== v[f.id] || undefined}>
                  <button
                    type="button"
                    className={s.star}
                    aria-pressed={stars.includes(f.id)}
                    {...tip((stars.includes(f.id) ? 'Unpin ' : 'Pin ') + f.title)}
                    onClick={() => {
                      const next = stars.includes(f.id) ? stars.filter((t) => t !== f.id) : [...stars, f.id];
                      mark(next);
                      storeLocal('kinetic.settings.pins', next);
                    }}
                  >
                    <Icon name="Star" size={13} />
                  </button>
                  <div className={s.description}>
                    {f.title}
                    {f.info && <small>{f.info}</small>}
                  </div>
                  <Control f={f} value={v[f.id]} devices={devices} set={(x) => change(f.id, x)} />
                  <button
                    className={s.reset}
                    type="button"
                    disabled={v[f.id] === f.init}
                    {...tip('Reset ' + f.title + '|' + String(f.init))}
                    onClick={() => update({ ...v, [f.id]: f.init })}
                  >
                    <Icon name="RotateCcw" size={13} />
                  </button>
                </div>
              ))}
              {g.id === 'workspace' && (
                <button
                  className={s.launch}
                  type="button"
                  onClick={() => {
                    save(true);
                    showManager();
                  }}
                >
                  Manage saved layouts
                  <Icon name="ChevronRight" />
                </button>
              )}
              {g.id === 'files' && (
                <div className={s.actions}>
                  <button
                    type="button"
                    onClick={() => {
                      closeDialog();
                      void recovery(true);
                    }}
                  >
                    Restore autosave
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeDialog();
                      void recovery(true, true);
                    }}
                  >
                    Restore earlier backup
                  </button>
                </div>
              )}
              {g.id === 'shortcuts' &&
                keyrows
                  .filter((r) => !query || match(g.name) || match(r[0] + ' ' + effective(r)))
                  .map((r) => (
                    <div className={s.line} key={r[0]}>
                      <span>{r[0]}</span>
                      <button
                        type="button"
                        aria-label={'Assign ' + r[0]}
                        aria-pressed={capture === r[0]}
                        onClick={() => {
                          record(capture === r[0] ? '' : r[0]);
                          message('');
                        }}
                      >
                        {capture === r[0] ? 'Press keys…' : effective(r) || 'Unassigned'}
                      </button>
                    </div>
                  ))}
              {g.id === 'advanced' && (
                <pre>
                  Canvas {sc.w} × {sc.h} · DPR {devicePixelRatio}
                  {'\n'}Audio {typeof AudioContext === 'function' ? 'available' : 'unavailable'} · MIDI{' '}
                  {typeof navigator.requestMIDIAccess === 'function' ? 'supported' : 'not supported'}
                  {'\n'}WebGL 2 {typeof WebGL2RenderingContext === 'function' ? 'API present' : 'unavailable'}
                  {'\n'}
                  {navigator.userAgent}
                </pre>
              )}
              {g.id === 'advanced' && <RuntimeOpsPanel />}
            </section>
          ))}
        </article>
      </div>
      <div className={s.actions}>
        <button
          type="button"
          aria-pressed={live}
          {...tip('Live preview|Temporarily compare to applied appearance')}
          onClick={() => preview(!live)}
        >
          <Icon name={live ? 'Eye' : 'EyeOff'} size={14} />
          <em>Preview</em>
        </button>
        <input
          type="file"
          ref={ref}
          hidden
          accept=".json"
          onChange={(e) => {
            void loadFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button type="button" onClick={() => ref.current?.click()}>
          Import
        </button>
        <button
          type="button"
          onClick={() =>
            exportFile(
              new Blob([JSON.stringify({ format: 'kinetic-preferences-1', ...config }, null, 2)], {
                type: 'application/json',
              }),
              'Alpha0-preferences.json'
            )
          }
        >
          Export
        </button>
        <button type="button" onClick={() => reset()}>
          Reset all
        </button>
        <span className="flex" role="status">
          {result}
        </span>
        <button type="button" onClick={closeDialog}>
          Cancel
        </button>
        <button type="button" onClick={() => save()}>
          Apply
        </button>
        <button type="button" className={s.ok} onClick={() => save(true)}>
          OK
        </button>
      </div>
    </div>
  );
}
function Sample({ id, v }: { id: string; v: Settings }) {
  const mouse = nodeButtons(v);
  const label =
    id === 'general'
      ? `${v.newW} × ${v.newH} · ${v.newRate} fps`
      : id === 'mixer'
        ? `${v.slots} slots · ${v.meterMode}`
        : id === 'workspace'
          ? String(v.organization)
          : id === 'materials'
            ? `${v.mapSize}px · ${v.mapMode}`
            : id === 'drawing'
              ? `${v.response} · ${v.pen}px`
              : id === 'lighting'
                ? `${v.lightStyle} · ${v.render3}`
                : id === 'timeline'
                  ? `${v.editRow}px · ${v.units}`
                  : id === 'nodes'
                    ? `${v.cables} wires · ${v.wireSize} px`
                    : `${v.theme} / ${v.accent}`;
  return (
    <div
      className={s.sample}
      style={{
        background: (
          { Graphite: '#14151a', Ash: '#333337', Midnight: '#0f1c2d', Plum: '#261c2b' } as Record<
            string,
            string
          >
        )[String(v.theme)],
        fontSize: +v.scale * 0.12,
      }}
    >
      <svg width="112" height="58" viewBox="0 0 112 58" aria-hidden="true">
        <rect x="1" y="1" rx="4" width="110" height="56" fill="#ffffff08" stroke="#ffffff36" />
        {id === 'nodes' ? (
          <>
            {v.nodeGrid && (
              <>
                <defs>
                  <pattern id="node-picker-grid" width="8" height="8" patternUnits="userSpaceOnUse">
                    <circle r="0.8" cx="4" cy="4" fill="#ffffff2a" />
                  </pattern>
                </defs>
                <rect x="2" y="2" width="108" height="54" fill="url(#node-picker-grid)" />
              </>
            )}
            <rect
              x="6"
              y="6"
              width="41"
              height="36"
              rx="2"
              stroke="#70dbbe"
              strokeDasharray="3 2"
              fill="#54d6c81c"
            />
            <rect x="12" y="12" width="29" height="24" rx="3" fill="#292c34" stroke="#91e8d4" />
            <path d="M13 19V15Q13 13 15 13H38Q40 13 40 15V19Z" fill="#37766d" />
            <rect x="74" y="23" width="29" height="24" rx="3" fill="#292c34" stroke="#868a99" />
            <path d="M75 30V26Q75 24 77 24H100Q102 24 102 26V30Z" fill="#655698" />
            <path d="M17 26H31M84 37H98" stroke="#9499a9" strokeWidth="2" />
            <path
              d={v.cables === 'Curved' ? 'M41 26C61 26 54 37 74 37' : 'M41 26L74 37'}
              stroke="var(--accent)"
              strokeWidth={+v.wireSize}
              fill="none"
            />
            <circle r="3" cx="41" cy="26" fill="#e1e6f0" />
            <circle r="3" cx="74" cy="37" fill="#e1e6f0" />
          </>
        ) : (
          <>
            <path fill="#ffffff24" d="M6 6h20v28H6zM86 6h20v28H86zM6 39h100v13H6z" />
            <rect x="31" y="6" width="50" height="28" rx="2" fill="var(--accent)" opacity=".25" />
            <path d="M6 42h48v6H6zM50 37h2v17h-2z" fill="var(--accent)" />
          </>
        )}
      </svg>
      {id === 'nodes' ? (
        <strong className={s.mouseMap} aria-live="polite">
          <span>
            <Icon name="SquareDashedMousePointer" size={15} />
            {mouse.select} button selects
          </span>
          <span>
            <Icon name="Hand" size={15} />
            {mouse.pan} button pans
          </span>
          <small>{label}</small>
        </strong>
      ) : (
        <strong>{label}</strong>
      )}
      <span className={s.previewLabel}>
        <i /> Preview
      </span>
    </div>
  );
}
export function preferences(page = 'General') {
  if (useTools.getState().editing) commitKit(kit());
  modal('Settings & Preferences', <SettingsPage page={page} />, {
    icon: 'Settings',
    keepPlaying: true,
    width: 1016,
    minWidth: 690,
    minHeight: 402,
    nofooter: true,
    cls: s.window,
    submit: () => false,
  });
}
