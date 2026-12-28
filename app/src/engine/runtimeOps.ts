export type RuntimeIssueKind = 'script-error' | 'unhandled-rejection';

export interface RuntimeIssue {
  id: number;
  capturedAt: number;
  kind: RuntimeIssueKind;
  message: string;
  stack?: string;
}

export const runtimeIssueLimit = 50;

let nextId = 0;
let issues: readonly RuntimeIssue[] = Object.freeze([]);
const subscribers = new Set<() => void>();

function cleanMessage(value: string) {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

function cleanStack(value?: string) {
  if (!value) return undefined;
  const stack = value
    .replace(/\r/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .split('\n')
    .slice(0, 12)
    .join('\n')
    .trim()
    .slice(0, 2400);
  return stack || undefined;
}

function notify() {
  for (const listener of subscribers) listener();
}

export function recordRuntimeIssue(kind: RuntimeIssueKind, message: string, stack?: string) {
  const issue = Object.freeze({
    id: ++nextId,
    capturedAt: Date.now(),
    kind,
    message: cleanMessage(message) || 'Unknown runtime error',
    stack: cleanStack(stack),
  });
  issues = Object.freeze([...issues, issue].slice(-runtimeIssueLimit));
  notify();
  return issue;
}

export function getRuntimeIssues() {
  return issues;
}

export function subscribeRuntimeIssues(listener: () => void) {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

export function clearRuntimeIssues() {
  if (!issues.length) return;
  issues = Object.freeze([]);
  notify();
}

function errorDetails(reason: unknown, fallback: string) {
  if (reason instanceof Error)
    return { message: reason.message || reason.name || fallback, stack: reason.stack };
  if (typeof reason === 'string') return { message: reason, stack: undefined };
  if (reason && typeof reason === 'object') {
    const detail = reason as { message?: unknown; stack?: unknown };
    if (typeof detail.message === 'string')
      return { message: detail.message, stack: typeof detail.stack === 'string' ? detail.stack : undefined };
  }
  return { message: fallback, stack: undefined };
}

/** Capture uncaught browser errors in this tab only; no data is persisted or sent. */
export function startRuntimeIssueCapture(target: Window = window) {
  const onError = (event: Event) => {
    const error = event as ErrorEvent;
    const detail = errorDetails(error.error, 'Uncaught script error');
    recordRuntimeIssue('script-error', error.message || detail.message, detail.stack);
  };
  const onRejection = (event: Event) => {
    const rejection = event as PromiseRejectionEvent;
    const detail = errorDetails(rejection.reason, 'Unhandled promise rejection');
    recordRuntimeIssue('unhandled-rejection', detail.message, detail.stack);
  };
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  return () => {
    target.removeEventListener('error', onError);
    target.removeEventListener('unhandledrejection', onRejection);
  };
}
