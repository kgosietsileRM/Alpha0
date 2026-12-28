import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { syncVertical } from '@/app/workspace';
import { Btn, cmd, cx, Icon, tip } from '@/components/controls';
import { types } from '@/model/constants';
import type { Layer } from '@/model/types';
import { selectLayer, selectScene, useEditor } from '@/state/editor';
import { quickSelection } from '@/timeline/gestures';
import { scrollToLayer } from '@/timeline/viewport';
import { run } from '@/commands/registry';
import { activeShot, objectTree, objectFilters, type ObjectFilter } from './editing';
import { useWork } from './work';
import s from './Outliner.module.css';
import { Select } from '@/components/FormControls';

const roleIcons = {
  Control: 'Crosshair',
  Joint: 'Bone',
  Block: 'Box',
  Card: 'SquareStack',
  Camera: 'Camera',
  Light: 'Lightbulb',
  World: 'Sunset',
  Model: 'PackageOpen',
};
const shapeIcons: Record<string, string> = {
  Sphere: 'Circle',
  Cylinder: 'Cylinder',
  Torus: 'Torus',
  Cone: 'Cone',
  Plane: 'Square',
  Wall: 'PanelTop',
  Floor: 'Grid2X2',
  Wedge: 'Pyramid',
};
function glyph(l: Layer) {
  const o = l.space;
  return o
    ? shapeIcons[o.shape || ''] || roleIcons[o.role]
    : l.nodeGraph
      ? 'Workflow'
      : l.icon || types[l.type][1];
}
export function Outliner({ search }: { search: string }) {
  const sc = useEditor(selectScene),
    sel = useEditor((st) => st.ui.sel),
    camera = useEditor((st) => activeShot(selectScene(st), st.ui.frame)?.id);
  const [collapsed, fold] = useState<string[]>([]),
    [multiple, multi] = useState(false);
  const filter = useWork((st) => st.filter);
  const rows = useMemo(() => objectTree(sc, filter, search, collapsed), [sc, filter, search, collapsed]);
  const active = useRef<HTMLButtonElement>(null);
  useLayoutEffect(syncVertical, [rows]);
  useLayoutEffect(() => {
    const a = active.current;
    if (a && a.offsetHeight) a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [sel[0], filter]);
  return (
    <>
      <div className={s.filters}>
        <Select
          className={s.fieldSelect}
          ariaLabel="Filter scene objects"
          value={filter}
          onChange={(v) => useWork.setState({ filter: v as ObjectFilter })}
          options={objectFilters.map((t) => ({ value: t, label: t }))}
        />
        <span>{rows.length}</span>
        <button
          type="button"
          {...tip('Select multiple objects')}
          aria-pressed={multiple}
          onClick={() => multi(!multiple)}
        >
          <Icon name="CopyPlus" size={15} />
        </button>
      </div>
      <div id="assets" className={cx('scroll', s.list)} aria-label="Scene objects">
        {!rows.length && (
          <div className={s.empty}>
            <Icon name="Boxes" size={24} />
            <span>{search || filter !== 'All objects' ? 'No matching objects' : 'No objects yet'}</span>
            {!search && (
              <button className="button" {...cmd('space-menu')}>
                Add to scene
              </button>
            )}
          </div>
        )}
        {rows.map(({ layer: l, depth, children, open }) => {
          const isActive = sel[0] === l.id,
            selected = sel.includes(l.id),
            role = l.space?.role,
            detail =
              l.space?.shape || l.space?.light || role || (l.nodeGraph ? 'Node graph' : types[l.type][0]);
          return (
            <div
              key={l.id}
              data-object={l.id}
              className={cx(s.row, selected && s.selected, isActive && s.primary)}
              style={{ paddingLeft: Math.min(depth, 5) * 11 + 2 }}
            >
              {children ? (
                <button
                  type="button"
                  aria-expanded={open}
                  {...tip((open ? 'Collapse ' : 'Expand ') + l.name)}
                  className={s.fold}
                  onClick={() => fold(open ? [...collapsed, l.id] : collapsed.filter((k) => k !== l.id))}
                >
                  <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={12} />
                </button>
              ) : (
                <i className={cx(s.twig, depth > 0 && s.branch)} />
              )}
              <button
                type="button"
                ref={isActive ? active : null}
                className={cx(s.item, l.hidden && s.dim)}
                aria-pressed={selected}
                {...tip(
                  l.name +
                    ' · ' +
                    detail +
                    '|Double-click to ' +
                    (l.child ? 'open scene' : l.nodeGraph ? 'open graph' : l.space ? 'frame' : 'rename')
                )}
                onClick={(ev) => {
                  selectLayer(l.id, multiple || ev.ctrlKey || ev.metaKey, ev.shiftKey);
                  quickSelection();
                  scrollToLayer(l.id);
                }}
                onDoubleClick={() =>
                  run(
                    l.child ? 'open-comp' : l.nodeGraph ? 'open-nodes' : l.space ? 'space-frame' : 'rename',
                    l.id
                  )
                }
              >
                <span
                  style={{
                    color:
                      role === 'Camera'
                        ? '#b8a3ff'
                        : role === 'Control' || role === 'Joint'
                          ? '#7bddc3'
                          : role === 'Light'
                            ? '#ffd586'
                            : (l.space && l.fill) || l.color,
                  }}
                >
                  <Icon name={glyph(l)} size={14} />
                </span>
                <span>{l.name}</span>
                {l.id === camera && <i className={s.live} title="Active timeline camera" />}
              </button>
              <Btn
                act="layer-flag"
                value={l.id + ':hidden'}
                label={(l.hidden ? 'Show ' : 'Hide ') + l.name}
                icon={l.hidden ? 'EyeOff' : 'Eye'}
                size={13}
              />
              <Btn
                act="layer-flag"
                value={l.id + ':lock'}
                label={(l.lock ? 'Unlock ' : 'Lock ') + l.name}
                icon={l.lock ? 'Lock' : 'LockOpen'}
                active={!!l.lock}
                size={12}
              />
              <Btn act="layer-menu" value={l.id} label={'Options for ' + l.name} icon="Ellipsis" size={13} />
            </div>
          );
        })}
      </div>
      <div className={s.tools}>
        <span>{sel.length} selected</span>
        <Btn act="space-inspect" icon="SlidersHorizontal" label="Inspect selection" size={14} />
        <Btn act="space-frame" icon="Focus" label="Frame selected objects" size={14} />
        <Btn act="space-key" icon="DiamondPlus" label="Key 3D transforms" size={14} />
        <Btn act="space-actions" icon="Ellipsis" label="Object actions" size={15} />
      </div>
    </>
  );
}
