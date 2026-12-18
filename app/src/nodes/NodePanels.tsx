import { PreviewToggle } from '@/timeline/PreviewWindow';
import { gesture } from '@/app/gesture';
import { addMemberMenu } from '@/commands/nodes';
import { run } from '@/commands/registry';
import { Btn, Chevron, Divider, Icon, Spacer, cmd, cx, tip } from '@/components/controls';
import { go, pause } from '@/engine/transport';
import { types } from '@/model/constants';
import { clamp, pad } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import { clock } from '@/state/access';
import { useEditor } from '@/state/editor';
import type { ReactNode } from 'react';
import { ancestors, type GraphLayer } from './graph';
import { presetMenu } from './NodeLibrary';
import type { CreativePackage } from '@/alpha/creativePlugins';
import type { Recipe } from './recipes';
import s from './NodeEditor.module.css';

export interface BarProps {
  tabs: ReactNode;
  barClass: string;
  embed?: {
    owner: string;
    initial?: string;
    inspector: HTMLElement | null;
    select: (node?: import('./types').GraphNode) => void;
    open: () => void;
    close: () => void;
  };
}
export function NoGraph({ tabs, barClass }: BarProps) {
  const full = useEditor((st) => st.ui.uiMode === 'time');
  return (
    <>
      <div id="modebar" className={barClass}>
        {tabs}
        <Spacer />
        <PreviewToggle />
        <Btn
          act="maximize"
          value="time"
          label="Maximize timeline|Tab"
          icon={full ? 'Minimize2' : 'Maximize2'}
        />
      </div>
      <div id="node-editor" className={s.blank}>
        <div className={s.splash}>
          <svg width="140" height="66" viewBox="0 0 140 66" fill="none" aria-hidden="true">
            <path stroke="#6bcdb2" strokeWidth="1.6" d="M48 24 C74 24 62 43 91 43" />
            <path stroke="#a99dea" strokeWidth="1.6" d="M48 34 C71 34 67 54 91 54" />
            <rect x="4" y="2" width="44" height="41" rx="4" fill="#2d3037" stroke="#58616a" />
            <path fill="#336358" d="M4 7Q4 2 9 2H43Q48 2 48 7V15H4Z" />
            <path
              stroke="#7a818c"
              strokeWidth="2.6"
              strokeLinecap="round"
              d="M16 24H38 M27 34H38 M101 43H120 M101 54H127"
            />
            <rect x="91" y="22" width="44" height="41" rx="4" fill="#2d3037" stroke="#58616a" />
            <path fill="#604e84" d="M91 26Q91 22 95 22H131Q135 22 135 26V35H91Z" />
            <path stroke="#747985" strokeWidth="2.6" strokeLinecap="round" d="M101 43H119 M101 54H126" />
            <g fill="#74d2b9" stroke="#14161b">
              <circle cx="48" cy="24" r="3.5" />
              <circle cx="91" cy="43" r="3.5" />
            </g>
            <g fill="#b4a6ff" stroke="#14161b">
              <circle cx="48" cy="34" r="3.5" />
              <circle cx="91" cy="54" r="3.5" />
            </g>
          </svg>
          <h2>Node Graph</h2>
          <p>Add a graph layer, then drag timeline layers into its group to control them with nodes.</p>
          <button type="button" className="button primary" {...cmd('new-layer', 'nodes')}>
            <Icon name="Plus" size={15} /> Add Node Graph Layer
          </button>
        </div>
      </div>
    </>
  );
}
interface HeaderProps extends BarProps {
  tools: ReactNode;
  inside: boolean;
  group: GraphLayer;
  panel: boolean;
  onPanel: () => void;
  properties: boolean;
  onProperties: () => void;
  add: (el: HTMLElement) => void;
  more: (el: HTMLElement) => void;
  onRecipe: (v: Recipe) => void;
  installedPlugins: CreativePackage[];
  onPlugin: (p: CreativePackage) => void;
  onBake: () => void;
}
export function NodeBar({
  tools,
  inside,
  tabs,
  barClass,
  group,
  panel,
  onPanel,
  properties,
  onProperties,
  add,
  more,
  onRecipe,
  installedPlugins,
  onPlugin,
  onBake,
}: HeaderProps) {
  const full = useEditor((st) => st.ui.uiMode === 'time');
  const live = !group.nodeGraph.disabled;
  return (
    <>
      {' '}
      <div id="modebar" className={cx(barClass, s.mode)}>
        {tabs}
        <div className={s.actions}>
          <Divider />
          <button
            type="button"
            className={cx('btn', s.panelButton)}
            onClick={onPanel}
            aria-expanded={panel}
            {...tip(panel ? 'Hide member layers' : 'Show member layers')}
          >
            <Icon name={panel ? 'PanelLeftClose' : 'PanelLeftOpen'} />
          </button>
          <button
            type="button"
            className={s.add}
            data-switch-menu=""
            data-node-add
            {...tip('Add node|Shift A')}
            onClick={(e) => add(e.currentTarget)}
            disabled={group.lock}
          >
            <Icon name="Plus" size={16} /> <span>Add Node</span>
            <Chevron />
          </button>
          <button
            type="button"
            className={s.presets}
            disabled={group.lock || inside}
            data-switch-menu=""
            {...tip('Graph presets')}
            onClick={(e) => presetMenu(e.currentTarget, onRecipe, installedPlugins, onPlugin)}
          >
            <Icon name="Sparkles" size={15} />
            <span>Presets</span>
            <Chevron />
          </button>
          <div className={s.largeBar}>{tools}</div>
          <button
            className={cx(s.live, live && s.enabled)}
            {...cmd('node-bypass', group.id)}
            {...tip(live ? 'Bypass graph' : 'Enable graph')}
            aria-pressed={live}
            disabled={group.lock}
          >
            <Icon name="Power" size={13} /> <span>{live ? 'Live' : 'Bypassed'}</span>
          </button>
          <Divider />
          <button
            type="button"
            className={s.bake}
            {...tip('Bake to keyframes')}
            disabled={group.lock || inside}
            onClick={onBake}
          >
            <Icon name="DiamondPlus" size={16} />
            <span>Bake</span>
          </button>
          <button
            type="button"
            data-node-properties
            className={cx('btn', s.panelButton)}
            onClick={onProperties}
            aria-expanded={properties}
            aria-controls="node-properties"
            {...tip((properties ? 'Hide node properties' : 'Show node properties') + '|N')}
          >
            <Icon name={properties ? 'PanelRightClose' : 'PanelRightOpen'} />
          </button>
          <button
            className={cx('btn', s.more)}
            data-switch-menu=""
            {...tip('Node graph options')}
            onClick={(e) => more(e.currentTarget)}
          >
            <Icon name="Ellipsis" size={18} />
          </button>
          <PreviewToggle />
          <Btn
            act="maximize"
            value="time"
            label="Maximize timeline|Tab"
            icon={full ? 'Minimize2' : 'Maximize2'}
          />
        </div>
      </div>
      <div className={s.littleBar}>{tools}</div>
    </>
  );
}
interface MemberProps {
  group: GraphLayer;
  sc: Scene;
  list: Layer[];
  onSelect: (l: Layer) => void;
  addRef: (l: Layer) => void;
  onClose: () => void;
}
export function MemberPanel({ group, sc, list, onSelect, addRef, onClose }: MemberProps) {
  const selection = useEditor((st) => st.ui.sel);
  const depth = ancestors(group, sc).length;
  return (
    <aside className={s.panel} aria-label="Graph layers">
      <div className={s.panelHead}>
        <div className={s.picker}>
          <Icon name="Workflow" size={16} />
          <select
            aria-label="Active node graph"
            value={group.id}
            onChange={(e) => {
              run('open-nodes', e.target.value);
              e.currentTarget.blur();
            }}
          >
            {sc.layers
              .filter((l) => l.nodeGraph)
              .map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
          </select>
        </div>
        <button className={cx('btn', s.panelClose)} onClick={onClose} {...tip('Close layer panel')}>
          <Icon name="X" size={15} />
        </button>
        <Btn
          className={s.timelineLink}
          act="pick-layer"
          label="Select graph layer"
          value={group.id}
          icon="Focus"
          size={15}
        />
      </div>
      <div className={s.memberTitle}>
        <span>Member layers</span>
        <small>{list.length}</small>
        <Spacer />
        <button
          type="button"
          {...tip('Add layers to graph')}
          data-add-member
          disabled={group.lock}
          onClick={(e) => addMemberMenu(group.id, e.currentTarget)}
        >
          <Icon name="Plus" size={15} /> Add
        </button>
      </div>
      <div className={s.members}>
        {list.map((l) => (
          <div
            key={l.id}
            data-member={l.id}
            className={cx(s.member, selection.includes(l.id) && s.chosen)}
            style={{ paddingLeft: 12 + Math.max(0, ancestors(l, sc).length - depth - 1) * 12 }}
          >
            <button
              type="button"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('kinetic/member', l.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              className={s.memberName}
              onClick={() => onSelect(l)}
              onDoubleClick={() => addRef(l)}
              {...tip(`${l.name} · Drag onto the canvas to add a Layer Ref`)}
            >
              <i style={{ background: l.color }} />
              <Icon name={l.icon || types[l.type][1]} size={15} />
              <span>{l.name}</span>
              {l.lock && <Icon name="Lock" size={12} />}
            </button>
            <button
              {...cmd('node-detach', group.id + ':' + l.id)}
              className={s.detach}
              {...tip(`Remove ${l.name} from group`)}
              disabled={group.lock}
            >
              <Icon name="FolderOutput" size={14} />
            </button>
            <button
              type="button"
              disabled={group.lock}
              onClick={() => addRef(l)}
              {...tip('Add Layer Ref · ' + l.name)}
            >
              <Icon name="Plus" size={15} />
            </button>
          </div>
        ))}
        {!list.length && (
          <div className={s.noMembers}>
            <Icon name="FolderInput" size={22} />
            <p>Drop layers onto this group in the timeline or add them here.</p>
            <button
              type="button"
              className="button"
              onClick={(e) => addMemberMenu(group.id, e.currentTarget)}
              disabled={group.lock}
            >
              <Icon name="Plus" size={14} />
              Add layers
            </button>
          </div>
        )}
      </div>
      <button type="button" className={s.back} onClick={() => run('mode', 'timeline')}>
        <Icon name="ArrowLeft" size={13} />
        Back to timeline <kbd>1</kbd>
      </button>
    </aside>
  );
}
interface FooterProps {
  sc: Scene;
  group: GraphLayer;
  zoom: number;
  onZoom: (direction: number) => void;
  onFit: () => void;
  hint?: string;
}
export function NodeFooter({ sc, group, zoom, onZoom, onFit, hint }: FooterProps) {
  const f = useEditor((st) => st.ui.frame),
    playing = useEditor((st) => st.playing);
  const pct = (v: number) => 100 * clamp(v / Math.max(1, sc.n - 1), 0, 1) + '%';
  const count = group.nodeGraph.nodes.length,
    num = group.nodeGraph.links.length;
  return (
    <footer className={s.footer} id="timeline-footer">
      <div className={s.stats}>
        {hint ?? (
          <>
            <Icon name="Workflow" size={14} />
            {count} node{count === 1 ? '' : 's'} <i /> {num} link{num === 1 ? '' : 's'}
          </>
        )}
      </div>
      <div className={s.transport}>
        <Btn act="step" value={-1} label="Previous frame" icon="StepBack" size={13} />
        <Btn
          act="play"
          label={playing ? 'Pause|Space' : 'Play|Space'}
          icon={playing ? 'Pause' : 'Play'}
          size={13}
          className="filled"
        />
        <Btn act="step" value={1} label="Next frame" icon="StepForward" size={13} />
        <button className={s.frame} {...cmd('goto')} {...tip('Go to frame · ' + clock(f, sc))}>
          F {pad(f, 3)}
        </button>
      </div>
      <div
        className={s.scrub}
        role="slider"
        aria-label="Node timeline playhead"
        aria-valuemin={0}
        aria-valuemax={sc.n - 1}
        aria-valuenow={f}
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const bounds = e.currentTarget.getBoundingClientRect();
          pause();
          const set = (x: number) => go(((x - bounds.left) / bounds.width) * (sc.n - 1), false, true);
          e.preventDefault();
          set(e.clientX);
          gesture(e.nativeEvent, (_, __, ev) => set(ev.clientX), undefined, 'ew-resize', 1);
        }}
      >
        <div className={s.scrubTrack}>
          <div style={{ left: pct(sc.work[0]), right: pct(sc.n - sc.work[1]) }} />
        </div>
        {(group.in > 0 || group.out < sc.n) && (
          <span className={s.span} style={{ left: pct(group.in), right: pct(sc.n - group.out) }} />
        )}
        {sc.markers
          .filter((m) => m.f >= 0 && m.f < sc.n)
          .map((m) => (
            <i key={m.id} style={{ left: pct(m.f), background: m.color }} />
          ))}
        <b style={{ left: pct(f) }} />
      </div>
      <button className={s.duration} {...cmd('scene-duration')} {...tip('Edit scene duration')}>
        {sc.n} f
      </button>
      <div className={s.zoom}>
        <button onClick={() => onZoom(-1)} {...tip('Zoom graph out|−')}>
          <Icon name="Minus" size={15} />
        </button>
        <button onClick={() => onZoom(0)} {...tip('Actual size')}>
          {Math.round(zoom * 100)}%
        </button>
        <button onClick={() => onZoom(1)} {...tip('Zoom graph in|+')}>
          <Icon name="Plus" size={15} />
        </button>
        <Divider />
        <button onClick={onFit} {...tip('Fit all nodes|F')}>
          <Icon name="Scan" size={16} />
        </button>
      </div>
    </footer>
  );
}
