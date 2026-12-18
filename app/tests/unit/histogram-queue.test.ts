import { describe, expect, it, vi } from 'vitest';
import { histogramQueue } from '@/surface/histogramQueue';
import type { RangeInfo } from '@/surface/channels';
const result: RangeInfo = { bins: Array(64).fill(0), low: 0, high: 0, average: 0, coverage: 0 };
describe('histogram preview queue', () => {
  it('coalesces updates, discards stale results and cancels pending work', async () => {
    const waits: ((r: RangeInfo) => void)[] = [];
    const measure = vi.fn(
        (_pixels: Uint8ClampedArray) => new Promise<RangeInfo>((resolve) => waits.push(resolve))
      ),
      done = vi.fn();
    const queue = histogramQueue(measure);
    queue.submit(new Uint8ClampedArray([1]), done);
    queue.submit(new Uint8ClampedArray([2]), done);
    queue.submit(new Uint8ClampedArray([3]), done);
    expect(measure).toHaveBeenCalledTimes(1);
    waits[0](result);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    expect(measure).toHaveBeenCalledTimes(2);
    expect(measure.mock.calls[1][0]).toEqual(new Uint8ClampedArray([3]));
    queue.cancel();
    waits[1](result);
    await Promise.resolve();
    expect(done).not.toHaveBeenCalled();
    queue.submit(new Uint8ClampedArray([4]), done);
    waits[2](result);
    await Promise.resolve();
    expect(done).toHaveBeenCalledOnce();
  });
});
