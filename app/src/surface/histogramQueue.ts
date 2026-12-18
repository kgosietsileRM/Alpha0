import { measureHistogram } from './nativeChannels';
import type { RangeInfo } from './channels';

/** Keep one measurement in flight and only the newest pending snapshot.
 * Invalidating a preview also prevents a late result from changing its UI. */
export function histogramQueue(measure = measureHistogram) {
  let generation = 0,
    running = false;
  let pending:
    { pixels: Uint8ClampedArray; done: (result: RangeInfo) => void; generation: number } | undefined;
  async function run() {
    if (running || !pending) return;
    running = true;
    const job = pending;
    pending = undefined;
    try {
      const result = await measure(job.pixels);
      if (job.generation === generation) job.done(result);
    } catch (error) {
      console.warn('Histogram measurement failed.', error);
    } finally {
      running = false;
      void run();
    }
  }
  return {
    submit(pixels: Uint8ClampedArray, done: (result: RangeInfo) => void) {
      pending = { pixels, done, generation: ++generation };
      void run();
    },
    cancel() {
      generation++;
      pending = undefined;
    },
  };
}
