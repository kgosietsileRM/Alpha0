import { memory } from '@/art/memory';
import { addCompAsset, enterScene } from '@/commands/forms';
import { mutate } from '@/state/history';
import { setMode } from '@/timeline/viewport';
import { garden } from './garden';
import { lockedArt } from '@/flat/context';
import { targets } from './targets';
import { showPalette, hidePalette } from '@/draw/palette';
import { closeDrawer, setWorkspace } from '@/app/workspace';
import { register, run } from '@/commands/registry';
import { paintOverlay } from '@/engine/compositor';
import { pause } from '@/engine/transport';
import { leaveRig } from '@/flat/rigActions';
import { cur, scene } from '@/state/access';
import { workingProject, selectLayer, patchUI, readUI } from '@/state/editor';
import { adjust } from './Controls';
import { deletePoint, finishTrace, toggleClosed } from './edit';
import { forget } from './guide';
import { store } from '@/engine/io';
import { isInk, rememberTool } from './tools';

register({
  'orbit-garden': () => {
    mutate(() => {
      const { sc, lead } = garden();
      workingProject().scenes[sc.id] = sc;
      addCompAsset(sc);
      enterScene(sc.id);
      setMode('timeline');
      selectLayer(lead.id);
      patchUI({
        lib: 'tools',
        leftOpen: true,
        rightOpen: true,
        section: 'drawing',
        assetQ: '',
        uiMode: 'studio',
        spaceOpen: false,
        tool: 'select',
        rigLayer: undefined,
      });
      closeDrawer();
    }, 'Orbit garden · Edit the star in Drawing');
  },
  'ink-tool': (v) => {
    if (!isInk(v)) return;
    const ui = readUI(),
      inkPicks = rememberTool(ui.inkPicks, v),
      l = cur();
    pause();
    if (ui.rigLayer && l?.skeleton) leaveRig();
    if (ui.uiMode === 'time') setWorkspace('studio');
    forget();
    patchUI({
      tool: v,
      clipTool: 'select',
      spaceOpen: false,
      rigLayer: undefined,
      drawAs: v === 'paintbrush' && l?.type === 'drawing' ? 'pixel' : 'vector',
      trace2: undefined,
      anchor2: undefined,
      join2: undefined,
      ...(l?.inkPath ? { section: 'drawing' } : {}),
      artMode: v === 'paintbrush' && l?.type === 'drawing' ? 'pixel' : 'vector',
      ...memory(v, 'vector'),
      inkPicks,
    });
    if (inkPicks !== ui.inkPicks) store('inkPicks', inkPicks).catch(() => {});
    closeDrawer();
    paintOverlay();
  },
  'ink-shelf': () => run('shelf', 'tools'),
  'ink-layout': () => adjust({ quickList: !readUI().options2.quickList }),
  'ink-options': () => {
    closeDrawer();
    showPalette();
  },
  'ink-done': hidePalette,
  'ink-close': () => {
    forget();
    finishTrace(true);
  },
  'ink-closed': () => {
    forget();
    if (readUI().trace2) finishTrace(true);
    else toggleClosed();
  },
  'ink-continue': () => {
    const l = cur();
    if (!l || lockedArt(scene(), l)) return;
    const t = targets(l)[0];
    if (!t || t.paths.length !== 1 || t.paths[0].closed || t.paths[0].knots.length < 2) return;
    run('ink-tool', 'pen');
    patchUI({ trace2: { layer: l.id, drawing: t.drawing, resumed: t.paths[0].knots.length } });
    paintOverlay();
  },
  'ink-finish': () => {
    forget();
    finishTrace();
  },
  'ink-delete': () => {
    const p = readUI().anchor2;
    if (p) {
      forget();
      deletePoint(p);
    }
  },
});
