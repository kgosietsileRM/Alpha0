import { createContext, memo, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, styleVars, tip } from '@/components/controls';
import { renderScene } from '@/engine/compositor';
import { renderSamples } from '@/engine/footage';
import type { Samples } from '@/engine/types';
import { workingProject } from '@/state/editor';
import type { Scene } from '@/model/types';
import type { SavedAngle } from './angles';
import { showView } from './editorial';
import s from './Director.module.css';
import { Range } from '@/components/FormControls';

interface Job {
  paint: () => Promise<void>;
  cancelled: boolean;
}
/** A shared private decoder bank. Even a large cut list never starts another
 * decoder for each thumbnail. Prioritise scrubbing, schedule one visible
 * thumbnail per tick, and never disturb the actual scene or monitor. */
class ReviewSession {
  private videos = new Map<string, HTMLVideoElement>();
  private samples: Samples = new Map();
  private jobs: Job[] = [];
  private busy = false;
  private timer = 0;
  private hasVideo = workingProject().media.some((m) => m.type === 'video');
  private schedule() {
    if (this.busy || this.timer || !this.jobs.length) return;
    this.timer = window.setTimeout(async () => {
      this.timer = 0;
      const job = this.jobs.shift();
      if (!job) return;
      this.busy = true;
      try {
        if (!job.cancelled) await job.paint();
      } finally {
        this.busy = false;
        this.schedule();
      }
    }, 8);
  }
  queue(
    canvas: HTMLCanvasElement,
    sc: Scene,
    frame: number,
    view: SavedAngle | undefined,
    small: boolean,
    complete: () => void
  ) {
    const stopped = () => job.cancelled || !canvas.isConnected;
    const job: Job = {
      cancelled: false,
      paint: async () => {
        if (stopped()) return;
        try {
          const doc = view ? showView(sc, view, frame) : sc;
          const videoFrames: Samples = new Map();
          if (this.hasVideo)
            await renderSamples(doc, frame, videoFrames, this.samples, [], { videos: this.videos, stopped });
          if (stopped()) return;
          renderScene(canvas, doc, frame, { videoFrames, proof: true, output: true });
          canvas.dataset.frame = String(frame);
          delete canvas.dataset.failed;
        } catch {
          if (stopped()) return;
          canvas.dataset.failed = 'true';
        }
        delete canvas.dataset.busy;
        complete();
      },
    };
    if (small) this.jobs.push(job);
    else this.jobs.unshift(job);
    this.schedule();
    return () => {
      job.cancelled = true;
      this.jobs = this.jobs.filter((j) => j !== job);
    };
  }
  clear() {
    clearTimeout(this.timer);
    this.timer = 0;
    this.jobs = [];
    for (const video of this.videos.values()) {
      video.removeAttribute('src');
      video.load();
    }
    this.videos.clear();
    this.samples.clear();
  }
}
const Review = createContext<ReviewSession | null>(null);
export function Screening({ children }: { children: ReactNode }) {
  const [session] = useState(() => new ReviewSession());
  useEffect(() => () => session.clear(), [session]);
  return <Review.Provider value={session}>{children}</Review.Provider>;
}
export const Proof = memo(function Proof({
  sc,
  frame,
  view,
  small = false,
  reference = false,
  playing = false,
  advance,
  label,
}: {
  sc: Scene;
  frame: number;
  view?: SavedAngle;
  small?: boolean;
  reference?: boolean;
  playing?: boolean;
  advance?: () => void;
  label: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null),
    session = useContext(Review)!;
  const [visible, enable] = useState(!small);
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  useEffect(() => {
    const canvas = ref.current!;
    if (!small || !window.IntersectionObserver) {
      enable(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          enable(true);
          observer.disconnect();
        }
      },
      { root: canvas.closest('[data-reel]'), rootMargin: '50px' }
    );
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [small]);
  useEffect(() => {
    if (!visible) return;
    const el = ref.current!;
    let cancel: (() => void) | undefined,
      step = 0;
    el.dataset.busy = 'true';
    const start = performance.now();
    const id = window.setTimeout(
      () => {
        cancel = session.queue(el, sc, frame, view, small, () => {
          if (playing)
            step = window.setTimeout(
              () => advanceRef.current?.(),
              Math.max(1, 1000 / sc.fps - (performance.now() - start))
            );
        });
      },
      small ? 102 : playing ? 0 : 38
    );
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(step);
      cancel?.();
    };
  }, [sc, session, visible, frame, view, playing, small]);
  const width = Math.max(4, Math.round(Math.min(small ? 248 : 752, ((small ? 142 : 432) * sc.w) / sc.h)));
  return (
    <div className={s.proof}>
      <canvas
        ref={ref}
        width={width}
        height={Math.max(4, Math.round((width * sc.h) / sc.w))}
        aria-label={label}
        data-proof={small ? 'strip' : reference ? 'reference' : 'monitor'}
      />
      <span>{small ? '…' : 'Preparing preview'}</span>
      <b>Unavailable</b>
    </div>
  );
});

/** Review the same frame of the untouched composition and the draft. Moving
 * the wipe only changes the clip, never resampling the videos or the stage.
 * During playback the monitor gets the full rendering budget. */
export function Compare({ sc, frame, playing }: { sc: Scene; frame: number; playing: boolean }) {
  const [active, set] = useState(false),
    [amount, move] = useState(50);
  return (
    <>
      {active && !playing && (
        <div className={s.wipe} data-comparison="" style={styleVars({ '--amount': amount + '%' })}>
          <div className={s.under}>
            <Proof sc={sc} frame={frame} reference label="Original frame" />
            <span>Original</span>
          </div>
          <i className={s.seam}>
            <Icon name="ArrowLeftRight" size={16} />
          </i>
          <Range
            className={s.fieldRange}
            ariaLabel="Comparison divider"
            min={0}
            max={100}
            step={1}
            value={amount}
            valueText={`${amount}% original, ${100 - amount}% preview`}
            onChange={move}
            onDoubleClick={() => move(50)}
          />
        </div>
      )}
      {!playing && (
        <button
          type="button"
          className={s.match}
          {...tip('Compare with original|Drag the divider')}
          aria-pressed={active}
          onClick={() => set(!active)}
        >
          <Icon name="SquareSplitHorizontal" size={13} />
          <span>Compare</span>
        </button>
      )}
    </>
  );
}
