import { describe, it, expect } from 'vitest';
import { makeLayer, newProject } from '@/model/factory';
import {
  arrange,
  choices,
  names,
  fresh,
  dropTarget,
  front,
  bounded,
  cleanWorkspace,
  standardFloat,
  profiles,
} from '@/desk/layout';
import { preferences } from '@/desk/prefs';
import { isolateChannel } from '@/desk/proof';
import { channelsFor, controls, movePoint, nearestBeat, quantize, shown, ticks } from '@/desk/automation';
import { newUnit, fxKey } from '@/reel/specs';
import { branches, buildPath, routeOutput } from '@/reel/routes';
import { laneId } from '@/reel/timing';

describe('Edit workspace layout', () => {
  it.each(names)('%s has a usable viewer, disjoint docks and a compact fallback', (room) => {
    const l = fresh(room);
    for (const size of [
      { w: 1920, h: 1040 },
      { w: 880, h: 370 },
      { w: 980, h: 558 },
      { w: 1440, h: 810 },
    ]) {
      for (const expanded of [true, false]) {
        const q = arrange(room, { ...l, expanded, left: 950, right: 950 }, size);
        expect(q.mobile).toBe(false);
        expect(q.viewer.w).toBeGreaterThanOrEqual(375);
        expect(q.viewer.h).toBeGreaterThan(78);
        expect(q.boxes.left.w + q.viewer.w + q.boxes.right.w).toBeLessThanOrEqual(size.w);
        expect(q.boxes.lower.y + q.boxes.lower.h + q.strip.h).toBe(size.h);
        expect(q.boxes.lower.w).toBe(size.w);
        expect(q.boxes.right.h).toBeLessThanOrEqual(q.boxes.lower.y);
        expect(choices(room).filter(q.get)).toHaveLength(3);
      }
    }
    for (const size of [
      { w: 355, h: 672 },
      { w: 610, h: 710 },
      { w: 1024, h: 289 },
    ]) {
      const q = arrange(room, l, size);
      expect(q.mobile).toBe(true);
      const primary = q.get(profiles[room].lower[0])!;
      if (size.w > size.h) {
        expect(q.viewer.h).toBe(q.area);
        expect(primary.x).toBeGreaterThan(q.viewer.w);
        expect(primary.w + primary.x).toBe(size.w);
        expect(primary.y).toBe(0);
      } else expect(primary).toMatchObject({ x: 0, w: size.w });
      expect(choices(room).filter(q.get)).toHaveLength(1);
      for (const tab of q.phoneTabs) {
        expect(arrange(room, l, size, undefined, tab).get(tab)).toBeDefined();
        expect(arrange(room, l, size, tab).get(tab)).toMatchObject(size);
      }
    }
  });
  it('never loses a floated pane after a smaller screen or damaged saved state', () => {
    const l = cleanWorkspace({
      Cut: {
        pos: { clip: 'float', timeline: 'lobby', rack: 'left' },
        free: { clip: { x: 12650, y: 1599, w: 3500, h: 450 } },
        active: { left: 'clip' },
        left: -1,
        split: 0.99,
      },
    }).Cut;
    expect(l.pos).toMatchObject({ timeline: 'lower', clip: 'float' });
    expect(l.pos.rack).toBeUndefined();
    expect(l.left).toBe(0);
    expect(front('Cut', l, 'left')).toBe('media');
    expect(arrange('Cut', l, { w: 1000, h: 420 }).get('clip')).toEqual({ x: 0, y: 0, w: 1000, h: 420 });
    const s = { w: 884, h: 450 };
    const box = standardFloat('timeline', s, 13);
    expect(bounded(box, s)).toEqual(box);
    expect(box.x + box.w).toBeLessThanOrEqual(s.w);
    expect(box.y + box.h).toBeLessThanOrEqual(s.h);
  });
  it('docks near edges with the bottom drop zone taking priority over corners', () => {
    const rect = { w: 1400, h: 800 };
    expect(
      [
        [20, 50],
        [1340, 430],
        [786, 300],
        [12, 700],
      ].map(([x, y]) => dropTarget(x, y, rect))
    ).toEqual(['left', 'right', 'float', 'lower']);
  });
  it('isolates saved layouts and rejects bad local data without depending on a browser', () => {
    expect(preferences('bad JSON').rooms.Mixer).toEqual(fresh('Mixer'));
    const data = preferences(
      JSON.stringify({
        saved: [
          null,
          { label: 'x', tab: 'stray' },
          { label: '  Wide ', tab: 'Cut', rooms: { Cut: { left: 400 } } },
        ],
        name: 'Wide',
        pins: ['avKey', null],
        clips: [1],
        meter: 'not a style',
      })
    );
    expect(data.saved).toHaveLength(1);
    expect(data.saved[0].rooms.Cut.left).toBe(400);
    expect(data.name).toBe('Wide');
    expect(data.meter).toBe('wide');
    expect(data.pins).toEqual(['avKey']);
    expect(data.clips).toEqual([]);
    expect(data.rooms.Cut.left).toBe(0);
  });
});

