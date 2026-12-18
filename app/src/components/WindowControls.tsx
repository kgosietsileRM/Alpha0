import { useEffect, useState, type MouseEvent } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';
import s from './WindowControls.module.css';

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    if (!inTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const win = getCurrentWindow();
        const sync = () => {
          void win.isMaximized().then((value) => {
            if (!disposed) setMaximized(value);
          });
        };
        sync();
        unlisten = await win.onResized(sync);
        if (disposed) {
          unlisten();
          unlisten = undefined;
        }
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  if (!inTauri) return null;

  const call = (action: 'minimize' | 'toggleMaximize' | 'close') => {
    void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
      await getCurrentWindow()[action]();
    });
  };

  const toggle = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    call('toggleMaximize');
  };

  return (
    <div className={s.controls}>
      <button
        type="button"
        className={s.control}
        aria-label="Minimize"
        title="Minimize"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          call('minimize');
        }}
      >
        <Minus size={15} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className={s.control}
        aria-label={maximized ? 'Restore' : 'Maximize'}
        title={maximized ? 'Restore' : 'Maximize'}
        onClick={toggle}
      >
        {maximized ? <Copy size={13} strokeWidth={1.8} /> : <Square size={13} strokeWidth={1.8} />}
      </button>
      <button
        type="button"
        className={`${s.control} ${s.close}`}
        aria-label="Close"
        title="Close"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          call('close');
        }}
      >
        <X size={16} strokeWidth={1.8} />
      </button>
    </div>
  );
}
