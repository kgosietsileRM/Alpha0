import { isTauri } from '@tauri-apps/api/core';
import { createDesktopGif } from './nativeGif';
import { mapGifPalette, quantizeGifPalette } from './gifPalette';
import { exportWav, wavBytes } from './wav';
import { exportArchive } from './archive';
import { modes, type RenderMode } from '@/space/data';
import { $, makeCanvas, waitFrame } from '@/app/dom';
import { closeDialog, modal, say, type FormValues } from '@/app/overlays';
import { field, toggleField, confirmAction } from '@/components/Fields';
import { Checkbox, Range, Select, TextInput } from '@/components/FormControls';
import { assets } from '@/space/assets';
import formStyles from '@/components/Fields.module.css';
import { audibles, audioPlay, getAudio, mixAudio, stopSound, type NodeAudioTap } from '@/engine/audio';
import { renderAudioMix } from '@/engine/nativeMix';
import { clearNativeTimelineCache, prewarmNativeTimeline } from './nativeTimeline';
import { paintPreview, renderScene, sources } from '@/engine/compositor';
import { clearFlowState } from '@/nodes/evaluate';
import { clearNodeCache, limitNotices, sceneFrame } from '@/nodes/runtime';
import { requireBlob } from './blobGuard';
import { renderSamples } from '@/engine/footage';
import { bundle, canRecord, safeName, projectArchiveBlob, renderProjectThumbnail } from '@/engine/io';
import {
  chooseDestination,
  writeDestination,
  writeProjectDestination,
  destinationResultMessage,
  type Destination,
  type DestinationWriteOptions,
} from './saveFile';
import { type RenderTask } from '@/engine/types';
import { clamp, pad } from '@/model/math';
import { isIn } from '@/model/tracks';
import { type Scene } from '@/model/types';
import { celAt, clock, keyRefs, scene } from '@/state/access';
import { editor, patchUI, readUI, useEditor, workingProject } from '@/state/editor';
import { saveRecentProjectSnapshot } from '@/state/recentProjects';
import { rememberProjectTemplate } from '@/state/projectTemplates';
import { create } from 'zustand';
import { useWindowFrame } from '@/components/WindowFrame';
import panelStyles from './ExportPanel.module.css';
import type { Palette } from 'gifenc';
import { useMemo, useRef, useState } from 'react';
import { Icon, tip } from '@/components/controls';
import { useRenderProof } from './proof';
import { outputShot, shotWindow, outputRange, outputSize } from './outputRange';

export function offlineMedia() {
  return workingProject().media.filter(
    (m) =>
      !m.builtin &&
      !m.scene &&
      (m.type === 'model'
        ? !assets.has(m.id)
        : ['image', 'video', 'audio'].includes(m.type) && !sources[m.id])
  );
}

export let renderTask: RenderTask | null = null;
export function cancelRender() {
  if (renderTask) renderTask.cancel = true;
}

