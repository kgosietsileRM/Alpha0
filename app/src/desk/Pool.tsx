import { useState } from 'react';
import { Icon, tip, cmd, styleVars } from '@/components/controls';
import { insertAsset } from '@/commands/edit';
import { importFiles } from '@/engine/io';
import { findExternalAsset, insertExternalAsset } from '@/studio/assetFolders';
import { Thumbnail, assetDescription } from '@/components/Library';
import { selectScene, useEditor, selectLayer } from '@/state/editor';
import { desk, pickClip } from '@/reel/desk';
import { isClip, laneId } from '@/reel/timing';
import { types } from '@/model/constants';
import { go } from '@/engine/transport';
import { run } from '@/commands/registry';
import { Pane, Q, useWork } from './Shell';
import c from './Pool.module.css';
const groups = ['All', 'Video', 'Audio', 'Images', 'Scenes'] as const;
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
export function Pool() {
  const [text, set] = useState(''),
    [view, choose] = useState('All'),
    [grid, toggle] = useState(true);
  const { frame } = useWork();
  const media = useEditor((s) => s.project.media),
    selected = useEditor((s) => s.ui.asset),
    sc = useEditor(selectScene);
  const visible = media.filter(
    (m) =>
      (view === 'All' ||
        (view === 'Images'
          ? m.type === 'image' && !m.scene
          : view === 'Scenes'
            ? !!m.scene
            : m.type === view.toLowerCase())) &&
      m.name.toLowerCase().includes(text.trim().toLowerCase())
  );
  const add = () => run('import');
  return (
    <Pane id="media" tools={<Q label="Import into media pool" icon="Plus" onClick={add} />}>
      <div
        className={c.bin}
        onDragOver={(e) => {
          if (
            e.dataTransfer.types.includes('Files') ||
            e.dataTransfer.types.includes('kinetic/external-asset')
          )
            e.preventDefault();
        }}
        onDrop={(e) => {
          const external = findExternalAsset(e.dataTransfer.getData('kinetic/external-asset'));
          if (external) {
            e.preventDefault();
            e.stopPropagation();
            void insertExternalAsset(external, {
              attach: (items) => items.forEach((m) => insertAsset(m.id)),
            });
            return;
          }
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          e.stopPropagation();
          void importFiles(Array.from(e.dataTransfer.files));
        }}
      >
        <div className={c.find}>
          <Search text={text} set={set} label="Search media" />
          <Q
            icon={grid ? 'List' : 'Grid2X2'}
            label={grid ? 'List media' : 'Tile media'}
            onClick={() => toggle(!grid)}
          />
        </div>
        <div className={c.filter}>
          {groups.map((k) => (
            <button type="button" key={k} aria-pressed={view === k} onClick={() => choose(k)}>
              {k}
            </button>
          ))}
        </div>
        <div id="assets" data-grid={grid} className={c.assets}>
          {!visible.length && (
            <div className={c.empty}>
              <Icon name="FolderInput" size={24} />
              {media.length ? 'No matching items' : 'Drop files to import'}
              <button type="button" onClick={add}>
                Import media
              </button>
            </div>
          )}
          {!!frame.get('media') &&
            visible.map((m) => {
              const desc = assetDescription(m),
                kind = m.scene ? 'comp' : m.type;
              return (
                <div
                  key={m.id}
                  data-asset={m.id}
                  data-type={kind}
                  tabIndex={0}
                  role="button"
                  {...cmd('asset', m.id)}
                  aria-pressed={selected === m.id}
                  draggable
                  className={c.item}
                  {...tip(`${m.name}|${desc} · Double-click to place`)}
                  onDoubleClick={() => insertAsset(m.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.stopPropagation();
                      insertAsset(m.id);
                    }
                  }}
                >
                  <div className={c.thumb}>
                    <Thumbnail item={m} />
                    <i>
                      <Icon name={types[kind]?.[1]} size={12} />
                    </i>
                    {m.duration != null && (
                      <time>
                        {Math.floor(m.duration / 60)}:{String(Math.floor(m.duration % 60)).padStart(2, '0')}
                      </time>
                    )}
                  </div>
                  <div className={c.meta}>
                    <b>{m.name}</b>
                    <small>{desc}</small>
                  </div>
                  <div className={c.ops}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        insertAsset(m.id);
                      }}
                      {...tip('Place ' + m.name)}
                    >
                      <Icon name="Plus" size={14} />
                    </button>
                    <button type="button" {...cmd('asset-more', m.id)} {...tip('Options for ' + m.name)}>
                      <Icon name="Ellipsis" size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
        <div className={c.info}>
          <span>{visible.length} items</span>
          <span>
            {sc.w} × {sc.h}
          </span>
          <Q icon="Import" label="Import media files" onClick={add}>
            Import
          </Q>
        </div>
      </div>
    </Pane>
  );
}
export function Layers() {
  const ls = useEditor(selectScene).layers,
    sel = useEditor((s) => s.ui.sel[0]);
  const [text, set] = useState('');
  return (
    <div className={c.bin}>
      <div className={c.find}>
        <Search text={text} set={set} label="Search layers" />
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
