import { createPortal } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import s from './KeyboardAssist.module.css';

type TextControl = HTMLInputElement | HTMLTextAreaElement;
type EditableTarget = HTMLElement;
interface KeyboardEditRequest {
  field: TextControl;
  label: string;
}
interface VisibleViewport {
  top: number;
  bottom: number;
}
interface VirtualKeyboardLike {
  boundingRect?: DOMRectReadOnly;
  addEventListener?: (type: string, listener: EventListener) => void;
  removeEventListener?: (type: string, listener: EventListener) => void;
}

const keyboardInputTypes = new Set(['text', 'search', 'email', 'url', 'tel', 'number', 'password']);
const mirrorInputTypes = new Set(['text', 'search', 'email', 'url', 'tel', 'number']);
const keyboardThreshold = 100;
const visibilityMargin = 10;
let nextFieldId = 0;
const fieldIds = new WeakMap<TextControl, number>();

function isKeyboardTarget(element: Element | null): element is EditableTarget {
  if (!(element instanceof HTMLElement)) return false;
  if (element instanceof HTMLInputElement)
    return keyboardInputTypes.has(element.type) && !element.disabled && !element.readOnly;
  if (element instanceof HTMLTextAreaElement) return !element.disabled && !element.readOnly;
  return element.isContentEditable;
}

function editableTarget(eventTarget: EventTarget | null): EditableTarget | null {
  if (!(eventTarget instanceof Element)) return null;
  const candidate = eventTarget.closest('input,textarea,[contenteditable]');
  return isKeyboardTarget(candidate) && candidate.getClientRects().length ? candidate : null;
}

function isMirrorable(field: EditableTarget): field is TextControl {
  if (field instanceof HTMLTextAreaElement) return true;
  return field instanceof HTMLInputElement && mirrorInputTypes.has(field.type);
}

function fieldLabel(field: TextControl) {
  const explicit = field.getAttribute('aria-label');
  const label = field.labels?.[0]?.textContent;
  const value = explicit || label || field.placeholder || field.name || 'Text';
  return value.replace(/\s+/g, ' ').trim();
}

function inputMode(field: HTMLInputElement) {
  switch (field.inputMode) {
    case 'none':
    case 'text':
    case 'tel':
    case 'url':
    case 'email':
    case 'numeric':
    case 'decimal':
    case 'search':
      return field.inputMode;
    default:
      return undefined;
  }
}

function fieldId(field: TextControl) {
  let id = fieldIds.get(field);
  if (!id) {
    id = ++nextFieldId;
    fieldIds.set(field, id);
  }
  return id;
}

function virtualKeyboardBounds() {
  const keyboard = (navigator as Navigator & { virtualKeyboard?: VirtualKeyboardLike }).virtualKeyboard;
  const rect = keyboard?.boundingRect;
  return rect && rect.height > 0 ? rect : null;
}

function viewportBounds(): VisibleViewport {
  const visual = window.visualViewport;
  const top = Math.max(0, visual?.offsetTop ?? 0);
  const height = Math.max(1, Math.min(window.innerHeight, visual?.height ?? window.innerHeight));
  let bottom = top + height;
  const keyboard = virtualKeyboardBounds();
  if (keyboard && keyboard.top < bottom && keyboard.bottom > top) bottom = Math.min(bottom, keyboard.top);
  return { top, bottom };
}

function clippingBounds(target: HTMLElement, viewport: VisibleViewport) {
  let top = viewport.top;
  let bottom = viewport.bottom;
  for (let parent = target.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (!['auto', 'scroll', 'hidden', 'clip', 'overlay'].includes(overflow)) continue;
    const rect = parent.getBoundingClientRect();
    const clipTop = rect.top + parent.clientTop;
    top = Math.max(top, clipTop);
    bottom = Math.min(bottom, clipTop + parent.clientHeight);
  }
  return { top, bottom };
}

