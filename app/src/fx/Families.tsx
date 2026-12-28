import { colors, groups } from './catalog';
import { kinds, processors, type Kind } from '@/reel/specs';
import type { Domain } from '@/reel/types';

// The Edit browser, channel selectors and Inspector share one taxonomy.
export const tags: Record<Kind, string> = {
  avEQ: 'Tone',
  avHigh: 'Tone',
  avLow: 'Tone',
  avCompressor: 'Dynamics',
  avGate: 'Dynamics',
  avDelay: 'Space',
  avEcho: 'Space',
  avReverb: 'Space',
  avDrive: 'Tone',
  avWidth: 'Space',
  avLimit: 'Dynamics',
  avKey: 'Matte',
  avGrade: 'Color',
  avTone: 'Color',
  avGrain: 'Texture',
  avSplit: 'Texture',
  avPoster: 'Texture',
  avCrop: 'Matte',
  avTint: 'Color',
  avInvert: 'Color',
  avSepia: 'Color',
  avHueShift: 'Color',
  avThreshold: 'Texture',
  avPixelate: 'Texture',
  avVignette: 'Texture',
  avEmboss: 'Texture',
  avSoften: 'Texture',
  avChromaSplit: 'Color',
  avMirror: 'Texture',
  avSketch: 'Texture',
  avFade: 'Color',
  avSolarize: 'Color',
  ...groups,
};
export const tint: Record<string, string> = {
  ...colors,
  Tone: '#77cfdf',
  Dynamics: '#fcad71',
  Space: '#ae9ef8',
  Matte: '#66d5b5',
  Color: '#94b8ff',
  Texture: '#d59cf6',
};

export function processorOptions(domain: Domain, label?: (k: Kind) => string) {
  const list = kinds.filter((k) => processors[k].type === domain);
  return [...new Set(list.map((k) => tags[k]))].flatMap((name) =>
    list
      .filter((k) => tags[k] === name)
      .map((k) => ({ value: k, label: label ? label(k) : processors[k].title }))
  );
}
export function ProcessorOptions({ domain, label }: { domain: Domain; label?: (k: Kind) => string }) {
  const list = kinds.filter((k) => processors[k].type === domain);
  return [...new Set(list.map((k) => tags[k]))].map((name) => (
    <optgroup label={name} key={name}>
      {list
        .filter((k) => tags[k] === name)
        .map((k) => (
          <option value={k} key={k}>
            {label ? label(k) : processors[k].title}
          </option>
        ))}
    </optgroup>
  ));
}
