import { Sync } from './Sync';
import { RecordRoom } from './Record';
import { Sounds } from './Sounds';
import { Mixer } from './Mixer';
import { Effects } from '@/desk/Effects';
import type { ReactNode } from 'react';
import { useDesk } from './desk';
import { Cut } from './Cut';
import { Shell } from '@/desk/Shell';
import { Pool } from '@/desk/Pool';
import { Viewer } from '@/desk/Viewer';
import { Rail } from '@/desk/Rail';
export function Edit({ tabs }: { tabs: ReactNode }) {
  const tab = useDesk((st) => st.tab);
  return (
    <Shell tabs={tabs} viewer={<Viewer />} rail={<Rail />}>
      {['Effects', 'Sounds', 'Cut'].includes(tab) ? <Pool /> : <div id="assets" hidden />}
      {tab === 'Sync' ? (
        <Sync />
      ) : tab === 'Record' ? (
        <RecordRoom />
      ) : tab === 'Sounds' ? (
        <Sounds />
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
