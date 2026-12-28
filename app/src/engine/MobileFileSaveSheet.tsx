import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { closeMobileFileSaveSheet, useOverlays } from '@/app/overlays';
import { Icon } from '@/components/controls';
import s from './MobileFileSaveSheet.module.css';

function readableSize(size: number) {
  if (!Number.isFinite(size) || size < 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : 'The action could not be completed.';
}

export function MobileFileSaveSheet() {
  const request = useOverlays((state) => state.mobileFileSave);
  const panel = useRef<HTMLElement>(null);
  const shareButton = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  useLayoutEffect(() => {
    if (!request) return;
    setBusy(false);
    setStatus('');
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const background = document.getElementById('modal');
    const wasInert = background?.inert ?? false;
    if (background) background.inert = true;
    (request.share
      ? shareButton.current
      : panel.current?.querySelector<HTMLButtonElement>('[data-save-action]')
    )?.focus({
      preventScroll: true,
    });
    return () => {
      if (background?.isConnected) background.inert = wasInert;
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [request?.id]);

  if (!request) return null;

  const close = () => closeMobileFileSaveSheet(request.id, 'cancelled');
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!busy) close();
      return;
    }
    if (event.key !== 'Tab') return;
    const buttons = [...(panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const first = buttons[0];
    const last = buttons.at(-1);
    if (!first || !last) {
      event.preventDefault();
      panel.current?.focus({ preventScroll: true });
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const share = async () => {
    if (!request.share || busy) return;
    setBusy(true);
    setStatus('Opening the share sheet…');
    try {
      await request.share();
      closeMobileFileSaveSheet(request.id, 'shared');
    } catch (error) {
      setStatus(
        error instanceof Error && error.name === 'AbortError'
          ? 'Sharing was dismissed. Try again or choose Download instead.'
          : `Could not open sharing. ${errorMessage(error)} Try Download instead.`
      );
    } finally {
      setBusy(false);
    }
  };

  const download = () => {
    if (busy) return;
    try {
      request.download();
      closeMobileFileSaveSheet(request.id, 'downloaded');
    } catch (error) {
      setStatus(`Could not start the download. ${errorMessage(error)}`);
    }
  };

  const keepInApp = async () => {
    if (!request.keepInApp || busy) return;
    setBusy(true);
    setStatus('Saving a local copy…');
    try {
      await request.keepInApp();
      closeMobileFileSaveSheet(request.id, 'kept');
    } catch (error) {
      setStatus(`Could not save a local copy. ${errorMessage(error)} Try another option.`);
    } finally {
      setBusy(false);
    }
  };

  const size = readableSize(request.size);
  return (
    <div
      className={s.backdrop}
      data-mobile-file-save=""
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) close();
      }}
    >
      <section
        ref={panel}
        className={s.sheet}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="mobile-file-save-title"
        aria-describedby="mobile-file-save-help"
        onKeyDown={onKeyDown}
      >
        <div className={s.grabber} aria-hidden="true" />
        <header className={s.header}>
          <span className={s.fileIcon} aria-hidden="true">
            <Icon name="FileDown" size={19} />
          </span>
          <div className={s.heading}>
            <h2 id="mobile-file-save-title">Save file</h2>
            <p>{size ? `${request.name} · ${size}` : request.name}</p>
          </div>
          <button
            type="button"
            className={s.close}
            aria-label="Close save options"
            disabled={busy}
            onClick={close}
          >
            <Icon name="X" size={18} />
          </button>
        </header>

        <p id="mobile-file-save-help" className={s.help}>
          {request.share
            ? 'Choose where this file goes. Share can hand it to Files or another app; Download saves it through your browser.'
            : 'Download saves this file through your browser. Open it later from Downloads or Files.'}
          {request.keepInApp ? ' You can also keep a copy in Alpha0 on this device.' : ''}
        </p>

        <div className={s.actions}>
          {request.share && (
            <button
              ref={shareButton}
              type="button"
              className={`${s.action} ${s.primary}`}
              disabled={busy}
              data-save-action="share"
              onClick={() => void share()}
            >
              <Icon name="ArrowUpFromLine" size={17} />
              <span>Share / save to…</span>
            </button>
          )}
          <button
            type="button"
            className={s.action}
            disabled={busy}
            data-save-action="download"
            onClick={download}
          >
            <Icon name="Download" size={17} />
            <span>Download file</span>
          </button>
          {request.keepInApp && (
            <button
              type="button"
              className={s.action}
              disabled={busy}
              data-save-action="keep"
              onClick={() => void keepInApp()}
            >
              <Icon name="HardDrive" size={17} />
              <span>{request.keepInAppLabel || 'Keep in Alpha0'}</span>
            </button>
          )}
        </div>

        {status && (
          <p className={s.status} role="status" aria-live="polite">
            {status}
          </p>
        )}
        <button type="button" className={s.cancel} disabled={busy} onClick={close}>
          Not now
        </button>
      </section>
    </div>
  );
}
