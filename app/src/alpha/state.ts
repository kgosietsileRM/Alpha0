import { create } from 'zustand';

export type AlphaMode = 'Artist' | 'Writer' | 'Marketplace' | 'Developer';
type State = { page: 'Home' | AlphaMode; go: (page: State['page']) => void };
export const useAlpha = create<State>((set) => ({ page: 'Home', go: (page) => set({ page }) }));
