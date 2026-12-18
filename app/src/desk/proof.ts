import { create } from 'zustand';
export const options = ['Final', 'Stage', 'Wipe', 'Side by side'] as const;
export const channels = ['RGB', 'R', 'G', 'B', 'Alpha', 'Luma'] as const;
export type Channel = (typeof channels)[number];
interface Proof {
  mode: (typeof options)[number];
  channel: Channel;
  wipe: number;
  useStage: boolean;
  zoom: number;
  x: number;
  y: number;
  full: boolean;
  grid: boolean;
  checker: boolean;
  clip?: string;
  unit?: string;
  node?: string;
  group?: string;
  label: string;
}
export const useProof = create<Proof>(() => ({
  mode: 'Final',
  channel: 'RGB',
  wipe: 0.5,
  useStage: false,
  zoom: 1,
  x: 0,
  y: 0,
  full: false,
  grid: false,
  checker: false,
  label: 'Clip input',
}));
export const proof = useProof.setState;
export const proofState = useProof.getState;
export function isolateChannel(data: Uint8ClampedArray, channel: Channel) {
  if (channel === 'RGB') return;
  const n = channel === 'R' ? 0 : channel === 'G' ? 1 : channel === 'B' ? 2 : 3;
  for (let i = 0; i < data.length; i += 4) {
    const value =
      channel === 'Luma'
        ? Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])
        : data[i + n];
    data[i] = data[i + 1] = data[i + 2] = value;
    data[i + 3] = 255;
  }
}
