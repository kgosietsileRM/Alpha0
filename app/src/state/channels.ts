import type { Layer } from '@/model/types';
import { driven } from '@/nodes/runtime';
import { say } from '@/app/overlays';
import { scene } from './access';
import { editFrame } from './editor';

/** Test every affected channel before beginning an edit, including the
 * position compensation needed by an off-center pivot or pinned grip. */
export function writable(l: Layer, channels: readonly string[], transform = false) {
  if (transform && l.constraint && l.target) {
    say('Disable the constraint before transforming this layer', 'Info');
    return false;
  }
  const audio = l.reel?.react;
  const blocked = channels.some((k) => {
    const t = l.props[k];
    return (
      t?.bake ||
      (!t?.off && (t?.link || t?.expr)) ||
      (audio && !audio.off && audio.key === k) ||
      driven(l, k, editFrame(), scene())
    );
  });
  if (blocked) say('A channel is driven. Disable its link, formula or driver first.', 'Info');
  return !blocked;
}
