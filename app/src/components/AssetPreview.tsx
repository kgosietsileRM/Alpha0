import { create } from 'zustand';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, tip } from '@/components/controls';
import { fileData, sources } from '@/engine/compositor';
import {
  downsamplePeaks,
  drawPeaks,
  loadAudioBuffer,
  loadAudioPeaks,
  loadMediaAudioBuffer,
  modelPreview,
  soundBuffer,
} from '@/engine/preview';
import { miniAsset } from '@/engine/thumbnails';
import { externalFile, formatBytes, isVideoExt, type ExternalAsset } from '@/studio/assetFolders';
import { assets } from '@/space/assets';
import { useEditor } from '@/state/editor';
import type { MediaItem } from '@/model/types';
import type { Sound } from '@/engine/types';
import styles from './AssetPreview.module.css';

export type PreviewTarget =
  | { type: 'media'; id: string }
  | { type: 'external'; asset: ExternalAsset }
  | {
      type: 'item';
      kind: 'comp' | 'node' | 'material' | 'preset' | 'pose';
      id: string;
      name: string;
    };

function sameTarget(a: PreviewTarget | null, b: PreviewTarget): boolean {
  if (!a) return false;
  if (a.type !== b.type) return false;
  if (a.type === 'media' && b.type === 'media') return a.id === b.id;
  if (a.type === 'external' && b.type === 'external') return a.asset.id === b.asset.id;
  if (a.type === 'item' && b.type === 'item') return a.kind === b.kind && a.id === b.id;
  return false;
}

interface PreviewState {
  target: PreviewTarget | null;
  open: (target: PreviewTarget) => void;
  close: () => void;
}
export const useAssetPreview = create<PreviewState>((set, get) => ({
  target: null,
  open: (target) => set({ target: sameTarget(get().target, target) ? null : target }),
  close: () => set({ target: null }),
}));

export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

type Meta = [string, string];
type MediaKind = 'image' | 'video' | 'audio' | 'model' | 'comp' | 'info';

interface Shown {
  title: string;
  sub: string;
  icon: string;
  metas: Meta[];
  media: MediaKind;
  imageUrl?: string;
  videoSrc?: string;
  audioBars?: number[];
  audioBuffer?: AudioBuffer;
  duration?: number;
}

function canvasDataURL(id: string, w: number, h: number): string | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  miniAsset(canvas, id);
  const blank = document.createElement('canvas');
  blank.width = w;
  blank.height = h;
  return canvas.toDataURL() === blank.toDataURL() ? undefined : canvas.toDataURL();
}

function mediaShown(item: MediaItem): Shown {
  const source = sources[item.id];
  const metas: Meta[] = [];
  let kindLabel = 'Image';
  let media: MediaKind = 'image';
  let icon = 'Image';
  if (item.scene || item.type === 'comp') {
    kindLabel = 'Composition';
    media = 'comp';
    icon = 'Film';
  } else if (item.type === 'model') {
    kindLabel = '3D model';
    media = 'model';
    icon = 'Box';
    const model = assets.get(item.id);
    if (model) {
      metas.push(['Triangles', model.triangles.toLocaleString()]);
      if (model.clips.length) metas.push(['Animations', `${model.clips.length} clips`]);
    }
    metas.push(['File', item.name]);
  } else if (item.type === 'audio') {
    kindLabel = 'Audio';
    media = 'audio';
    icon = 'Music';
  } else if (item.type === 'video') {
    kindLabel = 'Video';
    media = 'video';
    icon = 'Film';
  }
  metas.unshift(['Type', kindLabel]);
  if (item.w && item.h) metas.push(['Size', `${item.w} × ${item.h}`]);
  const duration = item.duration ?? source?.duration;
  if (duration) metas.push(['Duration', formatClock(duration)]);
  if (item.builtin) metas.push(['Source', 'Alpha0 builtin']);
  else if (item.linked) metas.push(['Source', `Linked file · ${formatBytes(item.linked.bytes)}`]);
  else if (fileData[item.id]) metas.push(['Source', 'Embedded in project']);
  const shown: Shown = {
    title: item.name,
    sub: `${kindLabel} · Project`,
    icon,
    metas,
    media,
    duration: media === 'audio' ? duration : undefined,
  };
  if (media === 'comp') return shown;
  if (media === 'model') {
    shown.imageUrl = canvasDataURL(item.id, 320, 200);
    return shown;
  }
  if (media === 'video') {
    shown.videoSrc = source?.video?.currentSrc || fileData[item.id];
    return shown;
  }
  if (media === 'audio') {
    if (source?.peaks) shown.audioBars = downsamplePeaks(source.peaks, 64);
    if (source?.channels && source?.sr) {
      const buffer = soundBuffer(source as Sound);
      if (buffer) {
        shown.audioBuffer = buffer;
        shown.duration = buffer.duration;
      }
    }
    return shown;
  }
  shown.imageUrl = fileData[item.id] || source?.img?.src || canvasDataURL(item.id, 320, 200);
  if (!shown.imageUrl) shown.media = 'info';
  return shown;
}

