/**
 * Export preflight evidence (plan 2A): limit truncations that evaluation
 * reports per node are collected from a scene frame so the export dialog
 * can warn before rendering — an export is never silently incomplete.
 * The offline-media warning predates this and is covered by the dialog.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { clearFlowState } from '@/nodes/evaluate';
import { clearNodeCache, limitNotices, sceneFrame } from '@/nodes/runtime';
import { fixture } from './nodeFixture';

beforeEach(() => {
  clearFlowState();
  clearNodeCache();
});

describe('export preflight limit notices', () => {
  it('collects geometry limit notices from the evaluated frame', () => {
    const fx = fixture();
    const line = fx.node('line');
    const a1 = fx.node('array', { count: 64 });
    const a2 = fx.node('array', { count: 64 });
    fx.wire(line, 'geometry', a1, 'geometry');
    fx.wire(a1, 'geometry', a2, 'geometry');
    const notices = limitNotices(sceneFrame(fx.sc, 0));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/Geometry limit: 4096 paths/);
  });

  it('reports nothing for a graph within limits', () => {
    const fx = fixture();
    const line = fx.node('line');
    const a1 = fx.node('array', { count: 8 });
    fx.wire(line, 'geometry', a1, 'geometry');
    expect(limitNotices(sceneFrame(fx.sc, 0))).toEqual([]);
  });
});
