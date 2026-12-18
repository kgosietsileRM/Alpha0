import type { Lab, RangeInfo } from './channels';
import type { Layer, Scene } from '@/model/types';
import type { Coat, Dab, MapID, MapLayer, Material, TextureSource } from './model';
import { settings } from '@/studio/settings';
import { level } from './coats';
export type Inspector = 'Layer' | 'Mask' | 'Paint' | 'UV' | 'Finish' | 'Tools';
export type View = 'Surface' | 'Sphere' | 'Tile' | 'Source';
export type Nib = Omit<Dab, 'points'>;
export const freshNib = (): Nib => ({
  tip: 'Round',
  size: +settings().dabSize,
  opacity: +settings().dabFlow,
  softness: +settings().dabSoft,
  spacing: +settings().dabStep,
  color: '#ffb16b',
});
export interface Study {
  m: Material;
  l: Layer;
  sc: Scene;
  f: number;
  channel: MapID;
  lab: Lab;
  inspect: (patch: Partial<Lab>) => void;
  stats?: RangeInfo;
  measure: (stats?: RangeInfo) => void;
  selectMap: (channel: MapID) => void;
  id: string;
  mask: boolean;
  tab: Inspector;
  view: View;
  nib: Nib;
  ink: (p: Partial<Nib>) => void;
  focus: (t: Inspector) => void;
  show: (v: View) => void;
  target: (mask: boolean) => void;
  edit: (fn: (m: Material) => void, draft?: boolean) => void;
}
export function sourceAt(p: Pick<Study, 'channel' | 'id' | 'mask'>, m: Material): TextureSource {
  const t = level(m.maps[p.channel], p.id);
  return p.mask && t.mask ? t.mask : t;
}
export function read(p: Study) {
  const map = p.m.maps[p.channel];
  const active = level(map, p.id);
  const source = sourceAt(p, p.m);
  const amend = (fn: (t: MapLayer | Coat) => void, draft?: boolean) =>
    p.edit((m) => fn(level(m.maps[p.channel], p.id)), draft);
  const update = (diff: Partial<TextureSource>, draft?: boolean) =>
    p.edit((m) => {
      const a = m.maps[p.channel],
        t = level(a, p.id);
      a.enabled = true;
      if ('key' in t) t.enabled = true;
      if (p.mask && t.mask) t.mask.enabled = true;
      Object.assign(sourceAt(p, m), diff);
    }, draft);
  return { map, active, source, update, amend };
}
