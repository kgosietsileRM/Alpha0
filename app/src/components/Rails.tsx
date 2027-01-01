import { usePanes, layout } from '@/studio/arrangement';
import { InkRail } from '@/ink/Rail';
import { rigTools, rigLabels } from '@/flat/tools';
import { createContext, useLayoutEffect, useRef, type ReactNode } from 'react';
import { assets } from '@/space/assets';
import { canCard } from '@/space/data';
import { useSpace, TransformTools } from '@/space/Viewports';
import { selectCurrent, selectScene, useEditor, useView } from '@/state/editor';
import { drawn, isCel } from '@/model/tracks';
import { toolset } from '@/model/constants';
import type { Layer, Tool } from '@/model/types';
import { drawingOwner, canRig } from '@/flat/context';
import { Btn, Icon, cx } from './controls';
import { run } from '@/commands/registry';
import s from './Rails.module.css';

export const CurrentPanel = createContext('transform');
export const panelItems: Record<string, [string, string]> = {
  transform: ['Move', 'Transform'],
  transform3: ['Move3d', '3D transform'],
  spatial: ['SquareStack', '2.5D'],
  drawing: ['Pencil', 'Drawing'],
  content: ['Palette', 'Appearance'],
  easing: ['ChartSpline', 'Easing'],
  composite: ['Blend', 'Compositing'],
  bone2: ['Bone', 'Bone rig'],
  rig: ['GitBranch', 'Parent & rig'],
  masks: ['SquareDashed', 'Masks'],
  fx: ['Sparkles', 'Layer effects'],
  timing: ['Timer', 'Timing'],
  expressions: ['Braces', 'Expressions'],
  camera: ['Camera', 'Camera'],
  sound: ['Volume2', 'Audio'],
  instance: ['Clapperboard', 'Composition'],
  rig3: ['GitBranch', '3D parenting & constraints'],
  material3: ['Palette', 'Material'],
  clip3: ['Film', 'Animation clips'],
  bones3: ['Bone', 'Skeleton'],
  art: ['PencilRuler', 'Draw group'],
  character: ['ScanFace', 'Asset controls'],
  empty: ['SlidersHorizontal', 'Inspector'],
};
function panels(l?: Layer, character = false) {
  if (!l) return ['empty'];
  const o = l.space?.role,
    model = o === 'Model' ? assets.get(l.src) : undefined;
  const list: string[] = [];
  if (o) {
    if (o !== 'World') list.push('transform3');
    list.push('spatial');
    if (o === 'Model' || o === 'Block') list.push('material3');
    if (model?.clips.length) list.push('clip3');
    if (model?.bones.length) list.push('bones3');
    if (o !== 'World') list.push('rig3');
  } else if (l.type !== 'audio') {
    list.push('transform');
    if (canCard(l) || ['camera', 'null', 'bone'].includes(l.type)) list.push('spatial');
    if (l.type === 'camera') list.push('camera');
  }
  if (character) list.push('character');
  if (l.drawGroup) list.push('art');
  if (isCel(l)) list.push('drawing');
  if (['shape', 'text', 'solid', 'guide'].includes(l.type)) list.push('content');
  if (l.type === 'audio' || l.type === 'video' || l.nodeGraph) list.push('sound');
  if (canRig(l)) list.push('bone2');
  list.push('easing');
  if (drawn(l)) list.push('composite', 'fx', 'masks');
  else if (l.type === 'group') list.push('composite', 'fx');
  if (!o && l.type !== 'audio') list.push('rig');
  if (l.type === 'comp') list.push('instance');
  return [...list, 'timing', 'expressions'];
}
export function usePanels() {
  const l = useEditor(selectCurrent),
    requested = useEditor((s) => s.ui.section),
    character = useEditor((s) => !!s.project.scenes[l?.child || '']?.character);
  const list = panels(l, character);
  const want =
    requested === 'transform' && l?.space
      ? 'transform3'
      : requested === 'transform3' && !l?.space
        ? 'transform'
        : requested;
  const section = list.includes(want) ? want : list[0];
  return { layer: l, section, list };
}
function useDock(side: 'library' | 'inspector') {
  const { open, drawer, mode } = useView((u) => ({
    open: side === 'library' ? u.leftOpen : u.rightOpen,
    drawer: u.drawer,
    mode: u.uiMode,
  }));
  const narrow = useEditor((s) => s.ui.mobile);
  const a = layout(usePanes());
  const d = a.pos[side];
  return mode === 'monitor' || narrow
    ? drawer === side
    : open &&
        !a.closed.includes(side) &&
        (d === 'float' || (d !== 'graph' && !a.folded[d] && a.front[d] === side));
}
function reveal(rail: HTMLElement | null) {
  const active = rail?.querySelector<HTMLElement>('button[aria-pressed=true]');
  if (!active || !rail) return;
  const groups = rail.querySelectorAll<HTMLElement>('[data-ink-group],[data-art-group]');
  const last = groups[groups.length - 1];
  if (last) {
    // Scroll minimally while changing layer modes. Recall the full cluster
    // for a tool selected by shortcut, even when the rail was scrolled down.
    const outer = rail.parentElement!;
    const viewport = outer.scrollHeight > outer.clientHeight ? outer : rail;
    const offset = viewport === rail ? 0 : rail.offsetTop;
    const top = active.offsetTop + offset,
      bottom = top + active.offsetHeight;
    const end = last.offsetTop + last.offsetHeight + offset;
    if (active.hasAttribute('data-ink-group') && end <= viewport.clientHeight) viewport.scrollTop = 0;
    else if (top < viewport.scrollTop) viewport.scrollTop = top;
    else if (bottom > viewport.scrollTop + viewport.clientHeight)
      viewport.scrollTop = bottom - viewport.clientHeight;
    return;
  }
  if (
    active.offsetTop < rail.scrollTop ||
    active.offsetTop + active.offsetHeight > rail.scrollTop + rail.clientHeight
  )
    rail.scrollTop = active.offsetTop - (rail.clientHeight - active.offsetHeight) / 2;
}
/** When a rail scrolls, widen it by the measured scrollbar thickness
 * so the content box (and button centering) never changes. The rail
 * paints over the canvas edge by that many pixels (z-index above it). */
