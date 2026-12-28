import { FX } from '@/model/constants';
import { lensFor } from '@/fx/catalog';

/** Layer effects not already represented by the shared picture-processor nodes. */
export const classicEffects = Object.keys(FX).filter((key) => !lensFor(key));
export const classicEffectNames = classicEffects.map((key) => FX[key][0]);
export function classicEffectType(name: string) {
  return classicEffects.find((key) => FX[key][0] === name);
}
