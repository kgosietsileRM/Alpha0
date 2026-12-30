import { useAlpha } from '@/alpha/state';
import { useEffect, useRef, useState } from 'react';
import { useCreativePlugins } from '@/alpha/creativePlugins';
import { invalidate, monitorEdit, sceneSize } from '@/engine/compositor';
import { refresh } from './workspace';
import { AlphaWorkspace } from '@/alpha/Workspace';
import { MaterialPanel } from '@/surface/MaterialPanel';
import { useSpace } from '@/space/Viewports';
import { EffectStudio } from '@/fx/Studio';
import { PersonalTools } from '@/studio/ToolBuilder';
import { Palette } from '@/draw/PaletteView';
import { ToolRail, InspectorRail } from '@/components/Rails';
import { Header } from '@/components/Header';
import { BenchDocks } from '@/studio/Workbench';
import { Theme } from '@/studio/Preferences';
import { Monitor } from '@/components/Monitor';
import { OverlayHost } from '@/components/OverlayHost';
import { importAssetFile, importFiles, openFileDetailed, openProjectPath, rememberShowcaseProject, saveProject } from '@/engine/io';
import { confirmProjectTransition } from '@/engine/projectGuard';
import { editor } from '@/state/editor';
import { play } from '@/engine/transport';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { ExportPanel } from '@/engine/export';
import { useView } from '@/state/editor';
import { timelineVisible } from '@/state/view';
import { PreviewWindow } from '@/timeline/PreviewWindow';
import { Timeline } from '@/timeline/Timeline';
import s from './App.module.css';
import { DividerGrip } from './Dividers';
import { MobileBar } from './MobileBar';
import { KeyboardAssist } from './KeyboardAssist';
import { RuntimeOpsCapture } from '@/studio/RuntimeOps';
import { handleCommandClick } from './interaction';
import { useStudio } from './useStudio';
import { closeDrawer } from './workspace';

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => void | Promise<void>;
  mozCancelFullScreen?: () => void | Promise<void>;
  msExitFullscreen?: () => void | Promise<void>;
  permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
  featurePolicy?: { allowsFeature?: (feature: string) => boolean };
};
type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => void | Promise<void>;
  mozRequestFullScreen?: () => void | Promise<void>;
  msRequestFullscreen?: () => void | Promise<void>;
};

function activeFullscreenElement() {
  const doc = document as FullscreenDocument;
  return (
    document.fullscreenElement ??
    doc.webkitFullscreenElement ??
    doc.mozFullScreenElement ??
    doc.msFullscreenElement ??
    null
  );
}

function nativeFullscreenPermitted() {
  const doc = document as FullscreenDocument;
  try {
    // Embedded previews often lack `allow="fullscreen"`. Prefer the CSS
    // fallback there rather than triggering a Permissions Policy violation.
    if (window.self !== window.top) return false;
    const policy = doc.permissionsPolicy ?? doc.featurePolicy;
    return policy?.allowsFeature ? policy.allowsFeature('fullscreen') : true;
  } catch {
    return false;
  }
}

function requestNativeFullscreen(element: HTMLElement): Promise<boolean> {
  try {
    const target = element as FullscreenElement;
    const request =
      target.requestFullscreen ??
      target.webkitRequestFullscreen ??
      target.mozRequestFullScreen ??
      target.msRequestFullscreen;
    if (!request) return Promise.resolve(false);
    return Promise.resolve(request.call(target)).then(
      () => true,
      () => false
    );
  } catch {
    // Some browsers throw synchronously when Permissions Policy blocks the
    // request; keep the already-open CSS fullscreen fallback active.
    return Promise.resolve(false);
  }
}

function exitNativeFullscreen() {
  const doc = document as FullscreenDocument;
  if (document.exitFullscreen) return document.exitFullscreen();
  if (doc.webkitExitFullscreen) return doc.webkitExitFullscreen();
  if (doc.mozCancelFullScreen) return doc.mozCancelFullScreen();
  if (doc.msExitFullscreen) return doc.msExitFullscreen();
}

