import { useLayoutEffect, useRef } from 'react';
import { catalog, type ArtTool } from '@/art/catalog';
import { cursorGraphic } from '@/app/cursors';
import { Icon } from '@/components/controls';
import { useLook, type Settings } from './settings';
import s from './Preferences.module.css';

// Reuse the actual tool glyph. Only serialize the selected, bundled Lucide
// drawing — never document paths, imported artwork, or text from a layer.
export function ArtCursor({ tool }: { tool: ArtTool }) {
  const source = useRef<HTMLSpanElement>(null),
    v = useLook();
  useLayoutEffect(() => {
    const paper = source.current?.parentElement,
      paths = source.current?.querySelector('svg')?.innerHTML;
    if (!paper || !paths) return;
    if (v.cursorStyle !== 'System') paper.style.setProperty('--cur-art', cursorGraphic('art', v, paths).css);
    return () => {
      paper.style.removeProperty('--cur-art');
    };
  }, [tool, v]);
  return (
    <span ref={source} hidden aria-hidden="true">
      <Icon name={catalog[tool].icon} />
    </span>
  );
}
const proof = [
  ['default', 'Select'],
  ['box-select', 'Marquee'],
  ['grabbing', 'Pan'],
  ['ew-resize', 'Adjust'],
  ['vector', 'Pen'],
  ['rotate', 'Rotate'],
  ['connect', 'Wire'],
  ['bone', 'Joint'],
];
export function CursorSamples({ values: v }: { values: Settings }) {
  return (
    <div className={s.cursorProof} data-cursor-samples="">
      <div>
        <b>{v.cursorStyle}</b>
        <small>{v.cursorStyle === 'System' ? 'Browser defaults' : v.cursorSize + ' px · Actual size'}</small>
      </div>
      {v.cursorStyle === 'System' ? (
        <p>
          The operating system sets your pointer size and color. Switch to Precision or Reticle to customize
          them here.
        </p>
      ) : (
        <div className={s.cursorGrid}>
          {proof.map(([id, name]) => {
            const c = cursorGraphic(id, v);
            return (
              <div key={id} style={{ cursor: c.css }}>
                <span>
                  <img draggable={false} alt="" width={c.size} height={c.size} src={c.url} />
                </span>
                <small>{name}</small>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
