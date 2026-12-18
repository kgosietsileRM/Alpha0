import { Icon, tip } from '@/components/controls';
import { LiveColor, useParameter } from '@/components/LiveFields';
import { useState } from 'react';
import { pathPaint, type PaintPage, type PropertyPage } from './appearance';
import type { Geometry } from './types';
import s from './NodeCard.module.css';

export const paintTips: Record<string, string> = {
  sizeX: '0 keeps the input width',
  sizeY: '0 keeps the input height',
  resample: '0 keeps the existing vertices · Otherwise sets points per path',
  pivotX: 'Percentage of the input width from the left',
  pivotY: 'Percentage of the input height from the top',
  width: 'Stroke width in pixels · 0 hides the stroke',
  opacity: 'Overall opacity, applied after the fill and stroke',
  dash: '0 draws a solid stroke',
  gap: '0 draws a solid stroke',
  offset: 'Shift the trim interval · Closed paths wrap around',
};

/** A real color socket, a swatch, and a keyboard-editable hex value. Invalid
 * drafts never get written to the graph. Short CSS hex is expanded on blur. */
export function PaintColor({
  label,
  id,
  title,
  value,
  locked,
  onChange,
}: {
  label: string;
  id: string;
  title: string;
  value: string;
  locked?: boolean;
  onChange: (v: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const edit = useParameter();
  return (
    <>
      <span>{label}</span>
      <div className={s.colorField}>
        <LiveColor
          value={value}
          data-setting={id}
          aria-label={title}
          disabled={locked}
          set={(hex) => onChange(hex)}
        />
        <input
          type="text"
          value={draft ?? value.toUpperCase()}
          aria-label={title + ' hex'}
          data-hex={id}
          disabled={locked}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          onFocus={(e) => e.currentTarget.select()}
          data-live-field=""
          onChange={(e) => {
            const v = e.target.value;
            setDraft(v);
            if (/^#?[a-f0-9]{6}$/i.test(v))
              edit.preview(() => onChange('#' + v.replace('#', '').toLowerCase()));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              edit.cancel();
              setDraft(null);
              const input = e.currentTarget;
              queueMicrotask(() => input.blur());
            }
          }}
          onBlur={() => {
            let next = draft?.trim().replace(/^#/, '').toLowerCase();
            if (next && /^[0-9a-f]{3}$/.test(next))
              next = next
                .split('')
                .map((c) => c + c)
                .join('');
            if (next && /^[0-9a-f]{6}$/.test(next)) {
              const hex = '#' + next;
              if (hex !== value.toLowerCase()) edit.preview(() => onChange(hex));
              edit.finish();
            } else edit.cancel();
            setDraft(null);
          }}
        />
      </div>
    </>
  );
}

const help: Record<PaintPage, string> = {
  Finish: 'Base color, reflection, opacity and emission',
  Maps: 'Link image maps to the eight material inputs',
  Coat: 'Coat, fabric, glass and relief',
  Quick: 'Fill and stroke colors, width and opacity',
  Layout: 'Placement and layout',
  Paint: 'Colors, paint and opacity',
  Brush: 'Nib and stroke settings',
  Mask: 'Combine, refine and invert the selection',
  Details: 'Fill rule, paint order, caps, joins and dashes',
  Transform: 'Position, dimensions, scale, rotation and pivot',
  Path: 'Closure, direction, round corners, trim and resample',
};
export function PaintPages({
  choices,
  active,
  onPage,
  connected,
  drawing,
}: {
  drawing?: boolean;
  choices: PropertyPage[];
  active: PropertyPage;
  onPage: (page: PaintPage) => void;
  connected: (key: string) => boolean;
}) {
  const hidden = choices.some((p) => p !== active && p.keys.some(connected));
  return (
    <div
      className={s.pages}
      role="tablist"
      aria-label={
        drawing ? 'Drawing controls' : choices[0].name === 'Finish' ? 'Surface controls' : 'Geometry controls'
      }
      onPointerDown={(e) => e.stopPropagation()}
    >
      {hidden && <i className={s.dock} {...tip('Live controls on other tabs')} />}
      {choices.map(({ name, keys }, index) => {
        const count = keys.filter(connected).length;
        return (
          <button
            key={name}
            type="button"
            role="tab"
            data-page={name}
            aria-selected={name === active.name}
            tabIndex={name === active.name ? 0 : -1}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
              e.preventDefault();
              e.stopPropagation();
              const count = choices.length;
              const next =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? count - 1
                    : (index + (e.key === 'ArrowLeft' ? -1 : 1) + count) % count;
              onPage(choices[next].name);
              e.currentTarget.parentElement?.querySelectorAll('button')[next].focus({ preventScroll: true });
            }}
            {...tip((drawing ? name + ' controls' : help[name]) + (count ? ` · ${count} linked` : ''))}
            aria-label={name}
            onClick={() => onPage(name)}
          >
            {name}
            {count > 0 && <i />}
          </button>
        );
      })}
    </div>
  );
}

/** This row is deliberately read-only: an As is output has no override
 * controls, even when there are existing cables parked on the Style row. */
export function SourcePaint({ geometry }: { geometry?: Geometry }) {
  const paths = geometry?.paths;
  if (!paths?.length)
    return (
      <div className={s.inherited}>
        <Icon name="Link2" size={13} />
        Use input appearance
      </div>
    );
  const ink = pathPaint(paths[0]);
  const mixed = paths.some((p) => pathPaint(p) !== ink);
  const showFill = !!ink.fill && paths.some((p) => p.closed) && ink.fillOpacity !== 0;
  const showStroke = !!ink.stroke && (ink.width ?? 2) > 0 && ink.strokeOpacity !== 0;
  const percent = (alpha = 1) => `${Math.round(alpha * 100)}%`;
  const summary = mixed
    ? 'Colors and opacities come from each input path'
    : `${showFill ? `Fill ${ink.fill} at ${percent(ink.fillOpacity)}` : 'No fill'} · ${showStroke ? `Stroke ${ink.stroke} at ${percent(ink.strokeOpacity)}` : 'No stroke'} · Overall ${percent(ink.opacity)}`;
  return (
    <div className={s.inherited} data-source-paint {...tip('As is · ' + summary)}>
      {mixed ? (
        <>
          <Icon name="Layers" size={13} />
          Mixed styles<span>{paths.length} paths</span>
        </>
      ) : (
        <>
          <i
            className={s.fillDot}
            data-empty={!showFill || undefined}
            style={showFill ? { backgroundColor: ink.fill, opacity: ink.fillOpacity } : undefined}
          />
          <i
            className={s.strokeDot}
            data-empty={!showStroke || undefined}
            style={showStroke ? { borderColor: ink.stroke, opacity: ink.strokeOpacity } : undefined}
          />
          <span>{showStroke ? `${+(ink.width ?? 2).toFixed(2)} px` : showFill ? 'Fill' : 'No paint'}</span>
          <Icon name="Link2" size={13} />
          {percent(ink.opacity)}
        </>
      )}
    </div>
  );
}
