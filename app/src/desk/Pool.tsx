import { useState } from 'react';
import { Icon, tip, cmd, styleVars } from '@/components/controls';
import { selectScene, useEditor, selectLayer } from '@/state/editor';
import { desk, pickClip } from '@/reel/desk';
import { isClip, laneId } from '@/reel/timing';
import { types } from '@/model/constants';
import { go } from '@/engine/transport';
import { run } from '@/commands/registry';
import { Q } from './Shell';
import c from './Pool.module.css';

export function Search({ text, set, label }: { text: string; set: (s: string) => void; label: string }) {
  return (
    <label className={c.search}>
      <Icon name="Search" size={14} />
      <input
        type="search"
        value={text}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => set(e.target.value)}
        placeholder={label}
        aria-label={label}
      />
      {text && (
        <button type="button" {...tip('Clear ' + label.toLowerCase())} onClick={() => set('')}>
          <Icon name="X" size={13} />
        </button>
      )}
    </label>
  );
}

export function Layers() {
  const ls = useEditor(selectScene).layers,
    sel = useEditor((s) => s.ui.sel[0]);
  const [text, set] = useState('');
  return (
    <div className={c.bin}>
      <div className={c.find}>
        <label className={c.search}>
          <Icon name="Search" size={14} />
          <input
            type="search"
            value={text}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => set(e.target.value)}
            placeholder="Search layers"
            aria-label="Search layers"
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
            <div
              className={c.layer}
              key={l.id}
              data-sel={sel === l.id}
              style={styleVars({ '--color': l.color })}
            >
              <Q
                icon={l.hidden ? 'EyeOff' : 'Eye'}
                label={(l.hidden ? 'Show layer ' : 'Hide layer ') + l.name}
                onClick={() => run('layer-flag', l.id + ':hidden')}
              />
              <button
                type="button"
                {...tip(l.name + '|' + types[l.type][0] + ' · ' + l.in + '–' + l.out + 'f')}
                onClick={() => {
                  if (isClip(l)) {
                    desk({ lane: laneId(l) });
                    pickClip(l.id);
                  } else selectLayer(l.id);
                }}
                onDoubleClick={() => go(l.in)}
              >
                <Icon name={types[l.type][1]} size={14} />
                <span>{l.name}</span>
              </button>
              <Q
                icon={l.lock ? 'Lock' : 'LockOpen'}
                label={(l.lock ? 'Unlock layer ' : 'Lock layer ') + l.name}
                onClick={() => run('layer-flag', l.id + ':lock')}
              />
              <button type="button" {...cmd('layer-menu', l.id)} {...tip('Layer options · ' + l.name)}>
                <Icon name="Ellipsis" size={15} />
              </button>
            </div>
          ))}
      </div>
    </div>
  );
}