function useRailScrollbar(
  rail: { current: HTMLElement | null },
  box: { current: HTMLElement | null }
) {
  const measure = () => {
    const railEl = rail.current,
      scroller = box.current;
    if (!railEl || !scroller) return;
    const sbw =
      scroller.scrollHeight > scroller.clientHeight + 1
        ? scroller.offsetWidth - scroller.clientWidth
        : 0;
    railEl.style.setProperty('--sbw', sbw + 'px');
  };
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(measure);
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
}
export function InspectorRail() {
  const { layer: l, section, list } = usePanels(),
    open = useDock('inspector');
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (open) reveal(ref.current);
  }, [open, section, l?.id]);
  useRailScrollbar(ref, ref);
  return (
    <nav className={cx(s.rail, s.right)} data-rail="right" aria-label="Inspector panels" ref={ref}>
      <Btn act="materials" icon="Palette" label="Materials & maps" size={17} />
      {list.map((id) => {
        const [icon, title] =
          id === 'spatial' && !canCard(l!)
            ? ['Box', l?.space ? '3D ' + l.space.role : 'Convert to 3D']
            : panelItems[id];
        return (
          <Btn
            key={id}
            act="dock-panel"
            value={id}
            active={open && section === id}
            aria-controls="inspector"
            icon={icon}
            label={title}
            size={17}
            data-badge={
              (id === 'fx' && !!l?.fx.length) ||
              (id === 'masks' && !!l?.masks.length) ||
              (id === 'bone2' && !!l?.skeleton) ||
              (id === 'spatial' && !!l?.space) ||
              undefined
            }
          />
        );
      })}
    </nav>
  );
}
/**
 * A standalone icon rail on the shared rail shell — same sizing, spacing,
 * separators and scrollbar treatment as the canvas rails. With `strip`
 * it sizes to the configured rail strip width, so the node-graph quick
 * tools match every other rail in the app.
 */
