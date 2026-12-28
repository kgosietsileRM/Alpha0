import { useMemo, type PointerEvent } from 'react';
import { Icon, styleVars, tip, cx } from '@/components/controls';
import type { Layer, Scene } from '@/model/types';
import { prop } from '@/model/tracks';
import { rawValue, val } from '@/model/interpolate';
import { clamp, rnd, copy } from '@/model/math';
import { L, scene, keyAt } from '@/state/access';
import { editor, useEditor, selectLayer, readUI } from '@/state/editor';
import { begin, commit, mutate } from '@/state/history';
import { paintPreview } from '@/engine/compositor';
import { go } from '@/engine/transport';
import { say } from '@/app/overlays';
import { gesture } from '@/app/gesture';
import { scrub, snapClip } from '@/reel/move';
import { laneId } from '@/reel/timing';
import { drivenPort } from '@/reel/routes';
import type { Unit } from '@/reel/types';
import { useLayout } from './prefs';
import {
  channelsFor,
  controls,
  shown,
  movePoint,
  ticks,
  setRows,
  HEIGHT,
  useAuto,
  automate,
  type Envelope,
} from './automation';
import { Q } from './Shell';
import a from './Automation.module.css';
import { Select } from '@/components/FormControls';
function readOnly(l: Layer, sc: Scene, c: Envelope) {
  const t = l.props[c.key];
  return !!(
    l.lock ||
    t?.bake ||
    t?.link ||
    t?.expr ||
    t?.control === 'fixed' ||
    (c.effect && c.param && drivenPort(sc, l, c.effect, c.param)) ||
    (l.reel?.react?.key === c.key && !l.reel.react.off)
  );
}
function remove(l: Layer, c: Envelope, f: number) {
  const t = L(l.id)?.props[c.key];
  if (!t) return;
  mutate(() => {
    const key = t.keys.find((k) => k.f === f);
    if (key && t.keys.length === 1) t.v = key.v;
    t.keys = t.keys.filter((k) => k.f !== f);
  });
}
export function togglePoint(l: Layer, sc: Scene, c: Envelope, f: number) {
  const target = L(l.id);
  if (!target || readOnly(l, sc, c)) return;
  if (keyAt(l, c.key, f)) remove(l, c, f);
  else if (f >= l.in && f < l.out)
    mutate(() => movePoint(target, c, undefined, f, val(target, c.key, f, scene()), sc.n));
  else say('Move the playhead inside the clip', 'Info');
}
function Points({ clip: l, channel: c, sc, px }: { clip: Layer; channel: Envelope; sc: Scene; px?: number }) {
  const f = useEditor((s) => s.ui.frame),
    on = readOnly(l, sc, c),
    t = l.props[c.key];
  const first = l.in,
    last = Math.min(l.out, sc.n) - 1,
    len = Math.max(1, last - first + 1);
  const y = (v: number) => 90 - 80 * clamp((v - c.min) / (c.max - c.min), 0, 1);
  const value = (v: number) => c.min + (c.max - c.min) * clamp((0.9 - v) / 0.8, 0, 1);
  const keys = useMemo(() => (t?.keys ?? []).filter((k) => k.f >= first && k.f <= last), [t, first, last]);
  const xy = useMemo(() => {
    const samples = new Set<number>([0, len]);
    for (const k of keys) {
      samples.add(k.f - first);
      samples.add(Math.max(0, k.f - first - 0.01));
    }
    for (let i = 0, n = Math.min(len, 340); i < n; i++) samples.add((i * len) / n);
    return [...samples]
      .sort((a, b) => a - b)
      .map((x) => `${rnd((1000 * x) / len, 2)},${rnd(y(t ? rawValue(t, x + first) : c.initial), 2)}`)
      .join(' ');
  }, [keys, first, len, t, c.initial, c.min, c.max]);
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect(),
      scale = rect.width / len;
    const node = (e.target as HTMLElement).closest<HTMLElement>('[data-point]');
    const old = node ? Number(node.dataset.point) : undefined;
    e.preventDefault();
    e.stopPropagation();
    if (l.id !== readUI().sel[0]) selectLayer(l.id);
    if (on || (e.shiftKey && old === undefined)) {
      scrubAt(e, first, scale);
      return;
    }
    if (e.altKey && old !== undefined) {
      remove(l, c, old);
      return;
    }
    const target = L(l.id);
    if (!target) return;
    const before = readUI().frame;
    const initial = old !== undefined ? keyAt(target, c.key, old) : undefined;
    const at = (clientX: number, clientY: number, alt = false, lock = false) => {
      const x = first + (clientX - rect.left) / scale;
      const frame = clamp(
        old !== undefined && lock ? old : alt ? Math.round(x) : snapClip(sc, x, scale, target),
        first,
        last
      );
      const v = value((clientY - rect.top) / rect.height);
      return { frame, v };
    };
    const start = at(e.clientX, e.clientY, e.altKey);
    if (initial && !editor().playing) go(initial.f, false);
    let source: ReturnType<typeof prop>['keys'] | undefined;
    const change = (frame: number, v: number) => {
      if (!source) {
        begin();
        source = copy(prop(target, c.key).keys);
      }
      prop(target, c.key).keys = copy(source);
      movePoint(target, c, old, frame, v, sc.n);
      if (!editor().playing) editor().setFrame(frame);
      paintPreview(true);
    };
    gesture(
      e.nativeEvent,
      (dx, dy, ev) => {
        const p = at(ev.clientX, ev.clientY, ev.altKey, ev.shiftKey);
        const keepTime = !!initial && Math.abs(dx) < 2;
        change(
          keepTime ? initial.f : p.frame,
          initial
            ? ev.ctrlKey || ev.metaKey
              ? initial.v
              : initial.v - (dy / (rect.height * 0.8)) * (c.max - c.min)
            : p.v
        );
      },
      (did) => {
        if (!did && !node) change(start.frame, start.v);
        if (source) commit();
      },
      'crosshair',
      2,
      () => {
        if (source) editor().cancelEdit();
        if (!editor().playing) go(before, false);
        paintPreview(true);
      }
    );
  }
  const marks =
    keys.length > 800 ? keys.filter((k, i) => k.f === f || !(i % Math.ceil(keys.length / 800))) : keys;
  return (
    <div
      className={a.curve}
      data-automation={c.key}
      data-clip-key={l.id}
      data-readonly={on}
      style={styleVars({
        '--ink': c.color,
        left: px ? first * px : 0,
        width: px ? Math.max(3, len * px) : '100%',
      })}
      onPointerDown={down}
    >
      <svg preserveAspectRatio="none" viewBox="0 0 1000 100" aria-hidden="true">
        <polygon points={'0,100 ' + xy + ' 1000,100'} fill="currentColor" fillOpacity=".08" />
        <polyline
          points={xy}
          vectorEffect="non-scaling-stroke"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
        />
      </svg>
      <div className={a.zero} style={{ top: y(c.initial) + '%' }} />
      {marks.map((k) => (
        <button
          type="button"
          key={k.f}
          data-point={k.f}
          aria-pressed={f === k.f}
          className={a.point}
          style={{ left: ((k.f - first) / len) * 100 + '%', top: y(k.v) + '%' }}
          {...tip(
            c.short +
              ' · ' +
              k.f +
              'f · ' +
              rnd(k.v, 3) +
              c.unit +
              '|Drag · Shift locks time · Ctrl locks value · Alt removes'
          )}
          onClick={(e) => {
            if (!e.detail) go(k.f, false);
          }}
          onKeyDown={(e) => {
            if (on) {
              if (['Delete', 'Backspace'].includes(e.key)) {
                e.preventDefault();
                e.stopPropagation();
              }
              return;
            }
            if (['Delete', 'Backspace'].includes(e.key)) {
              e.preventDefault();
              e.stopPropagation();
              remove(l, c, k.f);
              return;
            }
            const i = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(e.key);
            if (i < 0) return;
            e.stopPropagation();
            e.preventDefault();
            const next = clamp(k.f + (i === 0 ? -1 : i === 1 ? 1 : 0), first, last);
            const layer = L(l.id);
            if (layer)
              mutate(() =>
                movePoint(layer, c, k.f, next, k.v + (i === 2 ? 1 : i === 3 ? -1 : 0) * c.step, sc.n)
              );
            const lane = e.currentTarget.closest('[data-automation]');
            if (!editor().playing) go(next, false);
            if (next !== k.f)
              requestAnimationFrame(() =>
                lane
                  ?.querySelector<HTMLButtonElement>(`[data-point="${next}"]`)
                  ?.focus({ preventScroll: true })
              );
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!on) remove(l, c, k.f);
          }}
        />
      ))}
      {on && (
        <span className={a.readonly}>
          <Icon name="Lock" size={12} /> {l.lock ? 'Locked' : 'Driven'}
        </span>
      )}
      {!px && f >= first && f <= last && (
        <i className={a.now} style={{ left: ((f - first) / len) * 100 + '%' }} />
      )}
    </div>
  );
}
function scrubAt(e: PointerEvent, first: number, px: number) {
  const x = e.currentTarget.getBoundingClientRect().left;
  function run(pxX: number) {
    go(first + Math.floor((pxX - x) / px), false);
  }
  run(e.clientX);
  gesture(e.nativeEvent, (_x, _y, ev) => run(ev.clientX), undefined, 'ew-resize', 1);
}
const easing = ['Linear', 'Hold', 'Ease In', 'Ease Out', 'Ease In Out', 'Spring', 'Bounce'];
function Tools({ l, sc, c, short }: { l: Layer; sc: Scene; c: Envelope; short?: boolean }) {
  const f = useEditor((s) => s.ui.frame),
    keys = l.props[c.key]?.keys ?? [],
    hit = keyAt(l, c.key, f),
    disabled = readOnly(l, sc, c);
  const prev = keys.filter((k) => k.f < f).at(-1),
    next = keys.find((k) => k.f > f);
  return (
    <div className={a.keys}>
      <Q
        icon="ChevronLeft"
        label={'Previous ' + c.short + ' key'}
        disabled={!prev}
        onClick={() => prev && go(prev.f, false)}
      />
      <Q
        icon={hit ? 'DiamondMinus' : 'DiamondPlus'}
        label={(hit ? 'Remove ' : 'Insert ') + c.short + ' automation key'}
        active={!!hit}
        disabled={disabled}
        onClick={() => togglePoint(l, sc, c, f)}
      />
      <Q
        icon="ChevronRight"
        label={'Next ' + c.short + ' key'}
        disabled={!next}
        onClick={() => next && go(next.f, false)}
      />
      {!short && (
        <Select
          className={a.fieldSelect}
          ariaLabel="Key interpolation"
          value={hit?.e ?? ''}
          disabled={disabled || !hit}
          onChange={(v) => {
            const target = L(l.id),
              point = target && keyAt(target, c.key, f);
            if (point)
              mutate(() => {
                point.e = v;
                delete point.b;
              });
          }}
          options={[
            { value: '', label: 'Ease', disabled: true },
            ...(hit && !easing.includes(hit.e) ? [hit.e, ...easing] : easing).map((e) => ({
              value: e,
              label: e,
            })),
          ]}
        />
      )}
    </div>
  );
}
export function FxCurve({ l, u, sc }: { l: Layer; u: Unit; sc: Scene }) {
  const f = useEditor((s) => s.ui.frame),
    property = useAuto((st) => st.property),
    list = controls(u),
    c = list.find((p) => p.key === property) ?? list[0],
    keys = l.props[c.key]?.keys.length ?? 0;
  const guides = useLayout((s) => s.guides),
    { tempo, origin } = useAuto();
  const len = Math.max(1, l.out - l.in);
  return (
    <div className={a.chart}>
      <div className={a.heading}>
        <Icon name="ChartSpline" size={15} />
        <b>Keyframes</b>
        <span>
          {keys} {keys === 1 ? 'key' : 'keys'}
        </span>
        <span className="flex" />
        <output>
          {rnd(val(l, c.key, f, sc), 3)} {c.unit}
        </output>
      </div>
      <div className={a.picker}>
        <Select
          className={a.fieldSelect}
          ariaLabel="Automate parameter"
          value={c.key}
          onChange={(v) => automate({ property: v })}
          options={list.map((p) => ({
            value: p.key,
            label: p.short + (l.props[p.key]?.keys.length ? ' ◆' : ''),
          }))}
        />
        <Tools l={l} c={c} sc={sc} />
      </div>
      <div className={a.wrap}>
        <div
          className={a.ruler}
          aria-label="Scrub effect range"
          onPointerDown={(e) => scrubAt(e, l.in, e.currentTarget.clientWidth / len)}
        >
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i}>{l.in + Math.round((i * (len - 1)) / 4)}f</span>
          ))}
        </div>
        <div className={a.plot}>
          <Points clip={l} channel={c} sc={sc} />
          {guides &&
            [...sc.markers.map((m) => m.f), ...ticks(sc, tempo, origin)]
              .filter((k) => k >= l.in && k < l.out)
              .map((k, i) => <i key={i} style={{ left: ((k - l.in) / len) * 100 + '%' }} />)}
        </div>
      </div>
      <small>Click to add · Drag to adjust · Alt-click to remove</small>
    </div>
  );
}
export function ToggleLane({ clip: l, sc }: { clip: Layer; sc: Scene }) {
  const id = laneId(l),
    state = useAuto(),
    rows = shown(sc, id, l, state)?.rows ?? [];
  return (
    <button
      type="button"
      className={a.toggle}
      data-auto-toggle={id}
      aria-pressed={rows.length > 0}
      {...tip((rows.length ? 'Hide' : 'Show') + ' automation · ' + l.name)}
      onClick={(e) => {
        e.stopPropagation();
        selectLayer(l.id);
        setRows(id, rows.length ? [] : [channelsFor(l)[0].key]);
        if (!rows.length)
          requestAnimationFrame(() =>
            document
              .querySelector<HTMLElement>(`[data-envelope-row="${CSS.escape(id)}"]`)
              ?.scrollIntoView({ block: 'nearest' })
          );
      }}
    >
      <Icon name="ChartSpline" size={14} />
    </button>
  );
}
export function Envelopes({
  data,
  sc,
  px,
}: {
  data: NonNullable<ReturnType<typeof shown>>;
  sc: Scene;
  px: number;
}) {
  const { clip: l, rows, list } = data,
    id = laneId(l),
    next = list.find((c) => !rows.includes(c));
  const replace = (old: Envelope, key: string) =>
    setRows(
      id,
      rows.map((c) => (c === old ? key : c.key))
    );
  return rows.map((c, i) => (
    <div
      key={c.key}
      data-envelope-row={id}
      className={a.row}
      style={styleVars({ height: HEIGHT, '--ink': c.color })}
    >
      <div className={a.controls}>
        <div>
          <b {...tip(l.name)}>{l.name}</b>
          {i === 0 && next && (
            <Q
              label="Add automation lane"
              icon="Plus"
              size={13}
              onClick={() =>
                setRows(
                  id,
                  [...rows, next].map((k) => k.key)
                )
              }
            />
          )}
          <Q
            icon="X"
            size={13}
            label={'Close ' + c.short + ' lane'}
            onClick={() =>
              setRows(
                id,
                rows.filter((k) => k !== c).map((k) => k.key)
              )
            }
          />
        </div>
        <Select
          className={a.fieldSelect}
          ariaLabel={'Track automation ' + (i + 1)}
          value={c.key}
          onChange={(v) => replace(c, v)}
          options={list.map((p) => ({
            value: p.key,
            label: p.title,
            disabled: rows.includes(p) && c !== p,
          }))}
        />
        <Tools c={c} l={l} sc={sc} short />
      </div>
      <div className={cx(a.plot, a.lane)} onPointerDown={(e) => scrub(e, px)}>
        <Points clip={l} channel={c} sc={sc} px={px} />
      </div>
    </div>
  ));
}
