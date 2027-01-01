import { timelineVisible } from '@/state/view';
import { ToolShelf } from '@/ink/Toolbox';
import { Outliner } from '@/space/Outliner';
import { useWork } from '@/space/work';
import { assets } from '@/space/assets';
import app from '@/app/App.module.css';
import { Scrollbar } from '@/app/Dividers';
import { syncVertical } from '@/app/workspace';
import { insertAsset } from '@/commands/edit';
import { run } from '@/commands/registry';
import { sources } from '@/engine/compositor';
import { miniAsset } from '@/engine/thumbnails';
import { FX, types } from '@/model/constants';
import { pad } from '@/model/math';
import type { MediaItem } from '@/model/types';
import { patchUI, useEditor, useView } from '@/state/editor';
import {
  ASSET_SCAN_LIMIT,
  DEFAULT_FOLDER_ID,
  buildAssetTree,
  defaultFolder,
  externalFile,
  formatBytes,
  insertExternalAsset,
  insertableAsset,
  isVideoExt,
  useAssetFolders,
  usedMediaIds,
  type AssetFolder,
  type AssetKind,
  type AssetTreeNode,
  type ExternalAsset,
} from '@/studio/assetFolders';
import { uses as graphDocuments } from '@/nodes/modules';
import { exportType } from '@/nodes/CustomNodes';
import { modelPreview, videoPosterForAsset } from '@/engine/preview';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import AssetPreview, { useAssetPreview, type PreviewTarget } from './AssetPreview';
import { AudioFileRow, MediaSoundRow, SoundsBrowser, SoundDesignFloat } from '@/reel/Sounds';
import s from './Library.module.css';
import { Btn, Icon, Spacer, cmd, cx, tip } from './controls';
import { TextInput } from '@/components/FormControls';

/** Ids multi-selected in the asset browser (Ctrl/Cmd-click toggles,
 * Shift-click selects the range). The single ui.asset selection stays
 * the primary item for previews and commands. */
const AssetManyContext = createContext<ReadonlySet<string>>(new Set());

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

const assetTabs = [
  {
    id: 'project',
    label: 'Project',
    icon: 'FolderOpen',
    info: 'Assets in this project, grouped by whether the timeline, materials or nodes use them',
  },
  {
    id: 'drawing',
    label: 'Drawing',
    icon: 'Image',
    info: 'Still images and drawings — Alpha0 defaults plus your asset folders',
  },
  {
    id: '3d',
    label: '3D',
    icon: 'Box',
    info: '3D models (GLB, glTF, OBJ, FBX) — Alpha0 defaults plus your asset folders',
  },
  {
    id: 'audio',
    label: 'Audio',
    icon: 'AudioLines',
    info: 'Studio sounds, project audio and audio files — Alpha0 defaults plus your asset folders',
  },
  {
    id: 'items',
    label: 'Items',
    icon: 'Shapes',
    info: 'Compositions, custom nodes, materials, effect presets and poses in this project',
  },
  {
    id: 'leftover',
    label: 'Leftover',
    icon: 'FileBox',
    info: 'Files in your asset folders that are not drawings, 3D models or audio',
  },
  {
    id: 'files',
    label: 'Files',
    icon: 'HardDrive',
    info: 'The raw image, video, audio and model files imported into this project',
  },
] as const;
type AssetTabId = (typeof assetTabs)[number]['id'];
const kindForTab: Record<Exclude<AssetTabId, 'project' | 'items' | 'files'>, AssetKind> = {
  drawing: 'drawing',
  '3d': '3d',
  audio: 'audio',
  leftover: 'other',
};
/** Media items backed by an actual file, as opposed to compositions and
 * procedural drawing/vector assets. These make up the Files tab. */
const rawFileTypes = new Set(['image', 'video', 'audio', 'model']);

function PreviewBtn({ target, name }: { target: PreviewTarget; name: string }) {
  return (
    <button
      type="button"
      className="btn"
      {...tip('Preview ' + name)}
      aria-label={'Preview ' + name}
      onClick={(e) => {
        e.stopPropagation();
        useAssetPreview.getState().open(target);
      }}
    >
      <Icon name="Eye" size={14} />
    </button>
  );
}

