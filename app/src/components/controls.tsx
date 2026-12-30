import { groupKeys, trackLabel } from '@/model/tracks';
import type { Layer } from '@/model/types';
import { keyAt } from '@/state/access';
import { useEditor } from '@/state/editor';
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';
import * as icons from './icons';

type CSSVars = CSSProperties & Record<`--${string}`, number | string | undefined>;
export const styleVars = (css: CSSVars) => css;
export const cx = (...classes: (string | false | undefined | null | 0)[]) =>
  classes.filter(Boolean).join(' ');
export const cmd = (action: string, value?: string | number) => ({
  'data-act': action,
  'data-v': value ?? '',
});
export const tip = (text: string) => ({ 'data-tip': text, 'aria-label': text.split('|')[0] });
function isIconName(name: string): name is keyof typeof icons {
  return Object.hasOwn(icons, name);
}

export function Icon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  const Glyph = isIconName(name) ? icons[name] : icons.Circle;
  return <Glyph aria-hidden="true" className={cx('ic', className)} size={size} strokeWidth={1.8} />;
}
export const Chevron = () => <Icon name="ChevronDown" size={13} />;
export const Divider = () => <span className="rule" />;
export const Spacer = () => <span className="flex" />;
interface BtnProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'value'> {
  act: string;
  value?: string | number;
  icon?: string;
  size?: number;
  label: string;
  active?: boolean;
}

export function Btn({ act, icon, label, value, className, active, size = 16, children, ...props }: BtnProps) {
  return (
    <button
      type="button"
      {...cmd(act, value)}
      {...tip(label)}
      aria-pressed={active}
      className={cx('btn', className, active && 'active')}
      {...props}
    >
      {icon && <Icon name={icon} size={size} />}
      {children}
    </button>
  );
}

/** Attention badge. No children renders a dot; text renders a pill.
 * Parent needs its own positioning (buttons are already relative). */
export function Badge({
  tone = 'warn',
  label,
  className,
  children,
}: {
  tone?: 'warn' | 'alert' | 'info';
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <span className={cx('badge', 'badge-' + tone, className)} role="img" aria-label={label}>
      {children}
    </span>
  );
}

export function LinkButton({
  act,
  icon,
  value,
  children,
}: {
  act: string;
  icon: string;
  value?: string;
  children: ReactNode;
}) {
  return (
    <button type="button" className="link-button" {...cmd(act, value)}>
      <Icon name={icon} size={14} />
      {children}
    </button>
  );
}

export function Diamond({ on = false, size = 14 }: { on?: boolean; size?: number }) {
  return (
    <svg
      className={cx('ic diamond', on && 'lit')}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <path
        d="M8 1.6 14.4 8 8 14.4 1.6 8Z"
        fill={on ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function KeyButton({
  layer,
  channel,
  disabled,
}: {
  layer: Layer;
  channel: string;
  disabled?: boolean;
}) {
  const keys = groupKeys(layer, channel);
  const on = useEditor((s) => keys.some((k) => !!keyAt(layer, k, s.ui.frame)));
  const keyed = keys.some((k) => layer.props[k]?.keys.length);
  const id = layer.id + ':' + channel;
  return (
    <Btn
      act="key"
      disabled={disabled}
      value={id}
      data-diamond={id}
      className={cx('key-button', keyed && 'keyed', on && 'on')}
      label={`${on ? 'Remove' : 'Add'} keyframe • ${trackLabel(layer, channel)}`}
    >
      <Diamond size={15} on={on} />
    </Btn>
  );
}
