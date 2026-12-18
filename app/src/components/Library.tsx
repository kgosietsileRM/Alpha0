import { timelineVisible } from '@/state/view';
import { ToolShelf } from '@/ink/Toolbox';
import { Outliner } from '@/space/Outliner';
import { useWork } from '@/space/work';
import { assets } from '@/space/assets';
import app from '@/app/App.module.css';
import { Scrollbar } from '@/app/Dividers';
import { syncVertical } from '@/app/workspace';
import { insertAsset } from '@/commands/edit';
import { sources } from '@/engine/compositor';
import { miniAsset } from '@/engine/thumbnails';
import { FX, types } from '@/model/constants';
import { pad } from '@/model/math';
import type { MediaItem } from '@/model/types';
import { patchUI, useEditor, useView } from '@/state/editor';
import { useLayoutEffect, useRef } from 'react';
import s from './Library.module.css';
import { Btn, Icon, Spacer, cmd, cx, tip } from './controls';

export function assetDescription(item: MediaItem) {
  if (!item.scene && !item.builtin && !sources[item.id]) return 'Missing · Relink file';
  if (item.type === 'model') {
    const a = assets.get(item.id);
    return a
      ? `3D · ${a.triangles.toLocaleString()} tris${a.clips.length ? ' · ' + a.clips.length + ' clips' : ''}`
      : '3D model';
  }
  const kind = item.scene
    ? 'Composition'
    : item.type === 'audio'
      ? 'Audio'
      : item.type === 'video'
        ? 'Video'
        : 'Image';
  const description = item.count
    ? `${types[item.type][0]} · ${item.count} cels`
    : item.duration
      ? `${kind} · ${Math.floor(item.duration / 60)}:${pad(Math.floor(item.duration % 60))}`
      : `${kind} · ${item.w} × ${item.h}`;
  return description + (item.proxy ? ' · Proxy' : '');
}
export function Thumbnail({ item }: { item: MediaItem }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ready = useEditor((s) => s.ready);
  useLayoutEffect(() => {
    if (ref.current && ready) miniAsset(ref.current, item.id);
  }, [item.id, item.scene ? item : null, ready]);
  return (
    <div className={cx(s.thumb, 'checker')}>
      <canvas width={216} height={120} data-picture={item.id} ref={ref} />
    </div>
  );
}
function Assets({ search }: { search: string }) {
  const media = useEditor((s) => s.project.media);
  const selected = useEditor((s) => s.ui.asset);
  const scenes = useEditor((s) => s.project.scenes);
  const list = media.filter((m) => (m.name + ' ' + types[m.type]?.[0]).toLowerCase().includes(search));
  if (!list.length)
    return (
      <div className="empty">
        <Icon name="FolderOpen" size={28} />
        <span>{search ? 'No assets found' : 'Your media bin is empty'}</span>
        {!search && (
          <button className="button" data-act="import">
            Import media
          </button>
        )}
      </div>
    );
  return list.map((item) => (
    <div
      key={item.id}
      className={cx(s.asset, item.id === selected && 'picked')}
      draggable
      data-asset={item.id}
      data-character={!!scenes[item.scene || '']?.character || undefined}
      tabIndex={0}
      role="button"
      {...cmd('asset', item.id)}
      {...tip(item.name + ' • Double-click to insert')}
      aria-label={item.name}
      onDoubleClick={() => insertAsset(item.id)}
    >
      <Thumbnail item={item} />
      <div className={s.assetInfo}>
        <div className={s.assetName}>{item.name}</div>
        <div className={s.meta}>
          {scenes[item.scene || '']?.character
            ? 'Linked asset · ' + scenes[item.scene!].character!.controls.length + ' controls'
            : assetDescription(item)}
        </div>
      </div>
      <div className={s.assetActions}>
        <Btn act="asset-more" value={item.id} icon="Ellipsis" label="Asset menu" />
      </div>
    </div>
  ));
}
function Effects({ search }: { search: string }) {
  const favorites = useEditor((s) => s.project.favorites);
  const only = useEditor((s) => s.ui.favOnly);
  const list = Object.entries(FX).filter(
    ([k, a]) => (!only || favorites.includes(k)) && a.join(' ').toLowerCase().includes(search)
  );
  if (!list.length)
    return <div className="empty">{only ? 'No favorite effects' : 'No matching effects'}</div>;
  return [...new Set(list.map(([, fx]) => fx[6]))].map((group) => (
    <details key={group} className={s.effectCategory} open onToggle={syncVertical}>
      <summary>
        <Icon name="ChevronRight" size={13} />
        {group}
      </summary>
      {list
        .filter(([, fx]) => fx[6] === group)
        .map(([k, fx]) => (
          <div
            role="button"
            tabIndex={0}
            key={k}
            className={s.fxAsset}
            draggable
            data-effect={k}
            {...cmd('fx-add', k)}
            {...tip('Apply ' + fx[0] + ' to selection')}
          >
            <Icon name={fx[5]} />
            {fx[0]}
            <Spacer />
            <Btn
              act="favorite"
              icon="Star"
              value={k}
              label="Favorite"
              size={14}
              active={favorites.includes(k)}
              className={favorites.includes(k) ? 'filled' : ''}
            />
          </div>
        ))}
    </details>
  ));
}
export function Library() {
  const { lib, assetQ, layout, favOnly } = useView(({ lib, assetQ, layout, favOnly }) => ({
    lib,
    assetQ,
    layout,
    favOnly,
  }));
  const objects = lib === 'scene';
  const fx = lib === 'fx',
    grid = layout === 'grid',
    search = assetQ.trim().toLowerCase();
  const placeholder = 'Search ' + (objects ? 'objects' : fx ? 'effects' : 'assets');
  useLayoutEffect(syncVertical, [lib, assetQ, layout, favOnly]);
  const editing = useEditor((st) => st.ui.mode === 'edit' && timelineVisible(st.ui));
  if (editing) return <aside id="library" hidden />;
  if (lib === 'tools') return <ToolShelf />;
  return (
    <aside id="library" className={cx(s.library, app.dock)} aria-label="Project library">
      <div className={cx(s.libraryHead, app.dockHead)} id="library-head">
        <div className={app.dockName}>
          <Icon name={objects ? 'Boxes' : fx ? 'Sparkles' : 'FolderOpen'} />
          {objects ? 'Scene' : fx ? 'Effects' : 'Assets'}
        </div>
        <Spacer />
        <Btn
          act={objects ? 'space-menu' : fx ? 'add-effect' : 'import'}
          icon="Plus"
          label={objects ? 'Add to scene' : fx ? 'Add effect' : 'Import media|Ctrl I'}
          className={s.shelfPlus}
          size={18}
        />
        <Btn act="dock-close" icon="PanelLeftClose" value="library" label="Close library" />
      </div>
      <div id="search-assets" className={s.searchAssets}>
        <div className="searchbox">
          <Icon name="Search" size={15} />
          <input
            id="a-query"
            aria-label={placeholder}
            type="search"
            value={assetQ}
            onChange={(e) => patchUI({ assetQ: e.currentTarget.value })}
            placeholder={placeholder}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        {objects ? (
          <button
            type="button"
            className="btn"
            {...tip('Clear scene filters')}
            onClick={() => {
              useWork.setState({ filter: 'All objects' });
              patchUI({ assetQ: '' });
            }}
          >
            <Icon size={15} name="RotateCcw" />
          </button>
        ) : (
          <Btn
            act={fx ? 'favorites' : 'asset-layout'}
            icon={fx ? 'Star' : grid ? 'List' : 'LayoutGrid'}
            label={fx ? 'Show favorites' : grid ? 'List view' : 'Grid view'}
            active={fx && !!favOnly}
          />
        )}
      </div>
      {objects ? (
        <Outliner search={search} />
      ) : (
        <div id="assets" className={cx(s.assets, 'scroll', !fx && grid && s.grid)}>
          {fx ? <Effects search={search} /> : <Assets search={search} />}
        </div>
      )}
      <Scrollbar panel="asset" />
    </aside>
  );
}