export function IconRail({
  label,
  strip,
  className,
  nodeRailId,
  children,
}: {
  label: string;
  strip?: boolean;
  className?: string;
  nodeRailId?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useRailScrollbar(ref, ref);
  return (
    <nav
      ref={ref}
      className={cx(s.rail, s.scroll, strip && s.strip, className)}
      aria-label={label}
      data-node-rail={nodeRailId}
    >
      {children}
    </nav>
  );
}
export function MobileInspectorTabs() {
  const { layer, section, list } = usePanels();
  const rig = useEditor((state) => state.ui.rigLayer);
  return (
    <nav className={s.mobilePanelTabs} aria-label="Inspector sections">
      {list.map((id) => {
        const [icon, title] =
          id === 'spatial' && !canCard(layer!)
            ? ['Box', layer?.space ? '3D ' + layer.space.role : 'Convert to 3D']
            : panelItems[id];
        return (
          <button
            key={id}
            type="button"
            className={cx('btn', s.mobilePanelTab, section === id && 'active')}
            aria-label={title}
            aria-pressed={section === id}
            data-panel-tab={id}
            onClick={() => {
              if (id === 'bone2' && layer?.skeleton && rig !== layer.id) run('rig-toggle');
              run('panel', id);
            }}
          >
            <Icon name={icon} size={17} />
          </button>
        );
      })}
    </nav>
  );
}

function InkButton() {
  const open = useDock('library'),
    tools = useEditor((s) => s.ui.lib === 'tools');
  return (
    <Btn
      act="shelf"
      value="tools"
      active={open && tools}
      aria-controls="library"
      icon="PencilRuler"
      label="Drawing tools"
      size={18}
      data-tip="All drawing tools"
    />
  );
}
function FlatTools() {
  const l = useEditor(selectCurrent),
    sc = useEditor(selectScene),
    group = drawingOwner(sc, l);
  const { tool, rig, bone, ink } = useView((u) => ({
    tool: u.tool,
    rig: u.rigLayer,
    bone: u.rigTool,
    ink: u.drawAs,
  }));
  const pixel = useEditor((st) => st.ui.artMode === 'pixel');
  const drawing = group || isCel(l),
    rigging = !!l?.skeleton && rig === l.id;
  const button = (k: Tool) => {
    const [icon, label, key] = toolset[k]!;
    return (
      <Btn
        key={k}
        act="tool"
        value={k}
        icon={icon}
        label={`${label}|${key}`}
        active={tool === k && !(k === 'select' && rigging)}
        size={17}
      />
    );
  };
  const mode =
    ink ||
    (l?.type === 'drawing' ? 'pixel' : l?.type === 'vector' ? 'vector' : group?.drawGroup?.mode) ||
    'pixel';
  return (
    <>
      {rigging ? button('hand') : <InkRail part="head" />}
      <i />
      {!rigging && (
        <>
          <InkRail part="core" />
          <InkButton />
          <InkRail part="extra" />
          <InkRail part="tail" />
          <i />
        </>
      )}
      {rigging ? (
        <>
          {Object.entries(rigTools)
            .filter(([t]) => !l?.space || t !== 'bind')
            .map(([t, [icon]]) => (
              <Btn
                key={t}
                act="rig-tool"
                value={t}
                icon={icon}
                label={rigLabels[t]}
                size={17}
                active={bone === t && tool === 'select'}
              />
            ))}
          <Btn act="rig-toggle" icon="Check" value={l!.id} label="Finish posing" />
        </>
      ) : drawing ? (
        <>
          <Btn
            act="ink-mode"
            value="vector"
            icon="Spline"
            label="Vector stroke • new layer"
            size={17}
            active={tool === 'brush' && mode === 'vector'}
          />
          <Btn
            act="ink-mode"
            value="pixel"
            icon="SprayCan"
            label="Pixel brush • active paint layer|Alt B"
            size={17}
            active={tool === 'brush' && mode === 'pixel'}
          />
          {!pixel && button('eraser')}
          {button('shape')}
          <Btn act="paint-layer" icon="SquarePlus" label="New paint layer" />
        </>
      ) : (
        <>
          {l?.type === 'bone' ? (
            <>
              <Btn act="new-layer" value="bone" icon="Bone" label="New bone" />
              <Btn act="ik" icon="GitBranch" label="Set up two-bone IK" />
              <Btn act="pose" icon="PersonStanding" label="Poses" />
            </>
          ) : (
            <>
              {l?.type === 'text' && <Btn act="edit-text" label="Edit text" icon="Pencil" />}
              {l?.type === 'shape' && (
                <Btn act="morph" value="initial" icon="PenTool" label="Edit shape path" />
              )}
              {l?.type === 'comp' && <Btn act="open-comp" icon="CornerUpLeft" label="Edit source" />}
              {l?.type === 'audio' ? (
                <>
                  <Btn act="lip-sync" icon="AudioLines" label="Lip sync" />
                  <Btn act="to-keys" icon="Activity" label="Convert audio to keys" />
                </>
              ) : l?.type === 'camera' ? (
                <Btn act="camera-cut" icon="Video" label="Cut to this camera" />
              ) : (
                <>
                  {button('brush')}
                  {button('shape')}
                </>
              )}
              {canRig(l) && (
                <Btn
                  act="rig-toggle"
                  icon="Bone"
                  label={l.skeleton ? 'Show bone rig' : 'Add bone rig'}
                  value={l.id}
                  size={17}
                />
              )}
              {l?.nodeGraph && (
                <Btn act="open-nodes" value={l.id} icon="Workflow" label="Open Node Graph|6" />
              )}
            </>
          )}
        </>
      )}
      {['roi', 'mask', 'path', 'morph'].includes(tool) && (
        <Btn act="tool" value="select" active icon="X" label="Cancel tool" />
      )}
    </>
  );
}
export function ToolRail() {
  const lib = useEditor((s) => s.ui.lib),
    open = useDock('library'),
    space = useSpace();
  const third = useEditor((s) => selectScene(s).layers.some((l) => l.space)) || space || lib === 'scene';
  const tool = useEditor((s) => s.ui.tool),
    id = useEditor((s) => s.ui.sel[0]),
    ref = useRef<HTMLDivElement>(null),
    railRef = useRef<HTMLElement>(null);
  useRailScrollbar(railRef, ref);
  useLayoutEffect(() => reveal(ref.current), [tool, id, space]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => reveal(ref.current));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const shelf = (id: string, icon: string, name: string) => (
    <Btn
      act="shelf"
      value={id}
      label={name}
      icon={icon}
      size={18}
      active={open && lib === id}
      aria-controls="library"
    />
  );
  return (
    <nav className={s.rail} data-rail="left" aria-label="Layer tools" ref={railRef}>
      <div id="canvas-tools" className={s.tools} ref={ref}>
        {space ? (
          <>
            <TransformTools />
            <i />
            <Btn act="space-frame" icon="Focus" label="Frame active object|Shift F" />
            <Btn act="space-director" icon="Film" label="Open Director|Shift D" />
          </>
        ) : (
          <FlatTools />
        )}
      </div>
      <div className={s.bins}>
        <i />
        {third && shelf('scene', 'Boxes', 'Scene objects')}
        {shelf('assets', 'FolderOpen', 'Assets')}
        {shelf('fx', 'Sparkles', 'Effects')}
      </div>
    </nav>
  );
}
