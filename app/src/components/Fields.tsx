import { modal, type DialogOptions } from '@/app/overlays';
import { compileExpr } from '@/model/expressions';
import { rnd } from '@/model/math';
import { useRef, useState, type ReactNode } from 'react';
import s from './Fields.module.css';
import { LinkButton, cmd, cx } from './controls';
import { Checkbox, ColorField, Select, TextArea, TextInput, toOptions } from './FormControls';

export type Choices = (string | (string | number)[])[];
type FieldOptions = {
  min?: number;
  max?: number;
  step?: number | string;
  maxLength?: number;
  className?: string;
  rows?: number;
  spellCheck?: boolean;
  required?: boolean;
  focus?: boolean;
};
export function Options({ list }: { list: Choices }) {
  return list.map((item) => {
    const [key, label] = Array.isArray(item) ? item : [item, item];
    return (
      <option key={key} value={key}>
        {label}
      </option>
    );
  });
}

/** Stateful wrapper so the custom color picker can serve uncontrolled
 * modal forms: the hidden input named `name` mirrors the picked value. */
function FormColorField({ name, initial }: { name: string; initial: string }) {
  const [v, setV] = useState(initial);
  return <ColorField name={name} value={v} onChange={setV} ariaLabel="Color" />;
}
export function field(
  label: string,
  name: string,
  value: unknown = '',
  type: string | Choices = 'text',
  attrs: FieldOptions = {}
) {
  const { focus, ...rest } = attrs;
  if (type === 'checkbox')
    return (
      <span key={name} className={s.checkField}>
        <Checkbox name={name} defaultChecked={Boolean(value)} ariaLabel={label}>
          {label}
        </Checkbox>
      </span>
    );
  return (
    <label key={name} className={cx(s.formField, type === 'color' && s.colorField)}>
      <span>{label}</span>
      {Array.isArray(type) ? (
        <Select
          name={name}
          defaultValue={String(value ?? '')}
          options={toOptions(type)}
          ariaLabel={label}
          required={rest.required}
        />
      ) : type === 'textarea' ? (
        <TextArea
          name={name}
          defaultValue={String(value ?? '')}
          rows={rest.rows}
          required={rest.required}
          maxLength={rest.maxLength}
          spellCheck={rest.spellCheck}
          ariaLabel={label}
        />
      ) : type === 'color' ? (
        <FormColorField name={name} initial={String(value ?? '#000000')} />
      ) : (
        <TextInput
          name={name}
          type={type}
          defaultValue={String(value ?? '')}
          min={rest.min}
          max={rest.max}
          step={rest.step}
          required={rest.required}
          maxLength={rest.maxLength}
          autoFocus={focus}
          ariaLabel={label}
        />
      )}
    </label>
  );
}
export const two = (...children: ReactNode[]) => <div className={s.formRow}>{children}</div>;
export const help = (text: string) => <p className={s.hint}>{text}</p>;
export const numField = (
  label: string,
  name: string,
  value: number,
  min = -1e6,
  max = 1e6,
  step: string | number = 'any'
) => field(label, name, rnd(value, 4), 'number', { required: true, min, max, step });
export const toggleField = (label: string, name: string, value?: boolean) =>
  field(label, name, value, 'checkbox');
export const colorField = (label: string, name: string, value: string) => field(label, name, value, 'color');
export const actionChip = (label: string, id: string, value: string) => (
  <button key={value} type="button" {...cmd(id, value)}>
    {label}
  </button>
);
export const linkButton = (act: string, icon: string, label: string, value = '') => (
  <LinkButton act={act} icon={icon} value={value}>
    {label}
  </LinkButton>
);
export function inputDialog(
  title: string,
  label: string,
  value: string | number,
  onSubmit: (v: string) => unknown,
  options: DialogOptions & { attrs?: FieldOptions; type?: string } = {}
) {
  modal(
    title,
    field(label, 'val', value, options.type || 'text', { focus: true, required: true, ...options.attrs }),
    {
      keepPlaying: true,
      ...options,
      submit: ({ val }) => onSubmit(val),
    }
  );
}

