import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@/components/controls';
import library from '@/nodes/NodeLibrary.module.css';
import s from './DeveloperGraph.module.css';
import { TextInput } from '@/components/FormControls';

export type DeveloperNodeChoice = {
  id: string;
  title: string;
  category: string;
  icon: string;
  color: string;
  description: string;
  add: () => void;
};
export type DeveloperNodeGroup = { title: string; icon: string; color: string };

/** Developer palette deliberately shares Artist's actual node-library CSS and interactions. */
export function DeveloperNodeLibrary({
  choices,
  groups,
  onClose,
  searchLabel,
}: {
  choices: DeveloperNodeChoice[];
  groups: DeveloperNodeGroup[];
  onClose: (restoreFocus?: boolean) => void;
  searchLabel: string;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState(groups[0]?.title ?? '');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const term = query.trim().toLowerCase();
  const results = choices.filter((c) =>
    term ? `${c.title} ${c.category} ${c.description}`.toLowerCase().includes(term) : c.category === group
  );
  const selected = results[active] ?? results[0];
  useLayoutEffect(() => {
    search.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (root.current && !root.current.parentElement?.contains(e.target as Node)) onClose(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [onClose]);
  const choose = (choice: DeveloperNodeChoice) => {
    choice.add();
    onClose(true);
  };
  return (
    <div
      ref={root}
      className={`${library.library} ${s.nodeLibrary}`}
      role="menu"
      aria-label="Add nodes"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose(true);
          return;
        }
        if (!['ArrowUp', 'ArrowDown', 'Enter'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Enter') {
          if (selected) choose(selected);
          return;
        }
        if (!results.length) return;
        const i = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
        setActive(i);
        list.current?.children[i]?.scrollIntoView({ block: 'nearest' });
      }}
    >
      <div className={`searchbox ${library.search}`}>
        <Icon name="Search" />
        <TextInput
          inputRef={search}
          ariaLabel={searchLabel}
          placeholder="Search nodes…"
          value={query}
          onChange={(v) => {
            setQuery(v);
            setActive(0);
            if (list.current) list.current.scrollTop = 0;
          }}
        />
        {!term && <kbd>Shift A</kbd>}
      </div>
      <div className={library.body}>
        <div className={library.groups}>
          {groups.map((g) => (
            <button
              key={g.title}
              type="button"
              aria-label={g.title}
              aria-pressed={!term && group === g.title}
              className={!term && group === g.title ? library.current : ''}
              onClick={() => {
                setGroup(g.title);
                setQuery('');
                setActive(0);
              }}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' && !e.buttons && !term && group !== g.title) {
                  setGroup(g.title);
                  setActive(0);
                }
              }}
            >
              <span style={{ background: g.color }}>
                <Icon name={g.icon} size={13} />
              </span>
              {g.title}
              <small aria-hidden="true">{choices.filter((c) => c.category === g.title).length}</small>
            </button>
          ))}
        </div>
        <div className={library.stack}>
          <div className={library.choices} ref={list}>
            {results.map((c, i) => (
              <button
                role="menuitem"
                type="button"
                key={c.id}
                aria-label={c.title}
                className={selected?.id === c.id ? library.current : ''}
                style={{ '--category': c.color } as React.CSSProperties}
                onMouseMove={() => setActive(i)}
                onClick={() => choose(c)}
              >
                <Icon name={c.icon} size={15} />
                <span>{c.title}</span>
              </button>
            ))}
            {!results.length && <p>No matching nodes</p>}
          </div>
        </div>
      </div>
      <div className={library.description}>
        <Icon name="Info" size={14} />
        <span>{selected?.description ?? 'Try a node name or category.'}</span>
      </div>
    </div>
  );
}
