import { describe, expect, it } from 'vitest';
import { saveStatusWords, savedTimeText } from '@/components/saveStatus';

const now = new Date(2026, 11, 29, 14, 30).getTime();
const minutesAgo = (m: number) => now - m * 60_000;

describe('savedTimeText', () => {
  it('is empty without a timestamp', () => {
    expect(savedTimeText(undefined, now)).toBe('');
  });
  it('uses relative phrasing for recent saves', () => {
    expect(savedTimeText(now - 5_000, now)).toBe('just now');
    expect(savedTimeText(minutesAgo(1), now)).toBe('1 min ago');
    expect(savedTimeText(minutesAgo(42), now)).toBe('42 min ago');
  });
  it('uses clock time today, yesterday, then a date', () => {
    expect(savedTimeText(minutesAgo(150), now)).toContain('12:00');
    expect(savedTimeText(minutesAgo(26 * 60), now)).toMatch(/^yesterday at \d{1,2}:\d{2}( [AP]M)?$/);
    expect(savedTimeText(minutesAgo(3 * 24 * 60), now)).toMatch(/^on \w+ \d{1,2}$/);
  });
});

describe('saveStatusWords', () => {
  it('failed storage wins over dirty', () => {
    const w = saveStatusWords(true, true, minutesAgo(5), now);
    expect(w.state).toBe('failed');
    expect(w.button).toBe('Not saved');
    expect(w.tip).toContain('in memory');
  });
  it('dirty shows Unsaved', () => {
    const w = saveStatusWords(true, false, minutesAgo(5), now);
    expect(w.state).toBe('dirty');
    expect(w.button).toBe('Unsaved');
    expect(w.tip).toContain('Ctrl+S');
  });
  it('clean shows Saved with the relative time when known', () => {
    const w = saveStatusWords(false, false, minutesAgo(3), now);
    expect(w.state).toBe('saved');
    expect(w.button).toBe('Saved');
    expect(w.tip).toContain('3 min ago');
    expect(saveStatusWords(false, false, undefined, now).tip).toBe('All changes saved');
  });
  it('busy states win over dirty and failed while a file operation runs', () => {
    const saving = saveStatusWords(true, false, undefined, now, 'save');
    expect(saving.state).toBe('saving');
    expect(saving.button).toBe('Saving…');
    const loading = saveStatusWords(false, true, undefined, now, 'load');
    expect(loading.state).toBe('loading');
    expect(loading.button).toBe('Loading…');
  });
});
