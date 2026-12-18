import { Icon } from '@/components/controls';
import artist from '@/nodes/NodeEditor.module.css';
import s from './DeveloperGraph.module.css';

export type GraphNavigatorItem = { id: string; title: string; detail: string; color: string };
/** Uses Artist's graph-member panel styling, but lists the current Developer graph nodes. */
export function GraphNavigator({
  name,
  items,
  selected,
  onSelect,
  onClose,
  repository,
}: {
  name: string;
  items: GraphNavigatorItem[];
  selected?: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  repository?: React.ReactNode;
}) {
  return (
    <aside className={`${artist.panel} ${s.navigator}`} aria-label="Graph nodes">
      <div className={artist.panelHead}>
        <div className={s.graphPicker}>
          <Icon name="Workflow" size={15} />
          <strong title={name}>{name || 'Untitled graph'}</strong>
        </div>
        <button className={s.iconButton} type="button" aria-label="Close graph nodes" onClick={onClose}>
          <Icon name="X" size={14} />
        </button>
      </div>
      {repository}
      <div className={artist.memberTitle}>
        <span>GRAPH NODES</span>
        <small>{items.length}</small>
      </div>
      <div className={artist.members}>
        {items.map((item) => (
          <div className={`${artist.member} ${selected === item.id ? artist.chosen : ''}`} key={item.id}>
            <button
              type="button"
              className={artist.memberName}
              aria-pressed={selected === item.id}
              title={`Select and focus ${item.title}`}
              onClick={() => onSelect(item.id)}
            >
              <i style={{ background: item.color }} />
              <span>{item.title}</span>
              <small className={s.nodeKind}>{item.detail}</small>
            </button>
          </div>
        ))}
      </div>
      <div className={s.navigatorHint}>Select a node to focus it in the graph.</div>
    </aside>
  );
}
