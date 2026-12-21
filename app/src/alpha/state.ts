import { create } from 'zustand';
import type { AppMode } from '@/model/types';

export type AlphaMode = AppMode;
export type WriterTab = 'Script' | 'Storyboard' | 'Planning';
export const ALPHA_MODES: AlphaMode[] = ['Artist', 'Writer', 'Marketplace', 'Developer'];
export function isAlphaMode(value: unknown): value is AlphaMode {
  return value === 'Artist' || value === 'Writer' || value === 'Marketplace' || value === 'Developer';
}
type State = {
  page: 'Home' | AlphaMode;
  go: (page: State['page']) => void;
  writerTab: WriterTab;
  setWriterTab: (tab: WriterTab) => void;
};
export const useAlpha = create<State>((set) => ({
  page: 'Home',
  // Leaving Writer resets its page tab, matching the old unmount behaviour:
  // reopening Writer always lands on the Script page first.
  go: (page) => set(page === 'Writer' ? { page } : { page, writerTab: 'Script' }),
  writerTab: 'Script',
  setWriterTab: (writerTab) => set({ writerTab }),
}));
