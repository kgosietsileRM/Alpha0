import { createPortal } from 'react-dom';
import { useLayoutEffect } from 'react';
import { Btn, Icon, tip } from '@/components/controls';
import { gesture } from '@/app/gesture';
import { selectCurrent, selectScene, useEditor } from '@/state/editor';
import { sceneSize, paintPreview } from '@/engine/compositor';
import { clamp } from '@/model/math';
import { specFor } from '@/nodes/catalog';
import { ownerOf } from '@/nodes/graph';
import { pair, mediaActive } from '@/reel/timing';
import { useDesk } from '@/reel/desk';
import { processors } from '@/reel/specs';
import { inserts, branches } from '@/reel/routes';
import { channels, options, proof, proofState, useProof, type Channel } from './proof';
import { Q } from './Shell';
import g from './Viewer.module.css';
const icons = ['Monitor', 'Layers2', 'SquareSplitHorizontal', 'Columns2'];
function zoomTo(n: number, at?: { x: number; y: number }) {
  const { zoom, x, y } = proofState(),
    k = clamp(n, 0.125, 16);
  const value = (a: number, p = 0) => p + ((a - p) * k) / zoom;
  proof({ zoom: k, x: at ? value(x, at.x) : 0, y: at ? value(y, at.y) : 0 });
}
function Scope({ clip }: { clip?: string }) {
  const v = useProof();
  const off = useEditor((s) => {
    const sc = selectScene(s),
      l = sc.layers.find((l) => l.id === clip);
    return !!l && !mediaActive(l, s.ui.frame, sc);
  });
  const split = v.mode === 'Side by side',
    wipe = v.mode === 'Wipe';
  return (
    <>
      {v.grid && <div className={g.grid} />}
      {v.mode === 'Stage' && (
        <span className={g.badge}>
          {off ? 'Outside clip · ' : ''}
          {v.label}
        </span>
      )}
      {(split || wipe) && (
        <>
          <span className={g.badge} data-split={split}>
            {v.useStage ? v.label : 'Before'}
          </span>
          <span className={g.end} data-split={split}>
            Final
          </span>
        </>
      )}
      {split && <i className={g.half} />}
      {wipe && (
        <button
          type="button"
          role="slider"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(v.wipe * 100)}
          data-wipe=""
          className={g.wipe}
          {...tip('Wipe position')}
          style={{ left: v.wipe * 100 + '%' }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.stopPropagation();
              e.preventDefault();
              proof({ wipe: clamp(v.wipe + (e.key === 'ArrowRight' ? 0.01 : -0.01), 0.01, 0.99) });
            }
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            proof({ wipe: 0.5 });
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            const r = document.getElementById('paper')!.getBoundingClientRect();
            gesture(
              e.nativeEvent,
              (_x, _y, k) => proof({ wipe: clamp((k.clientX - r.left) / r.width, 0.01, 0.99) }),
              undefined,
              'ew-resize',
              1,
              () => proof({ wipe: v.wipe })
            );
          }}
        >
          <i>
            <Icon name="ChevronsLeftRight" size={15} />
          </i>
        </button>
      )}
    </>
  );
}
export function Viewer() {
  const v = useProof(),
    sc = useEditor(selectScene),
    current = useEditor(selectCurrent),
    fit = useEditor((s) => s.ui.fitScale);
  const { unit, graph, node, tab, domain } = useDesk();
  const video =
    current?.type === 'video' ? current : current?.type === 'audio' ? pair(current, sc) : undefined;
  const list = video ? inserts(video, 'image') : [];
  const stack =
    tab === 'Effects' && current?.type === 'video' && (domain === 'image' || current.reel?.silent);
  const selected = list.find((u) => u.id === unit) ?? (stack ? list[0] : list.at(-1));
  const owner = video && ownerOf(sc, video.id);
  const paths = video ? branches(sc, video, 'image') : [];
  const linked = paths.find((b) => b.linked)?.items.find((n) => n.clipFx?.unit === selected?.id);
  const pick =
    owner && stack && graph && paths.length > 0 && owner.nodeGraph.nodes.find((n) => n.id === node);
  const socket = pick && specFor(pick).outputs.some((p) => p.type === 'image') ? pick : linked;
  const label = socket
    ? socket.label || specFor(socket).title
    : selected
      ? processors[selected.kind].title
      : video
        ? 'Clip input'
        : 'Before inserts';
  useLayoutEffect(() => {
    proof({ clip: video?.id, unit: selected?.id, group: owner?.id, node: socket?.id, label });
  }, [video?.id, selected?.id, owner?.id, socket?.id, label]);
  const paper = document.getElementById('paper')!;
  useLayoutEffect(() => {
    const stage = document.getElementById('stage')!;
    const controller = new AbortController(),
      opts = { capture: true, signal: controller.signal };
    const down = (e: PointerEvent) => {
      if (e.button > 1 || (e.target as Element).closest('[data-wipe]')) return;
      e.preventDefault();
      e.stopPropagation();
      const { x, y } = proofState();
      gesture(
        e,
        (dx, dy) => proof({ x: x + dx, y: y + dy }),
        undefined,
        'grabbing',
        1,
        () => proof({ x, y })
      );
    };
    stage.addEventListener('pointerdown', down, opts);
    stage.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        const a = stage.getBoundingClientRect();
        zoomTo(proofState().zoom * Math.exp(-Math.sign(e.deltaY) * 0.135), {
          x: e.clientX - a.left - a.width / 2,
          y: e.clientY - a.top - a.height / 2,
        });
      },
      { ...opts, passive: false }
    );
    stage.addEventListener(
      'dblclick',
      (e) => {
        if (!(e.target as Element).closest('[data-wipe]')) {
          e.stopPropagation();
          zoomTo(1);
        }
      },
      opts
    );
    const refresh = () => {
      sceneSize();
      paintPreview(true);
    };
    const ro = new ResizeObserver(refresh);
    ro.observe(stage);
    const off = useProof.subscribe((state, last) => {
      if (state.zoom !== last.zoom || state.x !== last.x || state.y !== last.y || state.full !== last.full)
        sceneSize();
      if (
        state.mode !== 'Final' ||
        state.mode !== last.mode ||
        state.channel !== last.channel ||
        state.zoom !== last.zoom ||
        state.full !== last.full
      )
        paintPreview(true);
    });
    refresh();
    return () => {
      off();
      controller.abort();
      ro.disconnect();
    };
  }, []);
  return (
    <>
      <div data-compare-bar="" className={g.bar}>
        <Btn act="scenes" icon="Clapperboard" label="Choose sequence" size={14} className={g.scene}>
          <span>{sc.name}</span>
        </Btn>
        <div className={g.modes}>
          {options.map((name, i) => (
            <button
              key={name}
              type="button"
              {...tip(name === 'Stage' ? 'Stage|Inspect ' + label : name)}
              data-viewer-mode={name}
              aria-pressed={v.mode === name}
              onClick={() => proof({ mode: name })}
            >
              <Icon name={icons[i]} size={14} />
              <span>{i === 3 ? 'A / B' : name}</span>
            </button>
          ))}
        </div>
        {(v.mode === 'Wipe' || v.mode === 'Side by side') && (
          <Q
            label="Compare selected stage instead of input"
            icon="Layers"
            size={13}
            active={v.useStage}
            onClick={() => proof({ useStage: !v.useStage })}
          />
        )}
        <div className={g.tail}>
          <label className={g.channel} data-ch={v.channel}>
            <select
              aria-label="Viewer channel"
              value={v.channel}
              onChange={(e) => {
                proof({ channel: e.target.value as Channel });
                e.currentTarget.blur();
              }}
            >
              {channels.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <Icon name="ChevronDown" size={11} />
          </label>
          <label className={g.zoom}>
            <select
              aria-label="Viewer magnification"
              value={v.zoom}
              onChange={(e) => {
                zoomTo(+e.target.value);
                e.currentTarget.blur();
              }}
            >
              {[...new Set([1, 0.25, 0.5, 0.75, 1.5, 2, 3, 4, 8, 1 / fit, v.zoom])].map((k) => (
                <option key={k} value={k}>
                  {k === 1 ? 'Fit' : k === 1 / fit ? '1:1' : Math.round(k * 100) + '%'}
                </option>
              ))}
            </select>
            <Icon name="ChevronDown" size={11} />
          </label>
          <div className={g.extra}>
            <Q
              icon="Grid3X3"
              label="Composition guides"
              active={v.grid}
              onClick={() => proof({ grid: !v.grid })}
            />
            <Q
              icon="Grid2X2"
              label="Transparency grid"
              active={v.checker}
              onClick={() => proof({ checker: !v.checker })}
            />
          </div>
          <Q
            label={v.full ? 'Restore editing panels' : 'Maximize edit viewer'}
            icon={v.full ? 'Minimize2' : 'Maximize2'}
            size={14}
            onClick={() => proof({ full: !v.full })}
          />
        </div>
      </div>
      {createPortal(
        <div data-compare={v.mode} className={g.proof} data-checker={v.checker}>
          <Scope clip={video?.id} />
        </div>,
        paper
      )}
    </>
  );
}
