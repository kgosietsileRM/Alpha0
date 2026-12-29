import { useEffect, useState } from 'react';
import { exportFile } from '@/engine/exportFile';
import { exportDialog } from '@/engine/export';
import { uid } from '@/model/math';
import { useAlpha, type AlphaMode } from './state';
import { localItems, localWrite, type LocalItem } from './library';
import {
  assertCreativeIdentity,
  builtinCreative,
  parseCreative,
  useCreativePlugins,
} from './creativePlugins';
import { openPlugin } from './PluginPanel';
import { DeveloperGraph } from './DeveloperGraph';
import { CreativeDeveloper } from './CreativeDeveloper';
import devStyles from './DeveloperGraph.module.css';
import { parsePlugin, actionLabels, requiredActions } from './plugins';
import { confirmDialog } from '@/components/Fields';
import { say } from '@/app/overlays';
import { HomeScreen } from './HomeScreen';
import { requireFeature, StudioLock } from '@/licensing/gate';
import { useFeature } from '@/licensing/store';
import { Writer } from './Writer';
import s from './Workspace.module.css';

function Marketplace() {
  const [items, setItems] = useState<LocalItem[]>([]),
    [error, setError] = useState('');
  const refresh = () => {
    void localItems()
      .then(setItems)
      .catch(() => setError('Local storage is unavailable in this browser.'));
  };
  useEffect(refresh, []);
  async function review(item: LocalItem) {
    if (!requireFeature('marketplaceInstall')) return;
    try {
      if (item.file.size > 100000) throw Error('Plugin exceeds 100 KB');
      const raw = await item.file.text();
      const data: unknown = JSON.parse(raw);
      if (data && typeof data === 'object' && 'alpha0Creative' in data) {
        const plugin = parseCreative(raw);
        await assertCreativeIdentity(plugin, item.id);
        confirmDialog(
          'Install ' + plugin.name,
          `${plugin.description} · ${plugin.kind} graph · Author: ${plugin.author || 'Not specified'} · Version: ${plugin.version}. Panel actions: ${
            plugin.panel
              ? requiredActions(plugin.panel)
                  .map((action) => actionLabels[action])
                  .join(', ') || 'None'
              : 'None'
          }. Runs validated built-in nodes only; no external code.`,
          'Install',
          () => {
            void assertCreativeIdentity(plugin, item.id)
              .then(() => localWrite({ ...item, installed: true }))
              .then(async () => {
                await useCreativePlugins.getState().refresh();
                refresh();
              })
              .catch((error: unknown) =>
                setError(error instanceof Error ? error.message : 'Could not install the plugin.')
              );
          }
        );
        return;
      }
      const plugin = parsePlugin(raw);
      const actions = requiredActions(plugin).map((action) => actionLabels[action]);
      confirmDialog(
        'Install ' + plugin.name,
        `${plugin.description || 'Declarative panel'} · Author: ${plugin.author || 'Not specified'} · Version: ${plugin.version || 'Not specified'}. Built-in actions: ${actions.join(', ') || 'None'}. No external code is executed.`,
        'Install',
        () => {
          void localWrite({ ...item, installed: true })
            .then(refresh)
            .catch(() => setError('Could not install the plugin.'));
        }
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid plugin package');
    }
  }
  async function launch(item: LocalItem) {
    try {
      if (item.file.size > 100000) throw Error('Plugin exceeds 100 KB');
      const raw = await item.file.text();
      const data: unknown = JSON.parse(raw);
      if (data && typeof data === 'object' && 'alpha0Creative' in data) {
        parseCreative(raw);
        useAlpha.getState().go('Artist');
        say('In Artist, open a Node Graph and choose Presets → Installed plugins.', 'Info');
      } else openPlugin(parsePlugin(raw));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Invalid plugin package');
    }
  }
  return (
    <div className={s.workspace}>
      <div className={s.heading}>
        <div>
          <p className={s.eyebrow}>ALPHA0 / MARKETPLACE</p>
          <h1>Your content library.</h1>
          <p>
            Store and retrieve local files. Public discovery, accounts and publishing are not connected yet.
          </p>
        </div>
        <div className={s.row}>
          <button
            className="button"
            onClick={() => {
              void (async () => {
                try {
                  for (const kind of ['sound', 'photo', 'vector'] as const) {
                    const p = builtinCreative(kind);
                    const name = p.id + (p.version === '0.1.0' ? '' : '-' + p.version) + '.a0x';
                    const existing = await localItems();
                    if (!existing.some((i) => i.name === name)) {
                      const file = new File([JSON.stringify(p)], name, { type: 'application/json' });
                      await localWrite({ id: uid(), name, type: file.type, file });
                    }
                  }
                  refresh();
                } catch {
                  setError('Could not add creative packages to local storage.');
                }
              })();
            }}
          >
            Add creative starter packages
          </button>
          <label className={`button ${s.upload}`}>
            + Add local files
            <input
              hidden
              multiple
              type="file"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                void (async () => {
                  try {
                    for (const file of files)
                      await localWrite({ id: uid(), name: file.name, type: file.type || 'File', file });
                    refresh();
                  } catch {
                    setError('Could not store the file. Check browser storage and available space.');
                  }
                })();
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>
      <div className={s.notice}>
        Local library only · Files are stored in this browser. Adding a file does not execute or install a
        plugin. Review and install a valid .a0x explicitly. Back up important files.
      </div>
      {error && <p role="alert">{error}</p>}
      <h2>
        Local content <small>({items.length})</small>
      </h2>
      <div className={s.shots}>
        {items.map((item) => (
          <article className={s.shot} key={item.id}>
            <strong>{item.name}</strong>
            <p>
              {item.type} · {(item.file.size / 1024).toFixed(1)} KB
            </p>
            <div className={s.row}>
              {item.name.toLowerCase().endsWith('.a0x') &&
                (item.installed ? (
                  <>
                    <button className="button" onClick={() => void launch(item)}>
                      Open panel
                    </button>
                    <button
                      className="button"
                      onClick={() => {
                        void localWrite({ ...item, installed: false })
                          .then(async () => {
                            await useCreativePlugins.getState().refresh();
                            refresh();
                          })
                          .catch(() => setError('Could not uninstall the plugin.'));
                      }}
                    >
                      Uninstall
                    </button>
                  </>
                ) : (
                  <button className="button" onClick={() => void review(item)}>
                    Review & install
                  </button>
                ))}
              <button className="button" onClick={() => exportFile(item.file, item.name)}>
                Download
              </button>
              <button
                className="button"
                onClick={() => {
                  void localWrite(item.id)
                    .then(async () => {
                      await useCreativePlugins.getState().refresh();
                      refresh();
                    })
                    .catch(() => setError('Could not remove file.'));
                }}
              >
                Remove
              </button>
            </div>
          </article>
        ))}
      </div>
      {!items.length && <p className={s.muted}>No local content yet. Add files to keep them here.</p>}
    </div>
  );
}
function Developer() {
  const [graphType, setGraphType] = useState<'panel' | 'creative'>('panel');
  return (
    <div className={devStyles.root}>
      <nav className={devStyles.modebar} aria-label="Developer graph type">
        <button
          className={devStyles.tool}
          aria-pressed={graphType === 'panel'}
          onClick={() => setGraphType('panel')}
        >
          Panel graph
        </button>
        <button
          className={devStyles.tool}
          aria-pressed={graphType === 'creative'}
          onClick={() => setGraphType('creative')}
        >
          Creative graph
        </button>
      </nav>
      {graphType === 'panel' ? <DeveloperGraph /> : <CreativeDeveloper />}
    </div>
  );
}

export function AlphaWorkspace({ page }: { page: 'Home' | Exclude<AlphaMode, 'Artist'> }) {
  const developerUnlocked = useFeature('developerAuthoring');
  return (
    <main className={`${s.shell} ${page === 'Developer' ? s.developerShell : ''}`}>
      {page === 'Home' ? (
        <HomeScreen />
      ) : page === 'Writer' ? (
        <Writer />
      ) : page === 'Marketplace' ? (
        <Marketplace />
      ) : developerUnlocked ? (
        <Developer />
      ) : (
        <StudioLock
          feature="developerAuthoring"
          title="Developer is a Studio tool."
          body="Build reusable panel graphs, package .a0x plugins and expose controls to Artist. Everything you already installed or authored stays available."
          bullets={[
            'Panel and creative graph authoring',
            'Package plugins with exposed controls',
            'Up to 8 local profiles for shared machines',
            'Hosted review and comments with a subscription',
          ]}
        />
      )}
      {page !== 'Developer' && page !== 'Home' && (
        <button
          className={`button ${s.export}`}
          onClick={() => {
            if (requireFeature('export')) exportDialog();
          }}
        >
          Export project media ↗
        </button>
      )}
    </main>
  );
}