function AssetRow({
  item,
  used,
  picked,
  card,
  itemScenes,
}: {
  item: MediaItem;
  used: boolean;
  picked: boolean;
  card?: boolean;
  itemScenes: Record<string, { character?: { controls: unknown[] } }>;
}) {
  const many = useContext(AssetManyContext);
  // Audio items use the shared sound row design (Audio tab), keeping the
  // Library Eye preview and asset menu as trailing actions.
  if (item.type === 'audio')
    return (
      <MediaSoundRow
        item={item}
        picked={picked}
        used={used}
        card={card}
        className={cx(!used && s.unused, many.has(item.id) && s.manyPicked)}
        onInsert={() => insertAsset(item.id)}
      >
        <PreviewBtn target={{ type: 'media', id: item.id }} name={item.name} />
        <Btn act="asset-more" value={item.id} icon="Ellipsis" label="Asset menu" />
      </MediaSoundRow>
    );
  return (
    <div
      className={cx(s.asset, picked && 'picked', many.has(item.id) && s.manyPicked, !used && s.unused)}
      draggable
      data-asset={item.id}
      data-used={used || undefined}
      data-character={!!itemScenes[item.scene || '']?.character || undefined}
      tabIndex={0}
      role="button"
      {...cmd('asset', item.id)}
      {...tip(item.name + ' • Double-click to insert · Eye to preview')}
      aria-label={item.name}
      onDoubleClick={() => insertAsset(item.id)}
    >
      <Thumbnail item={item} />
      <div className={s.assetInfo}>
        <div className={s.assetName}>{item.name}</div>
        <div className={s.meta}>
          {itemScenes[item.scene || '']?.character
            ? 'Linked asset · ' + itemScenes[item.scene!]!.character!.controls.length + ' controls'
            : assetDescription(item)}
        </div>
      </div>
      <div className={s.assetActions}>
        <PreviewBtn target={{ type: 'media', id: item.id }} name={item.name} />
        <Btn act="asset-more" value={item.id} icon="Ellipsis" label="Asset menu" />
      </div>
    </div>
  );
}
function ProjectAssets({ search, grid }: { search: string; grid: boolean }) {
  const project = useEditor((st) => st.project);
  const selected = useEditor((s) => s.ui.asset);
  const scenes = useEditor((s) => s.project.scenes);
  const used = useMemo(() => usedMediaIds(project), [project]);
  const list = project.media.filter((m) =>
    (m.name + ' ' + types[m.type]?.[0]).toLowerCase().includes(search)
  );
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
  const groups = [
    { title: 'Used in project', items: list.filter((m) => used.has(m.id)) },
    { title: 'Not used', items: list.filter((m) => !used.has(m.id)) },
  ].filter((g) => g.items.length);
  const row = (item: MediaItem, isUsed: boolean) => (
    <AssetRow
      key={item.id}
      item={item}
      used={isUsed}
      picked={item.id === selected}
      card={grid}
      itemScenes={scenes}
    />
  );
  if (grid)
    return (
      <>
        {groups.map((g) => (
          <div key={g.title} style={{ display: 'contents' }}>
            <div className={s.groupHead}>
              {g.title} <small>{g.items.length}</small>
            </div>
            {g.items.map((item) => row(item, g.title.startsWith('Used')))}
          </div>
        ))}
      </>
    );
  return (
    <>
      {groups.map((g) => (
        <details key={g.title} className={s.group} open onToggle={syncVertical}>
          <summary>
            <Icon name="ChevronRight" size={13} />
            {g.title} <small>{g.items.length}</small>
          </summary>
          {g.items.map((item) => row(item, g.title.startsWith('Used')))}
        </details>
      ))}
    </>
  );
}
function ProjectFiles({ search }: { search: string }) {
  const many = useContext(AssetManyContext);
  const project = useEditor((s) => s.project);
  const selected = useEditor((s) => s.ui.asset);
  const used = useMemo(() => usedMediaIds(project), [project]);
  const list = project.media
    .filter((m) => rawFileTypes.has(m.type) && !m.scene)
    .filter((m) => !search || (m.name + ' ' + types[m.type]?.[0]).toLowerCase().includes(search))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  if (!list.length)
    return (
      <div className="empty">
        <Icon name="HardDrive" size={28} />
        <span>{search ? 'No matching files' : 'No raw media files in this project yet'}</span>
        {!search && (
          <button className="button" data-act="import">
            Import media
          </button>
        )}
      </div>
    );
  return (
    <>
      {list.map((item) => {
        const isUsed = used.has(item.id);
        const dot = item.name.lastIndexOf('.');
        const ext =
          dot > 0
            ? item.name
                .slice(dot + 1)
                .toUpperCase()
                .slice(0, 5)
            : types[item.type][0].toUpperCase();
        if (item.type === 'audio')
          return (
            <MediaSoundRow
              key={item.id}
              item={item}
              file
              className={many.has(item.id) ? s.manyPicked : undefined}
              picked={item.id === selected}
              used={isUsed}
              sub={`${ext} · ${assetDescription(item)} · ${
                item.builtin
                  ? 'Built-in file'
                  : item.linked
                    ? `${formatBytes(item.linked.bytes)} · Linked file`
                    : 'Embedded in project'
              }`}
              onInsert={() => insertAsset(item.id)}
            >
              <span className={isUsed ? s.usedPill : s.unusedPill}>{isUsed ? 'Used' : 'Unused'}</span>
              <PreviewBtn target={{ type: 'media', id: item.id }} name={item.name} />
              <Btn act="asset-more" value={item.id} icon="Ellipsis" label="Asset menu" />
            </MediaSoundRow>
          );
        return (
          <div
            key={item.id}
            className={cx(s.extRow, s.fileRow, item.id === selected && 'picked', many.has(item.id) && s.manyPicked)}
            draggable
            data-asset={item.id}
            data-file={item.id}
            data-used={isUsed || undefined}
            tabIndex={0}
            role="button"
            {...cmd('asset', item.id)}
            {...tip(item.name + ' • Double-click to insert · Eye to preview')}
            aria-label={item.name}
            onDoubleClick={() => insertAsset(item.id)}
          >
            <Thumbnail item={item} />
            <div className={s.extInfo}>
              <div className={s.extName}>{item.name}</div>
              <div className={s.meta}>
                {ext} · {assetDescription(item)} ·{' '}
                {item.builtin
                  ? 'Built-in file'
                  : item.linked
                    ? `${formatBytes(item.linked.bytes)} · Linked file`
                    : 'Embedded in project'}
              </div>
            </div>
            <span className={isUsed ? s.usedPill : s.unusedPill}>{isUsed ? 'Used' : 'Unused'}</span>
            <div className={s.assetActions}>
              <PreviewBtn target={{ type: 'media', id: item.id }} name={item.name} />
              <Btn act="asset-more" value={item.id} icon="Ellipsis" label="Asset menu" />
            </div>
          </div>
        );
      })}
    </>
  );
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

function externalIcon(asset: ExternalAsset): string {
  if (asset.kind === 'drawing') return 'Image';
  if (asset.kind === '3d') return 'Box';
  if (asset.kind === 'audio') return 'AudioLines';
  return isVideoExt(asset.ext) ? 'Film' : 'FileBox';
}
/** True once the element has scrolled near the viewport — keeps heavy
 * previews (model renders, audio decodes, video posters) offscreen-lazy. */
function useNearVisible<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, visible };
}
function ExternalThumb({ asset }: { asset: ExternalAsset }) {
  const { ref, visible } = useNearVisible<HTMLSpanElement>();
  const [url, setUrl] = useState<string>();
  const isVideo = isVideoExt(asset.ext);
  useEffect(() => {
    if (!visible) return;
    let alive = true,
      created = '';
    if (asset.kind === 'drawing' && (asset.size ?? 0) <= 25_000_000) {
      void externalFile(asset)
        .then((file) => {
          if (!alive) return;
          created = URL.createObjectURL(file);
          setUrl(created);
        })
        .catch(() => {});
    } else if (asset.kind === '3d') {
      void modelPreview(asset, 160, 120)
        .then((p) => alive && p && setUrl(p.url))
        .catch(() => {});
    } else if (isVideo) {
      void videoPosterForAsset(asset)
        .then((u) => alive && u && setUrl(u))
        .catch(() => {});
    }
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [visible, asset.id, asset.kind, asset.ext, asset.size, isVideo]);
  return (
    <span ref={ref} className={url ? s.extThumbBox : s.extIcon}>
      {url ? (
        <img className={s.extThumbFill} src={url} alt="" />
      ) : (
        <Icon name={externalIcon(asset)} size={15} />
      )}
    </span>
  );
}
function ExternalRow({ asset, depth = 0 }: { asset: ExternalAsset; depth?: number }) {
  // Folder audio files (Alpha0 defaults included) use the shared sound row.
  if (asset.kind === 'audio') return <AudioFileRow asset={asset} depth={depth} />;
  return <ExternalFileRow asset={asset} depth={depth} />;
}
function ExternalFileRow({ asset, depth = 0 }: { asset: ExternalAsset; depth?: number }) {
  const insertable = insertableAsset(asset);
  const [busy, setBusy] = useState(false);
  const go = () => {
    if (!insertable || busy) return;
    setBusy(true);
    void insertExternalAsset(asset).finally(() => setBusy(false));
  };
  const dir = asset.relPath.includes('/') ? asset.relPath.slice(0, asset.relPath.lastIndexOf('/')) : '';
  return (
    <div
      className={cx(s.extRow, insertable && s.extRowLive)}
      draggable={insertable || undefined}
      data-external={asset.id}
      tabIndex={insertable ? 0 : -1}
      role={insertable ? 'button' : undefined}
      style={{ paddingLeft: 8 + depth * 15 }}
      {...tip(
        asset.name +
          '|' +
          asset.relPath +
          (insertable
            ? ' · Double-click to import & insert · Eye to preview'
            : ' · Preview only — this file type cannot be inserted')
      )}
      onDoubleClick={go}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.stopPropagation();
          go();
        }
      }}
      onDragStart={
        insertable
          ? (e) => {
              e.dataTransfer.setData('kinetic/external-asset', asset.id);
              e.dataTransfer.effectAllowed = 'copy';
            }
          : undefined
      }
    >
      <ExternalThumb asset={asset} />
      <div className={s.extInfo}>
        <div className={s.extName}>{asset.name}</div>
        <div className={s.meta}>
          {[dir, formatBytes(asset.size), asset.ext.toUpperCase()].filter(Boolean).join(' · ')}
        </div>
      </div>
      <PreviewBtn target={{ type: 'external', asset }} name={asset.name} />
      {insertable && (
        <button
          type="button"
          className="btn"
          {...tip('Import & insert ' + asset.name)}
          disabled={busy}
          onClick={(e) => {
            e.stopPropagation();
            go();
          }}
        >
          <Icon name="Plus" size={14} />
        </button>
      )}
    </div>
  );
}
function TreeView({ node, depth }: { node: AssetTreeNode; depth: number }) {
  return (
    <div>
      {node.files.map((asset) => (
        <ExternalRow key={asset.id} asset={asset} depth={depth} />
      ))}
      {node.folders.map((folder) => (
        <details key={folder.path} className={s.treeFolder} open={depth < 1} onToggle={syncVertical}>
          <summary style={{ paddingLeft: 6 + depth * 15 }}>
            <Icon name="ChevronRight" size={12} />
            <Icon name="Folder" size={13} />
            <span>{folder.name}</span>
            <small>{folder.count}</small>
          </summary>
          <TreeView node={folder} depth={depth + 1} />
        </details>
      ))}
    </div>
  );
}
function FolderSection({
  folder,
  kind,
  search,
}: {
  folder: AssetFolder;
  kind: AssetKind | 'all';
  search: string;
}) {
  const scan = useAssetFolders((s) => s.scans[folder.id]);
  const rescan = useAssetFolders((s) => s.rescan);
  const reconnect = useAssetFolders((s) => s.reconnect);
  const list = useMemo(
    () =>
      (scan?.assets ?? []).filter(
        (a) =>
          (kind === 'all' || a.kind === kind) &&
          (!search || `${a.relPath} ${a.ext}`.toLowerCase().includes(search))
      ),
    [scan, kind, search]
  );
  const tree = useMemo(() => buildAssetTree(list), [list]);
  if (scan?.status === 'permission')
    return (
      <div className={s.notice} data-folder-status="permission">
        <Icon name="Link" size={14} />
        <span>
          <b>{folder.label}</b> needs permission to be read
        </span>
        <button type="button" className="button" onClick={() => void reconnect(folder.id)}>
          Reconnect
        </button>
      </div>
    );
  if (scan?.status === 'missing' || scan?.status === 'error')
    return (
      <div className={s.notice} data-folder-status={scan.status}>
        <Icon name="TriangleAlert" size={14} />
        <span>
          <b>{folder.label}</b> {scan.error || 'could not be scanned'}
        </span>
        <button type="button" className="button" onClick={() => void rescan(folder.id)}>
          Rescan
        </button>
      </div>
    );
  if (!scan || (scan.status === 'scanning' && !scan.assets.length))
    return (
      <div className={s.notice} data-folder-status="scanning">
        <Icon name="RefreshCw" size={14} />
        <span>Scanning {folder.label}…</span>
      </div>
    );
  if (!list.length) return null;
  return (
    <details className={s.folderGroup} open onToggle={syncVertical}>
      <summary>
        <Icon name="ChevronRight" size={13} />
        <Icon name="FolderOpen" size={14} />
        <span className={s.folderTitles}>
          <b>{folder.label}</b>
          {folder.path && <small>{folder.path}</small>}
        </span>
        <small>{list.length}</small>
      </summary>
      {search ? (
        list.map((asset) => <ExternalRow key={asset.id} asset={asset} />)
      ) : (
        <TreeView node={tree} depth={0} />
      )}
      {scan.truncated && (
        <div className={s.truncNote}>
          Showing the first {ASSET_SCAN_LIMIT.toLocaleString()} files in {folder.label} — narrow the folder to
          see the rest.
        </div>
      )}
    </details>
  );
}
function ExternalAssets({ kind, search }: { kind: AssetKind; search: string }) {
  const folders = useAssetFolders((s) => s.folders);
  const scans = useAssetFolders((s) => s.scans);
  const matches = (a: ExternalAsset) =>
    a.kind === kind && (!search || `${a.relPath} ${a.ext}`.toLowerCase().includes(search));
  const defaultsVisible = (scans[DEFAULT_FOLDER_ID]?.assets ?? []).some(matches);
  const defaultsSection = defaultsVisible ? (
    <FolderSection folder={defaultFolder} kind={kind} search={search} />
  ) : null;
  if (!folders.length) {
    if (!defaultsVisible)
      return (
        <div className="empty">
          <Icon name="FolderOpen" size={28} />
          <span>No asset folders yet</span>
          <small className={s.emptyHint}>
            Use the gear above to add folders in Settings — Alpha0 scans them here, read-only. Files are
            imported into the project only when you insert them.
          </small>
        </div>
      );
    return <>{defaultsSection}</>;
  }
  const anyVisible = defaultsVisible || folders.some((f) => (scans[f.id]?.assets ?? []).some(matches));
  const anyStatus = folders.some((f) => scans[f.id] && scans[f.id].status !== 'ready');
  if (!anyVisible && !anyStatus)
    return (
      <div className="empty">
        <Icon name="FolderOpen" size={28} />
        <span>{search ? 'No matching files' : 'No files of this kind in your asset folders'}</span>
      </div>
    );
  return (
    <>
      {defaultsSection}
      {folders.map((folder) => (
        <FolderSection key={folder.id} folder={folder} kind={kind} search={search} />
      ))}
    </>
  );
}

