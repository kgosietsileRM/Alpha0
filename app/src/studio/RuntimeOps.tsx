import { useEffect, useState, useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { exportFile } from '@/engine/exportFile';
import {
  clearRuntimeIssues,
  getRuntimeIssues,
  startRuntimeIssueCapture,
  subscribeRuntimeIssues,
  type RuntimeIssue,
} from '@/engine/runtimeOps';
import s from './RuntimeOps.module.css';

interface StorageSnapshot {
  status: 'checking' | 'available' | 'unsupported' | 'unavailable';
  usage?: number;
  quota?: number;
}

export function RuntimeOpsCapture() {
  useEffect(() => startRuntimeIssueCapture(), []);
  return null;
}

function supportReport(issues: readonly RuntimeIssue[], storage: StorageSnapshot) {
  const report = {
    format: 'alpha0-runtime-support-v1',
    generatedAt: new Date().toISOString(),
    app: { name: 'Alpha0', buildMode: import.meta.env.MODE },
    runtime: {
      shell: isTauri() ? 'Tauri webview' : 'Browser',
      platform: navigator.platform || 'unknown',
      userAgent: navigator.userAgent,
    },
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || 1,
    },
    capabilities: {
      audioContext: typeof AudioContext === 'function',
      mediaDevices: !!navigator.mediaDevices,
      midi: typeof navigator.requestMIDIAccess === 'function',
      webgl2: typeof WebGL2RenderingContext === 'function',
    },
    storage: {
      estimate: storage.status,
      usageBytes: storage.usage ?? null,
      quotaBytes: storage.quota ?? null,
    },
    recentIssues: issues.map((issue) => ({
      capturedAt: new Date(issue.capturedAt).toISOString(),
      kind: issue.kind,
      message: issue.message,
      stack: issue.stack?.split('\n').slice(0, 8).join('\n'),
    })),
  };
  return JSON.stringify(report, null, 2);
}

function storageDescription(storage: StorageSnapshot) {
  if (storage.status === 'checking') return 'checking browser storage…';
  if (storage.status === 'unsupported') return 'estimate not supported';
  if (storage.status === 'unavailable') return 'estimate unavailable';
  if (storage.usage === undefined || storage.quota === undefined) return 'estimate ready';
  const used = `${(storage.usage / 1024 / 1024).toFixed(1)} MiB`;
  const quota = `${(storage.quota / 1024 / 1024).toFixed(1)} MiB`;
  return `about ${used} used of ${quota}`;
}

async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    // Older webviews may expose Clipboard but reject writes outside a secure context.
  }

  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.setAttribute('aria-hidden', 'true');
  Object.assign(field.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
  });
  document.body.append(field);
  try {
    field.select();
    if (!document.execCommand('copy')) throw new Error('Clipboard copy failed');
  } finally {
    field.remove();
  }
}

export function RuntimeOpsPanel() {
  const issues = useSyncExternalStore(subscribeRuntimeIssues, getRuntimeIssues, getRuntimeIssues);
  const [message, setMessage] = useState('');
  const [action, setAction] = useState<'copy' | 'export' | null>(null);
  const [storage, setStorage] = useState<StorageSnapshot>({ status: 'checking' });
  const busy = action !== null;

  useEffect(() => {
    let active = true;
    const storageManager = navigator.storage;
    if (!storageManager?.estimate) {
      setStorage({ status: 'unsupported' });
      return () => {
        active = false;
      };
    }
    void storageManager
      .estimate()
      .then((estimate) => {
        if (active) setStorage({ status: 'available', usage: estimate.usage, quota: estimate.quota });
      })
      .catch(() => {
        if (active) setStorage({ status: 'unavailable' });
      });
    return () => {
      active = false;
    };
  }, []);

  const exportReport = async () => {
    setAction('export');
    setMessage('');
    try {
      const date = new Date().toISOString().slice(0, 10);
      const ok = await exportFile(
        new Blob([supportReport(issues, storage)], { type: 'application/json' }),
        `Alpha0-runtime-diagnostics-${date}.json`
      );
      setMessage(ok ? 'Support report exported locally.' : 'Report export cancelled.');
    } catch {
      setMessage('Could not export the support report.');
    } finally {
      setAction(null);
    }
  };

  const copyReport = async () => {
    setAction('copy');
    setMessage('');
    try {
      await copyText(supportReport(issues, storage));
      setMessage('Support report copied to clipboard.');
    } catch {
      setMessage('Clipboard unavailable. Export the report to a file instead.');
    } finally {
      setAction(null);
    }
  };

  return (
    <section className={s.panel} aria-label="Runtime diagnostics" data-runtime-ops="">
      <div className={s.heading}>
        <div>
          <h4>Runtime diagnostics</h4>
          <p>Session-only error log · nothing is uploaded automatically.</p>
          <p>Browser storage: {storageDescription(storage)}.</p>
        </div>
        <span
          className={s.count}
          aria-label={`${issues.length} captured runtime issues`}
          aria-live="polite"
          aria-atomic="true"
        >
          {issues.length}
        </span>
      </div>
      <div className={s.actions}>
        <button type="button" disabled={busy} onClick={() => void copyReport()}>
          {action === 'copy' ? 'Copying…' : 'Copy support report'}
        </button>
        <button type="button" disabled={busy} onClick={() => void exportReport()}>
          {action === 'export' ? 'Preparing…' : 'Export support report'}
        </button>
        <button
          type="button"
          disabled={busy || !issues.length}
          onClick={() => {
            clearRuntimeIssues();
            setMessage('Session log cleared.');
          }}
        >
          Clear session log
        </button>
      </div>
      {message && (
        <p className={s.status} role="status">
          {message}
        </p>
      )}
      {issues.length ? (
        <ol className={s.issueList} aria-label="Recent runtime issues">
          {issues
            .slice(-5)
            .reverse()
            .map((issue) => (
              <li key={issue.id}>
                <div className={s.issueMeta}>
                  <time dateTime={new Date(issue.capturedAt).toISOString()}>
                    {new Date(issue.capturedAt).toLocaleTimeString()}
                  </time>
                  <span>{issue.kind === 'script-error' ? 'Script error' : 'Unhandled rejection'}</span>
                </div>
                <p className={s.issueMessage}>{issue.message}</p>
                {issue.stack && (
                  <details>
                    <summary>Stack details</summary>
                    <pre>{issue.stack}</pre>
                  </details>
                )}
              </li>
            ))}
        </ol>
      ) : (
        <p className={s.empty}>No uncaught runtime issues have been captured this session.</p>
      )}
      <p className={s.privacy}>
        The log stays in memory for this tab (up to 50 issues). Reports include browser details, estimated
        storage usage and error text/stack; review before sharing. Project and media files are not attached.
      </p>
    </section>
  );
}
