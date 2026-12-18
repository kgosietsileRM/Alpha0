import { position, type Playback } from './playhead';
import type { Stereo } from '@/reel/mix';

export const monitorRate = 32000;
export interface Reader {
  read(count: number): Stereo;
}
export type Open = (from: number, rate: number, first: boolean) => Reader;

/** One integer output sample clock, including partial first laps and fractional
 * frame rates. Round cumulative boundaries rather than rounding each buffer.
 * This is a pull queue: already scheduled sound is never torn down on input. */
export class Sequence {
  private cursor?: Reader;
  private end = 0;
  private start = 0;
  private step: number;
  offset = 0;
  constructor(
    private readonly plan: Playback,
    private readonly open: Open
  ) {
    this.step = monitorRate / (plan.fps * plan.speed);
  }
  next() {
    const { plan, step, offset } = this;
    if (!this.cursor || offset >= this.end) {
      const p = position(plan, Math.floor((offset + 0.5) / step));
      if (!p) return;
      this.start = Math.round(p.tick * step);
      this.end = Math.round((p.tick + p.length) * step);
      this.cursor = this.open(p.frame, p.direction * plan.speed, offset === 0);
      // A long stall can end inside a video frame, even at 1 fps. Seek to
      // the previous frame boundary and consume only the fractional part.
      const skip = offset - Math.round((p.tick + Math.abs(p.frame - p.from)) * step);
      if (skip > 0) this.cursor.read(skip);
    }
    // Prefer whole video frames (same detector windows as offline mixing),
    // but don't make a 1 fps project wait one second to hear a change.
    const ticks = Math.floor((offset - this.start + 0.5) / step);
    const target =
      this.start + Math.ceil((ticks + Math.max(1, Math.floor((monitorRate * 0.03) / step))) * step - 1e-8);
    const n = Math.min(this.end - offset, monitorRate * 0.05, target - offset);
    const audio = this.cursor.read(n);
    this.offset += n;
    return audio;
  }
  // Recover from a sleeping audio device or a blocked tab at the correct
  // timeline position. Never drain a backlog of obsolete edits into the mix.
  catchUp(seconds: number) {
    this.offset = Math.max(this.offset, Math.ceil(seconds * monitorRate));
    this.cursor = undefined;
  }
}

/** Schedule on the Web Audio clock, not from pointer events. A timer keeps
 * playing through long/held frames; a pre-paint fill also runs before expensive
 * canvas work. A fast machine needs little lookahead, a busy tab more. Never
 * queue an entire work area, cancel existing sources or restart for an edit. */
export function schedule(
  ac: AudioContext,
  destination: AudioNode,
  queue: Pick<Sequence, 'offset' | 'next' | 'catchUp'>,
  sr = monitorRate,
  onEnd?: () => void
) {
  const sources = new Set<AudioBufferSourceNode>();
  let epoch: number | undefined,
    anchor = performance.now(),
    last = ac.currentTime,
    ahead = 0.135,
    finished = false,
    timer = 0;
  const fill = () => {
    if (finished || ac.state === 'closed') return;
    const now = ac.currentTime;
    // Estimate the worst recent main-thread delay. Raise the reserve before
    // an underrun and let it fall gradually back to interactive latency.
    const dt = Math.max(0, now - last);
    last = now;
    const lag = epoch === undefined ? 0 : now - epoch - queue.offset / sr;
    ahead = Math.min(0.25, Math.max(0.066, ahead - dt * 0.027, 0.024 + dt * 1.45));
    if (lag > 0.16) queue.catchUp(now - epoch! + 0.006);
    const limit = epoch === undefined ? ahead : now - epoch + ahead;
    while (queue.offset / sr < limit) {
      const offset = queue.offset,
        data = queue.next();
      if (!data) {
        finished = true;
        if (!sources.size) onEnd?.();
        return;
      }
      const buf = ac.createBuffer(2, data[0].length, sr);
      buf.getChannelData(0).set(data[0]);
      buf.getChannelData(1).set(data[1]);
      if (epoch === undefined) {
        epoch = ac.currentTime + 0.012;
        anchor = performance.now() + 12;
      }
      const when = epoch + offset / sr;
      // Briefly late? Maintain DSP state and discard only the samples whose
      // output time has passed, not a whole frame or the rest of a loop.
      const late = Math.max(0, ac.currentTime - when);
      if (late >= buf.duration) continue;
      const voice = ac.createBufferSource();
      voice.buffer = buf;
      voice.connect(destination);
      sources.add(voice);
      voice.onended = () => {
        sources.delete(voice);
        voice.disconnect();
        if (finished && !sources.size) onEnd?.();
      };
      if (late) voice.start(when, late);
      else voice.start(when);
    }
  };
  const pump = () => {
    fill();
    if (!finished && ac.state !== 'closed') timer = window.setTimeout(pump, 14);
  };
  const stop = () => {
    finished = true;
    clearTimeout(timer);
    for (const voice of sources) {
      voice.onended = null;
      voice.stop();
      voice.disconnect();
    }
    sources.clear();
  };
  pump();
  return { anchor, stop, fill };
}
