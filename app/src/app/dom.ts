/** Stable mount points for the canvas, overlays and timeline gesture controller. */
type Canvases = 'preview' | 'overlay' | 'cache' | 'out-pic';
type Inputs =
  | 'l-query'
  | 'a-query'
  | 'fileInput'
  | 'mediaInput'
  | 'assetInput'
  | 'hot-search'
  | 'timezoom';
export function $(id: Canvases): HTMLCanvasElement;
export function $(id: Inputs): HTMLInputElement;
export function $(id: string): HTMLElement;
export function $(id: string) {
  return document.getElementById(id)!;
}
export const q = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) =>
  root.querySelector<T>(s);
export const qa = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<T>(s));
export const eventTarget = (e: Event) => e.target as HTMLElement;
export function makeCanvas(w = 0, h = 0) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w));
  canvas.height = Math.max(1, Math.ceil(h));
  return canvas;
}
export const waitFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
