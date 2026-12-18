import { describe, expect, it, vi } from 'vitest';
const pending = vi.hoisted(() => ({ prepare: vi.fn() }));
vi.mock('@/reel/nativeTake', () => ({ prepareTake: pending.prepare }));
import { VoiceSession } from '@/reel/voice';
import { newProject } from '@/model/factory';
import { editor, workingProject } from '@/state/editor';
import { waveSource } from '@/engine/audio';
import { wavPCM } from '@/reel/synth';

describe('pending take preparation', () => {
  it.each(['cancel', 'scene-change'])('does not commit after %s', async (event) => {
    editor().replace(newProject());
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    let resolve!: (v: { bytes: Uint8Array<ArrayBuffer>; sound: ReturnType<typeof waveSource> }) => void;
    pending.prepare.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      })
    );
    const notify = vi.fn();
    const session = new VoiceSession(
      { first: 0, end: 24, lead: 0, count: 0, name: '', monitor: false },
      notify
    );
    Object.assign(session, {
      data: new Float32Array(8000).fill(0.5),
      captured: 8000,
      samples: 8000,
      rate: 8000,
    });
    const finished = session.finish();
    expect(notify.mock.calls[0][0].stage).toBe('Saving');
    if (event === 'cancel') session.cancel();
    else editor().replace(newProject());
    const sound = waveSource([new Float32Array([0.5])], 8000);
    resolve({ bytes: wavPCM(sound), sound });
    await finished;
    expect(workingProject().media.filter((m) => !m.builtin)).toHaveLength(0);
    expect(notify.mock.calls).toHaveLength(2);
    expect(notify.mock.calls[1][0]).toBeNull();
    vi.unstubAllGlobals();
  });
});
