import { useRef, useState, useEffect } from 'react';
import { setWorkspace } from '@/app/workspace';
import { run } from '@/commands/registry';
import { Icon, cx, tip } from '@/components/controls';
import { spatialPass } from '@/engine/compositor';
import { isVisual3, type Set3 } from '@/space/data';
import { fitNav } from '@/space/editing';
import { finish, paintStage } from '@/space/paint';
import { navigation, workCamera } from '@/space/pose';
import { readUI, selectScene, useEditor } from '@/state/editor';
import type { GraphLayer } from './graph';
import type { GraphNode, Signals } from './types';
import s from './NodeProperties.module.css';

function stream(outputs?: Signals) {
  const space = outputs?.space,
    pic = outputs?.image;
  if (typeof space === 'object' && space.type === 'space') return space;
  if (typeof pic === 'object' && pic.type === 'image') return pic.parts.find((p) => p.space)?.space;
}
/** Find the actual downstream renderer across joins, arrays and cuts. */
function sinkOf(group: GraphLayer, node: GraphNode) {
  const seen = new Set<string>(),
    queue = [node],
    { links, nodes } = group.nodeGraph;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const item of queue) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (item.kind === 'render3D') return item;
    for (const wire of links)
      if (wire.from === item.id && wire.output === 'space' && byId.has(wire.to))
        queue.push(byId.get(wire.to)!);
  }
}
function Proof({ group, data, work }: { group: GraphLayer; data: Set3; work: boolean }) {
  const sc = useEditor(selectScene),
    frame = useEditor((st) => st.ui.frame),
    playing = useEditor((st) => st.playing),
    editing = useEditor((st) => !!st.pending);
  const c = useRef<HTMLCanvasElement>(null),
    timer = useRef(0),
    last = useRef(0),
    draw = useRef<() => void>(() => {});
  // Allow a slow branch preview to skip pictures, never a parameter change.
  // Always draw the latest snapshot when its time slot arrives. Restarting a
  // debounce on every frame would starve the proof until the user stopped.
  useEffect(() => {
    draw.current = () => {
      const el = c.current;
      if (!el) return;
      const stage = spatialPass(sc, frame, { proof: true }, data, group);
      try {
        const nav = navigation(sc);
        Object.assign(nav, fitNav(stage, [], el.width / el.height));
        const cam = work ? workCamera(sc, nav, 'Perspective', el.width / el.height) : stage.camera;
        el.getContext('2d')!.clearRect(0, 0, el.width, el.height);
        paintStage(el, stage, cam);
      } finally {
        finish(stage);
      }
    };
    if (timer.current) return;
    const gap = editing ? 45 : playing ? 95 : 0;
    timer.current = window.setTimeout(
      () => {
        timer.current = 0;
        draw.current();
        last.current = performance.now();
      },
      Math.max(0, last.current + gap - performance.now())
    );
  }, [group, data, sc, frame, editing, playing, work]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = 0;
    },
    []
  );
  const w = Math.round(Math.min(355, (190 * sc.w) / sc.h));
  return (
    <div className={cx(s.proof, 'checker')}>
      <canvas
        ref={c}
        aria-label="3D branch preview"
        width={Math.max(4, w)}
        height={Math.max(4, Math.round((w * sc.h) / sc.w))}
      />
    </div>
  );
}
export function SpaceProbe({
  group,
  n,
  outputs,
  onRender,
  onChoose,
}: {
  group: GraphLayer;
  n: GraphNode;
  outputs?: Signals;
  onRender: () => void;
  onChoose: (n: GraphNode) => void;
}) {
  const data = stream(outputs),
    [visible, show] = useState(true),
    [work, swap] = useState(n.kind !== 'render3D');
  if (!data) return null;
  const visual = data.items.filter((e) => isVisual3(e) && !e.hidden).length;
  const camera = data.items.find((e) => e.o.role === 'Camera' && !e.hidden);
  const renderer = sinkOf(group, n);
  function views() {
    if (readUI().uiMode === 'time') setWorkspace('studio');
    if (!document.getElementById('space-panel')) run('space-toggle');
    else run('space-frame', 'all');
  }
  return (
    <div className={s.probe}>
      <div>
        <span>
          {data.items.length} in 3D · {visual} visible
        </span>
        {!!visual && (
          <>
            <button
              className="btn"
              {...tip(work ? 'Preview through camera' : 'Fit branch in perspective')}
              onClick={() => swap(!work)}
              type="button"
            >
              <Icon name={work ? 'Orbit' : 'Camera'} size={14} />
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => show(!visible)}
              {...tip(visible ? 'Hide branch preview' : 'Show branch preview')}
            >
              <Icon name={visible ? 'ChevronUp' : 'ChevronDown'} size={14} />
            </button>
          </>
        )}
      </div>
      {visible && !!visual && <Proof group={group} data={data} work={work} />}
      {!visual && camera && (
        <small>
          {camera.o.projection || 'Perspective'} · {Math.round(camera.v.lens)} mm ·{' '}
          {Math.round(camera.v.zoom)}%
        </small>
      )}
      <div className={s.branchTools}>
        {renderer && renderer !== n && (
          <button type="button" onClick={() => onChoose(renderer)}>
            <Icon name="ArrowUpRight" size={13} />
            Go to render
          </button>
        )}
        {!renderer && (
          <button type="button" disabled={!!group.lock} onClick={onRender}>
            <Icon name="Plus" size={13} />
            Add Render 3D
          </button>
        )}
        {n.kind === 'render3D' && (
          <button type="button" onClick={() => run('space-render')}>
            <Icon name="Aperture" size={13} />
            Render settings
          </button>
        )}
        {(n.kind === 'render3D' || (!visual && camera)) && (
          <button type="button" onClick={() => run('space-director')}>
            <Icon name="Film" size={13} />
            Director
          </button>
        )}
        <button type="button" onClick={views} {...tip('Open 3D views and frame the scene')}>
          <Icon name="Boxes" size={13} />
          3D views
        </button>
      </div>
    </div>
  );
}