function isAppFullscreen(app: HTMLElement | null) {
  const active = activeFullscreenElement();
  return !!app && !!active && app.contains(active);
}

export function App() {
  // First run opens the Aurora showcase film; once the blank project has been
  // touched (or replaced) this never fires again.
  useEffect(() => {
    const boot = () => {
      try {
        const st = editor(),
          p = st.project;
        if (p.name === 'Untitled' && !p.scenes[p.root]?.layers.length && !st.dirty && !st.pending)
          rememberShowcaseProject();
      } catch (reason) {
        // A failed first-run load must never freeze the start page.
        console.error('Unable to open the showcase film on first run', reason);
      }
    };
    const t = setTimeout(boot, 0);
    return () => clearTimeout(t);
  }, []);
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
                  await win.destroy();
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
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false,
      draining = false,
      again = false,
      unlisten: (() => void) | undefined;
    const drain = async () => {
      if (draining) {
        again = true;
        return;
      }
      draining = true;
      try {
        do {
          again = false;
          const paths = await invoke<string[]>('take_open_files');
          for (const path of paths) {
            if (disposed) return;
            const result = await openProjectPath(path);
            if (result.opened && !disposed) useAlpha.getState().go(result.mode ?? 'Artist');
          }
        } while (again && !disposed);
      } catch {
        /* Another instance or the operating system may have consumed the request. */
      } finally {
        draining = false;
      }
    };
    void import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        const stop = await listen('alpha0-open-file', () => void drain());
        if (disposed) stop();
        else {
          unlisten = stop;
          void drain();
        }
      })
      .catch(() => {});
    const androidPoll = /Android/i.test(navigator.userAgent)
      ? window.setInterval(() => void drain(), 800)
      : undefined;
    return () => {
      disposed = true;
      unlisten?.();
      if (androidPoll !== undefined) window.clearInterval(androidPoll);
    };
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
  const space = useSpace();
  const [mobilePlaybackOpen, setMobilePlaybackOpen] = useState(false);
  const [fullscreenPlaybackOpen, setFullscreenPlaybackOpen] = useState(false);
  const nativeFullscreen = useRef(false);
  const measureFullscreenLayout = () => {
    if (!editor().ready || !document.getElementById('stage')) return;
    sceneSize();
    monitorEdit();
  };
  const measureFullscreenLayoutRef = useRef(measureFullscreenLayout);
  const refreshFullscreenLayout = () => {
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      measureFullscreenLayoutRef.current();
    });
  };
  useEffect(() => {
    measureFullscreenLayoutRef.current = measureFullscreenLayout;
  });
  const startFullscreenPlayback = () => {
    const app = document.getElementById('app');
    // Start the CSS immersive fallback first. Native fullscreen is an optional
    // enhancement and must never block playback if the browser policy rejects it.
    setMobilePlaybackOpen(false);
    setFullscreenPlaybackOpen(true);
    nativeFullscreen.current = false;
    try {
      const active = activeFullscreenElement();
      nativeFullscreen.current = isAppFullscreen(app);
      // Keep the native request in the tap/click call stack for browsers that
      // require user activation. A denied or unsupported request leaves the
      // in-app fullscreen view active.
      if (app && !active && nativeFullscreenPermitted()) {
        void requestNativeFullscreen(app)
          .then((entered) => {
            nativeFullscreen.current = entered && isAppFullscreen(app);
          })
          .catch(() => {
            nativeFullscreen.current = false;
          });
      }
    } catch {
      nativeFullscreen.current = false;
    }
    if (!editor().playing) play(1);
    refreshFullscreenLayout();
  };
  const exitFullscreenPlayback = () => {
    const app = document.getElementById('app');
    const ownsNativeFullscreen = isAppFullscreen(app);
    setFullscreenPlaybackOpen(false);
    nativeFullscreen.current = false;
    if (ownsNativeFullscreen) {
      try {
        void Promise.resolve(exitNativeFullscreen()).catch(() => {});
      } catch {
        // The in-app fullscreen layout still closes even if native exit fails.
      }
    }
    refreshFullscreenLayout();
  };
  useEffect(() => {
    if (!fullscreenPlaybackOpen) return;
    const syncFullscreen = () => {
      const app = document.getElementById('app');
      const active = isAppFullscreen(app);
      const exitedNativeFullscreen = nativeFullscreen.current && !active;
      nativeFullscreen.current = active;
      if (exitedNativeFullscreen) setFullscreenPlaybackOpen(false);
      refreshFullscreenLayout();
    };
    const events = [
      'fullscreenchange',
      'webkitfullscreenchange',
      'mozfullscreenchange',
      'MSFullscreenChange',
    ];
    events.forEach((event) => document.addEventListener(event, syncFullscreen));
    return () => events.forEach((event) => document.removeEventListener(event, syncFullscreen));
  }, [fullscreenPlaybackOpen]);
  useEffect(() => {
    if (!fullscreenPlaybackOpen) return;
    const escapeFallback = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isAppFullscreen(document.getElementById('app'))) {
        setFullscreenPlaybackOpen(false);
        refreshFullscreenLayout();
      }
    };
    const viewportChanged = () => requestAnimationFrame(measureFullscreenLayout);
    window.addEventListener('keydown', escapeFallback, true);
    window.addEventListener('orientationchange', viewportChanged);
    window.addEventListener('resize', viewportChanged);
    window.visualViewport?.addEventListener('resize', viewportChanged);
    window.visualViewport?.addEventListener('scroll', viewportChanged);
    return () => {
      window.removeEventListener('keydown', escapeFallback, true);
      window.removeEventListener('orientationchange', viewportChanged);
      window.removeEventListener('resize', viewportChanged);
      window.visualViewport?.removeEventListener('resize', viewportChanged);
      window.visualViewport?.removeEventListener('scroll', viewportChanged);
    };
  }, [fullscreenPlaybackOpen]);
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
        data-space={space || undefined}
        data-fullscreen-playback={fullscreenPlaybackOpen || undefined}
        onClick={handleCommandClick}
      >
        <Header timeline={timeline} />
        <div id="studio" className={s.studio} style={page === 'Artist' ? undefined : { display: 'none' }}>
          <section id="workbench" className={s.workbench} aria-label="Scene editor">
            <ToolRail />
            <BenchDocks />
            <DividerGrip id="grip-left" />
            <Monitor
              failed={failed}
              mobilePlaybackOpen={mobilePlaybackOpen}
              onMobilePlaybackChange={setMobilePlaybackOpen}
              fullscreenPlaybackOpen={fullscreenPlaybackOpen}
              onFullscreenPlaybackChange={(open) => {
                if (open) setFullscreenPlaybackOpen(true);
                else exitFullscreenPlayback();
              }}
            />

            <InspectorRail />
            <DividerGrip id="grip-right" />
          </section>
          <DividerGrip id="hgrip" />
          <Timeline visible={timeline} />
        </div>
        {page !== 'Artist' && <AlphaWorkspace page={page} />}
        <MobileBar
          playbackControlsOpen={mobilePlaybackOpen}
          onPlaybackControlsChange={setMobilePlaybackOpen}
          onStartFullscreenPlayback={startFullscreenPlayback}
        />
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
      <KeyboardAssist />
      <RuntimeOpsCapture />
      <input
        type="file"
        multiple
        id="mediaInput"
        accept="audio/*,video/*,image/*,.aa0,.json,.kinetic,.glb,.gltf,.bin,.fbx,.obj,.mtl,.tga"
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
          if (file) void importAssetFile(file);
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
            void openFileDetailed(file).then((result) => {
              if (result.opened) useAlpha.getState().go(result.mode ?? 'Artist');
            });
          }
          e.currentTarget.value = '';
        }}
      />
    </>
  );
}
