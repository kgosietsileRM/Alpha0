import { driven } from '@/nodes/runtime';
import { baseValue } from './interpolate';
import { prop } from './tracks';
import type { Layer, Scene, Keyframe } from './types';

/** Isolated track for an Inspector draft. Keep the scene intact for links,
 * control lookup, audio and index; never feed the draft back into the graph. */
export function testExpression(layer: Layer, k: string, text: string, f: number, sc: Scene) {
  const draft = { ...layer, props: { ...layer.props } };
  const t = { ...prop(draft, k), off: false, expr: text, bake: undefined };
  draft.props[k] = t;
  let error = '';
  const value = baseValue(draft, k, f, sc, 0, false, (message) => {
    error = message;
  });
  return { value, error };
}
export function sampleFrames(a: number, b: number, step: number) {
  const result: number[] = [],
    stride = Math.max(1, Math.round(step));
  for (let f = a; f < b; f += stride) result.push(f);
  if (b > a && result.at(-1) !== b - 1) result.push(b - 1);
  return result;
}
// Sample everything before writing a single key. delay(), loop() and linked
// controls must always see the authored track, never a partially baked one.
export function samples(l: Layer, k: string, frames: number[], sc: Scene) {
  const keys: Keyframe[] = [];
  let error = '';
  for (const f of frames) {
    if (driven(l, k, f, sc))
      return { keys: [], error: `A node controls frame ${f}. Use Bake in the graph instead.` };
    const v = baseValue(l, k, f, sc, 0, false, (message) => {
      error = message;
    });
    if (error) break;
    keys.push({ f, v, e: 'Linear' });
  }
  return { keys, error };
}
