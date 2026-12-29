import { accent, type Settings } from '@/studio/settings';
import { penCursor, toolIds, tools } from '@/ink/tools';
/** SVG cursors keep their tip on the pointer, including in the offline iframe.
 * Browser/system cursors remain the fallback for touch and forced contrast. */
const path = (d: string, fill = 'none', stroke = '#fbf9f3', w = 1.6) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`;
const circle = (x: number, y: number, r: number, fill = 'none', stroke = '#62d7c2') =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.7"/>`;
const white = '#fcf8ee',
  hot = '#62d7c2',
  dark = '#17181d';
const pointer =
  path('M3 2 5.2 21 10 16 14 24 18 22 14 14 21 13Z', white, dark, 1.3) +
  path('M6.5 8 7.4 16 10 13 15 12Z', hot, hot, 0.5);
const cross = path('M13 2V9M13 17V24M2 13H9M17 13H24') + circle(13, 13, 0.8, hot, hot);
const hand = path(
  'M9 22 3 14Q2 11 5 12L9 15V5Q11 2 12 5V11 4Q14 1 15 4V11 6Q17 3 18 6V12 8Q20 6 21 9L20 17 18 22Z',
  dark
);
const pen = path('M4 21 6 14 18 3Q20 1 23 5L22 7 11 18Z', dark) + path('M6 14 11 18 4 21Z', hot, hot, 1);
const move = 'M13 2V24M2 13H24M9 6 13 2 17 6M9 20 13 24 17 20M6 9 2 13 6 17M20 9 24 13 20 17';
const ew = path('M2 13H24M7 8 2 13 7 18M19 8 24 13 19 18') + path('M13 8V18', 'none', hot, 2);
const rotate = path('M6 19A10 10 0 1 1 22 16M3 13 6 19 12 17') + circle(13, 13, 2.3, hot);
type Cursor = [string, number, number, string?];
const symbols: Record<string, Cursor> = {
  default: [pointer, 3, 2],
  pointer: [
    path('M9 22 4 15Q3 12 6 13L9 15V4Q11 1 12 4V10Q14 9 16 11Q18 10 19 12Q22 12 22 14L20 22Z', dark) +
      circle(10.5, 4, 1.1, hot),
    10,
    3,
  ],
  text: [
    path('M9 3Q13 3 13 6V20Q13 23 9 23M17 3Q13 3 13 6M13 20Q13 23 17 23') + path('M10 13H16', 'none', hot),
    13,
    13,
    'text',
  ],
  'row-resize': [`<g transform="rotate(90 13 13)">${ew}</g>`, 13, 13, 'row-resize'],
  'nwse-resize': [`<g transform="rotate(45 13 13)">${ew}</g>`, 13, 13, 'nwse-resize'],
  'nesw-resize': [`<g transform="rotate(-45 13 13)">${ew}</g>`, 13, 13, 'nesw-resize'],
  'box-select': [
    pointer +
      `<rect x="13" y="12" width="12" height="11" rx="1" fill="${dark}" stroke="${hot}" stroke-width="1.6" stroke-dasharray="3 2"/>`,
    3,
    2,
    'default',
  ],
  connect: [
    circle(6, 7, 3, dark, white) + path('M9 7C19 7 10 20 18 20') + circle(21, 20, 3, hot, white),
    6,
    7,
    'crosshair',
  ],
  reroute: [
    cross + circle(13, 13, 3, dark, hot) + path('M16 13H21V20H25', 'none', white, 1.5),
    13,
    13,
    'crosshair',
  ],
  mix: [circle(10, 13, 7, 'none', white) + circle(16, 13, 7, 'none', hot), 13, 13, 'crosshair'],
  note: [path('M3 8H13M8 3V13') + path('M12 12H24V19L19 24H12Z M19 24V19H24', dark, hot), 8, 8, 'crosshair'],
  cell: [cross + path('M17 22H23M20 19V25', 'none', hot), 13, 13],
  'zoom-out': [circle(11, 11, 8, dark, white) + path('M17 17 24 24M7 11H15', 'none', hot), 11, 11],
  move: [path(move) + circle(13, 13, 2, hot), 13, 13],
  'ew-resize': [ew, 13, 13],
  'col-resize': [ew, 13, 13],
  'ns-resize': [`<g transform="rotate(90 13 13)">${ew}</g>`, 13, 13],
  grab: [hand + path('M10 16h6', 'none', hot, 1.5), 12, 12],
  grabbing: [
    path('M7 21 3 13Q3 10 7 12V8Q8 6 11 8Q12 6 14 7Q16 6 18 8Q22 7 22 11L20 19 18 21Z', dark) +
      path('M9 17H17', 'none', hot, 2),
    12,
    12,
  ],
  crosshair: [cross, 13, 13, 'crosshair'],
  brush: [pen + circle(4, 21, 2, hot), 4, 21, 'crosshair'],
  vector: [
    path('M3 23 8 8 20 4 23 7 19 19Z M3 23 12 14 M14 6 21 13', dark) + circle(12, 14, 2, hot),
    3,
    23,
    'crosshair',
  ],
  eyedropper: [
    path('M4 22L5 18 15 8 19 12 9 22 4 23Z M12 7 21 16 M16 9 21 4A3 3 0 0 1 25 8L20 13', dark) +
      path('M5 21 11 15 13 17 8 22 5 23Z', hot, hot, 1),
    4,
    23,
    'crosshair',
  ],
  eraser: [
    path('M3 16 14 4 23 12 14 22H9Z', dark) + path('M3 16 9 10 17 18 14 22H9Z', hot),
    9,
    22,
    'crosshair',
  ],
  shape: [path('M3 9H15M9 3V15') + path('M12 12H23V23H12Z', 'none', hot), 9, 9, 'crosshair'],
  mask: [cross + path('M16 17 24 14 25 22 18 24Z', dark, hot), 13, 13, 'crosshair'],
  type: [
    path('M9 3H17M9 23H17M13 3V23M19 15V12H27V15M23 12V22', 'none', white) + path('M20 22H26', 'none', hot),
    13,
    13,
    'text',
  ],
  bone: [
    path('M5 21 12 8 21 5 18 14Z', hot) + circle(5, 21, 2.6, dark, white) + circle(20, 6, 4, dark, white),
    5,
    21,
    'crosshair',
  ],
  rotate: [rotate, 13, 13, 'move'],
  bind: [
    pointer + path('M14 19 20 13M19 17l2-2a3 3 0 0 0-4-4l-2 2M14 15l-2 2a3 3 0 0 0 4 4l2-2', 'none', hot),
    3,
    2,
    'pointer',
  ],
  reach: [
    path('M3 21 7 10 16 10', 'none', white, 2) +
      circle(4, 21, 2, hot) +
      circle(8, 10, 2, dark) +
      circle(18, 10, 6, dark, white) +
      circle(18, 10, 2, hot),
    18,
    10,
    'crosshair',
  ],
  weights: [
    circle(13, 13, 10, 'none', white) + circle(13, 13, 6) + circle(13, 13, 1.1, hot),
    13,
    13,
    'crosshair',
  ],
  razor: [path('M5 6 21 21M5 20 21 5') + circle(5, 6, 3, dark) + circle(5, 20, 3, dark), 13, 13, 'crosshair'],
  wait: [pointer + circle(19, 16, 6, dark, white) + path('M19 12V16L22 18', 'none', hot), 3, 2, 'progress'],
  'zoom-in': [circle(11, 11, 8, dark, white) + path('M17 17 24 24M7 11H15M11 7V15', 'none', hot), 11, 11],
  'not-allowed': [circle(13, 13, 9, dark) + path('M7 7 19 19', 'none', hot), 13, 13],
};
function marked(emblem: string): Cursor {
  const target = path('M2 7H4.5M9.5 7H12M7 2V4.5M7 9.5V12') + circle(7, 7, 0.7, hot, hot);
  const badge = `<g transform="translate(11 11) scale(.62)" fill="none" stroke="${white}" stroke-width="2.5">${emblem}</g>`;
  return [target + badge, 7, 7, 'crosshair'];
}
for (const id of toolIds) symbols[penCursor(id)] = marked(path(tools[id].glyph, 'none', white, 2.55));
const inkTips = new Set([
  'type',
  'eyedropper',
  'eraser',
  'shape',
  'mask',
  'brush',
  'vector',
  'weights',
  'art',
]);
export const cursorFor = (id: string) =>
  Object.hasOwn(symbols, id) ? `var(--cur-${id},${symbols[id][3] || id})` : id;
