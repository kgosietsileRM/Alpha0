import type { ReactNode } from 'react';
import { Select, type SelectOption } from './FormControls';
import { brushTips, type Tip } from '@/ink/tools';
import { tips as nibTips } from '@/art/types';
import { fontKind, fontStack, refreshSystemFonts, textFonts, useSystemFonts } from '@/model/fonts';
import s from './Pickers.module.css';

/* Dedicated brush and font dropdowns. They reuse Select's portal listbox
   (positioning, keyboard and dismissal) but carry live previews: brush
   options show the stroke shape, font options are set in their own face. */

const brushPaths: Record<Tip, string> = {
  Round: 'M4 11Q17 1 36 5Q41 8 36 12Q21 8 7 16Q1 16 4 11',
  Taper: 'M1 15Q18 -4 40 10C20 5 18 17 1 15',
  Chisel: 'M3 16 10 5Q25 0 39 7L32 14Q17 7 3 16',
  Bristle: 'M4 12Q17 1 38 5L38 7Q20 3 4 13 M2 16Q17 3 38 8V10Q18 6 2 17 M9 15Q17 9 34 11V13Q17 11 9 16',
  Calligraphy: 'M2 14C10 4 24 2 39 3C25 7 13 11 6 17C3 19 1 17 2 14Z',
  'Dry Brush':
    'M2 11H17L18 12L17 13H3Z M8 7H27L28 8L27 9H9Z M14 15H39L38 16L39 17H15Z M24 5H38L39 6L38 7H25Z M4 16H15L16 17L15 18H5Z',
  Grain: 'M3 11L9 7L16 11L23 6L31 10L38 7L39 12L32 17L24 13L16 18L8 14L3 16Z',
  Marker: 'M7 5H34L39 9V13L34 17H7L2 13V9Z',
  Filbert: 'M4 10Q20 2 37 6Q40 9 37 13Q20 17 4 14Q1 12 4 10Z',
  Flat: 'M5 16L14 4H34L38 12L30 16H8Z',
  Charcoal: 'M2 13L7 6L11 11L17 5L22 12L29 6L34 11L39 9L36 14L28 17L20 12L12 18L5 15Z',
  Sponge:
    'M4 10Q8 5 13 9Q12 14 7 14Q3 13 4 10Z M15 7Q21 3 25 8Q23 13 17 12Q13 11 15 7Z M27 10Q33 7 37 11Q35 16 29 15Q25 14 27 10Z M12 15Q17 12 21 16Q19 19 14 19Q10 18 12 15Z',
  Pointed: 'M1 10Q20 -2 40 10Q20 13 1 10Z',
  'Wet Ink': 'M2 10Q7 4 12 10Q17 15 22 9Q27 5 32 10Q36 13 39 9Q33 15 26 13Q20 17 14 13Q7 15 2 10Z',
  Chalk: 'M2 12L7 7L12 11L18 6L24 11L30 7L36 11L39 9L34 13L28 11L22 14L16 12L9 14L4 13Z',
  Fan: 'M1 10L15 3L40 2L40 4L16 7L2 11Z M1 10L15 9L40 9L40 11L15 11L2 10Z M1 10L15 15L40 16L40 14L16 12L2 9Z',
  'Twin Line': 'M3 5Q20 2 38 5L38 7Q20 4 3 7Z M3 12Q20 9 38 12L38 14Q20 11 3 14Z',
  Stipple:
    'M5 9m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0ZM12 8m-1.6 0a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0ZM19 10m-2.2 0a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0ZM27 8m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0ZM34 9m-1.9 0a1.9 1.9 0 1 0 3.8 0a1.9 1.9 0 1 0-3.8 0ZM39 10m-1.2 0a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0Z',
  Airbrush: 'M2.5 7.7m-0.8 0a0.8 0.8 0 1 0 1.6 0a0.8 0.8 0 1 0-1.6 0Z M5.5 5.9m-1.1 0a1.1 1.1 0 1 0 2.3 0a1.1 1.1 0 1 0-2.3 0Z M8.1 5.8m-1.1 0a1.1 1.1 0 1 0 2.2 0a1.1 1.1 0 1 0-2.2 0Z M10.4 8.5m-0.8 0a0.8 0.8 0 1 0 1.5 0a0.8 0.8 0 1 0-1.5 0Z M12.7 8.5m-1.4 0a1.4 1.4 0 1 0 2.7 0a1.4 1.4 0 1 0-2.7 0Z M15.0 7.0m-1.2 0a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0Z M18.4 9.6m-1.0 0a1.0 1.0 0 1 0 2.0 0a1.0 1.0 0 1 0-2.0 0Z M21.7 5.7m-1.4 0a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0Z M24.3 6.4m-0.8 0a0.8 0.8 0 1 0 1.6 0a0.8 0.8 0 1 0-1.6 0Z M26.8 11.3m-0.8 0a0.8 0.8 0 1 0 1.7 0a0.8 0.8 0 1 0-1.7 0Z M29.7 10.0m-1.0 0a1.0 1.0 0 1 0 2.0 0a1.0 1.0 0 1 0-2.0 0Z M32.6 5.9m-0.7 0a0.7 0.7 0 1 0 1.5 0a0.7 0.7 0 1 0-1.5 0Z M35.1 10.3m-1.0 0a1.0 1.0 0 1 0 2.1 0a1.0 1.0 0 1 0-2.1 0Z M37.6 9.6m-1.1 0a1.1 1.1 0 1 0 2.1 0a1.1 1.1 0 1 0-2.1 0Z',
};
const brushHints: Record<Tip, string> = {
  Round: 'Constant width, round ends',
  Taper: 'Tapered ends, full middle',
  Chisel: 'Angled flat nib',
  Bristle: 'Separate raised strands',
  Calligraphy: 'Broad-nib thick/thin swelling',
  'Dry Brush': 'Broken strands, worn paint',
  Grain: 'Rough paper edge',
  Marker: 'Constant width, squared ends',
  Filbert: 'Soft flat tip, rounded ends',
  Flat: 'Mild broad-nib variation',
  Charcoal: 'Chunky, notched edges',
  Sponge: 'Overlapping textured dabs',
  Pointed: 'Knife-sharp tapered ends',
  'Wet Ink': 'Wobbling bleeding edge',
  Chalk: 'Dusty, broken edges',
  Fan: 'Strands fan out mid-stroke',
  'Twin Line': 'Twin parallel lines',
  Stipple: 'Dotted stipple trail',
  Airbrush: 'Soft speckled spray',
};

