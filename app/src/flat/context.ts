import type { Layer, Scene } from '@/model/types';
import { ancestors } from '@/nodes/graph';
import { canCard } from '@/space/data';
/** Drawing tools stay available while selecting any child, even inside a subgroup. */
export const drawingOwner = (sc: Scene, l?: Layer) =>
  l?.drawGroup ? l : l?.folder ? ancestors(l, sc).find((a) => a.drawGroup) : undefined;
export const lockedArt = (sc: Scene, l: Layer) => !!l.lock || ancestors(l, sc).some((a) => a.lock);
export const canRig = (l?: Layer): l is Layer =>
  !!l && (canCard(l) || l.type === 'group') && (!l.space || l.space.role === 'Card');
