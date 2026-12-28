import { say } from '@/app/overlays';
import { refresh } from '@/app/workspace';
import { invalidateChanges } from '@/engine/cache';
import { invalidate, monitorEdit } from '@/engine/compositor';
import { scheduleSave } from '@/engine/io';
import { checkTransport } from '@/engine/transport';
import type { Layer } from '@/model/types';
import { cur } from './access';
import { flushDrafts } from './drafts';
import { editor, type Checkpoint } from './editor';

// The editor has one writable document. Only synchronous mutations made
// by this control share its checkpoint. Other commands first settle it.
let active: ParameterEdit | undefined, writing: ParameterEdit | undefined;
export class ParameterEdit {
  private point?: Checkpoint;
  private message?: string;
  get open() {
    return !!this.point && this.point === editor().pending;
  }
  attach(message?: string) {
    this.point = editor().pending!;
    this.message = message;
    active = this;
  }
  preview(action: () => void, absolute = false) {
    if (active !== this) active?.finish();
    if (editor().pending && !this.open) return;
    if (absolute && this.open) editor().rewindEdit();
    const last = writing;
    writing = this;
    try {
      action();
    } finally {
      writing = last;
    }
    if (!this.open) return;
    editor().publishDraft();
    monitorEdit();
  }
  private close(accept: boolean) {
    if (active === this) active = undefined;
    const point = this.point;
    this.point = undefined;
    if (!point || point !== editor().pending) return;
    if (accept && JSON.stringify(editor().workingProject()) !== point.document) commit(this.message);
    else {
      editor().cancelEdit();
      monitorEdit();
    }
  }
  finish = () => this.close(true);
  cancel = () => this.close(false);
}
export function begin() {
  active?.finish();
  editor().beginEdit();
}
export function commit(message?: string, redraw = true) {
  const previous = editor().pending;
  const error = editor().commitEdit();
  checkTransport();
  if (error) {
    invalidate();
    refresh();
    say(error, 'CircleAlert');
    return;
  }
  invalidateChanges(previous);
  if (redraw) refresh();
  scheduleSave();
  if (message) say(message);
}
export function mutate(edit: () => unknown, message?: string, redraw = true) {
  if (writing) {
    editor().beginEdit();
    writing.attach(message);
  } else begin();
  try {
    edit();
  } catch (error) {
    editor().cancelEdit();
    console.error(error);
    invalidate();
    refresh();
    say('Could not finish this edit', 'CircleAlert');
    return;
  }
  if (!writing) commit(message, redraw);
}
export function historyStep(undo = true) {
  flushDrafts();
  active?.finish();
  if (editor().pending) return;
  if (!editor().travel(undo)) return say(undo ? 'Nothing to undo' : 'Nothing to redo', 'History');
  checkTransport();
  invalidate();
  refresh();
  scheduleSave();
  say(undo ? 'Undone' : 'Redone', undo ? 'Undo2' : 'Redo2');
}
export function assertEditable(l: Layer | undefined = cur()): l is Layer {
  if (!l) {
    say('Select a layer first', 'Info');
    return false;
  }
  if (l.lock) {
    say('Unlock ' + l.name + ' to edit', 'Lock');
    return false;
  }
  return true;
}

/** Resolve the current editable layer, not the read-only snapshot used to draw its fields. */
export function editLayer(edit: (layer: Layer) => void) {
  const layer = cur();
  if (assertEditable(layer)) mutate(() => edit(layer));
}
