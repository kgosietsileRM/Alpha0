import { modes, type RenderMode } from '@/space/data';
import { $, makeCanvas, waitFrame } from '@/app/dom';
import { closeDialog, modal, say, type FormValues } from '@/app/overlays';
import { Options, field, toggleField } from '@/components/Fields';
import formStyles from '@/components/Fields.module.css';
import { audibles, audioPlay, getAudio, mixAudio, stopSound, type NodeAudioTap } from '@/engine/audio';
import { paintPreview, renderScene, sources } from '@/engine/compositor';
import { renderSamples } from '@/engine/footage';
import { bundle, canRecord, download, safeName } from '@/engine/io';
import { type RenderTask } from '@/engine/types';
import { clamp, pad } from '@/model/math';
import { isIn } from '@/model/tracks';
import { type Scene } from '@/model/types';
import { celAt, clock, keyRefs, scene } from '@/state/access';
import { patchUI, readUI, useEditor, workingProject } from '@/state/editor';
import { create } from 'zustand';
import { useWindowFrame } from '@/components/WindowFrame';
import panelStyles from './ExportPanel.module.css';
import type { Palette } from 'gifenc';
import { useMemo, useRef, useState } from 'react';
import { Icon, tip } from '@/components/controls';
import { useRenderProof } from './proof';
import { outputShot, shotWindow, outputRange, outputSize } from './outputRange';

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
    offline = workingProject().media.filter(
      (m) => ['video', 'audio'].includes(m.type) && !m.builtin && !sources[m.id]
    );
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
            <input
              type="range"
              name="frame"
              min={a}
              max={b - 1}
              value={frame}
              aria-label={still ? 'Still frame' : 'Export preview frame'}
              onChange={(e) => scrub(+e.currentTarget.value)}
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
              {width} × {height}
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
        {field('File name', 'name', safeName(workingProject().name), 'text', { required: true })}
        <label className={formStyles.formField}>
          <span>Format</span>
          <select
            name="format"
            value={format}
            onChange={(e) => {
              const next = e.currentTarget.value;
              setFormat(next);
              if (next === 'gif' || format === 'gif') size(next === 'gif' ? 0.25 : 1);
              if (next === 'png' || next === 'jpeg') scrub(now);
            }}
          >
            <Options list={formats} />
          </select>
        </label>
        <div id="out-fields" className={formStyles.outFields}>
          {(resolution || animated) && (
            <div className={formStyles.formRow}>
              {resolution && (
                <label className={formStyles.formField}>
                  <span>Resolution</span>
                  <select name="scale" value={scale} onChange={(e) => size(+e.currentTarget.value)}>
                    <Options
                      list={[1, 0.75, 0.5, 0.25].map((k) => [k, outputSize(sc, k, video).join(' × ')])}
                    />
                  </select>
                </label>
              )}
              {animated && (
                <label className={formStyles.formField}>
                  <span>Range</span>
                  <select name="range" value={range} onChange={(e) => changeRange(e.currentTarget.value)}>
                    <option value="work">Work area</option>
                    <option value="all">Full scene</option>
                    {!!shotRange && <option value="shot">Current shot</option>}
                    <option value="custom">Custom frames</option>
                  </select>
                </label>
              )}
            </div>
          )}
          {animated && range === 'custom' && (
            <div className={formStyles.formRow}>
              <label className={formStyles.formField}>
                <span>First frame</span>
                <input
                  type="number"
                  name="from"
                  value={from}
                  min={0}
                  max={sc.n - 1}
                  required
                  onChange={(e) => setFrom(e.currentTarget.value)}
                />
              </label>
              <label className={formStyles.formField}>
                <span>Last frame</span>
                <input
                  type="number"
                  name="to"
                  value={to}
                  min={+from || 0}
                  max={sc.n - 1}
                  required
                  onChange={(e) => setTo(e.currentTarget.value)}
                />
              </label>
            </div>
          )}
          {spatial && resolution && (
            <label className={formStyles.formField}>
              <span>3D renderer</span>
              <select
                name="renderer3"
                value={renderer3 ?? ''}
                onChange={(e) => setRenderer3((e.currentTarget.value || undefined) as RenderMode | undefined)}
              >
                <Options list={[['', 'Use scene & node settings'], ...modes]} />
              </select>
            </label>
          )}
          {alpha && (
            <label className={formStyles.checkField}>
              <input
                name="noSky"
                type="checkbox"
                checked={noSky}
                onChange={(e) => omit(e.currentTarget.checked)}
              />
              Hide 3D skies for transparency
            </label>
          )}
          {(video || format === 'seq') && toggleField('Include audio', 'sound', true)}
        </div>
      </div>
    </div>
  );
}

