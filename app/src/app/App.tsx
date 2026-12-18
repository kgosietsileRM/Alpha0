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
import { importFiles, openFile } from '@/engine/io';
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
        id="fileInput"
        accept=".a0,.a0t,.json,.kinetic,application/json"
        hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) {
            void openFile(file);
            useAlpha.getState().go('Artist');
          }
          e.currentTarget.value = '';
        }}
      />
    </>
  );
}
