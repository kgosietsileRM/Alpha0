import { useAlpha } from '@/alpha/state';
import { useEffect } from 'react';
import { useCreativePlugins } from '@/alpha/creativePlugins';
import { invalidate, monitorEdit } from '@/engine/compositor';
import { refresh } from './workspace';
import { AlphaWorkspace } from '@/alpha/Workspace';
import { MaterialPanel } from '@/surface/MaterialPanel';
import { EffectStudio } from '@/fx/Studio';
import { PersonalTools } from '@/studio/ToolBuilder';
import { Palette } from '@/draw/PaletteView';
import { ToolRail, InspectorRail } from '@/components/Rails';
import { Header } from '@/components/Header';
import { BenchDocks } from '@/studio/Workbench';
import { Theme } from '@/studio/Preferences';
import { Monitor } from '@/components/Monitor';
import { OverlayHost } from '@/components/OverlayHost';
import { importAssetFile, importFiles, openFile, saveProject } from '@/engine/io';
import { confirmProjectTransition } from '@/engine/projectGuard';
import { editor } from '@/state/editor';
import { isTauri } from '@tauri-apps/api/core';
import { ExportPanel } from '@/engine/export';
import { useView } from '@/state/editor';
import { timelineVisible } from '@/state/view';
import { PreviewWindow } from '@/timeline/PreviewWindow';
import { Timeline } from '@/timeline/Timeline';
import s from './App.module.css';
import { DividerGrip } from './Dividers';
import { handleCommandClick } from './interaction';
import { useStudio } from './useStudio';
import { closeDrawer } from './workspace';

export function App() {
  useEffect(() => {
    let disposed = false,
      allowClose = false,
      prompting = false;
    let unlisten: (() => void) | undefined;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!isTauri() && (editor().dirty || editor().pending)) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    if (isTauri())
      void import('@tauri-apps/api/window')
        .then(async ({ getCurrentWindow }) => {
          const win = getCurrentWindow();
          const stop = await win.onCloseRequested((event) => {
            if (allowClose || (!editor().dirty && !editor().pending)) return;
            event.preventDefault();
            if (prompting) return;
            prompting = true;
            void confirmProjectTransition(saveProject)
              .then(async (ok) => {
                if (ok && !disposed) {
                  allowClose = true;
                  await win.close();
                }
              })
              .catch(() => {
                allowClose = false;
              })
              .finally(() => {
                prompting = false;
              });
          });
          if (disposed) stop();
          else unlisten = stop;
        })
        .catch(() => {});
    return () => {
      disposed = true;
      window.removeEventListener('beforeunload', beforeUnload);
      unlisten?.();
    };
  }, []);
  useEffect(() => {
    const stop = useCreativePlugins.subscribe(() => {
      invalidate();
      refresh();
      monitorEdit();
    });
    void useCreativePlugins.getState().refresh();
    return stop;
  }, []);
  const { uiMode, drawer, leftOpen, rightOpen, timeline, editing } = useView((ui) => ({
    uiMode: ui.uiMode,
    drawer: ui.drawer,
    leftOpen: ui.leftOpen,
    rightOpen: ui.rightOpen,
    timeline: timelineVisible(ui),
    editing: ui.mode === 'edit' && timelineVisible(ui),
  }));
  const page = useAlpha((state) => state.page);
  const failed = useStudio(uiMode, leftOpen, rightOpen, timeline);
  return (
    <>
      <main
        id="app"
        className={s.frame}
        data-mode={uiMode}
        data-timeline={timeline}
        data-edit={editing || undefined}
        data-left={leftOpen}
        data-right={rightOpen}
        data-drawer={drawer ?? undefined}
        onClick={handleCommandClick}
      >
        <Header timeline={timeline} />
        <div id="studio" className={s.studio} style={page === 'Artist' ? undefined : { display: 'none' }}>
          <section id="workbench" className={s.workbench} aria-label="Scene editor">
            <ToolRail />
            <BenchDocks />
            <DividerGrip id="grip-left" />
            <Monitor failed={failed} />

            <InspectorRail />
            <DividerGrip id="grip-right" />
          </section>
          <DividerGrip id="hgrip" />
          <Timeline visible={timeline} />
        </div>
        {page !== 'Artist' && <AlphaWorkspace page={page} />}
        <PreviewWindow />
        <PersonalTools />
      </main>
      <div id="mobile-dim" className={s.mobileDim} onClick={closeDrawer} />
      <Palette />
      <Theme />
      <EffectStudio />
      <ExportPanel />
      <MaterialPanel />
      <OverlayHost />
      <input
        type="file"
        multiple
        id="mediaInput"
        accept="audio/*,video/*,image/*,.json,.kinetic,.glb,.gltf,.bin,.fbx,.obj,.mtl,.tga"
        hidden
        onChange={(e) => {
          if (e.currentTarget.files?.length) void importFiles(Array.from(e.currentTarget.files));
          e.currentTarget.value = '';
        }}
      />
      <input
        type="file"
        id="assetInput"
        accept=".aa0,application/zip"
        hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) void importAssetFile(file, true);
          e.currentTarget.value = '';
        }}
      />
      <input
        type="file"
        id="fileInput"
        accept=".a0,.a0t,.json,.kinetic,application/json"
        hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) {
            void openFile(file).then((opened) => {
              if (opened) useAlpha.getState().go('Artist');
            });
          }
          e.currentTarget.value = '';
        }}
      />
    </>
  );
}
