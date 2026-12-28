import { Sync } from './Sync';
import { RecordRoom } from './Record';
import { Mixer } from './Mixer';
import { Effects } from '@/desk/Effects';
import type { ReactNode } from 'react';
import { useDesk } from './desk';
import { Cut } from './Cut';
import { Pane, Shell } from '@/desk/Shell';
import { Library } from '@/components/Library';
import { Viewer } from '@/desk/Viewer';
import { Rail } from '@/desk/Rail';
import { insertAsset } from '@/commands/edit';
import { importFiles } from '@/engine/io';
import { findExternalAsset, insertExternalAsset } from '@/studio/assetFolders';

/** The Asset Browser occupies the media panel in Edit rooms — the same
 * Library as in the studio, so browsing, searching and inserting behave
 * identically everywhere. Dropping files here still imports them. */
function AssetPanel() {
  return (
    <Pane id="media">
      <div
        style={{ height: '100%' }}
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
        <Library embedded />
      </div>
    </Pane>
  );
}

export function Edit({ tabs }: { tabs: ReactNode }) {
  const tab = useDesk((st) => st.tab);
  return (
    <Shell tabs={tabs} viewer={<Viewer />} rail={<Rail />}>
      {['Effects', 'Cut'].includes(tab) ? <AssetPanel /> : <div id="assets" hidden />}
      {tab === 'Sync' ? (
        <Sync />
      ) : tab === 'Record' ? (
        <RecordRoom />
      ) : tab === 'Mixer' ? (
        <Mixer />
      ) : tab === 'Effects' ? (
        <Effects />
      ) : (
        <Cut />
      )}
    </Shell>
  );
}
