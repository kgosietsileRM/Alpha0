import { create } from 'zustand';

export type AlphaMode = 'Artist' | 'Writer' | 'Marketplace' | 'Developer';
export type WriterTab = 'Script' | 'Storyboard' | 'Planning';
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