function externalShownBase(asset: ExternalAsset): Shown {
  const kindLabel = isVideoExt(asset.ext)
    ? 'Video'
    : asset.kind === 'audio'
      ? 'Audio'
      : asset.kind === '3d'
        ? '3D model'
        : asset.kind === 'drawing'
          ? 'Image'
          : 'File';
  const metas: Meta[] = [
    ['Type', kindLabel],
    ['Path', asset.relPath],
  ];
  if (asset.size != null) metas.push(['Size', formatBytes(asset.size)]);
  return {
    title: asset.name,
    sub: `${kindLabel} · ${asset.folderId === 'alpha0-defaults' ? 'Alpha0 defaults' : 'Asset folder'}`,
    icon:
      asset.kind === '3d'
        ? 'Box'
        : asset.kind === 'audio'
          ? 'Music'
          : isVideoExt(asset.ext)
            ? 'Film'
            : asset.kind === 'drawing'
              ? 'Image'
              : 'FileBox',
    metas,
    media: 'info',
  };
}

function usePreviewData(target: PreviewTarget | null): Shown | 'loading' | 'error' {
  const [shown, setShown] = useState<Shown | 'loading' | 'error'>('loading');
  useEffect(() => {
    if (!target) return;
    let live = true;
    const created: string[] = [];
    const apply = (value: Shown) => {
      if (live) setShown(value);
    };
    setShown('loading');
    if (target.type === 'media') {
      const item = useEditor.getState().project.media.find((m) => m.id === target.id);
      if (!item) {
        setShown('error');
        return;
      }
      const base = mediaShown(item);
      apply(base);
      if (base.media === 'audio' && !base.audioBuffer && fileData[item.id]) {
        void loadMediaAudioBuffer(item)
          .then((buffer) => {
            if (!live) return;
            apply({ ...base, audioBuffer: buffer, duration: buffer.duration });
          })
          .catch(() => {});
      }
      return () => {
        live = false;
      };
    }
    if (target.type === 'external') {
      const { asset } = target;
      const base = externalShownBase(asset);
      if (asset.kind === 'audio') {
        base.media = 'audio';
        apply(base);
        void loadAudioBuffer(asset)
          .then(async (buffer) => {
            if (!live) return;
            const bars = await loadAudioPeaks(asset, 64).catch(() => undefined);
            apply({ ...base, audioBuffer: buffer, duration: buffer.duration, audioBars: bars });
          })
          .catch(() => {
            if (live) apply(base);
          });
      } else if (asset.kind === '3d') {
        base.media = 'model';
        apply(base);
        void modelPreview(asset, 320, 200).then((preview) => {
          if (!live || !preview) return;
          const metas: Meta[] = [...base.metas, ['Triangles', preview.triangles.toLocaleString()]];
          if (preview.clips) metas.push(['Animations', `${preview.clips} clips`]);
          apply({ ...base, imageUrl: preview.url, metas });
        });
      } else if (isVideoExt(asset.ext)) {
        base.media = 'video';
        apply(base);
        void externalFile(asset)
          .then((file) => {
            if (!live) return;
            const url = URL.createObjectURL(file);
            created.push(url);
            apply({ ...base, videoSrc: url });
          })
          .catch(() => {});
      } else if (asset.kind === 'drawing') {
        base.media = 'image';
        apply(base);
        void externalFile(asset)
          .then((file) => {
            if (!live) return;
            const url = URL.createObjectURL(file);
            created.push(url);
            apply({ ...base, imageUrl: url });
          })
          .catch(() => {});
      } else {
        apply(base);
      }
      return () => {
        live = false;
        created.forEach((url) => URL.revokeObjectURL(url));
      };
    }
    // Project item (composition, custom node, material, preset, pose).
    const project = useEditor.getState().project;
    const kindLabel =
      target.kind === 'comp'
        ? 'Composition'
        : target.kind === 'node'
          ? 'Custom node'
          : target.kind === 'material'
            ? 'Material'
            : target.kind === 'pose'
              ? 'Pose library'
              : 'Effect preset';
    const metas: Meta[] = [['Type', kindLabel]];
    const base: Shown = {
      title: target.name,
      sub: kindLabel,
      icon:
        target.kind === 'comp'
          ? 'Film'
          : target.kind === 'node'
            ? 'Component'
            : target.kind === 'material'
              ? 'SwatchBook'
              : target.kind === 'pose'
                ? 'Bone'
                : 'Sparkles',
      metas,
      media: 'info',
    };
    if (target.kind === 'comp') {
      const scene = project.scenes[target.id];
      if (scene) {
        metas.push(['Size', `${scene.w} × ${scene.h}`]);
        metas.push(['Duration', `${formatClock(scene.n / scene.fps)} · ${scene.fps}fps`]);
        metas.push(['Layers', `${scene.layers.length}`]);
      }
      base.media = 'comp';
    } else if (target.kind === 'material') {
      const material = (project.materials ?? []).find((m) => m.id === target.id);
      if (material) metas.push(['Surface', String(material.style)]);
    } else if (target.kind === 'preset') {
      const preset = (project.effectPresets ?? []).find((p) => p.id === target.id);
      if (preset) metas.push(['Effect', preset.type]);
    } else if (target.kind === 'pose') {
      const entries = project.poses?.[target.id] ?? [];
      metas.push(['Poses', `${entries.length}`]);
    } else if (target.kind === 'node') {
      const nodeType = (project.nodeTypes ?? []).find((t) => t.id === target.id);
      if (nodeType?.category) metas.push(['Category', nodeType.category]);
    }
    apply(base);
    return () => {
      live = false;
    };
  }, [target]);
  return shown;
}

