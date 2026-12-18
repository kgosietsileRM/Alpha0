import type { BrushOp, Factor } from './types';

export type Page = 'Joints' | 'Magnets' | 'Skin' | 'Parts' | 'Face' | 'Motion';
export interface StrokeDraft {
  bone: string;
  surface: string;
  rows: number[][];
  touched: Set<number>;
}
export interface RigSession {
  page: Page;
  layer?: string;
  operation: BrushOp;
  paintStrength: number;
  hardness: number;
  heat: boolean;
  linked: boolean;
  trail: boolean;
  trailPoint: 'Start' | 'Tip';
  trailSpan: number;
  trailStep: number;
  replace: number;
  pinStrength: number;
  meshTool: 'Paint' | 'Pin' | 'Unpin';
  wire: boolean;
  draft?: StrokeDraft;
  factor?: { id: string; value?: Factor; volume?: number };
  pivot?: 'pivot' | 'centre';
  hold?: boolean;
  selection?: string[];
}
export const newSession = (): RigSession => ({
  page: 'Joints',
  operation: 'Add',
  paintStrength: 0.7,
  hardness: 0,
  heat: true,
  linked: true,
  trail: false,
  trailPoint: 'Tip',
  trailSpan: 12,
  trailStep: 1,
  replace: 0.5,
  pinStrength: 1,
  meshTool: 'Paint',
  wire: false,
});
