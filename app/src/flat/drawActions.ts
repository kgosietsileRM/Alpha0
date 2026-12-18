import { closeDrawer } from '@/app/workspace';
import { say } from '@/app/overlays';
import { register, run } from '@/commands/registry';
import type { InkMode } from '@/model/types';
import { L, cur, scene } from '@/state/access';
import { patchUI, readUI, selectLayer } from '@/state/editor';
import { mutate } from '@/state/history';
import { scrollToLayer, setMode } from '@/timeline/viewport';
import { lockedArt, drawingOwner } from './context';
import { addArt, makeDrawGroup } from './draw';

export function startDrawing(mode: InkMode = 'pixel', destination?: string) {
  const dest = L(destination);
  if (dest && lockedArt(scene(), dest)) return say('Unlock the group before adding artwork', 'Lock');
  const current = drawingOwner(scene(), cur());
  if (current && mode === 'vector' && !dest) return run('ink-mode', 'vector');
  mutate(() => {
    const g = makeDrawGroup(scene(), mode, readUI().frame, cur(), dest);
    selectLayer(g.id);
    patchUI({
      tool: 'brush',
      drawAs: mode,
      artMode: mode,
      section: 'art',
      spaceOpen: false,
      layerFilter: 'all',
      layerQ: '',
    });
  }, 'Draw group added');
  closeDrawer();
  if (!dest && readUI().mode !== 'timeline') setMode('timeline');
  scrollToLayer(cur()!.id);
}
register({
  'ink-mode': (v) => {
    const drawAs = v === 'vector' ? 'vector' : 'pixel';
    if (!drawingOwner(scene(), cur()) && !cur()?.cels) return startDrawing(drawAs);
    patchUI({ tool: 'brush', drawAs, artMode: drawAs, spaceOpen: false, rigLayer: undefined });
    closeDrawer();
  },
  'paint-layer': (v) => {
    const active = cur(),
      group = drawingOwner(scene(), active),
      f = readUI().frame;
    if (group && lockedArt(scene(), group)) return say('Unlock the draw group to add a paint layer', 'Lock');
    mutate(() => {
      const g = group || makeDrawGroup(scene(), 'pixel', f, active);
      const l = addArt(scene(), g, 'drawing', f);
      selectLayer(l.id);
      patchUI({
        tool: v === 'keep-tool' ? readUI().tool : 'brush',
        drawAs: 'pixel',
        artMode: 'pixel',
        section: 'drawing',
        spaceOpen: false,
        rigLayer: undefined,
      });
    }, 'New paint layer');
    closeDrawer();
    scrollToLayer(cur()!.id);
  },
  'pick-art': (v) => {
    run('pick-layer', v);
    patchUI({ section: 'art' });
  },
});
