/**
 * Unit families for numeric slots. Every numeric port may carry a canonical
 * unit id (`Port.unit`); the editor converts between family members for
 * display only, so stored values and wires never change meaning. Unknown
 * (custom) unit labels are allowed and simply display as written.
 */
export interface UnitDef {
  id: string;
  label: string;
  /** Multiplier to the family canonical value. */
  factor: number;
}
export interface UnitFamily {
  id: string;
  label: string;
  canonical: string;
  units: UnitDef[];
}

const angle: UnitFamily = {
  id: 'angle',
  label: 'Angle',
  canonical: 'deg',
  units: [
    { id: 'deg', label: 'Degrees °', factor: 1 },
    { id: 'rad', label: 'Radians rad', factor: 180 / Math.PI },
    { id: 'turn', label: 'Turns ↻', factor: 360 },
    { id: 'grad', label: 'Gradians gon', factor: 0.9 },
  ],
};
const length: UnitFamily = {
  id: 'length',
  label: 'Distance',
  canonical: 'px',
  units: [
    { id: 'px', label: 'Pixels px', factor: 1 },
    { id: 'mm', label: 'Millimetres mm', factor: 96 / 25.4 },
    { id: 'cm', label: 'Centimetres cm', factor: 96 / 2.54 },
    { id: 'm', label: 'Metres m', factor: 96 * 39.3701 },
    { id: 'in', label: 'Inches ″', factor: 96 },
    { id: 'ft', label: "Feet '", factor: 1152 },
    { id: 'pt', label: 'Points pt', factor: 96 / 72 },
  ],
};
const percent: UnitFamily = {
  id: 'percent',
  label: 'Percent',
  canonical: '%',
  units: [
    { id: '%', label: 'Percent %', factor: 1 },
    { id: 'ratio', label: 'Ratio 0–1', factor: 0.01 },
    { id: 'permille', label: 'Permille ‰', factor: 0.1 },
  ],
};
const time: UnitFamily = {
  id: 'time',
  label: 'Time',
  canonical: 's',
  units: [
    { id: 's', label: 'Seconds s', factor: 1 },
    { id: 'ms', label: 'Milliseconds ms', factor: 0.001 },
    { id: 'min', label: 'Minutes min', factor: 60 },
  ],
};
const frequency: UnitFamily = {
  id: 'frequency',
  label: 'Frequency',
  canonical: 'hz',
  units: [
    { id: 'hz', label: 'Hertz Hz', factor: 1 },
    { id: 'rpm', label: 'RPM', factor: 1 / 60 },
    { id: 'bpm', label: 'Beats / min', factor: 1 / 60 },
  ],
};

export const unitFamilies: UnitFamily[] = [angle, length, percent, time, frequency];
export const unitFamily = (unitId: string | undefined): UnitFamily | undefined =>
  unitId ? unitFamilies.find((f) => f.units.some((u) => u.id === unitId)) : undefined;
export const unitDef = (family: UnitFamily, id: string): UnitDef =>
  family.units.find((u) => u.id === id) ?? family.units[0];
/** Convert a canonical stored value into the display unit (and back with swap). */
export function convertUnit(value: number, from: string, to: string): number {
  if (from === to) return value;
  const family = unitFamily(from) ?? unitFamily(to);
  if (!family) return value;
  const a = family.units.find((u) => u.id === from);
  const b = family.units.find((u) => u.id === to);
  if (!a || !b) return value;
  return (value * a.factor) / b.factor;
}
export const isKnownUnit = (id: string | undefined) => !!unitFamily(id);
/** Flat list of every known unit id (for unit pickers). */
export const KNOWN_UNITS: string[] = unitFamilies.flatMap((f) => f.units.map((x) => x.id));
/** Short suffix shown beside a value ('°', '%', 'mm', custom labels verbatim). */
export const unitSuffix = (id: string | undefined): string => {
  if (!id) return '';
  const family = unitFamily(id);
  if (!family) return id;
  const def = unitDef(family, id);
  return def.label.split(' ').at(-1) ?? def.id;
};

