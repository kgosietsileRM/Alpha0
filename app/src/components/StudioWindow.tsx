import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { closeDialog, overlays, type Dialog } from '@/app/overlays';
import { settings } from '@/studio/settings';
import { Btn, cx, Icon, Spacer } from './controls';
import { useWindowFrame } from './WindowFrame';
import s from './OverlayHost.module.css';
const selectable =
  'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"],[contenteditable=true]';

function iconFor(title: string) {
  if (/rename|expression|edit text/i.test(title)) return 'Pencil';
  if (/export|render/i.test(title)) return 'ArrowUpFromLine';
  if (/open|import/i.test(title)) return 'FolderOpen';
  if (/new project|new scene/i.test(title)) return 'FilePlus';
  if (/frame|duration|time/i.test(title)) return 'Timer';
  if (/marker/i.test(title)) return 'BookmarkPlus';
  if (/drawing|paint|brush/i.test(title)) return 'Brush';
  if (/camera|focus|shot/i.test(title)) return 'Video';
  if (/light/i.test(title)) return 'Sun';
  if (/audio|sound/i.test(title)) return 'AudioLines';
  if (/keyboard|shortcut/i.test(title)) return 'Keyboard';
  if (/search/i.test(title)) return 'Search';
  return 'PanelsTopLeft';
}
/** A single accessible shell for short prompts and full-screen work surfaces.
 * Keep the React subtree mounted while moving so draft fields, canvas state,
 * selection and scroll position are preserved across maximize and resize. */
export function StudioWindow({ dialog }: { dialog: Dialog }) {
  const opts = dialog.options;
  const ref = useRef<HTMLDivElement>(null),
    form = useRef<HTMLFormElement>(null);
  const frame = useWindowFrame(ref, dialog.title, opts);
  const [ask, confirm] = useState(false),
    [error, warn] = useState('');
  useLayoutEffect(() => {
    const el = ref.current!;
    const original = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const unbind = [
      ...document.querySelectorAll<HTMLElement>(
        '#app,#tool-palette,[data-material-studio],[data-export-panel]'
      ),
    ].filter((node) => !node.inert);
    for (const node of unbind) node.inert = true;
    const input = settings().autoFocus ? el.querySelector<HTMLInputElement>('[data-focus]') : null;
    if (input && input.getClientRects().length) {
      input.focus({ preventScroll: true });
      if (input.type === 'text') input.select();
    } else el.focus({ preventScroll: true });
    const guard = () => confirm((v) => !v);
    el.addEventListener('kinetic-confirm-dismiss', guard);
    return () => {
      el.removeEventListener('kinetic-confirm-dismiss', guard);
      for (const node of unbind) node.inert = false;
      if (original?.isConnected) original.focus({ preventScroll: true });
    };
  }, []);
  function trap(e: KeyboardEvent) {
    if (e.defaultPrevented || e.nativeEvent.isComposing || overlays().menu) return;
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const items = [...ref.current!.querySelectorAll<HTMLElement>(selectable)].filter(
        (x) => x.tabIndex >= 0 && x.getClientRects().length && !x.closest('[inert]')
      );
      const i = items.indexOf(document.activeElement as HTMLElement);
      if (i < 0 || (e.shiftKey ? i === 0 : i === items.length - 1)) {
        e.preventDefault();
        (e.shiftKey ? items.at(-1) : items[0])?.focus();
      }
      return;
    }
    if (frame.shortcut(e)) return;
    if (e.key === 'Enter' && !opts.nofooter && !ask) {
      const inline =
        e.target instanceof HTMLInputElement &&
        !['button', 'checkbox', 'radio', 'submit', 'color', 'file', 'range'].includes(e.target.type);
      if (inline || e.ctrlKey || e.metaKey) {
        e.preventDefault();
        if (settings().enterDialog || !inline || e.ctrlKey || e.metaKey) apply();
      }
    }
  }
  function values(f: HTMLFormElement) {
    const vals: Record<string, string> = Object.create(null);
    new FormData(f).forEach((value, k) => {
      vals[k] = String(value);
    });
    for (const el of f.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
      if (el.name) vals[el.name] = el.checked ? '1' : '';
    return vals;
  }
  // Scripts-only embeds disallow even a prevented native submission. Handle
  // both Return and clicks here without requiring allow-forms or a network.
  function apply() {
    const f = form.current;
    if (!f || overlays().dialog !== dialog) return;
    const bad = f.querySelector<HTMLInputElement>(':invalid');
    if (bad) {
      const label = bad.getAttribute('aria-label') ?? bad.labels?.[0]?.innerText?.trim() ?? bad.name;
      warn((label ? label.slice(0, 45) + ' · ' : '') + bad.validationMessage);
      bad.focus();
      bad.scrollIntoView({ block: 'nearest' });
      return;
    }
    const vals = values(f);
    warn('');
    const result = opts.submit?.(vals, f);
    if (result !== false && overlays().dialog === dialog) closeDialog();
  }
  return (
    <div
      ref={ref}
      role="dialog"
      tabIndex={-1}
      aria-modal="true"
      aria-label={dialog.title}
      className={cx(s.dialog, opts.cls)}
      {...frame.attributes}
      data-danger={!!opts.danger || undefined}
      onKeyDown={trap}
    >
      <header {...frame.handle}>
        <span className={s.titleIcon}>
          <Icon name={opts.icon ?? iconFor(dialog.title)} size={17} />
        </span>
        <h2 title={dialog.title}>{dialog.title}</h2>
        {frame.buttons}
        <Btn
          act="close-dialog"
          icon="X"
          label={settings().escapeDialog ? 'Close dialog|Esc' : 'Close dialog'}
        />
      </header>
      {ask && (
        <div role="alert" className={s.warning}>
          Discard form changes? <Spacer />
          <button type="button" className="button" autoFocus onClick={() => confirm(false)}>
            Keep editing
          </button>
          <button type="button" className="button" onClick={closeDialog}>
            Discard
          </button>
        </div>
      )}
      <form
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!ask) apply();
        }}
        onChange={() => {
          if (!opts.live && !opts.nofooter && ref.current) ref.current.dataset.edited = 'true';
          warn('');
          confirm(false);
          // Controlled sibling fields (e.g. a linked Out point) settle first.
          if (opts.preview)
            queueMicrotask(() => {
              const f = form.current;
              if (f && overlays().dialog === dialog && !f.querySelector(':invalid'))
                opts.preview?.(values(f));
            });
        }}
      >
        <div className={cx(s.modalBody, 'scroll')}>{dialog.body}</div>
        {error && (
          <div role="alert" className={s.warning}>
            <Icon name="TriangleAlert" size={16} />
            {error}
          </div>
        )}
        {!opts.nofooter && (
          <footer>
            {opts.footer}
            <Spacer />
            {!opts.nocancel && (
              <button type="button" className="button" data-act="close-dialog">
                {opts.cancel || 'Cancel'}
              </button>
            )}
            <button
              type="submit"
              className="button primary"
              onClick={(e) => {
                e.preventDefault();
                apply();
              }}
            >
              {opts.ok || 'Done'}
            </button>
          </footer>
        )}
      </form>
      {frame.corner}
    </div>
  );
}
