import { socket, spec } from '@/nodes/schema';
import type { NodeSpec } from '@/nodes/types';
import { kinds, processors, type Kind } from './specs';
const stream = (id: string) =>
  id === 'audio' ? socket('audio', 'Audio', 'audio') : socket('image', 'Image', 'image');
const layer = socket('layer', 'Clip', 'layer');
const units = Object.fromEntries(
  kinds.map((kind) => {
    const { title, type, params, icon, about } = processors[kind];
    const ports = Object.entries(params).flatMap(([id, [label, min, max, initial, unit, step]]) => {
      const own = {
        ...socket(id, label + (unit ? ' · ' + unit : '')),
        initial,
        range: [min, max, !step] as const,
      };
      return id === 'centerX' || id === 'lightX' ? [socket('position', 'Centre', 'vec2'), own] : [own];
    });
    return [
      kind,
      spec(
        type === 'image' ? 'Video & Image' : 'Audio',
        title,
        about,
        [stream(type), ...ports],
        [stream(type)],
        [],
        icon
      ),
    ];
  })
) as Record<Kind, NodeSpec>;
export const mediaNodes = {
  clipInput: spec(
    'Video & Image',
    'Clip input',
    'Read a member before its clip inserts. The source keeps its timing, transforms, masks, layer effects and fades.',
    [{ ...layer, title: 'Member', initial: '' }],
    [layer, stream('image'), stream('audio')],
    [],
    'Clapperboard'
  ),
  clipBands: spec(
    'Audio',
    'Audio bands',
    'Measure the original clip before mixing. Drive animation with the full signal, bass, midrange or treble.',
    [layer],
    [socket('full', 'Full'), socket('bass', 'Bass'), socket('mid', 'Mid'), socket('treble', 'Treble')],
    [],
    'ChartColumn'
  ),
  ...units,
};
