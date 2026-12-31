import { Fragment, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Btn, Icon, KeyButton, tip, cmd, styleVars } from '@/components/controls';
import { patchUI, selectScene, useEditor, selectLayer } from '@/state/editor';
import { scene } from '@/state/access';
import { mutate } from '@/state/history';
import { desk, pickClip } from '@/reel/desk';
import { isClip, laneId } from '@/reel/timing';
import { types } from '@/model/constants';
import { trackLabel } from '@/model/tracks';
import type { Layer } from '@/model/types';
import { propertyName } from '@/nodes/channels';
import { run } from '@/commands/registry';
import { Q } from './Shell';
import c from './Pool.module.css';
import { TextInput } from '@/components/FormControls';

export function Search({ text, set, label }: { text: string; set: (s: string) => void; label: string }) {
  return (
    <label className={c.search}>
      <Icon name="Search" size={14} />
      <TextInput
        value={text}
        autoComplete="off"
        spellCheck={false}
        onChange={set}
        placeholder={label}
        ariaLabel={label}
      />
      {text && (
        <button type="button" {...tip('Clear ' + label.toLowerCase())} onClick={() => set('')}>
          <Icon name="X" size={13} />
        </button>
      )}
    </label>
  );
}

/** Channels shown in a timeline layer's expanded property rows. */
function layerChannels(l: Layer) {
  const common =
    l.type === 'audio'
      ? ['level', 'pan']
      : l.type === 'camera'
        ? ['zoom', 'x', 'y', 'rot', 'shake']
        : ['x', 'y', 'rot', 'sx', 'sy', 'opacity'];
  return [...new Set([...common, ...Object.keys(l.props)])];
}