function ExportFields({ sc, formats, initial }: { sc: Scene; formats: string[][]; initial: string }) {
  const [format, setFormat] = useState(initial);
  const [renderer3, setRenderer3] = useState<RenderMode | undefined>();
  const spatial = sc.layers.some(
    (l) => l.space || l.child || l.nodeGraph?.nodes.some((n) => n.kind === 'render3D')
  );
  const video = ['webm', 'mp4'].includes(format);
  const linked = workingProject().media.filter((m) => m.linked),
    offline = offlineMedia();
  const animated = video || ['seq', 'gif', 'wav', 'sheet'].includes(format);
  const resolution = !['project', 'template', 'script', 'wav', 'sheet'].includes(format);
  const png = format === 'png',
    still = png || format === 'jpeg',
    alpha = spatial && (png || format === 'seq');
  const now = readUI().frame;
  const [cursor, scrub] = useState(now),
    [scale, size] = useState(initial === 'gif' ? 0.25 : 1),
    [noSky, omit] = useState(false);
  const [range, changeRange] = useState('work'),
    [from, setFrom] = useState(String(sc.work[0])),
    [to, setTo] = useState(String(sc.work[1] - 1));
  const shotRange = useMemo(() => shotWindow(sc, now), [sc, now]);
  const [a, b] = !animated
    ? [0, sc.n]
    : range === 'shot' && shotRange
      ? shotRange
      : outputRange(sc, now, range, +from, +to);
  const frame = clamp(resolution ? cursor : now, a, b - 1);
  const [width, height] = outputSize(sc, scale, video);
  const n = b - a;
  const title = useRef<HTMLSpanElement>(null);
  const ref = useRenderProof(
    frame,
    () => sc,
    { output: true, renderer3: resolution ? renderer3 : undefined, noSky: alpha && noSky },
    (sc, f) => {
      // Wait for the small proof to paint instead of evaluating the entire node
      // graph for every pointer move while scrubbing a video or simulation.
      const label = title.current;
      if (label) label.title = label.textContent = outputShot(sc, f)?.name || sc.name;
    }
  );
  const w = Math.max(4, Math.round(Math.min(562, (328 * sc.w) / sc.h))),
    h = Math.max(4, Math.round((w * sc.h) / sc.w));
  return (
    <div className={formStyles.exportGrid}>
      <div className={formStyles.proofColumn}>
        <div className={formStyles.proofHead}>
          <span ref={title} data-export-shot="">
            {sc.name}
          </span>
          <output>{clock(frame, sc)}</output>
        </div>
        <div className={formStyles.exportThumb}>
          <canvas
            className={alpha ? 'checker' : ''}
            ref={ref}
            id="out-pic"
            width={w}
            height={h}
            aria-label="Export preview"
          />
          <span>Preview unavailable</span>
        </div>
        {resolution && (
          <div className={formStyles.outScrub}>
            <button type="button" {...tip('Preview first frame')} onClick={() => scrub(a)}>
              <Icon name="SkipBack" size={12} />
            </button>
            <Range
              name="frame"
              min={a}
              max={b - 1}
              step={1}
              value={frame}
              ariaLabel={still ? 'Still frame' : 'Export preview frame'}
              onChange={scrub}
            />
            <button type="button" {...tip('Preview last frame')} onClick={() => scrub(b - 1)}>
              <Icon name="SkipForward" size={12} />
            </button>
            <button
              type="button"
              className={formStyles.frameNo}
              onClick={() => scrub(now)}
              {...tip('Return preview to playhead')}
            >
              F {pad(frame, 3)}
            </button>
          </div>
        )}
        <div className={formStyles.summary} data-export-info="">
          {resolution && (
            <strong>
              {width} × {height} export
            </strong>
          )}
          {animated && (
            <>
              <span>
                {n} {n === 1 ? 'frame' : 'frames'} · {(n / sc.fps).toFixed(2)} s
              </span>
              <span>
                F {a}–{b - 1} · {sc.fps} fps
              </span>
            </>
          )}
          {still && (
            <span>
              {png ? 'PNG' : 'JPEG'} · Frame {frame}
            </span>
          )}
          {format === 'project' && (
            <strong>
              {Object.keys(workingProject().scenes).length} scenes · {workingProject().media.length} assets
            </strong>
          )}
        </div>
        <div className={formStyles.hint} id="out-hint">
          {format !== 'project' && offline.length ? (
            <span role="alert">
              {offline.length} {offline.length === 1 ? 'media source is' : 'media sources are'} offline.
              Relink in Assets before rendering.
            </span>
          ) : video ? (
            canEncode() ? (
              'Uses frame-by-frame encoding when supported. Keep this tab open.'
            ) : (
              'Keep this window visible during capture. For frame-accurate output use a PNG sequence.'
            )
          ) : format === 'project' ? (
            linked.length ? (
              'Keep linked media separately. The project stores only its details.'
            ) : (
              'Includes imported assets, expressions and editable timelines.'
            )
          ) : format === 'gif' ? (
            'Uses 256 colors. Quarter size is recommended for longer scenes.'
          ) : still ? (
            noSky && alpha ? (
              'Omits 3D skies. Lighting, reflections and flat backgrounds remain.'
            ) : (
              'Scrub to pick a frame. This does not move the playhead.'
            )
          ) : (
            'Exports the chosen interval without changing the work area.'
          )}
        </div>
      </div>
      <div className={formStyles.exportOptions}>
        <div className={panelStyles.sectionTitle}>Output settings</div>
        {field('File name', 'name', safeName(workingProject().name), 'text', { required: true })}
        <label className={formStyles.formField}>
          <span>Format</span>
          <Select
            name="format"
            dataSetting="format"
            value={format}
            onChange={(next) => {
              setFormat(next);
              if (next === 'gif' || format === 'gif') size(next === 'gif' ? 0.25 : 1);
              if (next === 'png' || next === 'jpeg') scrub(now);
            }}
            options={formats.map(([key, label]) => ({ value: key, label }))}
          />
        </label>
        <div id="out-fields" className={formStyles.outFields}>
          {(resolution || animated) && (
            <div className={formStyles.formRow}>
              {resolution && (
                <label className={formStyles.formField}>
                  <span>Resolution</span>
                  <Select
                    name="scale"
                    dataSetting="scale"
                    value={String(scale)}
                    onChange={(v) => size(+v)}
                    options={[1, 0.75, 0.5, 0.25].map((k) => ({
                      value: String(k),
                      label: outputSize(sc, k, video).join(' × '),
                    }))}
                  />
                </label>
              )}
              {animated && (
                <label className={formStyles.formField}>
                  <span>Range</span>
                  <Select
                    name="range"
                    dataSetting="range"
                    value={range}
                    onChange={changeRange}
                    options={[
                      { value: 'work', label: 'Work area' },
                      { value: 'all', label: 'Full scene' },
                      ...(shotRange ? [{ value: 'shot', label: 'Current shot' }] : []),
                      { value: 'custom', label: 'Custom frames' },
                    ]}
                  />
                </label>
              )}
            </div>
          )}
          {animated && range === 'custom' && (
            <div className={formStyles.formRow}>
              <label className={formStyles.formField}>
                <span>First frame</span>
                <TextInput
                  type="number"
                  name="from"
                  value={from}
                  min={0}
                  max={sc.n - 1}
                  required
                  onChange={setFrom}
                />
              </label>
              <label className={formStyles.formField}>
                <span>Last frame</span>
                <TextInput
                  type="number"
                  name="to"
                  value={to}
                  min={+from || 0}
                  max={sc.n - 1}
                  required
                  onChange={setTo}
                />
              </label>
            </div>
          )}
          {spatial && resolution && (
            <label className={formStyles.formField}>
              <span>3D renderer</span>
              <Select
                name="renderer3"
                value={renderer3 ?? ''}
                onChange={(v) => setRenderer3((v || undefined) as RenderMode | undefined)}
                options={[
                  { value: '', label: 'Use scene & node settings' },
                  ...modes.map((m) => ({ value: m, label: m })),
                ]}
              />
            </label>
          )}
          {alpha && (
            <span className={formStyles.checkField}>
              <Checkbox
                name="noSky"
                checked={noSky}
                ariaLabel="Hide 3D skies for transparency"
                onChange={omit}
              >
                Hide 3D skies for transparency
              </Checkbox>
            </span>
          )}
          {video && (
            <label className={formStyles.formField}>
              <span>Video bitrate</span>
              <Select
                name="bitrate"
                defaultValue="0"
                options={[
                  { value: '0', label: 'Automatic · based on resolution' },
                  { value: '4000000', label: '4 Mbps · smaller file' },
                  { value: '8000000', label: '8 Mbps · standard' },
                  { value: '16000000', label: '16 Mbps · high' },
                  { value: '32000000', label: '32 Mbps · maximum' },
                ]}
              />
            </label>
          )}
          {format === 'jpeg' && (
            <label className={formStyles.formField}>
              <span>JPEG quality</span>
              <Select
                name="quality"
                defaultValue="0.92"
                options={[
                  { value: '0.75', label: 'Standard · smaller file' },
                  { value: '0.92', label: 'High' },
                  { value: '0.98', label: 'Maximum' },
                ]}
              />
            </label>
          )}
          {(video || format === 'seq') && toggleField('Include audio', 'sound', true)}
        </div>
      </div>
    </div>
  );
}