function scrollTargetIntoViewport(target: HTMLElement, viewport: VisibleViewport) {
  for (let parent = target.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (
      !['auto', 'scroll', 'hidden', 'overlay'].includes(overflow) ||
      parent.clientHeight <= 0 ||
      parent.scrollHeight <= parent.clientHeight + 1
    )
      continue;

    const rect = parent.getBoundingClientRect();
    const clipTop = Math.max(viewport.top, rect.top + parent.clientTop);
    const clipBottom = Math.min(viewport.bottom, rect.top + parent.clientTop + parent.clientHeight);
    if (clipBottom <= clipTop) continue;

    const targetRect = target.getBoundingClientRect();
    if (targetRect.bottom > clipBottom - visibilityMargin) {
      parent.scrollTop += targetRect.bottom - clipBottom + visibilityMargin;
    } else if (targetRect.top < clipTop + visibilityMargin) {
      parent.scrollTop -= clipTop + visibilityMargin - targetRect.top;
    }
  }
}

function targetIsVisible(target: HTMLElement, viewport: VisibleViewport) {
  const rect = target.getBoundingClientRect();
  const clip = clippingBounds(target, viewport);
  return (
    rect.height > 0 &&
    clip.bottom - clip.top >= rect.height + visibilityMargin * 2 &&
    rect.top >= clip.top + visibilityMargin &&
    rect.bottom <= clip.bottom - visibilityMargin
  );
}

function virtualKeyboardHeight() {
  const keyboard = (navigator as Navigator & { virtualKeyboard?: VirtualKeyboardLike }).virtualKeyboard;
  return Math.max(0, keyboard?.boundingRect?.height ?? 0);
}

function setNativeValue(field: TextControl, value: string) {
  if (!field.isConnected || field.readOnly || field.disabled) return;
  const prototype =
    field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (setter) setter.call(field, value);
  else field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

function selection(field: TextControl) {
  try {
    return {
      start: field.selectionStart,
      end: field.selectionEnd,
      direction: field.selectionDirection ?? undefined,
    };
  } catch {
    return { start: null, end: null, direction: undefined };
  }
}

function FocusEditSheet({ request, onDone }: { request: KeyboardEditRequest; onDone: () => void }) {
  const { field, label } = request;
  const titleId = useId();
  const editor = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const done = useRef<HTMLButtonElement>(null);
  const [value, setValue] = useState(field.value);
  const inputField = field instanceof HTMLInputElement ? field : null;
  const cursor = useRef(selection(field));

  useLayoutEffect(() => {
    const element = editor.current;
    if (!element) return;
    element.focus({ preventScroll: true });
    const { start, end, direction } = cursor.current;
    if (start != null && end != null) {
      try {
        element.setSelectionRange(start, end, direction);
      } catch {
        // Some specialized native input types do not support text selections.
      }
    }
  }, [field]);

  const update = (next: string, control: TextControl) => {
    cursor.current = selection(control);
    setValue(next);
    setNativeValue(field, next);
  };
  const finish = () => {
    editor.current?.blur();
    onDone();
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      finish();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      const active = document.activeElement;
      const next = event.shiftKey
        ? active === editor.current
          ? done.current
          : editor.current
        : active === done.current
          ? editor.current
          : done.current;
      next?.focus();
    } else if (event.key === 'Enter' && inputField && !event.nativeEvent.isComposing) {
      event.preventDefault();
      finish();
    }
  };

  return (
    <div
      className={s.backdrop}
      data-keyboard-edit-sheet=""
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) finish();
      }}
    >
      <section
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={keyDown}
        onClick={(event) => event.stopPropagation()}
      >
        <header className={s.sheetHeader}>
          <div>
            <h2 id={titleId}>Edit {label}</h2>
            <p>This field could not fit above the keyboard, so it is open here temporarily.</p>
          </div>
          <button ref={done} className={s.done} type="button" onClick={finish}>
            Done
          </button>
        </header>
        {inputField ? (
          <input
            ref={(element) => {
              editor.current = element;
            }}
            className={s.editor}
            aria-label={label}
            type={inputField.type}
            inputMode={inputMode(inputField)}
            autoComplete={inputField.autocomplete || undefined}
            placeholder={inputField.placeholder || undefined}
            min={inputField.min || undefined}
            max={inputField.max || undefined}
            step={inputField.step || undefined}
            maxLength={inputField.maxLength >= 0 ? inputField.maxLength : undefined}
            value={value}
            onChange={(event) => update(event.currentTarget.value, event.currentTarget)}
          />
        ) : (
          <textarea
            ref={(element) => {
              editor.current = element;
            }}
            className={`${s.editor} ${s.textarea}`}
            aria-label={label}
            autoComplete={field.getAttribute('autocomplete') || undefined}
            placeholder={field.placeholder || undefined}
            rows={5}
            value={value}
            onChange={(event) => update(event.currentTarget.value, event.currentTarget)}
          />
        )}
        <div className={s.sheetHint}>Your text is saved back to the original field as you type.</div>
      </section>
    </div>
  );
}

