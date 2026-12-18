import { useLayout } from '@/desk/prefs';
import { timelineVisible, type EditorUI } from '@/state/view';

// The Cut room can also maximize its timeline panel with a double-click.
export function maximized(ui: EditorUI, focus = useLayout.getState().focus) {
  return ui.uiMode === 'time' || (ui.mode === 'edit' && timelineVisible(ui) && focus === 'timeline');
}