export function Layers() {
  const ls = useEditor(selectScene).layers,
    selAll = useEditor((s) => s.ui.sel);
  const sel = selAll[0];
  const [text, set] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const anchor = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const visible = ls.filter((l) => l.name.toLowerCase().includes(text.trim().toLowerCase()));
  const flagAll = (k: 'hidden' | 'lock') => {
    const targets = scene().layers.filter((x) => selAll.includes(x.id));
    if (!targets.length) return;
    const value = !targets.every((x) => x[k]);
    mutate(
      () => targets.forEach((x) => (x[k] = value)),
      `${targets.length} layers ${k === 'hidden' ? (value ? 'hidden' : 'shown') : value ? 'locked' : 'unlocked'}`,
    );
  };
  const layerKeys = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const ids = visible.map((x) => x.id);
    if (!ids.length) return;
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-layer]')
      ?.dataset.layer;
    const i = ids.indexOf(focused ?? sel ?? '');
    const next = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (!next) return;
    e.preventDefault();
    anchor.current = next;
    selectLayer(next);
    listRef.current?.querySelector<HTMLElement>(`[data-layer="${next}"]`)?.focus();
  };
  return (
    <div className={c.bin}>
      <div className={c.find}>
        <label className={c.search}>
          <Icon name="Search" size={14} />
          <TextInput
            value={text}
            autoComplete="off"
            spellCheck={false}
            onChange={set}
            placeholder="Search layers"
            ariaLabel="Search layers"
          />
          {text && (
            <button type="button" {...tip('Clear search layers')} onClick={() => set('')}>
              <Icon name="X" size={13} />
            </button>
          )}
        </label>
        <button
          type="button"
          {...tip('Expand all layer properties')}
          aria-label="Expand all layer properties"
          onClick={() => setOpen(Object.fromEntries(ls.map((l) => [l.id, true])))}
        >
          <Icon name="Expand" size={14} />
        </button>
        <button
          type="button"
          {...tip('Collapse all layer properties')}
          aria-label="Collapse all layer properties"
          onClick={() => setOpen({})}
        >
          <Icon name="ListCollapse" size={14} />
        </button>
      </div>
      <div className={c.list} ref={listRef} onKeyDown={layerKeys}>
        {selAll.length > 1 && (
          <div className={c.bulkBar}>
            <span>{selAll.length} layers selected</span>
            <button
              type="button"
              {...tip('Show or hide all selected layers')}
              onClick={() => flagAll('hidden')}
            >
              <Icon name="Eye" size={13} />
              <span>Visibility</span>
            </button>
            <button
              type="button"
              {...tip('Lock or unlock all selected layers')}
              onClick={() => flagAll('lock')}
            >
              <Icon name="Lock" size={13} />
              <span>Lock</span>
            </button>
            <button type="button" {...tip('Group selected layers')} onClick={() => run('group')}>
              <Icon name="Group" size={13} />
              <span>Group</span>
            </button>
            <button
              type="button"
              {...tip('Delete selected layers')}
              onClick={() => {
                anchor.current = null;
                run('delete');
              }}
            >
              <Icon name="Trash2" size={13} />
              <span>Delete</span>
            </button>
            <button
              type="button"
              {...tip('Clear selection')}
              aria-label="Clear selection"
              onClick={() => {
                anchor.current = null;
                patchUI({ sel: [] });
              }}
            >
              <Icon name="X" size={13} />
            </button>
          </div>
        )}
        {visible.map((l) => (
            <Fragment key={l.id}>
              <div
                className={c.layer}
                data-sel={selAll.includes(l.id)}
                style={styleVars({ '--color': l.color })}
              >
                <Q
                  icon={l.hidden ? 'EyeOff' : 'Eye'}
                  label={(l.hidden ? 'Show layer ' : 'Hide layer ') + l.name}
                  onClick={() => run('layer-flag', l.id + ':hidden')}
                />
                <Btn
                  act="layer-flag"
                  icon={l.solo ? 'CircleDot' : 'Circle'}
                  active={!!l.solo}
                  label={'Solo ' + l.name}
                  value={l.id + ':solo'}
                  size={12}
                />
                <button
                  type="button"
                  className={c.chev}
                  aria-expanded={!!open[l.id]}
                  {...tip((open[l.id] ? 'Collapse ' : 'Expand ') + l.name + ' properties')}
                  onClick={() => setOpen((o) => ({ ...o, [l.id]: !o[l.id] }))}
                >
                  <Icon name={open[l.id] ? 'ChevronDown' : 'ChevronRight'} size={13} />
                </button>
                <button
                  type="button"
                  className={c.colorDot}
                  style={{ background: l.color }}
                  {...cmd('label-color', l.id)}
                  {...tip('Layer color')}
                />
                <button
                  type="button"
                  className={c.layerName}
                  data-layer={l.id}
                  {...tip(
                    l.name +
                      '|' +
                      types[l.type][0] +
                      ' · ' +
                      l.in +
                      '–' +
                      l.out +
                      'f · Double-click to ' +
                      (l.nodeGraph ? 'edit nodes' : 'rename'),
                  )}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey) {
                      anchor.current = l.id;
                      patchUI({
                        sel: selAll.includes(l.id)
                          ? selAll.filter((x) => x !== l.id)
                          : [l.id, ...selAll.filter((x) => x !== l.id)],
                      });
                    } else if (e.shiftKey && anchor.current) {
                      const ids = visible.map((x) => x.id),
                        a = ids.indexOf(anchor.current),
                        b = ids.indexOf(l.id);
                      if (a >= 0 && b >= 0) {
                        const [lo, hi] = a < b ? [a, b] : [b, a];
                        patchUI({ sel: [...new Set([...selAll, ...ids.slice(lo, hi + 1)])] });
                      } else selectLayer(l.id);
                    } else {
                      anchor.current = l.id;
                      if (isClip(l)) {
                        desk({ lane: laneId(l) });
                        pickClip(l.id);
                      } else selectLayer(l.id);
                    }
                  }}
                  onDoubleClick={() => {
                    if (l.nodeGraph) run('open-nodes', l.id);
                    else {
                      selectLayer(l.id);
                      run('rename');
                    }
                  }}
                >
                  <Icon name={types[l.type][1]} size={14} />
                  <span>{l.name}</span>
                </button>
                {l.nodeGraph && (
                  <Btn
                    act="open-nodes"
                    value={l.id}
                    className={c.openGraph}
                    label="Open Node Graph|6"
                    icon="ArrowUpRight"
                    size={13}
                  />
                )}
                {!!l.fx.length && (
                  <button
                    type="button"
                    className={c.fx}
                    {...cmd('layer-fx', l.id)}
                    {...tip('Layer effects')}
                  >
                    fx
                  </button>
                )}
                <Q
                  icon={l.lock ? 'Lock' : 'LockOpen'}
                  label={(l.lock ? 'Unlock layer ' : 'Lock layer ') + l.name}
                  onClick={() => run('layer-flag', l.id + ':lock')}
                />
                <button type="button" {...cmd('layer-menu', l.id)} {...tip('Layer options · ' + l.name)}>
                  <Icon name="Ellipsis" size={15} />
                </button>
              </div>
              {open[l.id] &&
                layerChannels(l).map((p) => {
                  const on = !!l.props[p]?.keys.length,
                    id = `${l.id}:${p}`;
                  return (
                    <div key={p} className={c.propRow} style={styleVars({ '--color': l.color })}>
                      <Btn
                        act="stopwatch"
                        icon="Timer"
                        active={on}
                        label={on ? 'Disable animation' : 'Animate property'}
                        value={id}
                        size={13}
                      />
                      <span className={c.propName}>
                        {p.startsWith('node') ? propertyName(l, p) : trackLabel(l, p)}
                      </span>
                      <Btn
                        act="jump-prop"
                        icon="ChevronLeft"
                        label="Previous keyframe"
                        value={`${id}:-1`}
                        size={12}
                      />
                      <KeyButton layer={l} channel={p} />
                      <Btn
                        act="jump-prop"
                        icon="ChevronRight"
                        label="Next keyframe"
                        value={`${id}:1`}
                        size={12}
                      />
                    </div>
                  );
                })}
            </Fragment>
          ))}
      </div>
    </div>
  );
}
