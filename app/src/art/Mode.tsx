import { Icon, cmd, cx, tip } from '@/components/controls';
import { useEditor } from '@/state/editor';
import s from './Studio.module.css';
export function ModeSwitch({ compact = false }: { compact?: boolean }) {
  const mode = useEditor((st) => st.ui.artMode);
  return (
    <div
      role="group"
      aria-label="Drawing mode"
      className={cx(s.switcher, compact && s.compact)}
      data-mode-switch={mode}
    >
      {(['vector', 'pixel'] as const).map((v) => (
        <button
          type="button"
          key={v}
          {...cmd('art-mode', v)}
          {...tip(v === 'vector' ? 'Vector' : 'Pixel')}
          data-tip={
            v === 'vector' ? 'Vector · paths, shapes and objects' : 'Pixel · select, paint and retouch'
          }
          aria-pressed={mode === v}
        >
          <Icon name={v === 'vector' ? 'PenTool' : 'Grid2x2'} size={14} />
          <span>{v === 'vector' ? 'Vector' : 'Pixel'}</span>
        </button>
      ))}
    </div>
  );
}
