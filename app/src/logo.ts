export const LOGO_VIEWBOX = '0 0 1080 1080';

export const LOGO_PATH =
  'M270 540 L540 0 L810 540 L1080 1080 L610.071 1080 C641.312 1033.466 668.336 976.236 687.558 911.898 C745.716 717.238 710.428 531.215 608.742 496.403 C507.055 461.591 377.476 591.174 319.318 785.834 C286.708 894.983 283.478 1001.416 304.859 1080 L0 1080 Z';

export function logoDataUri(fill: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO_VIEWBOX}"><path fill="${fill}" d="${LOGO_PATH}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
