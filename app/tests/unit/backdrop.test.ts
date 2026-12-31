import { describe, it, expect } from 'vitest';
import { applyBackdrop, backdropKinds, isBackdropKind } from '@/fx/pixels';
import { lensFor, pictureTools } from '@/fx/catalog';
import { FX } from '@/model/constants';
import { classicEffects } from '@/nodes/layerEffects';

const W = 24,
  H = 16;
/** Opaque, smoothly varying composite standing in for the layers below. */
function backdrop() {
  const p = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      p.set([(x * 11 + y * 3) % 256, (x * 5 + y * 17) % 256, 120, 255], i);
    }
  return p;
}
/** A white shape (x 6..17, y 4..11) on transparency, like a rectangle layer. */
function shape() {
  const p = new Uint8ClampedArray(W * H * 4);
  for (let y = 4; y < 12; y++)
    for (let x = 6; x < 18; x++) {
      const i = (y * W + x) * 4;
      p.set([230, 230, 230, 255], i);
    }
  return p;
}
const at = (p: Uint8ClampedArray, x: number, y: number) => {
  const i = (y * W + x) * 4;
  return [p[i], p[i + 1], p[i + 2], p[i + 3]];
};
const defaults = (kind: string) => {
  const v: Record<string, number> = {};
  for (const [k, d] of Object.entries(pictureTools[kind as keyof typeof pictureTools].params))
    v[k] = d[3];
  return v;
};

