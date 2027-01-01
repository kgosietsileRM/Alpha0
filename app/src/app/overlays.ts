import { settings } from '@/studio/settings';
import type { Anchor } from '@/commands/registry';
import { pause } from '@/engine/transport';
import type { ReactNode } from 'react';
import { create } from 'zustand';

export type FormValues = Record<string, string>;
export interface DialogOptions {
  key?: string;
  danger?: boolean;
  minWidth?: number;
  minHeight?: number;
  live?: boolean;
  /** Parameter dialogs can monitor a reversible draft without seeking. */
  keepPlaying?: boolean;
  preview?: (values: FormValues) => void;
  ok?: string;
  width?: number;
  cls?: string;
  icon?: string;
  nocancel?: boolean;
  nofooter?: boolean;
  cancel?: string;
  footer?: ReactNode;
  onclose?: () => void;
  submit?: (values: FormValues, form: HTMLFormElement) => unknown;
}
export interface Dialog {
  id: number;
  title: string;
  body: ReactNode;
  options: DialogOptions;
}
/** The same compact command descriptors are used in menus, shortcuts and command search. */
export type MenuEntry = string | readonly unknown[] | null | undefined | false | 0;
export type MenuEntries = MenuEntry[];
export interface Menu {
  token: number;
  source: Anchor;
  items: MenuEntries | ReactNode;
  width: number;
  id: string;
  className: string;
}
export type MobileFileSaveResult = 'shared' | 'downloaded' | 'kept' | 'cancelled';
export interface MobileFileSaveRequest {
  id: number;
  name: string;
  size: number;
  share?: () => Promise<void>;
  download: () => void;
  keepInApp?: () => Promise<void>;
  keepInAppLabel?: string;
  /** Extra guidance appended to the sheet's help text (e.g. iOS new-tab flow). */
  hint?: string;
  resolve: (result: MobileFileSaveResult) => void;
}
interface OverlayState {
  dialog: Dialog | null;
  menu: Menu | null;
  branches: Menu[];
  toast: { message: string; icon: string } | null;
  tooltip: { message: string; source: HTMLElement } | null;
  mobileFileSave: MobileFileSaveRequest | null;
}
export const useOverlays = create<OverlayState>(() => ({
  dialog: null,
  menu: null,
  branches: [],
  toast: null,
  tooltip: null,
  mobileFileSave: null,
}));
export const overlays = useOverlays.getState;
const update = useOverlays.setState;
let toastTimer: number | undefined,
  tipTimer: number | undefined,
  tipEl: HTMLElement | null = null,
  sequence = 0;
export function say(message: string, icon = 'Check') {
  clearTimeout(toastTimer);
  update({ toast: { message, icon } });
  toastTimer = window.setTimeout(() => update({ toast: null }), +settings().toastTime * 1000);
}
export function hideTip() {
  clearTimeout(tipTimer);
  tipEl = null;
  if (overlays().tooltip) update({ tooltip: null });
}
export function hoverTip(e: PointerEvent) {
  const el = (e.target as Element)?.closest<HTMLElement>('[data-tip]');
  if (el === tipEl || e.pointerType === 'touch') return;
  hideTip();
  if (!el || e.buttons) return;
  tipEl = el;
  tipTimer = window.setTimeout(() => {
    if (el.isConnected && el.dataset.tip) update({ tooltip: { message: el.dataset.tip, source: el } });
  }, +settings().tipDelay);
}
export function closePop() {
  const current = overlays().menu;
  if (!current) return;
  if (current.source instanceof HTMLElement) current.source.classList.remove('popped');
  update({ menu: null, branches: [] });
  hideTip();
}
// Only menu builders marked explicitly as branches run during hover. Capture
// their synchronous menu description without replacing the open root.
let collect: ((menu: Menu) => void) | undefined;
export function openBranch(row: HTMLElement, build: (row: HTMLElement) => void) {
  const { menu, branches } = overlays();
  if (!menu || collect || !row.isConnected) return;
  const level = Number(row.closest<HTMLElement>('[data-menu-level]')?.dataset.menuLevel);
  if (!Number.isInteger(level) || level > 9 || branches[level]?.source === row) return;
  const next: Menu[] = [];
  collect = (m) => next.push({ ...m, source: row });
  try {
    build(row);
  } finally {
    collect = undefined;
  }
  if (overlays().menu === menu) {
    hideTip();
    update({ branches: [...branches.slice(0, level), ...next.slice(0, 1)] });
  }
}
export function foldBranch(level: number, focus = false) {
  const { branches } = overlays();
  if (branches.length <= level) return;
  const row = branches[level].source;
  update({ branches: branches.slice(0, level) });
  if (focus && row instanceof HTMLElement) {
    if (row.closest('[data-covered]'))
      requestAnimationFrame(() => {
        if (row.isConnected) row.focus({ preventScroll: true });
      });
    else row.focus({ preventScroll: true });
  }
}
export function pop(source: Anchor, items: MenuEntries | ReactNode, width = 236, id = '', className = '') {
  const menu = { source, items, width, id, className, token: ++sequence };
  if (collect) return collect(menu);
  hideTip();
  closePop();
  if (source instanceof HTMLElement) source.classList.add('popped');
  update({ menu, branches: [] });
}
/** Outside taps, shortcut dismissal and explicit cancel share the same guard. */
export function dismissDialog(reason: 'outside' | 'escape' | 'button') {
  if (reason === 'outside' && !settings().outside) return;
  if (reason === 'escape' && !settings().escapeDialog) return;
  const shell = document.querySelector<HTMLElement>('#modal [aria-modal]');
  if (shell && settings().discardGuard && shell.dataset.edited === 'true') {
    shell.dispatchEvent(new Event('kinetic-confirm-dismiss'));
    return;
  }
  closeDialog();
}
export function closeDialog() {
  const current = overlays().dialog;
  if (!current) return;
  update({ dialog: null });
  hideTip();
  current.options.onclose?.();
}
export function modal(title: string, body: ReactNode, options: DialogOptions = {}) {
  closePop();
  closeDialog();
  if (!options.keepPlaying && !options.live && !options.preview) pause();
  clearTimeout(toastTimer);
  update({ toast: null, dialog: { id: ++sequence, title, body, options } });
}
export function openMobileFileSaveSheet(
  request: Omit<MobileFileSaveRequest, 'id' | 'resolve'>
): Promise<MobileFileSaveResult> {
  closePop();
  const active = overlays().mobileFileSave;
  if (active) closeMobileFileSaveSheet(active.id, 'cancelled');
  return new Promise((resolve) => {
    update({ mobileFileSave: { ...request, id: ++sequence, resolve } });
  });
}
export function closeMobileFileSaveSheet(id: number, result: MobileFileSaveResult = 'cancelled') {
  const active = overlays().mobileFileSave;
  if (!active || active.id !== id) return;
  update({ mobileFileSave: null });
  active.resolve(result);
}
export function disposeOverlays() {
  clearTimeout(toastTimer);
  hideTip();
  closeDialog();
  closePop();
  const fileSave = overlays().mobileFileSave;
  if (fileSave) closeMobileFileSaveSheet(fileSave.id, 'cancelled');
  update({ toast: null });
}
