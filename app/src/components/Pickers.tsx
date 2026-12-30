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
};
const nibHints: Record<Nib, string> = {
  Round: 'Soft round dab',
  Chisel: 'Angled flat nib',
  Square: 'Hard square dab',
  Diamond: 'Pointed diamond dab',
  Oval: 'Wide oval dab',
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
