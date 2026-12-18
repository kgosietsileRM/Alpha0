import { create } from 'zustand';
import type { ReactNode } from 'react';
import { closePop, hideTip } from '@/app/overlays';
import { editor } from '@/state/editor';

type Entry = { id: string; mode: '2D' | '3D'; body: ReactNode; document: number };
interface Panel {
  entry?: Entry;
  folded: boolean;
  dirty: boolean;
  pending?: Entry | 'close';
  wake: number;
}
/** The floating tool owns its draft, never the application dialog stack. A
 * second launch cannot silently replace a modified shader with a new one. */
export const usePanel = create<Panel>(() => ({ folded: false, dirty: false, wake: 0 }));
export function showStudio(mode: Entry['mode'], id: string, body: ReactNode) {
  const { entry, wake, dirty } = usePanel.getState();
  const next = { mode, id, body, document: editor().documentVersion };
  const current = entry && entry.document === next.document;
  closePop();
  hideTip();
  const activate = { wake: wake + 1, folded: false, pending: undefined };
  if (current && entry.id === id && entry.mode === mode) usePanel.setState(activate);
  else if (current && dirty) usePanel.setState({ ...activate, pending: next });
  else usePanel.setState({ ...activate, entry: next, dirty: false });
}
export function closeStudio() {
  hideTip();
  usePanel.setState({ entry: undefined, pending: undefined, dirty: false, folded: false });
}
export function dismissStudio() {
  if (!usePanel.getState().dirty) closeStudio();
  else usePanel.setState({ pending: 'close', folded: false });
}
export function discardStudio() {
  const { pending, wake } = usePanel.getState();
  if (pending && pending !== 'close')
    usePanel.setState({ entry: pending, pending: undefined, dirty: false, wake: wake + 1 });
  else closeStudio();
}
