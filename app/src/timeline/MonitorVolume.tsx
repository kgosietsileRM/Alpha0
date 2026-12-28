import { useEffect, useRef, useState } from 'react';
import { Icon, tip } from '@/components/controls';
import { audioGain } from '@/engine/audio';
import { patchUI, readUI, useEditor } from '@/state/editor';
import s from './MonitorVolume.module.css';
import { Range } from '@/components/FormControls';

/** Momentary monitor mute; the exported audio mix is unaffected. */
export function MonitorVolume() {
  const mute = useEditor((state) => state.ui.mute);
  const volume = useEditor((state) => state.ui.volume);
  const [holding, setHolding] = useState(false);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number | 'keyboard'; x: number; volume: number; wasMuted: boolean } | null>(
    null
  );
  const update = (nextMute: boolean, nextVolume = readUI().volume) => {
    patchUI({ mute: nextMute, volume: Math.max(0, Math.min(1, nextVolume)) });
    if (audioGain) audioGain.gain.value = nextMute ? 0 : readUI().volume;
  };
  const release = () => {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    update(current.wasMuted);
    setHolding(false);
  };
  useEffect(() => {
    const blur = () => release();
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('blur', blur);
      const current = gesture.current;
      if (current) {
        gesture.current = null;
        update(current.wasMuted);
      }
    };
  }, []);
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  return (
    <div className={s.control} ref={root} data-monitor-volume="">
      <button
        type="button"
        className="btn"
        aria-expanded={holding || open}
        {...tip('Monitor volume · hold to mute and drag left or right to adjust')}
        onPointerDown={(e) => {
          if (e.button !== 0 || gesture.current) return;
          setOpen(true);
          gesture.current = {
            id: e.pointerId,
            x: e.clientX,
            volume: readUI().volume,
            wasMuted: readUI().mute,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          update(true);
          e.preventDefault();
        }}
        onPointerMove={(e) => {
          const g = gesture.current;
          if (g && g.id === e.pointerId && Math.abs(e.clientX - g.x) >= 3) {
            setHolding(true);
            update(true, g.volume + (e.clientX - g.x) / 140);
          }
        }}
        onPointerUp={(e) => {
          if (gesture.current?.id === e.pointerId) release();
        }}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.key === 'Enter') && !gesture.current) {
            e.preventDefault();
            setOpen(true);
            gesture.current = { id: 'keyboard', x: 0, volume: readUI().volume, wasMuted: readUI().mute };
            update(true);
            setHolding(true);
          } else if (e.key === 'Escape') {
            setOpen(false);
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            update(readUI().mute, readUI().volume + (e.key === 'ArrowRight' ? 0.05 : -0.05));
          }
        }}
        onKeyUp={(e) => {
          if ((e.key === ' ' || e.key === 'Enter') && gesture.current?.id === 'keyboard') {
            e.preventDefault();
            release();
          }
        }}
        onBlur={() => {
          if (gesture.current?.id === 'keyboard') release();
        }}
      >
        <Icon name={mute || volume === 0 ? 'VolumeX' : 'Volume2'} size={17} />
      </button>
      {(holding || open) && (
        <div className={s.popover}>
          <span>Monitor</span>
          <Range
            className={s.fieldRange}
            min={0}
            max={1}
            step={0.01}
            value={volume}
            ariaLabel="Monitor volume"
            onChange={(v) => update(readUI().mute, v)}
          />
          <output>{Math.round(volume * 100)}%</output>
        </div>
      )}
    </div>
  );
}
