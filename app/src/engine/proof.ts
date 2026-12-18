import { useEffect, useRef } from 'react';
import type { Scene } from '@/model/types';
import { workingProject } from '@/state/editor';
import { renderScene } from './compositor';
import { renderSamples } from './footage';
import type { Samples, PaintOptions } from './types';

/** A dialog must never seek the editor's video, re-paint the monitor or
 * replace an in-progress export. Reuse isolated decoders for a scrub, skip
 * stale requests and discard the small cache on close. */
export function useRenderProof(
  frame: number,
  prepare: () => Scene,
  options: PaintOptions = {},
  onPaint?: (sc: Scene, f: number) => void
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const queue = useRef(Promise.resolve()),
    videos = useRef(new Map<string, HTMLVideoElement>()),
    samples = useRef<Samples>(new Map());
  useEffect(() => {
    const copies = videos.current,
      frames = samples.current;
    return () => {
      for (const video of copies.values()) {
        video.removeAttribute('src');
        video.load();
      }
      copies.clear();
      frames.clear();
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const el = canvas.current;
      if (!el) return;
      queue.current = queue.current
        .then(async () => {
          if (cancelled) return;
          const draft = prepare();
          const videoFrames: Samples = new Map();
          if (workingProject().media.some((m) => m.type === 'video')) {
            await renderSamples(draft, frame, videoFrames, samples.current, [], {
              videos: videos.current,
              stopped: () => cancelled,
            });
          }
          if (cancelled || !el.isConnected) return;
          renderScene(el, draft, frame, { ...options, videoFrames, proof: true });
          onPaint?.(draft, frame);
          el.dataset.frame = String(frame);
          el.removeAttribute('data-failed');
        })
        .catch((error) => {
          if (!cancelled) {
            el.dataset.failed = 'true';
            console.warn('Preview unavailable', error);
          }
        });
    }, 55);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [frame, prepare, options, onPaint]);
  return canvas;
}