export function getAudioWav(sc: Scene, a: number, b: number, tap?: NodeAudioTap) {
  const rate = 32000;
  return wavBytes(mixAudio(sc, a, b - a, 1, rate, 0, tap), rate);
}
export async function getExportAudioWav(sc: Scene, a: number, b: number, tap?: NodeAudioTap) {
  const rate = 32000;
  return exportWav(await renderAudioMix(sc, a, b - a, 1, rate, tap), rate);
}

const useExportPanel = create<{ open: boolean; show: () => void; hide: () => void }>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));

/** Opens a non-modal window; preparing settings never pauses playback. */
export function exportDialog() {
  useExportPanel.getState().show();
}

export function ExportPanel() {
  const open = useExportPanel((state) => state.open);
  const sceneId = useEditor((state) => state.ui.scene);
  return open ? <ExportWindow key={sceneId} /> : null;
}
function ExportWindow() {
  const project = useEditor((state) => state.project);
  const sceneId = useEditor((state) => state.ui.scene);
  const sc = project.scenes[sceneId] ?? scene();
  const ref = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const frame = useWindowFrame(ref, 'Export', { width: 702, minWidth: 320, minHeight: 260, key: 'Export' });
  const hide = useExportPanel((state) => state.hide);
  const [choosing, setChoosing] = useState(false);
  const choosingRef = useRef(false);
  const formats = [
    ...(canRecord() ? [['webm', 'WebM video']] : []),
    ['gif', 'Animated GIF · silent'],
    ['png', 'Current frame · PNG'],
    ['jpeg', 'Current frame · JPEG'],
    ['seq', 'PNG sequence + WAV · ZIP'],
    ['wav', 'Audio mix · WAV'],
    ['sheet', 'Exposure sheet · CSV'],
    ['project', 'Editable project · A0'],
    ['template', 'Project template · A0T'],
    ['script', 'Writer script · TXT'],
  ];
  if (canRecord() && MediaRecorder.isTypeSupported('video/mp4')) formats.unshift(['mp4', 'MP4 video']);
  const initial = formats.find(([id]) => id === readUI().lastFormat)?.[0] || formats[0][0];
  async function submit(form: HTMLFormElement) {
    if (choosingRef.current || !form.reportValidity()) return;
    if (renderTask) return void say('An export is already in progress.', 'Info');
    const values: FormValues = Object.create(null);
    new FormData(form).forEach((value, key) => {
      values[key] = String(value);
    });
    for (const checkbox of form.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
      if (checkbox.name) values[checkbox.name] = checkbox.checked ? '1' : '';
    const renderable = !['project', 'template', 'script', 'sheet'].includes(values.format);
    const offline = offlineMedia();
    if (
      renderable &&
      offline.length &&
      !(await confirmAction(
        'Offline media',
        `${offline.length} media source(s) are offline. The export may be incomplete. Render anyway?`,
        'Render anyway'
      ))
    )
      return;
    if (renderable) {
      // Preflight (plan 2A): evaluate the export's first frame and surface
      // limit truncations before rendering, matching the offline-media
      // warning above. renderOutput clears flow state and the node cache,
      // so this evidence pass cannot leak preview state into the render.
      const [from] = outputRange(sc, readUI().frame, values.range, +values.from, +values.to);
      const limits = limitNotices(sceneFrame(sc, from));
      if (
        limits.length &&
        !(await confirmAction(
          'Export limits reached',
          `Engine limits will truncate part of this export: ${limits.join(' · ')}. Render anyway?`,
          'Render anyway'
        ))
      )
        return;
    }
    const spec = exportFileSpec(values, sc.n, readUI().frame);
    const revision = editor().revision,
      projectId = workingProject().uid,
      originalScene = readUI().scene;
    choosingRef.current = true;
    setChoosing(true);
    try {
      const target = await chooseDestination(spec.name, spec.extension, spec.mime, spec.description);
      if (!target) return;
      if (
        editor().revision !== revision ||
        workingProject().uid !== projectId ||
        readUI().scene !== originalScene
      ) {
        say('The project changed while choosing a destination. Please export again.', 'Info');
        return;
      }
      patchUI({ lastFormat: values.format });
      hide();
      await renderOutput(values, target);
    } catch (error) {
      say('Export failed: ' + (error instanceof Error ? error.message : String(error)), 'CircleAlert');
    } finally {
      choosingRef.current = false;
      setChoosing(false);
    }
  }

  return (
    <div className={panelStyles.host}>
      <div
        ref={ref}
        className={panelStyles.panel}
        role="dialog"
        aria-label="Export"
        aria-modal="false"
        data-export-panel=""
        {...frame.attributes}
        onKeyDown={(e) => {
          if (frame.shortcut(e)) e.stopPropagation();
          else if (
            e.key === 'Enter' &&
            !e.nativeEvent.isComposing &&
            e.target instanceof HTMLInputElement &&
            !['range', 'checkbox', 'button'].includes(e.target.type)
          ) {
            e.preventDefault();
            e.stopPropagation();
            if (formRef.current) submit(formRef.current);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            if (!choosing) hide();
          }
        }}
      >
        <header {...frame.handle}>
          <Icon name="ArrowUpFromLine" size={16} />
          <strong>Export</strong>
          <span>{sc.name}</span>
          {frame.buttons}
          <button
            className="btn"
            type="button"
            aria-label="Close export panel"
            disabled={choosing}
            onClick={hide}
          >
            <Icon name="X" size={16} />
          </button>
        </header>
        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            submit(e.currentTarget);
          }}
        >
          <div className={panelStyles.body}>
            <ExportFields sc={sc} formats={formats} initial={initial} />
            <div className={panelStyles.destination}>
              <Icon name="FolderOpen" size={16} />
              <div>
                <strong>Save destination</strong>
                <p>
                  {isTauri()
                    ? 'Choose a file and location before rendering.'
                    : 'Use a save picker when supported. On phones without one, Share / save and Download are offered after rendering.'}
                </p>
              </div>
            </div>
          </div>
          <footer>
            <span>Review settings, then choose a destination.</span>
            <button type="button" className="button" disabled={choosing} onClick={hide}>
              Cancel
            </button>
            <button type="submit" className="button primary" disabled={choosing}>
              {choosing ? 'Choosing location…' : 'Choose location & export'}
            </button>
          </footer>
        </form>
        {frame.corner}
      </div>
    </div>
  );
}

