import { logoDataUri } from '@/logo';
import { accent, type Settings } from './settings';

// Palette changes are presentation only. No CSS supplied in a preferences file
// is ever interpreted: normalized swatches are six hex digits and fonts are enumerated.
const fonts: Record<string, string> = {
  Inter: 'Inter,Arial,sans-serif',
  System: 'system-ui',
  Mono: 'Mono,monospace',
  Humanist: '"Trebuchet MS",Calibri,sans-serif',
  Rounded: 'ui-rounded,"Arial Rounded MT Bold",system-ui',
  Serif: 'Georgia,serif',
};
export function ratio(fg: string, bg: string) {
  const light = (s: string) =>
    [1, 3, 5].reduce((sum, i, j) => {
      const u = parseInt(s.slice(i, i + 2), 16) / 255;
      return sum + [0.2126, 0.7152, 0.0722][j] * (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
    }, 0.05);
  const a = light(fg),
    b = light(bg);
  return Math.max(a, b) / Math.min(a, b);
}
export function applyLook(el: HTMLElement, v: Settings) {
  const a = accent(v),
    custom = v.theme === 'Custom';
  Object.assign(el.dataset, {
    theme: v.theme,
    density: v.density,
    contrast: v.contrast,
    focusRing: v.focusRing,
    large: v.large,
    anim: !!v.motion && !v.reduced,
    hints: v.hints,
    dots: v.nodeGrid,
    previews: v.nodePreviews,
    menuHints: v.menuHints,
    menuGlyphs: v.menuGlyphs,
  });
  const variables: Record<string, string | number | undefined> = {
    '--accent': a,
    '--hot': a,
    '--accent-ink': ratio(a, '#ffffff') > ratio(a, '#111217') ? '#fff' : '#111217',
    '--ui': fonts[String(v.font)],
    '--mono':
      v.monoFont === 'Inter'
        ? fonts.Inter
        : v.monoFont === 'System mono'
          ? 'ui-monospace,monospace'
          : fonts.Mono,
    '--weight': +v.typeWeight,
    '--tracking': +v.tracking / 1000 + 'em',
    '--wire-width': v.wireSize + 'px',
    '--btn-icon': v.iconSize + 'px',
    '--kn': +v.scale / 100,
    '--chip': v.corner + 'px',
    '--glyph': +v.glyph,
    '--top-offset': v.topAdjust + 'px',
    '--quick-gap': v.toolGap + 'px',
    '--rail-custom': v.railSize ? Math.max(34, +v.railSize) + 'px' : undefined,
    '--window-radius': v.windowRadius + 'px',
    '--form-gap': v.windowSpacing + 'px',
    '--window-dim': +v.dimDialog / 100,
    '--window-blur': v.blurDialog + 'px',
    '--dock': custom ? String(v.panelColor) : undefined,
    '--deep': custom ? String(v.baseColor) : undefined,
    '--chrome': custom ? String(v.barColor) : undefined,
    '--bar': custom ? String(v.barColor) : undefined,
    '--field': custom ? String(v.fieldColor) : undefined,
    '--stroke': custom && !v.contrast ? String(v.lineColor) : undefined,
    '--edge': custom ? String(v.baseColor) : undefined,
    '--dim': custom && !v.contrast ? String(v.mutedColor) : undefined,
    '--text': custom && !v.contrast ? String(v.copyColor) : undefined,
    '--white':
      custom && !v.contrast
        ? ratio(String(v.panelColor), '#ffffff') > ratio(String(v.panelColor), '#13141a')
          ? '#f7f7fa'
          : '#13141a'
        : undefined,
    '--dim2': custom && !v.contrast ? String(v.mutedColor) : undefined,
    '--matte': v.proofColors ? String(v.matteColor) : undefined,
    '--playhead': v.proofColors ? String(v.cursorColor) : undefined,
  };
  for (const [key, val] of Object.entries(variables)) {
    if (val === undefined) el.style.removeProperty(key);
    else el.style.setProperty(key, String(val));
  }
  const icon = el.ownerDocument.querySelector<HTMLLinkElement>('#app-icon');
  if (icon) icon.href = logoDataUri(a);
}
