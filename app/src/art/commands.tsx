import { closeDrawer, setWorkspace } from '@/app/workspace';
import { showPalette, hidePalette } from '@/draw/palette';
import { register, run } from '@/commands/registry';
import { paintOverlay } from '@/engine/compositor';
import { pause } from '@/engine/transport';
import { leaveRig } from '@/flat/rigActions';
import { forget } from '@/ink/guide';
import { isInk } from '@/ink/tools';
import { cur } from '@/state/access';
import { patchUI, readUI } from '@/state/editor';
import { isArt, pixelOnly, shared } from './catalog';
import { memory } from './memory';
import { pixelAction } from './pixel/input';
import { update } from './pixel/surface';
import { areaAction } from './boards';
import { chartDialog, frameDialog } from './objects';
import { makeSymbol } from './symbols';
import { applyInk } from './coloring';

register({
  'art-mode': (v, el) => {
    const mode = v === 'pixel' ? 'pixel' : 'vector',
      ui = readUI();
    const t = ui.artPicks[mode];
    patchUI({ artMode: mode });
    if (mode === 'vector' && t && isInk(t)) {
      run('ink-tool', t);
      patchUI({ artMode: 'vector', drawAs: 'vector' });
    } else if (
      t &&
      isArt(t) &&
      (mode === 'pixel' ? pixelOnly.includes(t) || shared.includes(t) : !pixelOnly.includes(t))
    )
      run('art-tool', t);
    else if (mode === 'pixel') run('art-tool', 'pxBrush');
    else run('ink-tool', 'pen');
    // A mode change inside the phone drawer is not a tool pick. Let the
    // user browse the new family without having to open the drawer again.
    if (ui.drawer === 'library' && el instanceof HTMLElement && el.closest('[data-toolbox]'))
      patchUI({ drawer: 'library' });
  },
  'art-tool': (v) => {
    if (!isArt(v)) return;
    pause();
    const ui = readUI();
    if (ui.rigLayer && cur()?.skeleton) leaveRig();
    if (ui.uiMode === 'time') setWorkspace('studio');
    const mode =
      pixelOnly.includes(v) || v === 'eraser' ? 'pixel' : shared.includes(v) ? ui.artMode : 'vector';
    forget();
    update({ polygon: undefined, quad: undefined });
    patchUI({
      artMode: mode,
      drawAs: mode,
      tool: v,
      ...memory(v, mode),
      clipTool: 'select',
      spaceOpen: false,
      rigLayer: undefined,
      anchor2: undefined,
      join2: undefined,
      trace2: undefined,
      art: { ...ui.art, pair: '', source: false, paintPick: undefined },
    });
    closeDrawer();
    paintOverlay();
  },
  'art-options': () => {
    closeDrawer();
    showPalette();
  },
  'art-chart': () => chartDialog(),
  'art-photo': () => frameDialog(),
  'art-symbol': () => makeSymbol(),
  'art-apply': (v) => applyInk(readUI().ink, v === 'edge'),
  'art-pixel': (v) => pixelAction(v),
  'art-area': (v) => areaAction(v),
  'art-done': hidePalette,
});