describe('Edit automation and monitoring', () => {
  it('repositions an existing key once, retaining its easing and enforcing the exclusive out', () => {
    const sc = newProject().scenes.main,
      l = makeLayer('audio', 'Track', 'src', sc);
    l.in = 12;
    l.out = 38;
    l.offset = 143;
    const vol = channelsFor(l)[0];
    expect(vol.key).toBe('level');
    expect(movePoint(l, vol, undefined, 0, 60, sc.n)).toBe(12);
    movePoint(l, vol, undefined, 40, -100, sc.n);
    expect(l.props.level.keys.map((k) => [k.f, k.v])).toEqual([
      [12, 12],
      [37, -60],
    ]);
    l.props.level.keys[0].e = 'Hold';
    movePoint(l, vol, 12, 36.85, -7.73, sc.n);
    expect(l.props.level.keys).toMatchObject([{ f: 37, e: 'Hold', v: -7.5 }]);
    expect(movePoint(l, vol, 37, 38, -2.3, 34)).toBe(33);
    expect(l.props.level.keys).toHaveLength(1);
  });
  it('keeps insert automation on its owning clip, not the whole track', () => {
    const sc = newProject().scenes.main,
      l = makeLayer('video', 'One', 'first', sc),
      r = makeLayer('video', 'Two', 'second', sc);
    sc.layers.push(l, r);
    const u = newUnit('avGrade', l);
    l.reel = { lane: 'video', rack: [u], silent: true };
    l.out = 20;
    r.in = 20;
    r.reel = { lane: 'video' };
    const c = controls(u)[0];
    expect(c.key).toBe(fxKey(u, 'exposure'));
    expect(quantize(c, c.max + 4)).toBe(c.max);
    const state = { channels: { video: [c.key, 'opacity'] }, property: '', tempo: 0, origin: 0 };
    expect(shown(sc, laneId(l), l, state)?.rows.map((a) => a.key)).toEqual([c.key, 'opacity']);
    expect(shown(sc, laneId(r), r, state)?.rows.map((a) => a.key)).toEqual(['opacity']);
    expect(channelsFor(l).map((a) => a.key)).not.toContain('pan');
    expect(channelsFor(r)[1].key).toBe('pan');
  });
  it('snaps to a phase-aligned grid without accumulating frame rounding error', () => {
    expect(ticks({ fps: 24, n: 49 }, 120, 12)).toEqual([0, 12, 24, 36, 48]);
    expect(ticks({ fps: 24, n: 49 }, 120, 17)).toEqual([5, 17, 29, 41]);
    const sc = { fps: 29.97, n: 1000 };
    for (const f of ticks(sc, 137, 200)) expect(nearestBeat(sc, 137, 200, f)).toBe(f);
    expect(ticks(sc, 0, 0)).toEqual([]);
    expect(nearestBeat(sc, 0, 0, 90)).toBeUndefined();
    expect(ticks({ fps: 1, n: 500000 }, 460, 0).length).toBeLessThanOrEqual(4096);
  });
  it('isolates channel samples without changing unfiltered RGB', () => {
    const raw = new Uint8ClampedArray([255, 0, 0, 0, 175, 128, 66, 47]);
    const r = raw.slice();
    isolateChannel(r, 'RGB');
    expect(r).toEqual(raw);
    for (const [k, v] of [
      ['Alpha', [0, 47]],
      ['G', [0, 128]],
      ['Luma', [54, 134]],
    ] as const) {
      const a = raw.slice();
      isolateChannel(a, k);
      expect([...a]).toEqual(v.flatMap((n) => [n, n, n, 255]));
    }
  });
  it('can open an empty clip graph, then attach, reorder and remove processors without routing twice', () => {
    const sc = newProject().scenes.main,
      l = makeLayer('video', 'One', 'src', sc);
    sc.layers.push(l);
    expect(buildPath(sc, l, 'image', true)).toBeUndefined();
    const p = buildPath(sc, l, 'image', true, true)!;
    const branch = () => branches(sc, l, 'image')[0];
    expect(branch().items).toHaveLength(2);
    expect(branch().live).toBe(false);
    routeOutput(sc, l, 'image', p, true);
    expect(branch().live).toBe(true);
    const a = newUnit('avGrain', l),
      b = newUnit('avGrade', l);
    l.reel = { rack: [a, b] };
    expect(buildPath(sc, l, 'image', true)).toBe(p);
    const g = branch().owner.nodeGraph;
    expect(g.nodes).toHaveLength(4);
    expect(g.links).toHaveLength(3);
    expect(branch().out!.x).toBe(900);
    const before = branch().items.find((n) => n.clipFx?.unit === a.id)!;
    before.y = 50;
    l.reel.rack = [b, a];
    buildPath(sc, l, 'image', true);
    expect(branch().tail.id).toBe(before.id);
    expect(branch().tail.y).toBe(50);
    expect(branch().live).toBe(true);
    l.reel.rack = [];
    buildPath(sc, l, 'image', true);
    expect(g.nodes).toHaveLength(2);
    expect(g.links).toHaveLength(1);
    expect(branch().live).toBe(true);
  });
});
