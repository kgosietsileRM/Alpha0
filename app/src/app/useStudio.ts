import { activatePreferences } from '@/studio/Preferences';
import { session, update } from '@/art/pixel/surface';
import { useRuler } from '@/art/utility';
import { closeAudio } from '@/engine/audio';
import { loadBuiltins, paintPreview, sceneSize } from '@/engine/compositor';
import { cancelRender } from '@/engine/export';
import { clearSaveTimer, db, recovery, store } from '@/engine/io';
import { pause } from '@/engine/transport';
import { editor, patchUI, useEditor } from '@/state/editor';
import { adoptProfileName } from '@/state/userProfiles';
import type { EditorUI } from '@/state/view';
import { measureTimeline } from '@/timeline/viewport';
import { useLayoutEffect, useState } from 'react';
import { wireDrop } from './canvas';
import { resetGesture } from './gesture';
import { wireApp } from './interaction';
import { disposeOverlays } from './overlays';
import { refresh, workLayout } from './workspace';

let artwork: Promise<void> | undefined;
let storage: Promise<void> | undefined;

/** The canvases must exist before measuring the scene or registering pointer input.
 * In development StrictMode remounts effects; reuse decoding but not listeners. */
export function useStudio(mode: EditorUI['uiMode'], left: boolean, right: boolean, timeline: boolean) {
  const [error, setError] = useState(false);
  useLayoutEffect(() => {
    workLayout();
    if (editor().ready) refresh();
  }, [mode, left, right, timeline]);
  useLayoutEffect(() => {
    const scope = new AbortController();
    const { signal } = scope;
    wireApp(signal);
    // A partially drawn marquee or crop must not steal Enter/Escape from a new
    // tool, layer or scene. Finished selections belong to their exposure.
    const unwatch = useEditor.subscribe((state, prev) => {
      const u = state.ui,
        v = prev.ui;
      const moved = u.scene !== v.scene || state.project.uid !== prev.project.uid;
      if (moved) useRuler.setState({ pts: [], readout: '' });
      if (
        moved ||
        u.sel[0] !== v.sel[0] ||
        u.frame !== v.frame ||
        u.tool !== v.tool ||
        u.artMode !== v.artMode ||
        u.spaceOpen !== v.spaceOpen
      ) {
        if (session().quad || session().polygon) update({ quad: undefined, polygon: undefined });
      }
    });
    signal.addEventListener('abort', unwatch, { once: true });
    wireDrop(signal);
    storage ??= recovery()
      .then(async () => {
        if (!db) return;
        const [shortcutMap, profile, picks, artPicks] = await Promise.all([
          store('shortcuts'),
          store('artist'),
          store('inkPicks'),
          store('artPicks'),
        ]);
        // A tool chosen during startup wins over a stored preference.
        patchUI({
          shortcutMap: shortcutMap ?? {},
          profile,
          artPicks: { ...artPicks, ...editor().ui.artPicks },
          inkPicks: { ...picks, ...editor().ui.inkPicks },
        });
        if (profile) adoptProfileName(profile);
      })
      .catch(() => {});
    artwork ??= loadBuiltins();
    artwork
      .then(() => {
        if (signal.aborted) return;
        activatePreferences();
        refresh();
        document.fonts.ready.then(() => {
          if (signal.aborted) return;
          sceneSize();
          paintPreview();
          measureTimeline();
        });
      })
      .catch((reason) => {
        if (signal.aborted) return;
        console.error('Unable to initialize preview', reason);
        setError(true);
      });
    return () => {
      scope.abort();
      resetGesture();
      cancelRender();
      disposeOverlays();
      clearSaveTimer();
      if (editor().pending) editor().cancelEdit();
      pause();
      closeAudio();
    };
  }, []);
  return error;
}