function CompThumb({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ready = useEditor((st) => st.ready);
  useLayoutEffect(() => {
    if (ref.current && ready) miniAsset(ref.current, id);
  }, [id, ready]);
  return <canvas ref={ref} width={128} height={72} className={s.extThumb} aria-hidden="true" />;
}

const itemKindForGroup: Record<string, 'comp' | 'node' | 'material' | 'preset' | 'pose'> = {
  Compositions: 'comp',
  'Custom nodes': 'node',
  Materials: 'material',
  'Effect presets': 'preset',
  'Pose libraries': 'pose',
};

interface ItemRow {
  id: string;
  name: string;
  meta: string;
  icon: string;
  action?: { label: string; icon: string; tip: string; run: () => void };
}
function ProjectItems({ search }: { search: string }) {
  const project = useEditor((s) => s.project);
  const currentScene = useEditor((s) => s.ui.scene);
  const nodeUses = useMemo(() => {
    const counts = new Map<string, number>();
    for (const graph of graphDocuments(project))
      for (const node of graph.nodes ?? [])
        if (node.component?.id) counts.set(node.component.id, (counts.get(node.component.id) ?? 0) + 1);
    return counts;
  }, [project]);
  const scenes = Object.values(project.scenes).sort((a, b) =>
    a.id === project.root ? -1 : b.id === project.root ? 1 : a.name.localeCompare(b.name)
  );
  const groups: { title: string; icon: string; rows: ItemRow[] }[] = [
    {
      title: 'Compositions',
      icon: 'Clapperboard',
      rows: scenes.map((sc) => ({
        id: sc.id,
        name: sc.name,
        meta: [
          `${sc.w} × ${sc.h}`,
          `${sc.layers.length} layers`,
          sc.id === project.root ? 'Main scene' : '',
          sc.libraryOnly ? 'Library asset' : '',
          sc.character ? 'Linked asset source' : '',
        ]
          .filter(Boolean)
          .join(' · '),
        icon: 'Clapperboard',
        action:
          sc.id === currentScene
            ? undefined
            : {
                label: 'Open',
                icon: 'ArrowUpRight',
                tip: 'Open ' + sc.name,
                run: () => undefined,
              },
      })),
    },
    {
      title: 'Custom nodes',
      icon: 'Component',
      rows: (project.nodeTypes ?? []).map((t) => ({
        id: t.id,
        name: t.name,
        meta: `${t.category || 'Custom'} · used by ${nodeUses.get(t.id) ?? 0} nodes`,
        icon: 'Component',
        action: {
          label: 'Export',
          icon: 'Download',
          tip: 'Export ' + t.name + ' as a .and node file',
          run: () => exportType(t),
        },
      })),
    },
    {
      title: 'Materials',
      icon: 'SwatchBook',
      rows: (project.materials ?? []).map((m) => ({
        id: m.id,
        name: m.name,
        meta: `${m.size}px maps · ${String(m.style)}`,
        icon: 'SwatchBook',
        action: {
          label: 'Open materials',
          icon: 'ArrowUpRight',
          tip: 'Open the material library to assign ' + m.name,
          run: () => undefined,
        },
      })),
    },
    {
      title: 'Effect presets',
      icon: 'Sparkles',
      rows: (project.effectPresets ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        meta: FX[p.type]?.[0] ?? p.type,
        icon: 'Sparkles',
        action: {
          label: 'Apply',
          icon: 'Plus',
          tip: 'Apply ' + p.name + ' to the selected layer',
          run: () => undefined,
        },
      })),
    },
    {
      title: 'Pose libraries',
      icon: 'Bone',
      rows: Object.entries(project.poses ?? {}).map(([name, entries]) => ({
        id: name,
        name,
        meta: `${entries.length} poses · ${new Set(entries.map((e) => e.id)).size} layers`,
        icon: 'Bone',
      })),
    },
  ];
  const visible = groups
    .map((g) => ({
      ...g,
      rows: g.rows.filter((r) => !search || `${g.title} ${r.name} ${r.meta}`.toLowerCase().includes(search)),
    }))
    .filter((g) => g.rows.length);
  if (!visible.length)
    return <div className="empty">{search ? 'No matching items' : 'No items in this project yet'}</div>;
  return (
    <>
      {visible.map((g) => (
        <details key={g.title} className={s.group} open onToggle={syncVertical}>
          <summary>
            <Icon name="ChevronRight" size={13} />
            <Icon name={g.icon} size={14} />
            {g.title} <small>{g.rows.length}</small>
          </summary>
          {g.rows.map((r) => {
            const scene = scenes.find((sc) => sc.id === r.id && g.title === 'Compositions');
            const preset = g.title === 'Effect presets';
            const material = g.title === 'Materials';
            const compMedia = scene ? project.media.find((m) => m.scene === scene.id) : undefined;
            const previewKind = itemKindForGroup[g.title];
            return (
              <div key={r.id} className={s.itemRow} data-item={r.id}>
                {compMedia ? (
                  <CompThumb id={compMedia.id} />
                ) : (
                  <span className={s.itemIcon}>
                    <Icon name={r.icon} size={15} />
                  </span>
                )}
                <div className={s.extInfo}>
                  <div className={s.extName}>{r.name}</div>
                  <div className={s.meta}>{r.meta}</div>
                </div>
                {previewKind && (
                  <PreviewBtn
                    target={{ type: 'item', kind: previewKind, id: r.id, name: r.name }}
                    name={r.name}
                  />
                )}
                {scene && r.action && (
                  <button type="button" className="btn" {...cmd('scene', scene.id)} {...tip(r.action.tip)}>
                    <Icon name={r.action.icon} size={14} />
                  </button>
                )}
                {preset && r.action && (
                  <button type="button" className="btn" {...cmd('fx-preset', r.id)} {...tip(r.action.tip)}>
                    <Icon name={r.action.icon} size={14} />
                  </button>
                )}
                {material && r.action && (
                  <button type="button" className="btn" {...cmd('materials')} {...tip(r.action.tip)}>
                    <Icon name={r.action.icon} size={14} />
                  </button>
                )}
                {r.action && !scene && !preset && !material && (
                  <button type="button" className="btn" {...tip(r.action.tip)} onClick={r.action.run}>
                    <Icon name={r.action.icon} size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </details>
      ))}
    </>
  );
}

function AssetTabs({ tab }: { tab: AssetTabId }) {
  const folders = useAssetFolders((s) => s.folders);
  const scans = useAssetFolders((s) => s.scans);
  const rescan = useAssetFolders((s) => s.rescan);
  const scanning = folders.some((f) => scans[f.id]?.status === 'scanning');
  return (
    <>
      <div className={s.assetTabs} role="tablist" aria-label="Assets">
        {assetTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            data-asset-tab={t.id}
            aria-selected={tab === t.id}
            className={cx(s.assetTab, tab === t.id && 'picked')}
            {...tip(`${t.label}|${t.info}`)}
            onClick={() => patchUI({ assetTab: t.id })}
          >
            <Icon name={t.icon} size={13} />
          </button>
        ))}
      </div>
      {tab !== 'project' && tab !== 'items' && tab !== 'files' && (
        <button
          type="button"
          className="btn"
          {...tip('Rescan asset folders|Re-read every registered folder now')}
          disabled={scanning}
          onClick={() => folders.forEach((f) => void rescan(f.id))}
        >
          <Icon name="RefreshCw" size={14} />
        </button>
      )}
      <button
        type="button"
        className="btn"
        {...cmd('asset-folders')}
        {...tip('Asset folders in Settings|Add or remove the folders Alpha0 scans for this browser')}
      >
        <Icon name="Settings" size={14} />
      </button>
    </>
  );
}

export function Library({ embedded = false }: { embedded?: boolean }) {
  const {
    lib: rawLib,
    assetQ,
    layout,
    favOnly,
    assetTab,
  } = useView(({ lib, assetQ, layout, favOnly, assetTab }) => ({ lib, assetQ, layout, favOnly, assetTab }));
  // Embedded in the Edit media panel: always the asset browser itself.
  const lib = embedded ? 'assets' : rawLib;
  const objects = lib === 'scene';
  const fx = lib === 'fx',
    grid = layout === 'grid',
    search = assetQ.trim().toLowerCase();
  const manyList = useEditor((s) => s.ui.assetMany);
  const many = useMemo(() => new Set(manyList ?? []), [manyList]);
  const setMany = (next: Iterable<string>) => patchUI({ assetMany: [...next] });
  const anchor = useRef<string | null>(null);
  const media = useEditor((st) => st.project.media);
  const projectIds = useMemo(() => new Set(media.map((m) => m.id)), [media]);
  const effective = useMemo(() => [...many].filter((id) => projectIds.has(id)), [many, projectIds]);
  const pickMany = (e: ReactMouseEvent) => {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>('[data-asset]');
    const modifier = e.metaKey || e.ctrlKey || e.shiftKey;
    if (!row) {
      // Clicking empty browser space clears the multi-selection.
      if (!modifier && !target.closest('button')) setMany([]);
      return;
    }
    const id = row.dataset.asset!;
    if (!modifier) {
      anchor.current = id;
      if (many.size) setMany([]);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey && anchor.current) {
      const ordered = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-asset]')]
        .map((r) => r.dataset.asset!)
        .filter(Boolean);
      const a = ordered.indexOf(anchor.current),
        b = ordered.indexOf(id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        setMany(new Set([...many, ...ordered.slice(lo, hi + 1)]));
        return;
      }
    }
    anchor.current = id;
    const next = new Set(many);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setMany(next);
  };
  const pickKeys = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      const ids = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-asset]')]
        .map((r) => r.dataset.asset!)
        .filter(Boolean);
      if (ids.length) {
        e.preventDefault();
        setMany(ids);
      }
    } else if (e.key === 'Escape' && many.size) setMany([]);
  };
  // 'sounds' was merged into 'audio'; keep stale saved state working.
  const tab: AssetTabId =
    (assetTab as string) === 'sounds'
      ? 'audio'
      : assetTabs.some((t) => t.id === assetTab)
        ? assetTab
        : 'project';
  const placeholder = 'Search ' + (objects ? 'objects' : fx ? 'effects' : 'assets');
  useLayoutEffect(syncVertical, [lib, assetQ, layout, favOnly, tab]);
  useEffect(() => {
    void useAssetFolders.getState().init();
  }, []);
  const editing = useEditor((st) => st.ui.mode === 'edit' && timelineVisible(st.ui));
  if (!embedded && editing) return <aside id="library" hidden />;
  if (lib === 'tools') return <ToolShelf />;
  return (
    <aside
      id={embedded ? undefined : 'library'}
      className={cx(s.library, app.dock)}
      style={embedded ? { height: '100%' } : undefined}
      aria-label="Project library"
    >
      <div className={cx(s.libraryHead, app.dockHead)} id="library-head">
        {lib === 'assets' ? (
          <AssetTabs tab={tab} />
        ) : (
          <>
            <div className={app.dockName}>
              <Icon name={objects ? 'Boxes' : 'Sparkles'} />
              {objects ? 'Scene' : 'Effects'}
            </div>
            <Spacer />
          </>
        )}
        <Btn
          act={objects ? 'space-menu' : fx ? 'add-effect' : 'import'}
          icon="Plus"
          label={objects ? 'Add to scene' : fx ? 'Add effect' : 'Import media|Ctrl I'}
          className={s.shelfPlus}
          size={18}
        />
        {!embedded && <Btn act="dock-close" icon="PanelLeftClose" value="library" label="Close library" />}
      </div>
      <div id="search-assets" className={s.searchAssets}>
        <div className="searchbox">
          <Icon name="Search" size={15} />
          <TextInput
            id="a-query"
            ariaLabel={placeholder}
            value={assetQ}
            onChange={(v) => patchUI({ assetQ: v })}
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
        ) : fx ? (
          <Btn act="favorites" icon="Star" label="Show favorites" active={!!favOnly} />
        ) : tab === 'project' ? (
          <Btn
            act="asset-layout"
            icon={grid ? 'List' : 'LayoutGrid'}
            label={grid ? 'List view' : 'Grid view'}
          />
        ) : (
          <span className="flex" />
        )}
      </div>
      {objects ? (
        <Outliner search={search} />
      ) : (
        <AssetManyContext.Provider value={many}>
        <div id="assets" className={cx(s.assets, 'scroll', !fx && tab === 'project' && grid && s.grid)} onClickCapture={pickMany} onKeyDownCapture={pickKeys}>
          {effective.length > 1 && (
            <div className={s.manyBar}>
              <span>{effective.length} selected</span>
              <button type="button" onClick={() => effective.forEach((id) => insertAsset(id))}>
                Insert all
              </button>
              <button
                type="button"
                onClick={() => {
                  effective.forEach((id) => run('asset-remove', id));
                  setMany([]);
                }}
              >
                Remove
              </button>
              <button type="button" onClick={() => setMany([])}>
                Clear
              </button>
            </div>
          )}
          {fx ? (
            <Effects search={search} />
          ) : tab === 'project' ? (
            <ProjectAssets search={search} grid={grid} />
          ) : tab === 'items' ? (
            <ProjectItems search={search} />
          ) : tab === 'audio' ? (
            <>
              <SoundsBrowser query={assetQ} />
              <div className={s.panelContainer}>
                <ExternalAssets kind="audio" search={search} />
              </div>
            </>
          ) : tab === 'files' ? (
            <ProjectFiles search={search} />
          ) : (
            <ExternalAssets kind={kindForTab[tab]} search={search} />
          )}
        </div>
        </AssetManyContext.Provider>
      )}
      <Scrollbar panel="asset" />
      <AssetPreview />
      <SoundDesignFloat />
    </aside>
  );
}