export function getAudioWav(sc: Scene, a: number, b: number, tap?: NodeAudioTap) {
  let s = 32000,
    arr = mixAudio(sc, a, b - a, 1, s, 0, tap),
    size = arr[0].length * 4,
    res = new ArrayBuffer(44 + size),
    v = new DataView(res);
  const str = (i: number, val: string) =>
      Array.from(val).forEach((x, j) => v.setUint8(i + j, x.charCodeAt(0))),
    v32 = (x: number, y: number) => v.setUint32(x, y, true),
    v16 = (x: number, y: number) => v.setUint16(x, y, true);
  str(0, 'RIFF');
  v32(4, size + 36);
  str(8, 'WAVEfmt ');
  v32(16, 16);
  v16(20, 1);
  v16(22, 2);
  v32(24, s);
  v32(28, s * 4);
  v16(32, 4);
  v16(34, 16);
  str(36, 'data');
  v32(40, size);
  for (let i = 0; i < arr[0].length; i++)
    for (let j = 0; j < 2; j++) v.setInt16(44 + 4 * i + 2 * j, clamp(arr[j][i], -1, 1) * 32767, true);
  return new Uint8Array(res);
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
  function submit(form: HTMLFormElement) {
    if (!form.reportValidity()) return;
    const values: FormValues = Object.create(null);
    new FormData(form).forEach((value, key) => {
      values[key] = String(value);
    });
    for (const checkbox of form.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
      if (checkbox.name) values[checkbox.name] = checkbox.checked ? '1' : '';
    patchUI({ lastFormat: values.format });
    hide();
    void renderOutput(values);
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
            hide();
          }
        }}
      >
        <header {...frame.handle}>
          <Icon name="ArrowUpFromLine" size={16} />
          <strong>Export</strong>
          <span>{sc.name}</span>
          {frame.buttons}
          <button className="btn" type="button" aria-label="Close export panel" onClick={hide}>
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
          </div>
          <footer>
            <span>Settings follow the active scene.</span>
            <button type="button" className="button" onClick={hide}>
              Cancel
            </button>
            <button
              type="submit"
              className="button primary"
              onClick={(e) => {
                e.preventDefault();
                if (formRef.current) submit(formRef.current);
              }}
            >
              Export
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
const canvasBlob = (c: HTMLCanvasElement, type = 'image/png', quality?: number) =>
  new Promise<Blob>((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(Error('Image encoding failed'))), type, quality)
  );
async function renderOutput(v: FormValues) {
  let sc = scene(),
    [a, b] = outputRange(sc, readUI().frame, v.range, +v.from, +v.to),
    n = b - a,
    file = safeName(v.name),
    fmt = v.format;
  if (fmt === 'project' || fmt === 'template') {
    download(
      new Blob([JSON.stringify(bundle())], { type: 'application/json' }),
      file + (fmt === 'project' ? '.a0' : '.a0t')
    );
    return;
  }
  if (fmt === 'script') {
    download(
      new Blob([workingProject().story?.script ?? ''], { type: 'text/plain;charset=utf-8' }),
      file + '-script.txt'
    );
    return;
  }
  if (fmt === 'sheet') {
    download(new Blob([sheetCSV(sc, a, b)], { type: 'text/csv' }), file + '.csv');
    return;
  }
  let task = { cancel: false };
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
    { nocancel: true, ok: 'Stop export', onclose: () => (task.cancel = true) }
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
    let blob: Blob | null = null,
      ext = fmt;
    if (fmt === 'wav') blob = new Blob([getAudioWav(sc, a, b)], { type: 'audio/wav' });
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
      blob = await canvasBlob(c, fmt === 'jpeg' ? 'image/jpeg' : 'image/png', 0.92);
      if (fmt === 'jpeg') ext = 'jpg';
      file += '-' + pad(frame, 4);
    } else if (fmt === 'seq' || fmt === 'gif') {
      const GIF = fmt === 'gif' ? await import('gifenc') : undefined;
      const gif = GIF?.GIFEncoder();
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
          if (!palette || f % 12 === 0) palette = GIF.quantize(rgba, 256);
          let index = GIF.applyPalette(rgba, palette);
          gif.writeFrame(index, c.width, c.height, { palette, delay: 1000 / sc.fps, repeat: 0 });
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
        const { zipSync } = await import('fflate');
        if (v.sound) zip[file + '.wav'] = getAudioWav(sc, a, b);
        blob = new Blob([new Uint8Array(zipSync(zip, { level: 0 }))], { type: 'application/zip' });
        ext = 'zip';
      }
    } else if (canEncode()) {
      try {
        blob = await encodeVideo(task, c, sc, a, b, fmt, !!v.sound && audibles().length > 0, paint, show);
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
      let recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 9000000 }),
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
      download(blob!, file + '.' + ext);
      closeDialog();
      say('Exported ' + file + '.' + ext, 'FileDown');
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
  show: (frame: number) => void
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
    bitrate: clamp(Math.round(w * ht * rate * 0.2), 1000000, 26000000),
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
    const cc = sound ? mixAudio(sc, a, b - a, 1, sr) : null;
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
