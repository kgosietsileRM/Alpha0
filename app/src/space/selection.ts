import { create } from 'zustand';
export const useBone = create<{ id: string; index: number }>(() => ({ id: '', index: -1 }));
export function pickBone(id: string, index: number) {
  useBone.setState({ id, index });
}
