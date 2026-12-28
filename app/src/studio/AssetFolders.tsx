import { useEffect, useRef, useState } from 'react';
import { Icon, tip } from '@/components/controls';
import { directoryPickerSupported, useAssetFolders, type AssetFolder } from './assetFolders';
import s from './AssetFolders.module.css';
import { TextInput } from '@/components/FormControls';

function statusText(folder: AssetFolder, files: number, status?: string): string {
  const base =
    status === 'scanning'
      ? 'Scanning…'
      : status === 'permission'
        ? 'Needs permission'
        : status === 'missing'
          ? 'Not found'
          : status === 'error'
            ? 'Could not scan'
            : `${files} files`;
  return folder.sessionOnly ? `${base} · this session only` : base;
}

/** Registered asset folders are a device library, like profiles: changes take
 * effect (and persist) immediately and are not part of the preferences draft
 * that Apply/Cancel commit. */
export function AssetFoldersEditor({ message }: { message: (text: string) => void }) {
  const folders = useAssetFolders((st) => st.folders);
  const scans = useAssetFolders((st) => st.scans);
  const init = useAssetFolders((st) => st.init);
  const pickFolder = useAssetFolders((st) => st.pickFolder);
  const addSessionFolder = useAssetFolders((st) => st.addSessionFolder);
  const removeFolder = useAssetFolders((st) => st.removeFolder);
  const renameFolder = useAssetFolders((st) => st.renameFolder);
  const rescan = useAssetFolders((st) => st.rescan);
  const reconnect = useAssetFolders((st) => st.reconnect);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void init();
  }, [init]);
  const add = async () => {
    setBusy(true);
    const folder = await pickFolder().finally(() => setBusy(false));
    if (folder) message(`Added ${folder.label} · scanning`);
  };
  return (
    <div className={s.editor}>
      <div className={s.addRow}>
        <button type="button" className={s.addBtn} onClick={() => void add()} disabled={busy}>
          <Icon name="FolderPlus" size={15} />
          Add folder…
        </button>
        {!directoryPickerSupported && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            {...tip(
              'Choose a folder for this session|This browser cannot keep folder access between visits. Chrome or Edge can.'
            )}
          >
            Choose folder for this session…
          </button>
        )}
        <input
          ref={(el) => el?.setAttribute('webkitdirectory', '')}
          hidden
          type="file"
          multiple
          aria-label="Choose an asset folder for this session"
          onChange={(e) => {
            const files = [...(e.currentTarget.files ?? [])];
            e.currentTarget.value = '';
            if (!files.length) return;
            void addSessionFolder(files).then((folder) => {
              if (folder) message(`Added ${folder.label} for this session`);
            });
          }}
        />
      </div>
      <p className={s.note}>
        Alpha0 scans these folders read-only and shows their files in the asset browser’s Drawing, 3D, Audio,
        Leftover and Files tabs, in a folder tree. Nothing is copied until you insert an asset, which imports
        it into the project. Folders are application settings kept on this device — they are not saved in the
        project file and are not included in exported preferences.
      </p>
      {!folders.length ? (
        <div className={s.empty}>
          <Icon name="FolderOpen" size={22} />
          <span>
            No asset folders yet. Add one to browse your drawings, models and sounds without importing them
            first.
          </span>
        </div>
      ) : (
        folders.map((folder) => {
          const scan = scans[folder.id];
          return (
            <div key={folder.id} className={s.row}>
              <Icon name="FolderOpen" size={16} />
              <div className={s.info}>
                <TextInput
                  ariaLabel={'Name for folder ' + folder.label}
                  value={folder.label}
                  maxLength={120}
                  onChange={(v) => renameFolder(folder.id, v)}
                />
                <small>{folder.path || 'Local folder'}</small>
                {!!scan?.error && scan.status !== 'permission' && (
                  <small className={s.error}>{scan.error}</small>
                )}
                {scan?.truncated && (
                  <small>Showing the first files found — narrow the folder to see the rest.</small>
                )}
              </div>
              <span className={s.status}>{statusText(folder, scan?.assets.length ?? 0, scan?.status)}</span>
              {scan?.status === 'permission' && (
                <button
                  type="button"
                  {...tip('Reconnect|Allow Alpha0 to read this folder again')}
                  onClick={() => void reconnect(folder.id)}
                >
                  <Icon name="Link" size={14} />
                </button>
              )}
              <button
                type="button"
                {...tip('Rescan|Re-read this folder now')}
                onClick={() => void rescan(folder.id)}
              >
                <Icon name="RefreshCw" size={14} />
              </button>
              <button
                type="button"
                {...tip('Remove folder|Unregister it. Files on disk are not touched')}
                onClick={() => {
                  removeFolder(folder.id);
                  message(`${folder.label} removed — files on disk were not touched`);
                }}
              >
                <Icon name="Trash2" size={14} />
              </button>
            </div>
          );
        })
      )}
    </div>
  );
}
