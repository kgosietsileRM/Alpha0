import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearRuntimeIssues,
  getRuntimeIssues,
  recordRuntimeIssue,
  runtimeIssueLimit,
  startRuntimeIssueCapture,
  subscribeRuntimeIssues,
} from '@/engine/runtimeOps';

afterEach(() => clearRuntimeIssues());

describe('runtime diagnostics buffer', () => {
  it('keeps a bounded, sanitized session-only issue list', () => {
    recordRuntimeIssue(
      'script-error',
      '  Render failed\nwith details  ',
      'Error: Render failed\n  at App.tsx:20'
    );
    const issue = getRuntimeIssues()[0];
    expect(issue.message).toBe('Render failed with details');
    expect(issue.stack).toContain('at App.tsx:20');

    for (let i = 0; i < runtimeIssueLimit + 5; i++) recordRuntimeIssue('unhandled-rejection', `issue ${i}`);
    const recent = getRuntimeIssues();
    expect(recent).toHaveLength(runtimeIssueLimit);
    expect(recent[0].message).toBe('issue 5');
    expect(recent.at(-1)?.message).toBe(`issue ${runtimeIssueLimit + 4}`);
  });

  it('captures uncaught errors and stops listening after cleanup', () => {
    const target = new EventTarget() as Window;
    const stop = startRuntimeIssueCapture(target);
    const error = Object.assign(new Event('error'), {
      message: 'Uncaught test failure',
      error: new Error('test failure'),
    });
    const rejection = Object.assign(new Event('unhandledrejection'), {
      reason: new Error('rejected promise'),
    });

    target.dispatchEvent(error);
    target.dispatchEvent(rejection);
    expect(getRuntimeIssues().map((issue) => issue.message)).toEqual([
      'Uncaught test failure',
      'rejected promise',
    ]);

    stop();
    target.dispatchEvent(error);
    expect(getRuntimeIssues()).toHaveLength(2);
  });

  it('notifies subscribers when issues arrive and when the session log is cleared', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRuntimeIssues(listener);
    recordRuntimeIssue('script-error', 'boom');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getRuntimeIssues()).toHaveLength(1);

    clearRuntimeIssues();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getRuntimeIssues()).toEqual([]);

    unsubscribe();
    recordRuntimeIssue('script-error', 'after unsubscribe');
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
