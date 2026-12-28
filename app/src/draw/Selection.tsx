import { cursorFor } from '@/app/cursors';
import { activeRegion, usePixel } from '@/art/pixel/surface';
import { pivotOf } from '@/art/transform';
import { corners } from '@/art/geometry';
import { selectionBounds } from '@/engine/compositor';
import { lockedArt } from '@/flat/context';
import { axes } from '@/ink/targets';
import { dist } from '@/ink/curves';
import { val } from '@/model/interpolate';
import { selectable } from './snap';
import type { Layer, Point } from '@/model/types';
import { selectScene, useView, useEditor } from '@/state/editor';
import { timelineVisible } from '@/state/view';
import { useContact } from './contact';
import { gripCursor, grips, gripNames, oppositeGrip } from './box';
import { multiBounds } from './multiTransform';
import s from './Selection.module.css';

/** Paused viewer chrome. Keep the boxes off both image canvases: sampling a
 * color, painting a mask, and drawing paths must see the underlying pixels.
 * The only targets in this SVG are small, explicit grips in Selection mode. */
export function Selection() {
  const ready = useEditor(
    (st) =>
      st.ready && !st.playing && st.ui.uiMode !== 'time' && !(st.ui.mode === 'edit' && timelineVisible(st.ui))
  );
  return ready ? <Frames /> : null;
}
function Frames() {
  const sc = useEditor(selectScene);
  const { sel, frame, z, turn, tool, pivot, rig, anchor, pixel } = useView((u) => ({
    sel: u.sel,
    frame: u.frame,
    z: u.fitScale * u.canvasZoom,
    turn: u.viewAngle,
    tool: u.tool,
    pivot: u.art.pivot,
    rig: !!u.rigLayer && u.rigLayer === u.sel[0],
    anchor: u.handles,
    pixel: u.artMode === 'pixel',
  }));
  const touch = useContact((x) => x.device === 'touch'),
    region = usePixel((x) => x.area);
  if (!z || !sel.length) return null;
  const solo = sc.layers.some((l) => l.solo && l.type !== 'audio' && l.type !== 'camera');
  const match = (l: Layer) => selectable(l, sc, frame, solo);
  const moving = tool === 'select' && !rig && !(pixel && region && activeRegion());
  const special = ['free', 'rotateArt', 'scaleArt', 'reflect', 'shear', 'perspSelect'].includes(tool);
  const byId = new Map(sc.layers.map((l) => [l.id, l]));
  const multi = sel.map((id) => byId.get(id)).filter((l): l is Layer => !!l && match(l));
  const groupBox =
    moving && multi.length > 1 && multi.every((l) => !l.space) ? multiBounds(multi, sc, frame) : undefined;
  return (
    <svg
      className={s.frames}
      aria-hidden="true"
      data-selection-frames=""
      viewBox={`0 0 ${sc.w * z} ${sc.h * z}`}
      preserveAspectRatio="none"
    >
      {sel.map((id, i) => {
        const l = byId.get(id);
        if (!l || !match(l)) return null;
        const axes2 = axes(l, sc);
        if (!axes2) return null;
        const to = (q: Point): Point => {
          const [x, y] = axes2.to(q);
          return [x * z, y * z];
        };
        const pts =
          i === 0 && groupBox
            ? groupBox.map(([x, y]): Point => [x * z, y * z])
            : (l.plane?.corners || corners(selectionBounds(l, sc, frame))).map(to);
        if (!pts.every(([x, y]) => Number.isFinite(x + y))) return null;
        const primary = i === 0,
          locked = lockedArt(sc, l),
          active = primary && moving && !locked && !l.space;
        const pivotPoint =
          groupBox && i === 0
            ? ([(pts[0][0] + pts[2][0]) / 2, (pts[0][1] + pts[2][1]) / 2] as Point)
            : to(
                special
                  ? pivot?.id === id
                    ? pivot.p
                    : pivotOf(l)
                  : [val(l, 'ax', frame, sc), val(l, 'ay', frame, sc)]
              );
        const g = grips(pts, 1),
          [x, y] = pivotPoint;
        const path = `M${pts.join(' ')}Z` + (active ? ` M${g[4]} L${g[8]}` : '');
        const r = touch ? 4.6 : 3.25;
        return (
          <g
            key={id}
            data-transform-box={id}
            data-primary={primary}
            data-locked={locked || undefined}
            data-active={active || undefined}
            className={s.frame}
            opacity={primary ? (moving || special ? 1 : 0.79) : 0.86}
          >
            <path className={s.under} d={path} />
            <path className={s.line} d={path} />
            {l.type === 'bone' && (
              <path
                d={`M${to([0, 0])} L${to([val(l, 'tip', frame, sc), 0])}`}
                stroke="currentColor"
                strokeWidth="5"
              />
            )}
            {primary && (
              <>
                {active &&
                  g.map(([a, b], j) => {
                    const opposite = g[oppositeGrip(j)];
                    const side = j >= 4 && j < 8;
                    if (side && dist(pts[j - 4], pts[(j - 3) % 4]) < r * 8) return null;
                    const handle = j === 8;
                    const size = handle
                      ? touch
                        ? 14
                        : 9
                      : Math.max(r + 1, Math.min(touch ? 14 : 8, dist(g[j], opposite) * 0.22));
                    const v = side ? r - 0.65 : r;
                    return (
                      <g
                        key={j}
                        transform={`translate(${a},${b})`}
                        data-grip={gripNames[j]}
                        className={s.grip}
                      >
                        {handle ? (
                          <circle r={r + 1} />
                        ) : (
                          <rect x={-v} y={-v} width={v * 2} height={v * 2} rx={0.85} />
                        )}
                        {active && (
                          <rect
                            className={s.hit}
                            x={-size}
                            y={-size}
                            width={size * 2}
                            height={size * 2}
                            data-transform-handle={j}
                            style={{ cursor: cursorFor(gripCursor(j, opposite, g[j], turn)) }}
                          />
                        )}
                      </g>
                    );
                  })}
                {Number.isFinite(x + y) && (
                  <g transform={`translate(${x},${y})`} data-grip="pivot" className={s.axis}>
                    <circle r={anchor ? 6 : 4.25} />
                    <path d="M-7 0h5M2 0h5M0 -7v5M0 2v5" />
                    {active && anchor && !groupBox && (
                      <circle
                        className={s.hit}
                        r={touch ? 12 : 8}
                        data-transform-handle="9"
                        style={{ cursor: cursorFor('move') }}
                      />
                    )}
                  </g>
                )}
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}