/** Structural view of a port for unit inference (keeps this module import-free). */
export interface UnitPort {
  id: string;
  title: string;
  unit?: string;
  slot?: string;
  type?: string;
}

const countLike = /count|rows|columns|seed|index|steps|items|decimals|level|pages?|slots?|order|frame/i;
/**
 * The unit a numeric port should offer in editors: the authored `unit` when
 * present, else the unit named by the title ('Scale %', 'Angle °', 'Stroke
 * px', 'Gain (dB)'), else a conservative id heuristic (angles, sizes,
 * opacity). Counts and frame quantities stay unitless. Inference only drives
 * display; stored values always stay in the authored (canonical) unit.
 */
export function inferredUnit(p: UnitPort): string | undefined {
  if (p.unit) return p.unit;
  const title = p.title ?? '',
    id = p.id ?? '';
  if (title.includes('°')) return 'deg';
  if (/(^|[\s(])%/.test(title) || /percent/i.test(title)) return '%';
  const tail = (title.trim().split(/\s+/).at(-1) ?? '').replace(/^\(|\)$/g, '');
  if (tail === 'px' || tail === 'mm' || tail === 'cm' || tail === 'pt' || tail === 'ms' || tail === 'min') return tail;
  if (tail === 's' || tail === 'sec' || tail === 'secs') return 's';
  if (tail === '″' || tail === '"') return 'in';
  if (tail === "'") return 'ft';
  if (tail === 'Hz' || tail === 'hz') return 'hz';
  if (tail === 'rad') return 'rad';
  if (tail === 'dB') return 'dB';
  if (/frame/i.test(title) || countLike.test(id)) return undefined;
  if (p.slot === 'integer') return undefined;
  if (/angle|rotation|rotat|heading|pitch|yaw|roll|tilt|phase|bearing|orientation/.test(id)) return 'deg';
  if (id === 'opacity' || id === 'alpha' || id === 'influence' || id === 'progress' || /percent/.test(id)) return '%';
  if (/^(x|y|z)$/.test(id) || /width|height|radius|diameter|distance|offset|gap|spacing|margin|padding|thickness|position|extent/.test(id)) return 'px';
  if (/frequency/.test(id)) return 'hz';
  if (/duration/.test(id)) return 's';
  return undefined;
}

/** The unit currently shown for a port: the node's stored choice, else the base. */
export function shownUnit(values: Record<string, string | number>, id: string): string | undefined {
  const v = values[id + 'Unit'];
  return typeof v === 'string' && v ? v : undefined;
}
/** Convert a canonical stored value into the display unit (identity for custom/unknown). */
export function toDisplayUnit(value: number, base: string | undefined, shown: string | undefined): number {
  return !base || !shown || base === shown ? value : convertUnit(value, base, shown);
}
/** Convert an edited display value back to the canonical stored unit. */
export function fromDisplayUnit(value: number, base: string | undefined, shown: string | undefined): number {
  return !base || !shown || base === shown ? value : convertUnit(value, shown, base);
}
export interface UnitChoice { value: string; label: string }
/**
 * Options for a unit selector: the base unit's family (or the base itself when
 * custom), the node's custom choice when set, and a trailing 'Custom…' entry
 * (value '') that reveals a free-text unit label.
 */
export function unitChoices(base: string | undefined, shown: string | undefined): UnitChoice[] {
  if (!base && !shown) return [];
  const family = unitFamily(base) ?? unitFamily(shown);
  const options: UnitChoice[] = family
    ? family.units.map((u) => ({ value: u.id, label: u.label }))
    : [{ value: base ?? shown!, label: base ?? shown! }];
  if (shown && !options.some((o) => o.value === shown)) options.push({ value: shown, label: shown });
  if (base && !options.some((o) => o.value === base)) options.push({ value: base, label: unitSuffix(base) || base });
  options.push({ value: '', label: 'Custom…' });
  return options;
}
