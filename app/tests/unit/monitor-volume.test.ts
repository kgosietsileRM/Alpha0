import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({
  ui: { mute: false, volume: 0.5 },
  gain: { gain: { value: 0.5 } },
  show: vi.fn(),
}));
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: () => [false, state.show],
  useRef: (value: unknown) => ({ current: value }),
  useEffect: () => {},
}));
vi.mock('@/components/controls', () => ({ Icon: () => null, tip: () => ({}) }));
vi.mock('@/engine/audio', () => ({ audioGain: state.gain }));
vi.mock('@/state/editor', () => ({
  readUI: () => state.ui,
  patchUI: (next: Partial<typeof state.ui>) => Object.assign(state.ui, next),
  useEditor: (selector: (s: { ui: typeof state.ui }) => unknown) => selector({ ui: state.ui }),
}));
import { MonitorVolume } from '@/timeline/MonitorVolume';

describe('timeline monitor volume', () => {
  beforeEach(() => {
    state.ui.mute = false;
    state.ui.volume = 0.5;
    state.gain.gain.value = 0.5;
    state.show.mockClear();
  });
  it('mutes on press, reveals the slider on drag, and restores audio on release', () => {
    const root = MonitorVolume() as any;
    const button = root.props.children[0].props;
    button.onPointerDown({
      button: 0,
      pointerId: 1,
      clientX: 100,
      currentTarget: { setPointerCapture: vi.fn() },
      preventDefault: vi.fn(),
    });
    expect(state.ui.mute).toBe(true);
    expect(state.gain.gain.value).toBe(0);
    expect(state.show).toHaveBeenCalledWith(true);
    button.onPointerMove({ pointerId: 1, clientX: 135 });
    expect(state.ui.volume).toBe(0.75);
    expect(state.show).toHaveBeenCalledWith(true);
    button.onPointerUp({ pointerId: 1 });
    expect(state.ui.mute).toBe(false);
    expect(state.gain.gain.value).toBe(0.75);
    expect(state.show).toHaveBeenLastCalledWith(false);
  });
  it('keeps an existing mute on release and restores after cancellation', () => {
    state.ui.mute = true;
    const button = (MonitorVolume() as any).props.children[0].props;
    button.onPointerDown({
      button: 0,
      pointerId: 2,
      clientX: 0,
      currentTarget: { setPointerCapture: vi.fn() },
      preventDefault: vi.fn(),
    });
    button.onPointerCancel();
    expect(state.ui.mute).toBe(true);
    expect(state.gain.gain.value).toBe(0);
  });
});