export function BrushPreview({ tip }: { tip: Tip }) {
  return (
    <svg className={s.brushPreview} viewBox="0 0 41 18" fill="currentColor" aria-hidden="true">
      <path d={brushPaths[tip]} />
    </svg>
  );
}

export const brushOptions = (list: readonly Tip[] = brushTips): SelectOption[] =>
  list.map((tip) => ({
    value: tip,
    label: tip,
    hint: brushHints[tip],
    icon: <BrushPreview tip={tip} />,
  }));

export function BrushPicker({
  value,
  onChange,
  ariaLabel = 'Brush style',
  className,
  disabled,
}: {
  value: Tip;
  onChange: (v: Tip) => void;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <Select
      className={className}
      ariaLabel={ariaLabel}
      value={value}
      disabled={disabled}
      menuClassName={s.pickerMenu}
      options={brushOptions()}
      onChange={(v) => onChange(v as Tip)}
    />
  );
}

export type Nib = (typeof nibTips)[number];
const nibShapes: Record<Nib, ReactNode> = {
  Round: <circle cx="12" cy="12" r="7" />,
  Chisel: <path d="M5 16L15 5L20 10L10 21Z" />,
  Square: <rect x="5" y="5" width="14" height="14" rx="1" />,
  Diamond: <path d="M12 3L21 12L12 21L3 12Z" />,
  Oval: <ellipse cx="12" cy="12" rx="10" ry="6.5" />,
  Cross: <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z" />,
  Triangle: <path d="M12 3L22 20H2Z" />,
};
const nibHints: Record<Nib, string> = {
  Round: 'Soft round dab',
  Chisel: 'Angled flat nib',
  Square: 'Hard square dab',
  Diamond: 'Pointed diamond dab',
  Oval: 'Wide oval dab',
  Cross: 'Plus-sign dab',
  Triangle: 'Triangular dab',
};

export const nibOptions = (list: readonly Nib[] = nibTips): SelectOption[] =>
  list.map((nib) => ({
    value: nib,
    label: nib,
    hint: nibHints[nib],
    icon: (
      <svg className={s.tipPreview} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {nibShapes[nib]}
      </svg>
    ),
  }));

export function NibPicker({
  value,
  onChange,
  ariaLabel = 'Tip shape',
  className,
  disabled,
}: {
  value: Nib;
  onChange: (v: Nib) => void;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <Select
      className={className}
      ariaLabel={ariaLabel}
      value={value}
      disabled={disabled}
      menuClassName={s.pickerMenu}
      options={nibOptions()}
      onChange={(v) => onChange(v as Nib)}
    />
  );
}

export const fontOptions = (list: readonly string[] = textFonts, current?: string): SelectOption[] => {
  const names = [...list];
  if (current && !names.includes(current)) names.push(current);
  return names.map((font) => ({
    value: font,
    label: font,
    hint: fontKind(font),
    style: { fontFamily: fontStack(font), fontSize: 15 },
  }));
};

export function FontPicker({
  value,
  onChange,
  options = textFonts,
  ariaLabel = 'Font',
  className,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  options?: readonly string[];
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  // System families discovered on this machine join the catalog after
  // the built-in choices; opening the menu runs the permission-gated
  // local-font scan so installed faces appear without a reload.
  const system = useSystemFonts();
  const seen = new Set(options.map((f) => f.toLowerCase()));
  const list = [...options, ...system.filter((f) => !seen.has(f.toLowerCase()))];
  return (
    <Select
      className={className}
      ariaLabel={ariaLabel}
      value={value}
      disabled={disabled}
      menuClassName={s.pickerMenu}
      onOpen={() => {
        void refreshSystemFonts();
      }}
      options={fontOptions(list, value)}
      onChange={onChange}
    />
  );
}
