import { useLayoutEffect, useRef, useState } from 'react';
import { MenuItem } from '@/components/MenuItem';
import { cmd, Icon, styleVars } from '@/components/controls';
import { FX } from '@/model/constants';
import { readUI, workingProject } from '@/state/editor';
import { cur } from '@/state/access';
import { colors, lensFor, pictureTools } from './catalog';
import ui from '@/components/OverlayHost.module.css';
import s from './LayerMenu.module.css';
import { TextInput } from '@/components/FormControls';

const accents: Record<string, string> = { ...colors, Stylize: '#c8aeed', Color: '#a1baff' };
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/&|\band\b/g, ' ')
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Keep the standard fx-add/fx-preset commands, menu traversal and stacked
 * Back button. Only the scrollable results are filtered, not the project. */
export function LayerMenu() {
  const [text, set] = useState('');
  const query = normalize(text);
  const input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Hovering into a submenu or tapping on a phone must not grab the keyboard.
    const field = input.current!;
    if (
      field.closest('[data-menu-level="0"]') === field.closest('[data-menu-level]') &&
      matchMedia('(pointer:fine)').matches
    )
      field.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    list.current!.scrollTop = 0;
  }, [text]);
  const l = cur(),
    project = workingProject();
  const presets = (project.effectPresets ?? []).filter((p) => normalize(p.name).includes(query));
  const effects = Object.entries(FX).filter(
    ([, x]) => normalize(x[0]).includes(query) || normalize(x[6]).includes(query)
  );
  const groups = [...new Set(effects.map(([, x]) => x[6]))];
  const sections = [
    groups.filter((name) => !(name in colors)),
    groups.filter((name) => name in colors),
  ].filter((a) => a.length);
  const count = presets.length + effects.length;
  return (
    <div className={s.picker}>
      <label className={s.search}>
        <Icon name="Search" size={14} />
        <TextInput
          inputRef={input}
          ariaLabel="Find a layer effect or preset"
          placeholder="Find effect or preset…"
          autoComplete="off"
          value={text}
          onChange={set}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Escape' && text) {
              e.preventDefault();
              e.stopPropagation();
              set('');
              return;
            }
            if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            const rows = list.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]');
            if (e.key === 'Enter' && query) rows[0]?.click();
            else rows[e.key === 'ArrowUp' ? rows.length - 1 : 0]?.focus();
          }}
        />
        <small aria-live="polite">{count}</small>
      </label>
      <div className={s.results + ' scroll'} ref={list}>
        {!query && readUI().fxCopy && (
          <MenuItem className={ui.menuRow} {...cmd('fx-preset', 'paste')}>
            <span className={ui.mi}>
              <Icon name="ClipboardPaste" size={15} />
            </span>
            Paste effect
          </MenuItem>
        )}
        {!query && !!l?.fx.length && (
          <MenuItem className={ui.menuRow} {...cmd('fx-bypass')}>
            <span className={ui.mi}>
              <Icon name="EyeOff" size={15} />
            </span>
            <span className={ui.menuTitleText}>Bypass all effects</span>
            {l.bypass && <Icon name="Check" size={15} />}
          </MenuItem>
        )}
        {!!presets.length && (
          <>
            <div className={ui.menuTitle}>Project presets</div>
            {presets.map((p) => (
              <MenuItem key={p.id} className={ui.menuRow} {...cmd('fx-preset', p.id)}>
                <span className={ui.mi}>
                  <Icon name="Star" size={15} />
                </span>
                <span className={ui.menuTitleText}>{p.name}</span>
              </MenuItem>
            ))}
          </>
        )}
        <div className={s.columns}>
          {sections.map((names) => (
            <div key={names[0]}>
              {names.map((name) => (
                <section key={name} style={styleVars({ '--ink': accents[name] })}>
                  <div className={ui.menuTitle}>{name}</div>
                  {effects
                    .filter(([, x]) => x[6] === name)
                    .map(([id, spec]) => {
                      const kind = lensFor(id);
                      return (
                        <MenuItem
                          className={ui.menuRow}
                          key={id}
                          {...cmd('fx-add', id)}
                          data-tip={kind ? pictureTools[kind].about : undefined}
                        >
                          <span className={ui.mi}>
                            <Icon name={spec[5]} size={15} />
                          </span>
                          <span className={ui.menuTitleText}>{spec[0]}</span>
                          {project.favorites.includes(id) && <Icon name="Star" size={12} />}
                        </MenuItem>
                      );
                    })}
                </section>
              ))}
            </div>
          ))}
        </div>
        {!count && <div className="empty">No matching effects or presets</div>}
      </div>
    </div>
  );
}
