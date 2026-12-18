import { useState, useRef, type MouseEvent, type PointerEvent } from 'react';
import { gesture } from '@/app/gesture';
import { nodeButtons, useConfig } from '@/studio/settings';
import { closePop, say } from '@/app/overlays';
import { cx } from '@/components/controls';
import { type XY } from './layout';
import { insideBox, insertRelay, intersected, type Region } from './network';
import type { PageMap } from './appearance';
import type { boardCommands, BoardTool, frameRects } from './Board';
import type { wrangler } from './Wrangler';
import type { GraphNode, NodeGraph } from './types';
import s from './NodeEditor.module.css';

type Stroke = 'Draw' | 'Cut' | 'Reroute' | 'Link' | 'Mix';
interface Input {
  tool: BoardTool;
  setTool: (tool: BoardTool) => void;
  g: NodeGraph;
  locked: boolean;
  nodes: GraphNode[];
  frames: ReturnType<typeof frameRects>;
  select: (ids: string[]) => void;
  selection: string[];
  point: (x: number, y: number) => XY;
  pan: (e: PointerEvent, finish: (moved: boolean) => void, cancel: () => void) => void;
  pages: PageMap;
  board: ReturnType<typeof boardCommands>;
  wrangle: ReturnType<typeof wrangler>;
  addMenu: (at: XY, pos: XY) => void;
  cancel: () => void;
}
/** Some browsers send contextmenu on press and some on release. Own the
 * secondary button for a grid gesture and dispatch the plain click once,
 * on pointerup. Regular clicks on cards, ports and wires stay native. */
