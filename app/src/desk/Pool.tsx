import { Fragment, useState } from 'react';
import { Btn, Icon, KeyButton, tip, cmd, styleVars } from '@/components/controls';
import { selectScene, useEditor, selectLayer } from '@/state/editor';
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
    sel = useEditor((s) => s.ui.sel[0]);
  const [text, set] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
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
      </div>
      <div className={c.list}>
        {ls
          .filter((l) => l.name.toLowerCase().includes(text.trim().toLowerCase()))
          .map((l) => (
            <Fragment key={l.id}>
              <div
                className={c.layer}
                data-sel={sel === l.id}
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
                  onClick={() => {
                    if (isClip(l)) {
                      desk({ lane: laneId(l) });
                      pickClip(l.id);
                    } else selectLayer(l.id);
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