export function sheetCSV(sc: Scene, a: number, b: number) {
  let esc = (x: unknown) =>
      '"' +
      String(x ?? '')
        .replace(/^([=+@-])/, "'$1")
        .replace(/"/g, '""') +
      '"',
    rows: (string | number | undefined)[][] = [
      ['Frame', 'Timecode', ...sc.layers.map((l) => l.name), 'Dialogue', 'Phoneme', 'Action', 'Notes'],
    ];
  for (let i = a; i < b; i++)
    rows.push([
      i + sc.start,
      clock(i, sc),
      ...sc.layers.map((l) =>
        isIn(l, i) ? (l.cels ? celAt(l, i)?.d || '' : keyRefs(l).some((k) => k.f === i) ? 'key' : 'hold') : ''
      ),
      sc.notes[i]?.dialogue,
      sc.notes[i]?.phoneme,
      sc.notes[i]?.action,
      sc.notes[i]?.notes,
    ]);
  return rows.map((row) => row.map(esc).join(',')).join('\r\n');
}
export function exportFileSpec(v: FormValues, frames: number, currentFrame: number) {
  const formats: Record<string, [string, string, string]> = {
    mp4: ['mp4', 'video/mp4', 'MP4 video'],
    webm: ['webm', 'video/webm', 'WebM video'],
    gif: ['gif', 'image/gif', 'Animated GIF'],
    png: ['png', 'image/png', 'PNG image'],
    jpeg: ['jpg', 'image/jpeg', 'JPEG image'],
    seq: ['zip', 'application/zip', 'PNG sequence'],
    wav: ['wav', 'audio/wav', 'WAV audio'],
    sheet: ['csv', 'text/csv', 'Exposure sheet'],
    project: ['a0', 'application/zip', 'Alpha0 project'],
    template: ['a0t', 'application/json', 'Alpha0 template'],
    script: ['txt', 'text/plain', 'Writer script'],
  };
  const [extension, mime, description] = formats[v.format] ?? formats.webm;
  let base = safeName(v.name);
  if (v.format === 'script') base += '-script';
  if (v.format === 'png' || v.format === 'jpeg')
    base += '-' + pad(clamp(Math.round(+(v.frame ?? currentFrame)), 0, frames - 1), 4);
  return { name: `${base}.${extension}`, extension, mime, description };
}
const canvasBlob = (c: HTMLCanvasElement, type = 'image/png', quality?: number) =>
  new Promise<Blob>((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(Error('Image encoding failed'))), type, quality)
  );