export function confirmDialog(title: string, message: string, ok: string, submit: () => unknown) {
  const danger = /delete|remove|discard|replace|reset|clear|erase|unlink/i.test(ok);
  modal(title, <p>{message}</p>, { ok, submit, danger, icon: danger ? 'TriangleAlert' : 'CircleHelp' });
}
/** Promise-based confirmation that resolves on either cancel or dismissal. */
export function confirmAction(title: string, message: string, ok: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    modal(title, <p>{message}</p>, {
      ok,
      icon: 'TriangleAlert',
      submit: () => finish(true),
      onclose: () => finish(false),
    });
  });
}
const terms = [
  'time',
  'frame',
  'value',
  'fps',
  'index',
  'pi',
  'random(0, 1)',
  'abs(value)',
  'wiggle(1, 20)',
  'sin(time)',
  'cos(time)',
  'tan(time)',
  'min(value, 1)',
  'max(value, 0)',
  'sqrt(value)',
  'control(1)',
  'link(1, 0)',
  'audio()',
  'clamp(value, 0, 100)',
  'mix(0, 1, time)',
  'spring(10, 3, 4)',
  'pingpong()',
  'loop()',
  'floor(value)',
  'round(value)',
  'ceil(value)',
  'pow(value, 2)',
  'delay(2)',
];
export function ExpressionEditor({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const [pos, setPos] = useState(initial.length);
  const area = useRef<HTMLTextAreaElement>(null),
    pre = useRef<HTMLPreElement>(null);
  const token = text.slice(0, pos).match(/\w+$/)?.[0] ?? '';
  const suggestions = token ? terms.filter((s) => s.startsWith(token) && s !== token).slice(0, 4) : [];
  let error = '';
  try {
    if (text.trim()) compileExpr(text);
  } catch (e) {
    error = e instanceof Error ? e.message : 'Invalid expression';
  }
  const chunks = text.split(/(\b(?:[a-z]+|\d+\.?\d*)\b)/gi);
  return (
    <>
      <label className={s.formField}>
        <span>Expression</span>
        <div className={s.editorInline}>
          <pre aria-hidden="true" ref={pre}>
            {chunks.map((part, i) =>
              i % 2 === 0 ? (
                part
              ) : (
                <span
                  key={i}
                  className={
                    /^\d/.test(part) ? s.numeric : chunks[i + 1]?.startsWith('(') ? s.function : s.variable
                  }
                >
                  {part}
                </span>
              )
            )}
            {text.endsWith('\n') ? ' ' : ''}
          </pre>
          <TextArea
            className={s.codebox}
            data-focus
            name="expr"
            rows={3}
            inputRef={area}
            spellCheck={false}
            onFocus={(e: React.FocusEvent<HTMLTextAreaElement>) => e.currentTarget.select()}
            defaultValue={initial}
            onInput={(e: React.FormEvent<HTMLTextAreaElement>) => {
              setText(e.currentTarget.value);
              setPos(e.currentTarget.selectionStart);
            }}
            onScroll={(e: React.UIEvent<HTMLTextAreaElement>) => {
              if (pre.current) pre.current.scrollTop = e.currentTarget.scrollTop;
            }}
          />
        </div>
      </label>
      <div className={cx(s.codeSuggestions, s.chipRow)}>
        {suggestions.map((term) => (
          <button
            key={term}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const el = area.current!;
              el.focus();
              el.setRangeText(term, pos - token.length, pos, 'end');
              setText(el.value);
              setPos(el.selectionStart);
            }}
          >
            {term}
          </button>
        ))}
      </div>
      <div className={cx(s.codeStatus, !!error && s.error)}>{error || '✓ Expression parsed'}</div>
    </>
  );
}
