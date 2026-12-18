import { useCallback, useReducer, type Dispatch, type SetStateAction } from 'react';

type History<T> = { past: T[]; present: T; future: T[]; start?: T };
type Action<T> =
  { type: 'set'; value: SetStateAction<T> } | { type: 'begin' | 'end' | 'undo' | 'redo' | 'resetHistory' };
const limit = 80;
const same = <T>(a: T, b: T) => a === b || JSON.stringify(a) === JSON.stringify(b);
function reducer<T>(state: History<T>, action: Action<T>): History<T> {
  if (action.type === 'begin') return state.start === undefined ? { ...state, start: state.present } : state;
  if (action.type === 'end') {
    if (state.start === undefined) return state;
    const { start, ...rest } = state;
    return same(start, state.present)
      ? rest
      : { ...rest, past: [...state.past, start].slice(-limit), future: [] };
  }
  if (action.type === 'resetHistory') return { past: [], present: state.present, future: [] };
  if (action.type === 'undo' || action.type === 'redo') {
    const settled = state.start === undefined ? state : reducer(state, { type: 'end' });
    if (action.type === 'undo') {
      if (!settled.past.length) return settled;
      return {
        past: settled.past.slice(0, -1),
        present: settled.past.at(-1)!,
        future: [settled.present, ...settled.future],
      };
    }
    if (!settled.future.length) return settled;
    return {
      past: [...settled.past, settled.present].slice(-limit),
      present: settled.future[0],
      future: settled.future.slice(1),
    };
  }
  if (action.type !== 'set') return state;
  const next =
    typeof action.value === 'function' ? (action.value as (old: T) => T)(state.present) : action.value;
  if (same(state.present, next)) return state;
  if (state.start !== undefined) return { ...state, present: next, future: [] };
  return { past: [...state.past, state.present].slice(-limit), present: next, future: [] };
}
export function useGraphHistory<T>(initial: () => T) {
  const [state, dispatch] = useReducer(reducer<T>, undefined, () => ({
    past: [],
    present: initial(),
    future: [],
  }));
  const set = useCallback<Dispatch<SetStateAction<T>>>((value) => dispatch({ type: 'set', value }), []);
  const begin = useCallback(() => dispatch({ type: 'begin' }), []);
  const end = useCallback(() => dispatch({ type: 'end' }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  const clear = useCallback(() => dispatch({ type: 'resetHistory' }), []);
  return {
    value: state.present,
    set,
    begin,
    end,
    undo,
    redo,
    clear,
    canUndo: state.past.length > 0 || (state.start !== undefined && !same(state.start, state.present)),
    canRedo: state.future.length > 0,
  };
}