async function renderOutput(v: FormValues, target: Destination) {
  // Exports replay stateful graphs from clean state (plan 1A): preview
  // history at the range boundary must not leak into the render. The node
  // cache goes too: the export preflight evaluated the first frame under
  // preview state, and that cached evidence must not be painted.
  clearFlowState();
  clearNodeCache();
  let sc = scene(),
    [a, b] = outputRange(sc, readUI().frame, v.range, +v.from, +v.to),
    n = b - a,
    file = safeName(v.name),
    fmt = v.format;
  if (fmt === 'project' || fmt === 'template' || fmt === 'script' || fmt === 'sheet') {
    const revision = editor().revision,
      projectId = workingProject().uid;
    const packaged = fmt === 'project' ? await projectArchiveBlob() : null;
    const templateDoc = fmt === 'template' ? bundle() : null;
    if (fmt === 'project' && !packaged) return;
    if (
      (fmt === 'project' || fmt === 'template') &&
      (editor().revision !== revision || workingProject().uid !== projectId || editor().pending)
    ) {
      say('The project changed while preparing the archive. Please export again.', 'Info');
      return;
    }
    const blob =
      fmt === 'project'
        ? packaged!.blob
        : fmt === 'template'
          ? new Blob([JSON.stringify(templateDoc)], { type: 'application/json' })
          : fmt === 'script'
            ? new Blob([workingProject().story?.script ?? ''], { type: 'text/plain;charset=utf-8' })
            : new Blob([sheetCSV(sc, a, b)], { type: 'text/csv' });
    const options: DestinationWriteOptions = {};
    if (fmt === 'project') {
      options.keepInAppLabel = 'Keep in Alpha0';
      options.keepInApp = async () => {
        if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending)
          throw Error('The project changed before its local copy could be saved.');
        await saveRecentProjectSnapshot(packaged!.data, {
          dirty: false,
          thumbnail: renderProjectThumbnail(),
        });
        if (workingProject().uid === projectId && editor().revision === revision)
          useEditor.setState({ dirty: false });
      };
    } else if (fmt === 'template') {
      options.keepInAppLabel = 'Save to Templates';
      options.keepInApp = async () => {
        if (workingProject().uid !== projectId || editor().revision !== revision || editor().pending)
          throw Error('The project changed before its template copy could be saved.');
        const saved = await rememberProjectTemplate(templateDoc!, renderProjectThumbnail());
        if (!saved) throw Error('Could not save the template to Alpha0 on this device.');
      };
    }
    const result =
      fmt === 'project' || fmt === 'template'
        ? await writeProjectDestination(target, blob, options)
        : await writeDestination(target, blob);
    if (result === 'cancelled') return;
    say(destinationResultMessage(target, result), 'FileDown');
    return;
  }
  let task = { cancel: false },
    outputReady = false;
  renderTask = task;
  let c = makeCanvas(...outputSize(sc, +v.scale || 1, ['webm', 'mp4'].includes(fmt)));
  if (fmt === 'gif') c.getContext('2d', { willReadFrequently: true })!;
  modal(
    'Rendering ' + fmt.toUpperCase(),
    <>
      <div className={formStyles.progress}>
        <div id="pcent" />
      </div>
      <p className={formStyles.hint} id="export-info">
        Preparing media…
      </p>
    </>,
    {
      nocancel: true,
      ok: 'Stop export',
      onclose: () => {
        if (!outputReady) task.cancel = true;
      },
    }
  );
  const show = (f: number) => {
    if (task.cancel) return;
    $('pcent').style.width = Math.round((100 * (f - a + 1)) / n) + '%';
    $('export-info').textContent = `Frame ${f - a + 1} of ${n}   ·   ${c.width} × ${c.height}`;
  };
  const working = new Map();
  async function paint(f: number) {
    let videoFrames = new Map();
    await renderSamples(sc, f, videoFrames, working);
    renderScene(c, sc, f, {
      output: true,
      videoFrames,
      noSky: !!v.noSky,
      renderer3: (v.renderer3 || undefined) as RenderMode | undefined,
    });
  }
  try {
    await waitFrame();
    if (b - a > 1 && ['seq', 'gif', 'webm', 'mp4'].includes(fmt) && !task.cancel)
      await prewarmNativeTimeline(
        sc,
        Array.from({ length: b - a }, (_, i) => a + i)
      );
    let blob: Blob | null = null;
    if (fmt === 'wav') blob = new Blob([await getExportAudioWav(sc, a, b)], { type: 'audio/wav' });
    else if (fmt === 'png' || fmt === 'jpeg') {
      const frame = clamp(Math.round(+(v.frame ?? readUI().frame)), 0, sc.n - 1);
      await paint(frame);
      if (fmt === 'jpeg') {
        const ctx = c.getContext('2d')!;
        ctx.save();
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.restore();
      }
      blob = await canvasBlob(
        c,
        fmt === 'jpeg' ? 'image/jpeg' : 'image/png',
        clamp(+v.quality || 0.92, 0.1, 1)
      );
    } else if (fmt === 'seq' || fmt === 'gif') {
      const GIF = fmt === 'gif' ? await import('gifenc') : undefined;
      const gif = GIF ? (isTauri() ? createDesktopGif(GIF) : GIF.GIFEncoder()) : undefined;
      const zip: Record<string, Uint8Array> = {};
      let total = 0,
        palette: Palette | undefined;
      for (let f = a; f < b; f++) {
        if (task.cancel) return;
        show(f);
        await paint(f);
        if (gif && GIF) {
          let rgba = c
            .getContext('2d', { willReadFrequently: true })!
            .getImageData(0, 0, c.width, c.height).data;
          if (!palette || f % 12 === 0) palette = await quantizeGifPalette(rgba, GIF.quantize);
          if (task.cancel) return;
          let index = await mapGifPalette(rgba, palette, GIF.applyPalette);
          if (task.cancel) return;
          await gif.writeFrame(index, c.width, c.height, { palette, delay: 1000 / sc.fps, repeat: 0 });
          if (task.cancel) return;
        } else {
          let png = new Uint8Array(await (await canvasBlob(c)).arrayBuffer());
          zip[`frames/${file}-${pad(f + sc.start, 5)}.png`] = png;
          total += png.length;
          if (total > 310000000) throw Error('Use a shorter work area or reduce resolution');
        }
        if ((f - a) % 2 === 0) await waitFrame();
      }
      if (gif) {
        gif.finish();
        blob = new Blob([gif.bytes()], { type: 'image/gif' });
      } else {
        if (v.sound) zip[file + '.wav'] = await getExportAudioWav(sc, a, b);
        blob = new Blob([await exportArchive(zip)], { type: 'application/zip' });
      }
    } else if (canEncode()) {
      try {
        blob = await encodeVideo(
          task,
          c,
          sc,
          a,
          b,
          fmt,
          !!v.sound && audibles().length > 0,
          paint,
          show,
          +v.bitrate || 0
        );
      } catch (e) {
        console.warn(
          'Offline codec unavailable, switching to stream capture.',
          e instanceof Error ? e.message : 'Unknown error'
        );
      }
    }
    if (!blob && !task.cancel) {
      $('export-info').textContent = 'Real-time recording · keep this tab visible';
      let mime = 'video/' + fmt,
        stream = c.captureStream(sc.fps),
        ac = getAudio(),
        target = ac?.createMediaStreamDestination();
      if (target && v.sound && audibles().length) stream.addTrack(target.stream.getAudioTracks()[0]);
      let recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: +v.bitrate || 9000000 }),
        chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      let fin = new Promise((res, rej) => {
        recorder.onstop = res;
        recorder.onerror = () => rej(Error('Recording error'));
      });
      await paint(a);
      recorder.start(400);
      if (v.sound && target) audioPlay(a, n, 1, target);
      let start = performance.now(),
        prev = -1;
      while (!task.cancel) {
        let now = performance.now(),
          f = a + Math.floor(((now - start) * sc.fps) / 1000);
        if (f >= b) break;
        if (prev !== f) {
          await paint(f);
          show(f);
          prev = f;
        }
        await waitFrame();
      }
      recorder.stop();
      await fin;
      stream.getTracks().forEach((t) => t.stop());
      blob = new Blob(chunks, { type: mime });
      if (!blob.size) throw Error('Video export unavailable. Try a PNG sequence.');
    }
    if (!task.cancel) {
      outputReady = true;
      $('export-info').textContent = 'Choose how to save the file…';
      const result = await writeDestination(target, requireBlob(blob, fmt.toUpperCase()));
      closeDialog();
      if (result !== 'cancelled') say(destinationResultMessage(target, result), 'FileDown');
    }
  } catch (e) {
    if (!task.cancel) {
      closeDialog();
      say(
        (e instanceof Error ? e.message : 'Unknown error') || 'Use a different format or resolution',
        'CircleAlert'
      );
    }
  } finally {
    if (renderTask === task) {
      renderTask = null;
      stopSound();
      clearNativeTimelineCache();
      paintPreview();
    }
  }
}
/* Prefer a frame clock and offline encoding to screen capture. The older browser
   path above records the canvas stream in real time instead. */