export function useBoardInput({
  tool,
  setTool,
  g,
  locked,
  nodes,
  frames,
  select,
  selection,
  point,
  pan,
  pages,
  board,
  wrangle,
  addMenu,
  cancel,
}: Input) {
  const [rect, box] = useState<Region & { inside: boolean }>(),
    [stroke, draw] = useState<{ type: Stroke; path: XY[] }>();
  const buttons = useConfig((st) => nodeButtons(st.values));
  const suppress = useRef(0);
  function context(e: MouseEvent) {
    if (Date.now() < suppress.current) {
      e.stopPropagation();
      e.preventDefault();
    }
  }
  function start(e: PointerEvent) {
    suppress.current = 0;
    const left = e.button === 0,
      middle = e.button === 1,
      right = e.button === 2;
    if (!left && !middle && !right) return;
    const el = e.target as Element,
      canvas = e.currentTarget as HTMLElement;
    const mod = e.ctrlKey || e.metaKey;
    if (el.closest('[data-board-control]') && !(left && tool === 'Draw' && el.closest('[data-sketch]')))
      return;
    const card = el.closest<HTMLElement>('[data-node]'),
      n = card && nodes.find((t) => t.id === card.dataset.node);
    const pos = { x: e.clientX, y: e.clientY },
      at = point(pos.x, pos.y);
    const capture = () => {
      e.preventDefault();
      e.stopPropagation();
      closePop();
      cancel();
      canvas.focus({ preventScroll: true });
      if (right) suppress.current = Infinity;
    };
    if (left && mod && e.shiftKey && n) {
      capture();
      wrangle.preview(n);
      return;
    }
    if (left && tool === 'Note') {
      capture();
      setTool('Navigate');
      board.note(at, undefined, n ?? undefined);
      return;
    }
    if (right && el.closest('[data-socket]') && !e.altKey && !mod && !e.shiftKey) return;
    const startWire = el.closest<SVGGElement>('[data-wire]')?.dataset.wire;
    const special: Stroke | undefined = right
      ? n && e.altKey
        ? 'Link'
        : n && mod && e.shiftKey
          ? 'Mix'
          : mod
            ? 'Cut'
            : e.shiftKey && startWire
              ? 'Reroute'
              : undefined
      : left && (tool === 'Cut' || tool === 'Draw' || tool === 'Reroute')
        ? tool
        : undefined;
    // Only blank space takes the configured drags. A card, header, socket
    // or wire keeps its own gestures. Middle-drag can pan over cards too.
    const blank = el === canvas || el.matches('[data-frame-group]:not([data-folded])');
    if (!special && !middle && (!blank || (right && e.altKey))) return;
    capture();
    const end = () => {
      suppress.current = right ? Date.now() + 400 : 0;
      box(undefined);
      draw(undefined);
    };
    if (special) {
      if (locked) {
        end();
        say('Unlock this graph first', 'Lock');
        return;
      }
      const trail = [at];
      const append = (p: XY) => {
        if (trail.length >= 1500)
          trail.splice(1, trail.length - 2, ...trail.slice(1, -1).filter((_, j) => j % 2 === 0));
        trail.push(p);
      };
      gesture(
        e.nativeEvent,
        (_, __, ev) => {
          const p = point(ev.clientX, ev.clientY);
          if (special === 'Link' || special === 'Mix') trail[1] = p;
          else append(p);
          draw({ type: special, path: [...trail] });
        },
        (did, ev) => {
          end();
          if (!did) return;
          if (special === 'Draw') return board.ink(trail);
          if (special === 'Mix' || special === 'Link') {
            const id = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-node]')
              ?.dataset.node;
            const b = nodes.find((t) => t.id === id);
            if (!n || !b || b.id === n.id) return say('Drag between two different nodes', 'Info');
            if (special === 'Link')
              wrangle.lazy({ x: ev.clientX, y: ev.clientY }, n, b, e.shiftKey || ev.shiftKey);
            else wrangle.mix([n, b]);
            return;
          }
          const hits = intersected(canvas, trail, g, special === 'Reroute' ? startWire : undefined);
          if (!hits.length) return say('Draw across a cable', 'Info');
          wrangle.work((next) => {
            if (special === 'Reroute') return hits.map(({ wire, at }) => insertRelay(next, wire, at));
            next.links = next.links.filter(
              (w) => !hits.some((h) => h.wire.to === w.to && h.wire.input === w.input)
            );
          });
        },
        special === 'Cut'
          ? 'razor'
          : special === 'Reroute'
            ? 'reroute'
            : special === 'Draw'
              ? 'brush'
              : special === 'Mix'
                ? 'mix'
                : 'connect',
        special === 'Draw' ? 1 : 3,
        end,
        true
      );
      return;
    }
    // The preference swaps drags, not clicks. A touch swipe still pans;
    // Box select explicitly enables a primary drag even on a touch screen.
    const finish = (moved: boolean) => {
      end();
      if (moved) return;
      if (right) addMenu(pos, at);
      else if (left) select([]);
    };
    const marquee =
      (left && tool === 'Box') ||
      (e.pointerType !== 'touch' && !e.altKey && !mod && (buttons.select === 'Left' ? left : right));
    if (!marquee) return pan(e, finish, end);
    const pool = nodes.filter((n) => !frames.folded.has(n.id));
    gesture(
      e.nativeEvent,
      (dx, _, ev) => {
        const b = point(ev.clientX, ev.clientY);
        const r = {
          x: Math.min(at.x, b.x),
          y: Math.min(at.y, b.y),
          width: Math.abs(at.x - b.x),
          height: Math.abs(at.y - b.y),
          inside: dx > 0,
        };
        box(r);
        const ids = insideBox(pool, r, r.inside, pages);
        for (const { rect: t, f } of frames.groups)
          if (f.folded) {
            const found = r.inside
              ? t.x >= r.x && t.y >= r.y && t.x + t.width <= r.x + r.width && t.y + t.height <= r.y + r.height
              : t.x <= r.x + r.width &&
                t.y <= r.y + r.height &&
                t.x + t.width >= r.x &&
                t.y + t.height >= r.y;
            if (found) ids.push(...f.members);
          }
        select(e.shiftKey || ev.shiftKey ? [...new Set([...selection, ...ids])] : ids);
      },
      finish,
      'box-select',
      3,
      () => {
        end();
        select(selection);
      },
      true
    );
  }
  const overlay = (
    <>
      {rect && (
        <div
          data-marquee={rect.inside ? 'contained' : 'crossing'}
          className={cx(s.marquee, !rect.inside && s.crossing)}
          style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}
        />
      )}
      {stroke && (
        <svg className={s.inkStroke} width="1" height="1">
          <polyline
            fill="none"
            vectorEffect="non-scaling-stroke"
            stroke={
              stroke.type === 'Draw'
                ? '#ffcb75'
                : stroke.type === 'Cut'
                  ? '#ff8a7a'
                  : stroke.type === 'Mix'
                    ? '#c3a4ff'
                    : '#76e6cb'
            }
            strokeWidth={stroke.type === 'Draw' ? 3 : 2}
            strokeDasharray={stroke.type === 'Draw' ? undefined : '5 3'}
            points={stroke.path.map((p) => p.x + ',' + p.y).join(' ')}
          />
        </svg>
      )}
    </>
  );
  const hint = rect
    ? (rect.inside ? 'Enclosed only' : 'Touch or enclose') + ' · ' + selection.length
    : (stroke?.type ?? (tool !== 'Navigate' ? tool + ' · Esc to finish' : undefined));
  return { context, start, overlay, hint, buttons };
}
