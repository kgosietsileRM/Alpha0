import { create } from 'zustand';
import { pop, say } from '@/app/overlays';
import { register } from '@/commands/registry';
import { paintOverlay } from '@/engine/compositor';
import { patchUI, readUI } from '@/state/editor';
import { releaseKeys } from './contact';
import { applyRecipe, recipe, recipes, saveRecipe } from './recipes';

export const useSlots = create(() => ({ version: 0 }));
export function preset(action: 'save' | 'reset' | number) {
  const ui = readUI();
  if (action === 'save') {
    const local = saveRecipe(ui);
    useSlots.setState((st) => ({ version: st.version + 1 }));
    say(local ? 'Preset saved · last three kept for this tool' : 'Preset saved for this session', 'Bookmark');
    return;
  }
  const reset = action === 'reset',
    r = reset ? recipe(ui, true) : recipes(ui)[action];
  if (!r) return;
  const next = applyRecipe(ui, r);
  if (reset) next.art.feedback = true;
  patchUI(next);
  releaseKeys();
  paintOverlay();
  if (reset) say('Tool defaults restored', 'RotateCcw');
  else say('Applied preset ' + (action + 1), 'Bookmark');
}
export function hasPresets() {
  const r = recipe(readUI(), true);
  return !!(Object.keys(r.art).length || Object.keys(r.options2).length || Object.keys(r).length > 2);
}
register({
  'tool-recipes': (_, el) => {
    const slots = recipes(readUI());
    pop(
      el,
      [
        ...(hasPresets()
          ? [
              ['Save current settings', 'tool-preset', 'BookmarkPlus', '', 'save'],
              ...slots.map((r, i) => [
                'Load preset ' + (i + 1),
                'tool-preset',
                'Bookmark',
                [
                  r.options2.profile || r.art.nib || r.art.gradient || r.shape,
                  r.pen ? `${r.pen} px` : r.ink?.toUpperCase(),
                ]
                  .filter(Boolean)
                  .join(' · '),
                i,
              ]),
              '-',
            ]
          : []),
        ['Reset tool settings', 'tool-preset', 'RotateCcw', '', 'reset'],
      ],
      252
    );
  },
  'tool-preset': (v) => preset(v === 'reset' || v === 'save' ? v : Number(v)),
});