function canEncode() {
  return (
    typeof VideoEncoder === 'function' &&
    typeof AudioEncoder === 'function' &&
    typeof VideoFrame === 'function'
  );
}

async function encodeVideo(
  task: RenderTask,
  canvas: HTMLCanvasElement,
  sc: Scene,
  a: number,
  b: number,
  fmt: string,
  sound: boolean,
  paint: (frame: number) => Promise<void>,
  show: (frame: number) => void,
  bitrate: number
) {
  let mp4 = fmt === 'mp4',
    rate = sc.fps,
    w = canvas.width,
    ht = canvas.height,
    codec = mp4 ? 'avc1.420033' : 'vp8';
  let videoConfig: VideoEncoderConfig = {
    codec,
    width: w,
    height: ht,
    framerate: rate,
    bitrate: bitrate
      ? clamp(bitrate, 1000000, 32000000)
      : clamp(Math.round(w * ht * rate * 0.2), 1000000, 26000000),
    latencyMode: 'realtime',
  };
  let videoTrack = mp4 ? 'avc' : 'V_VP8';
  if (mp4 && !(await VideoEncoder.isConfigSupported(videoConfig)).supported) {
    videoConfig.codec = 'vp09.00.41.08';
    videoTrack = 'vp9';
  }
  if (!(await VideoEncoder.isConfigSupported(videoConfig)).supported) return null;
  let sr = 48000,
    audioConfig = { codec: 'opus', sampleRate: sr, numberOfChannels: 2, bitrate: 128000 },
    audioTrack = mp4 ? 'opus' : 'A_OPUS';
  if (mp4 && (await AudioEncoder.isConfigSupported({ ...audioConfig, codec: 'mp4a.40.2' })).supported) {
    audioConfig.codec = 'mp4a.40.2';
    audioTrack = 'aac';
  }
  if (sound && !(await AudioEncoder.isConfigSupported(audioConfig)).supported) return null;
  const common = { width: w, height: ht, frameRate: rate };
  const audio = { numberOfChannels: 2, sampleRate: sr };
  // The web build only loads the writer for the requested format. The
  // standalone build inlines these modules for completely offline export.
  const mux = mp4
    ? await import('mp4-muxer').then(
        ({ Muxer, ArrayBufferTarget }) =>
          new Muxer({
            target: new ArrayBufferTarget(),
            fastStart: 'in-memory',
            firstTimestampBehavior: 'offset',
            video: { ...common, codec: videoTrack === 'avc' ? 'avc' : 'vp9' },
            audio: sound ? { ...audio, codec: audioTrack === 'aac' ? 'aac' : 'opus' } : undefined,
          })
      )
    : await import('webm-muxer').then(
        ({ Muxer, ArrayBufferTarget }) =>
          new Muxer({
            target: new ArrayBufferTarget(),
            firstTimestampBehavior: 'offset',
            video: { ...common, codec: 'V_VP8' },
            audio: sound ? { ...audio, codec: 'A_OPUS' } : undefined,
          })
      );
  const target = mux.target;
  let error: DOMException | null = null;
  let ve = new VideoEncoder({ output: (c, meta) => mux.addVideoChunk(c, meta), error: (e) => (error = e) }),
    ae;
  try {
    ve.configure(videoConfig);
    const cc = sound ? await renderAudioMix(sc, a, b - a, 1, sr) : null;
    if (cc) {
      ae = new AudioEncoder({ output: (c, meta) => mux.addAudioChunk(c, meta), error: (e) => (error = e) });
      ae.configure(audioConfig);
    }
    let ti = performance.now(),
      audioSample = 0;
    for (let f = a; f < b; f++) {
      if (task.cancel) return null;
      if (error) throw error;
      let i = f - a,
        start = Math.round((i * 1000000) / rate),
        end = Math.round(((i + 1) * 1000000) / rate);
      show(f);
      await paint(f);
      let vf = new VideoFrame(canvas, { timestamp: start, duration: end - start });
      ve.encode(vf, { keyFrame: i % Math.max(1, Math.round(rate * 2)) === 0 });
      vf.close();
      if (cc) {
        let to = Math.min(cc[0].length, Math.round(((i + 1) * sr) / rate));
        while (audioSample < to) {
          let n = Math.min(audioTrack === 'aac' ? 1024 : 960, cc[0].length - audioSample),
            bytes = new Float32Array(n * 2);
          if (n <= 0) break;
          for (let k = 0; k < 2; k++) bytes.set(cc[k].subarray(audioSample, audioSample + n), k * n);
          let packet = new AudioData({
            timestamp: Math.round((audioSample / sr) * 1000000),
            numberOfChannels: 2,
            sampleRate: sr,
            numberOfFrames: n,
            format: 'f32-planar',
            data: bytes,
          });
          ae!.encode(packet);
          packet.close();
          audioSample += n;
        }
      }
      if (ve.encodeQueueSize > 6 || performance.now() - ti > 48) {
        await waitFrame();
        ti = performance.now();
      }
      while (ve.encodeQueueSize > 9 && !error && !task.cancel) await waitFrame();
    }
    await ve.flush();
    if (ae) await ae.flush();
    if (error) throw error;
    mux.finalize();
    return new Blob([target.buffer], { type: 'video/' + fmt });
  } finally {
    if (ve.state !== 'closed') ve.close();
    if (ae && ae.state !== 'closed') ae.close();
  }
}