describe('backdrop effects', () => {
  it('register through the shared catalog as layer FX and graph tools', () => {
    for (const k of backdropKinds) {
      const tool = pictureTools[k];
      expect(tool, k).toBeTruthy();
      expect(lensFor(tool.layer)).toBe(k);
      expect(FX[tool.layer], tool.layer).toBeTruthy();
      // Lens-backed kinds are reached through their own graph nodes, not the
      // classic Layer Effect dropdown.
      expect(classicEffects).not.toContain(tool.layer);
    }
    expect(isBackdropKind('avBackdropBlur')).toBe(true);
    expect(isBackdropKind('avGlassPane')).toBe(true);
    expect(isBackdropKind('avGaussianBlur')).toBe(false);
  });

  it('background blur refracts the backdrop through the shape, not the shape pixels', () => {
    const back = backdrop();
    const out = applyBackdrop('avBackdropBlur', back, shape(), W, H, { radius: 6, stretch: 0, fillMix: 0 }, 0, 1);
    // Inside the shape: blurred backdrop shows, not the white shape colour.
    const c = at(out, 12, 8);
    expect(c[3]).toBe(255);
    expect(c[0]).toBeLessThan(230);
    // Outside the shape the backdrop is hidden behind transparency.
    expect(at(out, 0, 0)[3]).toBe(0);
    expect(at(out, 23, 15)[3]).toBe(0);
    // The backdrop input itself is never mutated (later effects reuse it).
    expect(at(back, 12, 8)).toEqual(at(backdrop(), 12, 8));
  });

  it('keeps the object stroke out of the backdrop treatment', () => {
    // Blue 4px stroke ring around a red fill (silhouette inset 2px from the
    // path, as a centred canvas stroke paints it) over a white backdrop.
    const back = new Uint8ClampedArray(W * H * 4).fill(255);
    const sh = new Uint8ClampedArray(W * H * 4);
    for (let y = 2; y < 14; y++)
      for (let x = 3; x < 21; x++) sh.set([0, 0, 255, 255], (y * W + x) * 4);
    for (let y = 6; y < 10; y++)
      for (let x = 7; x < 17; x++) sh.set([255, 0, 0, 255], (y * W + x) * 4);
    const v = { radius: 8, stretch: 0, fillMix: 0, edgeFade: 0, strokeWidth: 4, strokeKeep: 100 };
    const out = applyBackdrop('avBackdropBlur', back, sh, W, H, v, 0, 1);
    // Interior: the fill is replaced by the treated (white) backdrop.
    expect(at(out, 12, 8)).toEqual([255, 255, 255, 255]);
    expect(at(out, 7, 8)).toEqual([255, 255, 255, 255]);
    // Stroke ring stays exactly as drawn, outer and inner halves alike.
    expect(at(out, 4, 8)).toEqual([0, 0, 255, 255]);
    expect(at(out, 6, 8)).toEqual([0, 0, 255, 255]);
    expect(at(out, 12, 3)).toEqual([0, 0, 255, 255]);
    // Keep stroke at 0 puts the ring back into the treatment.
    const out0 = applyBackdrop('avBackdropBlur', back, sh, W, H, { ...v, strokeKeep: 0 }, 0, 1);
    expect(at(out0, 4, 8)).toEqual([255, 255, 255, 255]);
    // Halfway blends the ring between stroke colour and treatment.
    const out50 = applyBackdrop('avBackdropBlur', back, sh, W, H, { ...v, strokeKeep: 50 }, 0, 1);
    expect(at(out50, 4, 8)).toEqual([128, 128, 255, 255]);
    // With no stroke width supplied (single-buffer contexts) the legacy
    // whole-silhouette treatment is unchanged.
    const legacy = applyBackdrop(
      'avBackdropBlur', back, sh, W, H,
      { radius: 8, stretch: 0, fillMix: 0, edgeFade: 0, strokeKeep: 100 }, 0, 1
    );
    expect(at(legacy, 4, 8)).toEqual([255, 255, 255, 255]);
  });

  it('frosted glass frosts the backdrop through the shape', () => {
    const out = applyBackdrop('avFrostGlass', backdrop(), shape(), W, H, { ...defaults('avFrostGlass'), edgeFade: 0, fillMix: 0 }, 0, 1);
    const c = at(out, 12, 8);
    expect(c[3]).toBe(255);
    expect(c[0]).not.toBe(230);
    expect(at(out, 2, 2)[3]).toBe(0);
  });

  it('glass pane milks the backdrop and lights the shape edges', () => {
    const v = { ...defaults('avGlassPane'), radius: 4, paneMilk: 60, paneEdge: 80 };
    const out = applyBackdrop('avGlassPane', backdrop(), shape(), W, H, v, 0, 1);
    const plain = applyBackdrop('avGlassPane', backdrop(), shape(), W, H, { ...v, paneEdge: 0 }, 0, 1);
    const unmilked = applyBackdrop('avGlassPane', backdrop(), shape(), W, H, { ...v, paneMilk: 0, paneEdge: 0 }, 0, 1);
    // Edge light: the shape border pixel is brighter with paneEdge on.
    expect(at(out, 6, 8)[0]).toBeGreaterThan(at(plain, 6, 8)[0]);
    // Milk: the centre moves toward the pale tint (brighter red channel here).
    expect(at(out, 12, 8)[0]).toBeGreaterThan(at(unmilked, 12, 8)[0]);
  });

  it('pixelate quantises the backdrop into cells inside the shape', () => {
    const out = applyBackdrop('avBackdropPixel', backdrop(), shape(), W, H, { cells: 8, pixelSoften: 0, fillMix: 0 }, 0, 1);
    // (8,6) and (13,7) fall in the same 8px cell and share its backdrop sample.
    expect(at(out, 8, 6)).toEqual(at(out, 13, 7));
    expect(at(out, 8, 6)[3]).toBe(255);
  });

  it('mono desaturates only the backdrop', () => {
    const out = applyBackdrop(
      'avBackdropMono',
      backdrop(),
      shape(),
      W,
      H,
      { amount: 100, monoRadius: 0, monoContrast: 0, fillMix: 0 },
      0,
      1
    );
    const c = at(out, 12, 8);
    expect(c[0]).toBe(c[1]);
    expect(c[1]).toBe(c[2]);
  });

  it('tint washes the backdrop toward the tint colour', () => {
    const out = applyBackdrop(
      'avBackdropTint',
      backdrop(),
      shape(),
      W,
      H,
      { amount: 100, tintSaturation: 0, tintHueShift: 0, washHue: 0, washSat: 100, washLight: 50, tintRadius: 0, fillMix: 0 },
      0,
      1
    );
    const c = at(out, 12, 8);
    expect(c[0]).toBe(255);
    expect(c[1]).toBe(0);
    expect(c[2]).toBe(0);
  });

  it('wave displaces the backdrop', () => {
    const v = { amount: 10, wavePeriod: 50, waveFrequency: 0, waveSoften: 0, fillMix: 0 };
    const out = applyBackdrop('avBackdropWave', backdrop(), shape(), W, H, v, 0, 1);
    const still = applyBackdrop('avBackdropWave', backdrop(), shape(), W, H, { ...v, amount: 0 }, 0, 1);
    expect(at(out, 12, 8)).not.toEqual(at(still, 12, 8));
    expect(at(out, 12, 8)[3]).toBe(255);
  });

  it('sharpen lifts backdrop detail further than blur softens it', () => {
    const back = backdrop();
    const sharp = applyBackdrop('avBackdropSharpen', back, shape(), W, H, { amount: 200, bgDetail: 4, fillMix: 0 }, 0, 1);
    const soft = applyBackdrop('avBackdropBlur', back, shape(), W, H, { radius: 4, stretch: 0, fillMix: 0 }, 0, 1);
    let sd = 0,
      bd = 0;
    for (let y = 5; y < 11; y++)
      for (let x = 7; x < 17; x++) {
        sd += Math.abs(at(sharp, x, y)[0] - at(back, x, y)[0]);
        bd += Math.abs(at(soft, x, y)[0] - at(back, x, y)[0]);
      }
    expect(sd).toBeGreaterThan(bd);
  });

  it('every backdrop tool runs at catalog defaults and stays finite', () => {
    const back = backdrop(),
      sh = shape();
    for (const k of backdropKinds) {
      const out = applyBackdrop(k, back, sh, W, H, defaults(k), 3, 1);
      expect(out.length, k).toBe(W * H * 4);
      for (const n of out) expect(Number.isFinite(n), k).toBe(true);
    }
  });

  it('keeps the fill where the backdrop is transparent at Fill mix 100', () => {
    const clear = new Uint8ClampedArray(W * H * 4);
    const out = applyBackdrop(
      'avBackdropBlur',
      clear,
      shape(),
      W,
      H,
      { radius: 6, stretch: 0, fillMix: 100 },
      0,
      1
    );
    expect(at(out, 12, 8)).toEqual(at(shape(), 12, 8));
  });

  it('Fill mix 0 shows pure refraction where a backdrop exists, and leaves the object intact where none does', () => {
    const clear = new Uint8ClampedArray(W * H * 4);
    const out = applyBackdrop(
      'avBackdropBlur',
      clear,
      shape(),
      W,
      H,
      { radius: 6, stretch: 0, fillMix: 0 },
      0,
      1
    );
    // No backdrop behind the shape: nothing to refract, so the object
    // is left exactly as drawn instead of vanishing.
    expect(at(out, 12, 8)).toEqual([230, 230, 230, 255]);
    const half = backdrop();
    for (let i = 3; i < half.length; i += 4) half[i] = 128;
    const pure = applyBackdrop(
      'avBackdropBlur',
      half,
      shape(),
      W,
      H,
      { radius: 0, stretch: 0, fillMix: 0 },
      0,
      1
    );
    expect(at(pure, 12, 8)[0]).toBe(at(half, 12, 8)[0]);
  });

  it('Fill mix blends the fill over the refraction regardless of backdrop alpha', () => {
    const half = backdrop();
    for (let i = 3; i < half.length; i += 4) half[i] = 128;
    const raw = at(half, 12, 8),
      self = at(shape(), 12, 8),
      at100 = applyBackdrop('avBackdropBlur', half, shape(), W, H, { radius: 0, stretch: 0, fillMix: 100 }, 0, 1),
      at50 = applyBackdrop('avBackdropBlur', half, shape(), W, H, { radius: 0, stretch: 0, fillMix: 50 }, 0, 1),
      at0 = applyBackdrop('avBackdropBlur', half, shape(), W, H, { radius: 0, stretch: 0, fillMix: 0 }, 0, 1);
    // Radius 0: the refraction is the backdrop pixel itself. Fill mix 100
    // puts the object over it, 0 shows pure refraction, 50 crossfades the
    // colour between them. The alpha is the shape's own at every setting,
    // even over this half-strength backdrop: the effect never thins the
    // object.
    expect(at(at100, 12, 8)[0]).toBe(self[0]);
    expect(at(at0, 12, 8)[0]).toBe(raw[0]);
    expect(at(at50, 12, 8)[0]).toBeCloseTo((self[0] + raw[0]) / 2, 0);
    expect(at(at50, 12, 8)[3]).toBe(255);
    expect(at(at0, 12, 8)[3]).toBe(255);
  });

  it('never makes the object transparent, even over a clear or faint backdrop', () => {
    const clear = new Uint8ClampedArray(W * H * 4);
    for (const kind of ['avBackdropBlur', 'avBackdropSoften'] as const) {
      const out = applyBackdrop(kind, clear, shape(), W, H, defaults(kind), 0, 1);
      // Defaults (Fill mix 0) over nothing: the solid shape stands as drawn.
      expect(at(out, 12, 8), kind).toEqual([230, 230, 230, 255]);
      const pure = applyBackdrop(kind, clear, shape(), W, H, { ...defaults(kind), fillMix: 0 }, 0, 1);
      expect(at(pure, 12, 8), kind).toEqual([230, 230, 230, 255]);
    }
    for (const kind of ['avFrostGlass', 'avGlassPane'] as const) {
      const out = applyBackdrop(kind, clear, shape(), W, H, defaults(kind), 0, 1);
      expect(at(out, 12, 8)[3], kind).toBe(255);
    }
    // A faint backdrop (ink on air) at the default Fill mix: still solid.
    const faint = backdrop();
    for (let i = 3; i < faint.length; i += 4) faint[i] = 40;
    const out = applyBackdrop('avBackdropBlur', faint, shape(), W, H, { radius: 6, stretch: 0 }, 0, 1);
    expect(at(out, 12, 8)[3]).toBe(255);
  });

  it('background blur fades its strength at the edge without feathering the object', () => {
    const back = backdrop();
    const faded = applyBackdrop(
      'avBackdropBlur',
      back,
      shape(),
      W,
      H,
      { radius: 6, stretch: 0, edgeFade: 100, fillMix: 0 },
      0,
      1
    );
    const hard = applyBackdrop(
      'avBackdropBlur',
      back,
      shape(),
      W,
      H,
      { radius: 6, stretch: 0, edgeFade: 0, fillMix: 0 },
      0,
      1
    );
    // The object's own silhouette is untouched either way: nothing outside
    // it, full alpha on its border. Edge fade must not soften the object.
    expect(at(faded, 5, 8)[3]).toBe(0);
    expect(at(faded, 6, 8)[3]).toBe(255);
    expect(at(faded, 0, 0)[3]).toBe(0);
    // At the border pixel the faded treatment sits between the sharp
    // backdrop and the hard-blurred result: the blur itself falls off.
    const b = at(back, 6, 8)[0],
      f = at(faded, 6, 8)[0],
      hd = at(hard, 6, 8)[0];
    expect(Math.abs(f - b)).toBeLessThan(Math.abs(hd - b));
    expect(Math.abs(f - hd)).toBeGreaterThan(0);
  });

  it('soft focus keeps backdrop detail at large radii instead of flattening to mud', () => {
    const back = backdrop();
    const soft = applyBackdrop(
      'avBackdropSoften',
      back,
      shape(),
      W,
      H,
      { radius: 14, stretch: 0, soften: 75, edgeFade: 0, fillMix: 0 },
      0,
      1
    );
    const blur = applyBackdrop(
      'avBackdropBlur',
      back,
      shape(),
      W,
      H,
      { radius: 14, stretch: 0, edgeFade: 0, fillMix: 0 },
      0,
      1
    );
    let sd = 0,
      bd = 0;
    for (let y = 5; y < 11; y++)
      for (let x = 7; x < 17; x++) {
        sd += Math.abs(at(soft, x, y)[0] - at(back, x, y)[0]);
        bd += Math.abs(at(blur, x, y)[0] - at(back, x, y)[0]);
      }
    // Both soften, but soft focus stays closer to the original detail.
    expect(sd).toBeGreaterThan(0);
    expect(sd).toBeLessThan(bd);
  });

  it('soft focus blends in associated alpha so hidden transparent RGB cannot bleed', () => {
    const back = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (x < 12) back.set([255, 0, 0, 255], i);
        else back.set([0, 255, 0, 0], i); // transparent, green RGB hidden underneath
      }
    const out = applyBackdrop(
      'avBackdropSoften',
      back,
      shape(),
      W,
      H,
      { radius: 6, stretch: 0, soften: 50, edgeFade: 0, fillMix: 0 },
      0,
      1
    );
    // Just right of the seam (inside the shape): the hidden green must not
    // leak in; colour there comes only from the opaque red side.
    const c = at(out, 13, 8);
    expect(c[1]).toBeLessThan(40);
    expect(c[0]).toBeGreaterThan(c[1]);
  });

  it('soft focus Detail dial retains texture the plain soften flattens', () => {
    const back = backdrop();
    const base = { radius: 14, stretch: 0, soften: 100, edgeFade: 0, fillMix: 0 };
    const flat = applyBackdrop('avBackdropSoften', back, shape(), W, H, base, 0, 1);
    const detailed = applyBackdrop(
      'avBackdropSoften',
      back,
      shape(),
      W,
      H,
      { ...base, softDetail: 50 },
      0,
      1
    );
    let fd = 0,
      dd = 0;
    for (let y = 5; y < 11; y++)
      for (let x = 7; x < 17; x++) {
        fd += Math.abs(at(flat, x, y)[0] - at(back, x, y)[0]);
        dd += Math.abs(at(detailed, x, y)[0] - at(back, x, y)[0]);
      }
    expect(dd).toBeLessThan(fd);
    expect(dd).toBeGreaterThan(0);
  });
});