export function cursorGraphic(id: string, v: Settings, glyph?: string) {
  const nib = id.startsWith('ink-') || inkTips.has(id);
  const [figure, px, py, fallback = id] =
    v.cursorStyle === 'Reticle' && nib
      ? symbols.crosshair
      : glyph
        ? marked(glyph)
        : symbols[id] || symbols.default;
  const size = Math.max(20, Math.min(48, Math.round(+v.cursorSize || 32)));
  const tint = String(v.cursorSync ? accent(v) : v.cursorTint);
  const art = figure.replace(/#(?:ff8358|ff8558|62d7c2)/gi, /^#[a-f\d]{6}$/i.test(tint) ? tint : hot);
  // Replicate only the strokes. An opaque outer edge on both sides of light
  // strokes stays readable on snow or ink, without an SVG filter or blur.
  const edge = art
    .replace(/stroke="[^"]+"/g, `stroke="${dark}"`)
    .replace(
      /stroke-width="([.0-9]+)"/g,
      (_, n) => `stroke-width="${Math.round((+n + (v.cursorBold ? 3.2 : 1.9)) * 100) / 100}"`
    );
  const factor = size / 28,
    x = Math.round(px * factor),
    y = Math.round(py * factor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(${x} ${y}) scale(${factor}) translate(${-px} ${-py})">${edge}${art}</g></svg>`;
  const url = 'data:image/svg+xml,' + encodeURIComponent(svg);
  return { x, y, size, url, css: `url("${url}") ${x} ${y}, ${fallback}` };
}
let lastStyle = '';
export function installCursors(v: Settings, forced = false) {
  const el = document.documentElement;
  const mode = forced ? 'System' : String(v.cursorStyle);
  const signature = [mode, v.cursorSize, v.cursorSync ? accent(v) : v.cursorTint, v.cursorBold].join('/');
  if (signature === lastStyle) return;
  lastStyle = signature;
  el.dataset.cursors = mode;
  for (const id of Object.keys(symbols)) {
    if (mode === 'System') el.style.removeProperty('--cur-' + id);
    else el.style.setProperty('--cur-' + id, cursorGraphic(id, v).css);
  }
}