/** Keeps the current visual viewport available to the app and scrolls focused
 * text fields inside their existing panel. Only fields that remain clipped get
 * the temporary edit-sheet fallback. */
export function KeyboardAssist() {
  const [request, setRequest] = useState<KeyboardEditRequest | null>(null);
  const finishFallback = useRef<(field: TextControl) => void>(() => {});

  useEffect(() => {
    const app = document.getElementById('app');
    const documentElement = document.documentElement;
    let focused: EditableTarget | null = null;
    let fallbackField: TextControl | null = null;
    let keyboardWasOpen = false;
    let baselineHeight = Math.max(window.innerHeight, documentElement.clientHeight);
    let baselineWidth = window.innerWidth;
    let visibilityVersion = 0;
    let viewportFrame = 0;
    let fallbackTimer: number | undefined;
    let disposed = false;

    const clearViewport = () => {
      app?.removeAttribute('data-keyboard-open');
      documentElement.removeAttribute('data-keyboard-open');
      for (const property of [
        '--keyboard-viewport-height',
        '--keyboard-viewport-width',
        '--keyboard-viewport-top',
        '--keyboard-viewport-left',
      ])
        documentElement.style.removeProperty(property);
    };

    const blurFallback = () => {
      fallbackField = null;
      setRequest(null);
    };

    const closeFallback = (field: TextControl | null) => {
      if (field?.isConnected) field.dispatchEvent(new Event('change', { bubbles: true }));
      if (focused === field) focused = null;
      blurFallback();
      refreshViewport();
    };
    finishFallback.current = (field) => closeFallback(field);

    const scheduleVisibility = () => {
      const version = ++visibilityVersion;
      if (fallbackTimer !== undefined) {
        window.clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
      requestAnimationFrame(() => {
        if (disposed || version !== visibilityVersion) return;
        const target = focused;
        if (!target || window.innerWidth > 879 || fallbackField) return;
        scrollTargetIntoViewport(target, viewportBounds());
        requestAnimationFrame(() => {
          if (disposed || version !== visibilityVersion || focused !== target) return;
          scrollTargetIntoViewport(target, viewportBounds());
          fallbackTimer = window.setTimeout(() => {
            fallbackTimer = undefined;
            if (disposed || version !== visibilityVersion || focused !== target || fallbackField) return;
            const keyboardHeight = Math.max(
              baselineHeight - window.innerHeight,
              baselineHeight - documentElement.clientHeight,
              window.innerHeight - (window.visualViewport?.height ?? window.innerHeight),
              virtualKeyboardHeight()
            );
            if (
              keyboardHeight >= keyboardThreshold &&
              !targetIsVisible(target, viewportBounds()) &&
              isMirrorable(target)
            ) {
              fallbackField = target;
              setRequest({ field: target, label: fieldLabel(target) });
            }
          }, 180);
        });
      });
    };

    function refreshViewport() {
      if (disposed) return;
      if (viewportFrame) cancelAnimationFrame(viewportFrame);
      viewportFrame = requestAnimationFrame(() => {
        viewportFrame = 0;
        if (disposed) return;
        const mobile = window.innerWidth <= 879;
        const visual = window.visualViewport;
        const viewport = viewportBounds();
        const visibleHeight = Math.max(1, viewport.bottom - viewport.top);
        const visibleWidth = Math.max(1, Math.min(window.innerWidth, visual?.width ?? window.innerWidth));
        const keyboardHeight = Math.max(
          baselineHeight - window.innerHeight,
          baselineHeight - documentElement.clientHeight,
          window.innerHeight - (visual?.height ?? window.innerHeight),
          virtualKeyboardHeight()
        );
        const keyboardOpen = mobile && keyboardHeight >= keyboardThreshold && (!!focused || keyboardWasOpen);
        if (keyboardOpen) keyboardWasOpen = true;
        else if (!mobile || keyboardHeight < keyboardThreshold) keyboardWasOpen = false;

        if (!focused && !keyboardWasOpen) {
          baselineHeight = Math.max(window.innerHeight, documentElement.clientHeight);
          baselineWidth = window.innerWidth;
        }

        if (keyboardOpen) {
          const top = viewport.top;
          const left = Math.max(0, visual?.offsetLeft ?? 0);
          documentElement.dataset.keyboardOpen = 'true';
          app?.setAttribute('data-keyboard-open', 'true');
          documentElement.style.setProperty('--keyboard-viewport-height', `${visibleHeight}px`);
          documentElement.style.setProperty('--keyboard-viewport-width', `${visibleWidth}px`);
          documentElement.style.setProperty('--keyboard-viewport-top', `${top}px`);
          documentElement.style.setProperty('--keyboard-viewport-left', `${left}px`);
        } else clearViewport();

        if (focused && mobile) scheduleVisibility();
      });
    }

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-keyboard-edit-sheet]')) return;
      const next = editableTarget(target);
      if (!next || window.innerWidth > 879) return;
      if (!focused && !keyboardWasOpen) {
        baselineHeight = Math.max(window.innerHeight, documentElement.clientHeight);
        baselineWidth = window.innerWidth;
      }
      focused = next;
      if (fallbackField && fallbackField !== next) blurFallback();
      refreshViewport();
    };

    const onTextInput = (event: Event) => {
      if (event.target === focused && !fallbackField) scheduleVisibility();
    };

    const onFocusOut = (event: FocusEvent) => {
      if (event.target !== focused) return;
      window.setTimeout(() => {
        if (disposed || event.target !== focused) return;
        const active = document.activeElement;
        if (active instanceof Element && active.closest('[data-keyboard-edit-sheet]')) return;
        const next = editableTarget(active);
        if (next) {
          focused = next;
          if (fallbackField && fallbackField !== next) blurFallback();
        } else {
          focused = null;
          blurFallback();
        }
        refreshViewport();
      }, 0);
    };

    const onViewportResize = () => {
      if (window.innerWidth !== baselineWidth || (!focused && !keyboardWasOpen)) {
        baselineHeight = Math.max(window.innerHeight, documentElement.clientHeight);
        baselineWidth = window.innerWidth;
      }
      refreshViewport();
    };
    const onViewportChange = () => refreshViewport();
    const keyboard = (navigator as Navigator & { virtualKeyboard?: VirtualKeyboardLike }).virtualKeyboard;

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('input', onTextInput, true);
    window.addEventListener('resize', onViewportResize);
    window.addEventListener('orientationchange', onViewportResize);
    window.visualViewport?.addEventListener('resize', onViewportChange);
    window.visualViewport?.addEventListener('scroll', onViewportChange);
    keyboard?.addEventListener?.('geometrychange', onViewportChange);

    const initial = editableTarget(document.activeElement);
    if (initial && window.innerWidth <= 879) {
      focused = initial;
      refreshViewport();
    }

    return () => {
      disposed = true;
      visibilityVersion++;
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      if (viewportFrame) cancelAnimationFrame(viewportFrame);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('input', onTextInput, true);
      window.removeEventListener('resize', onViewportResize);
      window.removeEventListener('orientationchange', onViewportResize);
      window.visualViewport?.removeEventListener('resize', onViewportChange);
      window.visualViewport?.removeEventListener('scroll', onViewportChange);
      keyboard?.removeEventListener?.('geometrychange', onViewportChange);
      finishFallback.current = () => {};
      clearViewport();
    };
  }, []);

  if (!request || !request.field.isConnected) return null;
  return createPortal(
    <FocusEditSheet request={request} onDone={() => finishFallback.current(request.field)} />,
    document.body,
    `keyboard-edit-${fieldId(request.field)}`
  );
}
