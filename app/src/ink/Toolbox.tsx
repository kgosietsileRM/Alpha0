import { catalog, isArt, vectorGroups, pixelGroups, families, type ArtTool } from '@/art/catalog';
import { ChoiceGlyph, infoOf, shortcutOf } from './Rail';
import { ModeSwitch } from '@/art/Mode';
import a from '@/art/Studio.module.css';
import { useLayoutEffect, useRef, useState } from 'react';
import { Btn, Icon, Spacer, cmd, cx, tip } from '@/components/controls';
import app from '@/app/App.module.css';
import { Scrollbar } from '@/app/Dividers';
import { syncVertical } from '@/app/workspace';
import { useEditor } from '@/state/editor';
import { isInk, sections, type InkTool } from './tools';
import s from './Ink.module.css';
import { TextInput } from '@/components/FormControls';

function ToolShelf() {
  const current = useEditor((st) => st.ui.tool),
    list = useEditor((st) => st.ui.options2.quickList),
    overrides = useEditor((st) => st.ui.shortcutMap);
  const mode = useEditor((st) => st.ui.artMode);
  const [hovered, set] = useState<InkTool | ArtTool>(),
    [q, search] = useState('');
  const label = hovered || (isInk(current) || isArt(current) ? current : undefined),
    info = label && infoOf(label);
  const groups: { name: string; ids: (InkTool | ArtTool)[] }[] =
    mode === 'vector' ? [...sections, ...families(mode)] : [...families(mode), ...sections];
  const normalized = (q: string) =>
    q
      .toLowerCase()
      .replaceAll(/[-–—/]/g, ' ')
      .trim();
  const query = normalized(q);
  if (query) {
    const seen = new Set(groups.flatMap((g) => g.ids));
    for (const g of mode === 'vector' ? pixelGroups : vectorGroups) {
      const ids = g.ids.filter((id) => !seen.has(id));
      if (ids.length) groups.push({ name: (mode === 'pixel' ? 'Vector' : 'Pixel') + ' · ' + g.name, ids });
    }
  }
  const filtered = groups
    .map(({ name, ids }) => ({
      name,
      ids: ids.filter((k) => {
        if (!query) return true;
        const aliases = isArt(k) ? catalog[k].aliases : k === 'pencil' ? 'Freeform Pen' : '';
        const txt = normalized([infoOf(k).label, aliases, name, k].join(' '));
        return query.split(/\s+/).every((word) => txt.includes(word));
      }),
    }))
    .filter((g) => g.ids.length);
  if (query) {
    const rank = (id: InkTool | ArtTool) => {
      const name = normalized(infoOf(id).name);
      return name === query ? 0 : name.startsWith(query) ? 1 : 2;
    };
    for (const group of filtered) group.ids.sort((a, b) => rank(a) - rank(b));
    filtered.sort((a, b) => rank(a.ids[0]) - rank(b.ids[0]));
  }
  const body = useRef<HTMLDivElement>(null);
  // Reveal keyboard picks and keep the tile above the hint after the dock
  // changes size. Deliberate browsing and filtered results keep their scroll.
  useLayoutEffect(() => {
    const parent = body.current!;
    function showCurrent() {
      const active = parent.querySelector<HTMLElement>('[aria-pressed=true]');
      if (active && !q && parent.clientHeight > 0) {
        const a = active.getBoundingClientRect(),
          b = parent.getBoundingClientRect();
        if (a.bottom > b.bottom + 0.5 || a.top < b.top - 0.5)
          parent.scrollTop += a.top - b.top - (b.height - a.height) / 2;
      }
      syncVertical();
    }
    const observer = new ResizeObserver(showCurrent);
    observer.observe(parent);
    showCurrent();
    return () => observer.disconnect();
  }, [current, list, q, mode]);
  return (
    <aside id="library" aria-label="Drawing tools" className={cx(app.dock, s.shelf)} data-toolbox="">
      <div className={cx(app.dockHead, s.top)} id="library-head">
        <div className={app.dockName}>
          <Icon name="PenTool" />
          Drawing tools
        </div>
        <Spacer />
        <Btn
          act="ink-layout"
          label={list ? 'Show tool grid' : 'Show tool list'}
          icon={list ? 'LayoutGrid' : 'List'}
        />
        <Btn act="dock-close" value="library" icon="PanelLeftClose" label="Close drawing tools" />
      </div>
      <div className={a.head}>
        <ModeSwitch />
        <div className={a.find}>
          <Icon name="Search" size={14} />
          <TextInput
            placeholder="Find a tool…"
            ariaLabel="Find a drawing tool"
            value={q}
            onChange={(v) => {
              search(v);
              if (body.current) body.current.scrollTop = 0;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                body.current?.querySelector<HTMLButtonElement>('button')?.click();
                search('');
                e.currentTarget.blur();
              }
              if (e.key === 'Escape') {
                search('');
              }
            }}
          />
          {q && (
            <button type="button" aria-label="Clear tool search" onClick={() => search('')}>
              <Icon name="X" size={13} />
            </button>
          )}
        </div>
      </div>
      <div
        id="assets"
        className={cx(s.stack, 'scroll', list && s.list)}
        ref={body}
        onMouseLeave={() => set(undefined)}
      >
        {!filtered.length && <div className={a.empty}>No tools found. Try a shorter name.</div>}
        {filtered.map(({ name, ids }) => (
          <div key={name} className={s.family}>
            <div className={s.heading}>
              <span>{name}</span>
              <i />
            </div>
            <div className={cx(s.tiles, isArt(ids[0]) && s.extended)}>
              {ids.map((k) => {
                const t = infoOf(k),
                  key = shortcutOf(k, overrides);
                return (
                  <button
                    type="button"
                    key={k}
                    {...cmd(isArt(k) ? 'art-tool' : 'ink-tool', k)}
                    aria-pressed={k === current}
                    {...tip(t.label + (key ? '|' + key : ''))}
                    onMouseEnter={() => set(k)}
                    onFocus={() => set(k)}
                    onBlur={() => set(undefined)}
                    onClick={() => {
                      set(undefined);
                      search('');
                    }}
                  >
                    <ChoiceGlyph id={k} size={list ? 16 : 19} />
                    <span>{list || !('short' in t) ? t.name : t.short}</span>
                    {list && key && <kbd>{key}</kbd>}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className={s.footer} aria-live="polite">
        {info && label ? (
          <>
            <div>
              <ChoiceGlyph id={label} size={15} />
              <b>{info.label}</b>
              {shortcutOf(label, overrides) && <kbd>{shortcutOf(label, overrides)}</kbd>}
              <Spacer />
              {(isInk(current) || isArt(current)) && (
                <Btn
                  act={isInk(current) ? 'ink-options' : 'art-options'}
                  icon="Settings2"
                  size={15}
                  label="Active tool settings"
                  className={s.openPalette}
                  aria-controls="tool-palette"
                >
                  <span>Settings</span>
                </Btn>
              )}
            </div>
            <p>{info.hint}</p>
          </>
        ) : (
          <>
            <div>
              <Icon name="MousePointer2" size={15} />
              <b>Choose a tool</b>
              <Spacer />
              <kbd>V</kbd>
            </div>
            <p>Hold a marked icon on the left rail for its group. Tap once to reuse its last tool.</p>
          </>
        )}
      </div>
      <Scrollbar panel="asset" />
    </aside>
  );
}
export { ToolShelf };