function Waveform({
  bars,
  progress,
  onSeek,
}: {
  bars: number[];
  progress: number;
  onSeek?: (ratio: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = 312 * dpr;
    canvas.height = 84 * dpr;
    drawPeaks(canvas, bars, progress);
  }, [bars, progress]);
  const seek = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    onSeek?.((event.clientX - rect.left) / rect.width);
  };
  return <canvas ref={ref} className={styles.wave} onClick={seek} aria-label="Waveform" />;
}

function AudioPlayer({
  buffer,
  bars,
  duration,
}: {
  buffer?: AudioBuffer;
  bars?: number[];
  duration?: number;
}) {
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const ctxRef = useRef<AudioContext | null>(null);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);
  const startedAt = useRef(0);
  const offsetRef = useRef(0);
  const length = buffer?.duration ?? duration ?? 0;

  const stopSource = useCallback(() => {
    try {
      srcRef.current?.stop();
    } catch {
      /* already stopped */
    }
    srcRef.current = null;
  }, []);

  useEffect(() => {
    setPlaying(false);
    setPos(0);
    offsetRef.current = 0;
    stopSource();
  }, [buffer, stopSource]);
  useEffect(
    () => () => {
      stopSource();
      void ctxRef.current?.close().catch(() => {});
    },
    [stopSource]
  );
  useEffect(() => {
    if (!playing || !buffer) return;
    let frame = 0;
    const tick = () => {
      const ctx = ctxRef.current;
      if (!ctx) return;
      const elapsed = ctx.currentTime - startedAt.current + offsetRef.current;
      setPos(Math.min(length, elapsed));
      if (elapsed < length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, buffer, length]);

  const startAt = useCallback(
    async (offset: number) => {
      if (!buffer) return;
      if (!ctxRef.current) {
        const AudioCtor =
          window.AudioContext ||
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        ctxRef.current = new AudioCtor();
      }
      const ctx = ctxRef.current;
      await ctx.resume();
      stopSource();
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (srcRef.current === source) {
          srcRef.current = null;
          setPlaying(false);
          setPos(0);
          offsetRef.current = 0;
        }
      };
      srcRef.current = source;
      offsetRef.current = offset;
      startedAt.current = ctx.currentTime;
      setPos(offset);
      source.start(0, offset);
      setPlaying(true);
    },
    [buffer, stopSource]
  );

  const toggle = () => {
    if (!buffer) return;
    if (playing) {
      offsetRef.current = pos;
      stopSource();
      setPlaying(false);
    } else {
      void startAt(offsetRef.current);
    }
  };
  const seek = (ratio: number) => {
    if (!buffer || !length) return;
    const at = Math.max(0, Math.min(length, ratio * length));
    offsetRef.current = at;
    setPos(at);
    if (playing) void startAt(at);
  };

  if (!bars?.length && !buffer) return <div className={styles.loading}>No audio preview available.</div>;
  return (
    <div className={styles.audiowrap}>
      {bars && bars.length > 0 ? (
        <Waveform bars={bars} progress={length ? pos / length : 0} onSeek={seek} />
      ) : null}
      <div className={styles.audiorow}>
        <button
          type="button"
          className={styles.playbtn}
          onClick={toggle}
          disabled={!buffer}
          {...tip(playing ? 'Pause preview' : buffer ? 'Play preview' : 'Audio cannot be played here')}
        >
          <Icon name={playing ? 'Pause' : 'Play'} size={16} />
        </button>
        <time>{formatClock(pos)}</time>
        <time>{length ? formatClock(length) : '--:--'}</time>
      </div>
      {!buffer && <div className={styles.caption}>Waveform only — this audio has no playable data here.</div>}
    </div>
  );
}

