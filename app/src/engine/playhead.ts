import type { EditorUI } from '@/state/view';

/** The animation and audio clocks share this immutable description of a run.
 * Ranges are half open. Ping-pong holds each endpoint on the return leg,
 * just as it would if we pressed Reverse on the last displayed frame. */
export interface Playback {
  scene: string;
  fps: number;
  speed: number;
  from: number;
  direction: number;
  a: number;
  b: number;
  loop: EditorUI['loop'];
}
export function position(plan: Playback, ticks: number) {
  const { a, b, loop } = plan;
  let { from, direction } = plan;
  let tick = 0,
    length = direction > 0 ? b - from : from - a + 1;
  if (ticks >= length) {
    if (loop === 'once') return;
    const lap = Math.floor((ticks - length) / (b - a));
    tick = length + lap * (b - a);
    length = b - a;
    if (loop === 'ping' && !(lap % 2)) direction *= -1;
    from = direction > 0 ? a : b - 1;
  }
  return { from, direction, tick, length, frame: from + direction * (ticks - tick) };
}
