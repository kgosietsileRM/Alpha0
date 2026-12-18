import { beforeEach, describe, expect, it, vi } from 'vitest';
const st = vi.hoisted(() => ({
  move: undefined as undefined | ((dx: number, dy: number, e: PointerEvent, first: boolean) => void),
  end: undefined as undefined | ((changed: boolean) => void),
  begin: vi.fn(),
  commit: vi.fn(),
  say: vi.fn(),
}));
vi.mock('@/app/gesture', () => ({
  gesture: (_e: unknown, move: typeof st.move, end: typeof st.end) => {
    st.move = move;
    st.end = end;
  },
}));
vi.mock('@/app/overlays', () => ({ say: st.say }));
vi.mock('@/engine/compositor', () => ({
  objectMatrix: (l: any) => ({ a: 1, b: 0, c: 0, d: 1, e: l.props.x, f: l.props.y }),
  dragBasis: () => ({ a: 1, b: 0, c: 0, d: 1 }),
  selectionBounds: () => [-10, -10, 20, 20],
  paintPreview: vi.fn(),
}));
vi.mock('@/flat/context', () => ({ lockedArt: () => false }));
vi.mock('@/ink/input', () => ({ cancelInk: vi.fn() }));
vi.mock('@/model/interpolate', () => ({ val: (l: any, k: string) => l.props[k] ?? 0 }));
vi.mock('@/state/access', () => ({
  scene: () => ({}),
  setValue: (l: any, k: string, v: number) => {
    l.props[k] = v;
  },
}));
vi.mock('@/state/channels', () => ({ writable: () => true }));
vi.mock('@/state/editor', () => ({ readUI: () => ({ frame: 0 }) }));
vi.mock('@/state/history', () => ({ begin: st.begin, commit: st.commit }));
vi.mock('@/draw/snap', () => ({ moveTargets: (layers: unknown[]) => ({ roots: layers }) }));
vi.mock('@/draw/contact', () => ({
  shiftOn: (e: PointerEvent) => !!e.shiftKey,
  altOn: (e: PointerEvent) => !!e.altKey,
}));
import { multiTransformGrip } from '@/draw/multiTransform';
import type { Layer } from '@/model/types';
const layer = (x: number) =>
  ({ props: { x, y: 0, ax: 0, ay: 0, sx: 100, sy: 100, rot: 0 } }) as unknown as Layer;
const event = (x: number, y: number) => ({ x, y, shiftKey: false, altKey: false }) as unknown as PointerEvent;
const at = (e: PointerEvent) => e as unknown as DOMPoint;

describe('shared selection transforms', () => {
  beforeEach(() => {
    st.move = undefined;
    st.end = undefined;
    st.begin.mockReset();
    st.commit.mockReset();
  });
  it('scales all selected objects around the opposite shared corner', () => {
    const a = layer(0),
      b = layer(100);
    multiTransformGrip(event(110, 10), 2, at, [a, b]);
    st.move!(120, 20, event(230, 30), true);
    st.end!(true);
    expect(a.props.sx).toBeCloseTo(200);
    expect(b.props.sy).toBeCloseTo(200);
    expect(a.props.x).toBeCloseTo(10);
    expect(b.props.x).toBeCloseTo(210);
    expect(a.props.y).toBeCloseTo(10);
    expect(st.commit).toHaveBeenCalledOnce();
  });
  it('rotates all selected objects around the shared center', () => {
    const a = layer(0),
      b = layer(100);
    multiTransformGrip(event(50, -34), 8, at, [a, b]);
    st.move!(34, 34, event(84, 0), true);
    expect(a.props.x).toBeCloseTo(50);
    expect(a.props.y).toBeCloseTo(-50);
    expect(b.props.x).toBeCloseTo(50);
    expect(b.props.y).toBeCloseTo(50);
    expect(a.props.rot).toBeCloseTo(90);
    expect(b.props.rot).toBeCloseTo(90);
  });
});