function CompCanvas({ mediaId }: { mediaId?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !mediaId) return;
    canvas.width = 320;
    canvas.height = 180;
    miniAsset(canvas, mediaId);
  }, [mediaId]);
  if (!mediaId) return <div className={styles.loading}>No composition preview available.</div>;
  return <canvas ref={ref} className={styles.mediacanvas} aria-label="Composition preview" />;
}

export default function AssetPreview() {
  const target = useAssetPreview((s) => s.target);
  const close = useAssetPreview((s) => s.close);
  const shown = usePreviewData(target);
  const windowRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [close]);

  if (!target) return null;
  const isLoading = shown === 'loading';
  const isError = shown === 'error';
  const title = isLoading ? 'Loading preview…' : isError ? 'Preview unavailable' : shown.title;
  const sub = isLoading || isError ? '' : shown.sub;
  const icon = isLoading ? 'Eye' : isError ? 'TriangleAlert' : shown.icon;
  const metas: Meta[] = isLoading || isError ? [] : shown.metas;
  const compMediaId =
    target.type === 'media'
      ? target.id
      : target.type === 'item' && target.kind === 'comp'
        ? useEditor.getState().project.media.find((m) => m.scene === target.id)?.id
        : undefined;

  const onHeaderPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest('button')) return;
    const box = windowRef.current?.getBoundingClientRect();
    if (!box) return;
    dragRef.current = { dx: event.clientX - box.left, dy: event.clientY - box.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onHeaderPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setPos({
      x: Math.max(0, Math.min(window.innerWidth - 90, event.clientX - drag.dx)),
      y: Math.max(0, Math.min(window.innerHeight - 60, event.clientY - drag.dy)),
    });
  };
  const onHeaderPointerUp = () => {
    dragRef.current = null;
  };

  const style: React.CSSProperties = pos ? { left: pos.x, top: pos.y } : { right: 12, top: 56 };

  return (
    <div
      ref={windowRef}
      className={styles.window}
      style={style}
      role="dialog"
      aria-label={`Preview ${title}`}
      data-asset-preview=""
    >
      <div
        className={styles.head}
        onPointerDown={onHeaderPointerDown}
        onPointerMove={onHeaderPointerMove}
        onPointerUp={onHeaderPointerUp}
      >
        <Icon name={icon} size={17} />
        <div className={styles.titles}>
          <b>{title}</b>
          {sub && <small>{sub}</small>}
        </div>
        <button type="button" className={styles.hbtn} onClick={close} {...tip('Close preview')}>
          <Icon name="X" size={15} />
        </button>
      </div>
      <div className={styles.body}>
        {isLoading ? (
          <div className={styles.loading}>Preparing preview…</div>
        ) : isError ? (
          <div className={styles.loading}>This asset is no longer available.</div>
        ) : shown.media === 'image' && shown.imageUrl ? (
          <img className={styles.mediaimg} src={shown.imageUrl} alt={shown.title} />
        ) : shown.media === 'video' && shown.videoSrc ? (
          <video
            className={styles.mediavideo}
            src={shown.videoSrc}
            controls
            autoPlay
            muted
            playsInline
            loop
            aria-label={shown.title}
          />
        ) : shown.media === 'audio' ? (
          <AudioPlayer buffer={shown.audioBuffer} bars={shown.audioBars} duration={shown.duration} />
        ) : shown.media === 'model' ? (
          shown.imageUrl ? (
            <img className={styles.mediacanvas} src={shown.imageUrl} alt={shown.title} />
          ) : (
            <div className={styles.loading}>Rendering model…</div>
          )
        ) : shown.media === 'comp' ? (
          <CompCanvas mediaId={compMediaId} />
        ) : (
          <>
            <div className={styles.infotile}>
              <Icon name={shown.icon} size={44} />
            </div>
            {shown.media === 'video' && <div className={styles.loading}>Loading video…</div>}
          </>
        )}
        {metas.length > 0 && (
          <div className={styles.metalist}>
            {metas.map(([key, value]) => (
              <div key={key}>
                <span>{key}</span>
                <span title={value}>{value}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
