//! Lens pixel processing for desktop export. Mirrors @/fx/pixels::processLens
//! for every image lens kind (blur, zoom, rays, flare, outline, bevel, halftone,
//! ink, twirl, bulge, kaleidoscope, scanlines, glitch, sharpen).
//!
//! Request (little-endian):
//!   u32  width
//!   u32  height
//!   f64  frame
//!   f64  scale
//!   u32  kind (0..=16)
//!   52 x f64 settings (slots below)
//! Output: width*height*4 RGBA bytes.

const MAX_REQUEST: usize = 64 * 1024 * 1024;
const PI: f64 = std::f64::consts::PI;
const RAD: f64 = PI / 180.0;
const HEADER: usize = 28;
const SETTINGS: usize = 52;

// Setting slot indices into the f64 trailer.
const S_LENGTH: usize = 0;
const S_ANGLE: usize = 1;
const S_AMOUNT: usize = 2;
const S_CENTERX: usize = 3;
const S_CENTERY: usize = 4;
const S_DETAIL: usize = 5;
const S_CUTOFF: usize = 6;
const S_INTENSITY: usize = 7;
const S_REACH: usize = 8;
const S_BRIGHT: usize = 9;
const S_LIGHTX: usize = 10;
const S_LIGHTY: usize = 11;
const S_BLOOM: usize = 12;
const S_TINTHUE: usize = 13;
const S_GHOSTS: usize = 14;
const S_WIDTH: usize = 15;
const S_INKHUE: usize = 16;
const S_INKSAT: usize = 17;
const S_INKLIGHT: usize = 18;
const S_OPACITY: usize = 19;
const S_DISTANCE: usize = 20;
const S_FEATHER: usize = 21;
const S_DEPTH: usize = 22;
const S_GLOSS: usize = 23;
const S_CELL: usize = 24;
const S_CONTRAST: usize = 25;
const S_CHROMA: usize = 26;
const S_WEIGHT: usize = 27;
const S_SENSITIVITY: usize = 28;
const S_TWIST: usize = 29;
const S_SIZE: usize = 30;
const S_SECTORS: usize = 31;
const S_ROTATE: usize = 32;
const S_ZOOM: usize = 33;
const S_PITCH: usize = 34;
const S_DUTY: usize = 35;
const S_ROLL: usize = 36;
const S_BANDS: usize = 37;
const S_CHANCE: usize = 38;
const S_SPLIT: usize = 39;
const S_SEED: usize = 40;
const S_HOLD: usize = 41;
const S_STRENGTH: usize = 42;
const S_MIX: usize = 43;
const S_RADIUS: usize = 44;
const S_FALLOFF: usize = 45;
const S_MILK: usize = 46;
const S_SATURATION: usize = 47;
const S_EDGE: usize = 48;
const S_GLASSHUE: usize = 49;
const S_GLASSSAT: usize = 50;
const S_GLASSLIGHT: usize = 51;

const K_DIRBLUR: u32 = 0;
const K_ZOOMBLUR: u32 = 1;
const K_SHARPEN: u32 = 2;
const K_RAYS: u32 = 3;
const K_FLARE: u32 = 4;
const K_OUTLINE: u32 = 5;
const K_INNERSHADOW: u32 = 6;
const K_BEVEL: u32 = 7;
const K_HALFTONE: u32 = 8;
const K_INK: u32 = 9;
const K_TWIRL: u32 = 10;
const K_BULGE: u32 = 11;
const K_KALEIDOSCOPE: u32 = 12;
const K_SCANLINES: u32 = 13;
const K_GLITCH: u32 = 14;
const K_GAUSSBLUR: u32 = 15;
const K_FROSTGLASS: u32 = 16;

fn clamp01(v: f64) -> f64 {
    v.clamp(0.0, 1.0)
}

fn mix(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}

fn unit(v: f64) -> f64 {
    clamp01(v)
}

fn clamp_byte(v: f64) -> u8 {
    if v.is_nan() {
        0
    } else {
        v.clamp(0.0, 255.0).round() as u8
    }
}

fn get(s: &[f64], i: usize) -> f64 {
    s.get(i).copied().unwrap_or(0.0)
}

fn color(h: f64, s: f64, l: f64) -> [f64; 3] {
    let a = s * l.min(1.0 - l);
    [0.0, 8.0, 4.0].map(|n| {
        let k = (n + h / 30.0) % 12.0;
        255.0 * (l - a * (k - 3.0).min(9.0 - k).clamp(-1.0, 1.0))
    })
}

fn mod_pos(v: f64, d: f64) -> f64 {
    ((v % d) + d) % d
}

fn imul32(a: u32, b: u32) -> u32 {
    a.wrapping_mul(b)
}

fn mod_i32(v: isize, m: usize) -> usize {
    ((v % m as isize) + m as isize) as usize % m
}

fn luma3(r: f64, g: f64, b: f64) -> f64 {
    0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Bilinear read with alpha premultiplication into out[i]. Mirrors @/fx/pixels read. */
fn read(src: &[u8], w: usize, h: usize, out: &mut [u8], i: usize, x: f64, y: f64, average: bool) {
    let x = x.clamp(0.0, w as f64 - 1.0);
    let y = y.clamp(0.0, h as f64 - 1.0);
    let u = x.floor() as usize;
    let v = y.floor() as usize;
    let dx = x - u as f64;
    let dy = y - v as f64;
    let a = 4 * (u + v * w);
    let b = a + if u + 1 < w { 4 } else { 0 };
    let c = a + if v + 1 < h { w * 4 } else { 0 };
    let d = c + b - a;
    let wa = (1.0 - dx) * (1.0 - dy) * src[a + 3] as f64;
    let wb = dx * (1.0 - dy) * src[b + 3] as f64;
    let wc = (1.0 - dx) * dy * src[c + 3] as f64;
    let wd = dx * dy * src[d + 3] as f64;
    let w0 = if average { out[i + 3] as f64 } else { 0.0 };
    let opacity = wa + wb + wc + wd + w0;
    if opacity < 0.5 {
        out[i] = 0;
        out[i + 1] = 0;
        out[i + 2] = 0;
        out[i + 3] = 0;
        return;
    }
    for j in 0..3 {
        let value = (out[i + j] as f64 * w0
            + src[a + j] as f64 * wa
            + src[b + j] as f64 * wb
            + src[c + j] as f64 * wc
            + src[d + j] as f64 * wd)
            / opacity;
        out[i + j] = clamp_byte(value);
    }
    out[i + 3] = if average {
        clamp_byte(opacity * 0.5)
    } else {
        clamp_byte(opacity)
    };
}

fn crossfade(data: &mut [u8], before: &[u8], t: f64) {
    let n = data.len() / 4;
    for p in 0..n {
        let i = p * 4;
        let dry = before[i + 3] as f64 * (1.0 - t);
        let wet = data[i + 3] as f64 * t;
        let a = dry + wet;
        if a == 0.0 {
            continue;
        }
        for j in 0..3 {
            data[i + j] = clamp_byte((before[i + j] as f64 * dry + data[i + j] as f64 * wet) / a);
        }
        data[i + 3] = clamp_byte(a);
    }
}

fn screen(data: &mut [u8], i: usize, r: f64, g: f64, b: f64) {
    let a = data[i + 3] as f64 / 255.0;
    let l = unit(r.max(g).max(b));
    let opacity = a + (1.0 - a) * l;
    if l == 0.0 || opacity < 1.0 / 510.0 {
        return;
    }
    data[i] = clamp_byte((data[i] as f64 * a * (1.0 - unit(r)) + 255.0 * unit(r)) / opacity);
    data[i + 1] = clamp_byte((data[i + 1] as f64 * a * (1.0 - unit(g)) + 255.0 * unit(g)) / opacity);
    data[i + 2] = clamp_byte((data[i + 2] as f64 * a * (1.0 - unit(b)) + 255.0 * unit(b)) / opacity);
    data[i + 3] = clamp_byte(opacity * 255.0);
}

/** Directional / zoom trails. Reads from a snapshot of out, writes back to out. */
fn trails(out: &mut [u8], w: usize, h: usize, length: f64, angle: f64, cx: f64, cy: f64, zoom: bool) {
    if length == 0.0 {
        return;
    }
    let distance = if zoom { length * w.max(h) as f64 } else { length };
    let stages = ((distance + 1.0).log2().ceil() as usize).clamp(1, 8);
    let divisor = (1usize << stages) - 1;
    let dx = (angle.cos() * length / divisor as f64) * 0.5;
    let dy = (angle.sin() * length / divisor as f64) * 0.5;
    let mut buf_a = out.to_vec();
    let mut buf_b = vec![0u8; out.len()];
    let mut step = 1usize;
    while step <= divisor {
        let z = if zoom {
            1.0 - (1.0 - length).powf(step as f64 / divisor as f64)
        } else {
            0.0
        };
        if zoom {
            buf_b.copy_from_slice(&buf_a);
        }
        for y in 0..h {
            let py = if zoom {
                mix(y as f64, cy, z)
            } else {
                y as f64 + dy * step as f64
            };
            for x in 0..w {
                let i = (y * w + x) * 4;
                if !zoom {
                    read(
                        &buf_a,
                        w,
                        h,
                        &mut buf_b,
                        i,
                        x as f64 - dx * step as f64,
                        y as f64 - dy * step as f64,
                        false,
                    );
                }
                read(
                    &buf_a,
                    w,
                    h,
                    &mut buf_b,
                    i,
                    if zoom {
                        mix(x as f64, cx, z)
                    } else {
                        x as f64 + dx * step as f64
                    },
                    py,
                    true,
                );
            }
        }
        std::mem::swap(&mut buf_a, &mut buf_b);
        step *= 2;
    }
    out.copy_from_slice(&buf_a);
}

/** Bilinear associated-alpha sample: [r*a, g*a, b*a, a], a in 0..255. */
fn sample_premult(src: &[u8], w: usize, h: usize, x: f64, y: f64) -> [f64; 4] {
    let x = x.clamp(0.0, w as f64 - 1.0);
    let y = y.clamp(0.0, h as f64 - 1.0);
    let u = x.floor() as usize;
    let v = y.floor() as usize;
    let dx = x - u as f64;
    let dy = y - v as f64;
    let a = 4 * (u + v * w);
    let b = a + if u + 1 < w { 4 } else { 0 };
    let c = a + if v + 1 < h { w * 4 } else { 0 };
    let d = c + b - a;
    let mut out = [0.0f64; 4];
    for (p, wt) in [
        (a, (1.0 - dx) * (1.0 - dy)),
        (b, dx * (1.0 - dy)),
        (c, (1.0 - dx) * dy),
        (d, dx * dy),
    ] {
        if wt == 0.0 {
            continue;
        }
        let alpha = src[p + 3] as f64 * wt;
        out[0] += src[p] as f64 * alpha;
        out[1] += src[p + 1] as f64 * alpha;
        out[2] += src[p + 2] as f64 * alpha;
        out[3] += alpha;
    }
    out
}

/** Weighted-tap streak blur. Mirrors @/fx/pixels streakBlur. */
fn streak_blur(
    input: &mut [u8],
    w: usize,
    h: usize,
    length: f64,
    angle: f64,
    cx: f64,
    cy: f64,
    zoom: bool,
    falloff: f64,
) {
    if length == 0.0 {
        return;
    }
    let exp = falloff.clamp(0.0, 100.0) / 50.0;
    let distance = if zoom {
        length * w.max(h) as f64
    } else {
        length
    };
    let taps = ((distance.abs() * 0.75).round() as usize).clamp(3, 21);
    let src = input.to_vec();
    let (cos, sin) = (angle.cos(), angle.sin());
    let base = 1.0 - length.clamp(0.0, 0.95);
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) * 4;
            let (mut r, mut g, mut b, mut a, mut wsum) = (0.0f64, 0.0f64, 0.0f64, 0.0f64, 0.0f64);
            for j in 0..taps {
                let u = -1.0 + 2.0 * j as f64 / (taps - 1) as f64;
                let (sx, sy, wt) = if zoom {
                    let f = (u + 1.0) / 2.0;
                    let s = base.powf(f);
                    (
                        cx + (x as f64 - cx) * s,
                        cy + (y as f64 - cy) * s,
                        if exp > 0.0 { (1.0 - f).powf(exp) } else { 1.0 },
                    )
                } else {
                    (
                        x as f64 + cos * length * 0.5 * u,
                        y as f64 + sin * length * 0.5 * u,
                        if exp > 0.0 {
                            (1.0 - u.abs()).max(0.0).powf(exp)
                        } else {
                            1.0
                        },
                    )
                };
                let s = sample_premult(&src, w, h, sx, sy);
                r += s[0] * wt;
                g += s[1] * wt;
                b += s[2] * wt;
                a += s[3] * wt;
                wsum += wt;
            }
            if a < 0.5 * wsum {
                input[i] = 0;
                input[i + 1] = 0;
                input[i + 2] = 0;
                input[i + 3] = 0;
                continue;
            }
            input[i] = clamp_byte(r / a);
            input[i + 1] = clamp_byte(g / a);
            input[i + 2] = clamp_byte(b / a);
            input[i + 3] = clamp_byte(a / wsum);
        }
    }
}

fn box_blur_f(src: &[f64], dst: &mut [f64], w: usize, h: usize, rb: usize, horizontal: bool) {
    let span = (2 * rb + 1) as f64;
    let rbi = rb as isize;
    if horizontal {
        for y in 0..h {
            let row = y * w * 4;
            for ch in 0..4 {
                let mut acc = 0.0f64;
                for k in -rbi..=rbi {
                    acc += src[row + k.clamp(0, w as isize - 1) as usize * 4 + ch];
                }
                for x in 0..w {
                    dst[row + x * 4 + ch] = acc / span;
                    acc += src[row + ((x as isize + rbi + 1).clamp(0, w as isize - 1) as usize) * 4 + ch]
                        - src[row + ((x as isize - rbi).clamp(0, w as isize - 1) as usize) * 4 + ch];
                }
            }
        }
    } else {
        for x in 0..w {
            for ch in 0..4 {
                let mut acc = 0.0f64;
                for k in -rbi..=rbi {
                    acc += src[(k.clamp(0, h as isize - 1) as usize * w + x) * 4 + ch];
                }
                for y in 0..h {
                    dst[(y * w + x) * 4 + ch] = acc / span;
                    acc += src[(((y as isize + rbi + 1).clamp(0, h as isize - 1) as usize) * w + x) * 4 + ch]
                        - src[(((y as isize - rbi).clamp(0, h as isize - 1) as usize) * w + x) * 4 + ch];
                }
            }
        }
    }
}

/** Gaussian blur via three box passes in associated alpha. Mirrors @/fx/pixels. */
fn gaussian_blur(data: &mut [u8], w: usize, h: usize, radius: f64, stretch: f64) {
    let r = radius.round();
    if r < 1.0 || w == 0 || h == 0 {
        return;
    }
    let rb = ((r * 0.58).round() as usize).clamp(1, 64);
    let st = stretch.clamp(-90.0, 90.0) / 100.0;
    let rbx = ((rb as f64 * (1.0 + st)).round() as usize).clamp(0, 96);
    let rby = ((rb as f64 * (1.0 - st)).round() as usize).clamp(0, 96);
    let mut cur = vec![0.0f64; data.len()];
    let mut nxt = vec![0.0f64; data.len()];
    for i in (0..data.len()).step_by(4) {
        let a = data[i + 3] as f64;
        cur[i] = data[i] as f64 * a;
        cur[i + 1] = data[i + 1] as f64 * a;
        cur[i + 2] = data[i + 2] as f64 * a;
        cur[i + 3] = a;
    }
    for _ in 0..3 {
        box_blur_f(&cur, &mut nxt, w, h, rbx, true);
        box_blur_f(&nxt, &mut cur, w, h, rby, false);
    }
    for i in (0..data.len()).step_by(4) {
        let a = cur[i + 3];
        if a < 0.5 {
            data[i] = 0;
            data[i + 1] = 0;
            data[i + 2] = 0;
            data[i + 3] = 0;
            continue;
        }
        data[i] = clamp_byte(cur[i] / a);
        data[i + 1] = clamp_byte(cur[i + 1] / a);
        data[i + 2] = clamp_byte(cur[i + 2] / a);
        data[i + 3] = clamp_byte(a);
    }
}

/** Frosted glass: gaussian blur + saturation lift + milk toward tint +
 * bevel-lit inner edges. Mirrors @/fx/pixels frostGlass. */
fn frost_glass(data: &mut [u8], w: usize, h: usize, s: &[f64], scale: f64) {
    gaussian_blur(data, w, h, get(s, S_RADIUS) * scale, 0.0);
    let tint = color(
        get(s, S_GLASSHUE),
        get(s, S_GLASSSAT) / 100.0,
        get(s, S_GLASSLIGHT) / 100.0,
    );
    let milk_t = get(s, S_MILK).clamp(0.0, 100.0) / 100.0;
    let sat_f = 1.0 + get(s, S_SATURATION).clamp(-100.0, 100.0) / 100.0;
    for i in (0..data.len()).step_by(4) {
        if data[i + 3] == 0 {
            continue;
        }
        let lum = luma3(data[i] as f64, data[i + 1] as f64, data[i + 2] as f64);
        for j in 0..3 {
            let c = data[i + j] as f64;
            data[i + j] = clamp_byte(mix(mix(c, lum + (c - lum) * sat_f, 1.0), tint[j], milk_t));
        }
    }
    let edge = get(s, S_EDGE);
    if edge > 0.0 {
        let mut synth = [0.0f64; SETTINGS];
        synth.copy_from_slice(s);
        synth[S_WIDTH] = 6.0;
        synth[S_DEPTH] = (edge * 2.2).clamp(0.0, 200.0);
        synth[S_GLOSS] = 70.0;
        relief(data, w, h, &synth, scale, true, &[]);
    }
}

fn rays(data: &mut [u8], w: usize, h: usize, s: &[f64]) {
    if get(s, S_INTENSITY) == 0.0 {
        return;
    }
    let mut bright = data.to_vec();
    let threshold = get(s, S_BRIGHT) / 100.0;
    for i in (0..data.len()).step_by(4) {
        let a = unit((luma3(data[i] as f64, data[i + 1] as f64, data[i + 2] as f64) / 255.0 - threshold)
            / 0.1_f64.max(1.0 - threshold));
        bright[i + 3] = clamp_byte(bright[i + 3] as f64 * a);
    }
    trails(
        &mut bright,
        w,
        h,
        get(s, S_REACH) * 0.0094,
        0.0,
        ((w - 1) as f64 * get(s, S_LIGHTX)) / 100.0,
        ((h - 1) as f64 * get(s, S_LIGHTY)) / 100.0,
        true,
    );
    for i in (0..data.len()).step_by(4) {
        if bright[i + 3] == 0 {
            continue;
        }
        let k = (get(s, S_INTENSITY) * 0.022 * bright[i + 3] as f64) / 65025.0;
        screen(data, i, bright[i] as f64 * k, bright[i + 1] as f64 * k, bright[i + 2] as f64 * k);
    }
}

fn flare(data: &mut [u8], w: usize, h: usize, s: &[f64]) {
    if get(s, S_INTENSITY) == 0.0 {
        return;
    }
    let cx = ((w - 1) as f64 * get(s, S_LIGHTX)) / 100.0;
    let cy = ((h - 1) as f64 * get(s, S_LIGHTY)) / 100.0;
    let r = (w.min(h) as f64 * 0.003 * get(s, S_BLOOM)).max(1.0);
    let [a, b, c] = color(get(s, S_TINTHUE), 0.94, 0.69).map(|n| n / 255.0);
    let rx = ((w - 1) as f64 * 0.5 - cx) / r;
    let ry = ((h - 1) as f64 * 0.5 - cy) / r;
    let power = get(s, S_INTENSITY) * 0.01;
    let reflect = power * get(s, S_GHOSTS) * 0.01;
    for y in 0..h {
        let dy = (y as f64 - cy) / r;
        let vertical = 1.0 + dy * dy * 3700.0;
        for x in 0..w {
            let i = (y * w + x) * 4;
            let dx = (x as f64 - cx) / r;
            let dd = dx * dx + dy * dy;
            let sun = (power * 1.9) / (1.0 + 1100.0 * dd);
            let streak = 0.44 / (vertical + dx * dx * 1.9);
            let halo = (1.0 - (dd - 0.62).abs() * 21.0).max(0.0) * 0.089;
            let glow = power * (streak + halo + 1.06 / (1.0 + 38.0 * dd));
            let a1 = (dx - 1.48 * rx).powi(2) + (dy - 1.48 * ry).powi(2);
            let a2 = (dx - 2.32 * rx).powi(2) + (dy - 2.32 * ry).powi(2);
            let f1 = reflect * unit((0.024 - a1) * 220.0) * 0.38;
            let f2 = reflect * (unit((0.116 - a2) * 70.0) * 0.16 + unit(1.0 - (a2 - 0.11).abs() * 105.0) * 0.18);
            if glow + sun + f1 + f2 < 0.002 {
                continue;
            }
            screen(
                data,
                i,
                sun + glow * a + f1 * 0.5 + f2 * c,
                sun + glow * b + f1 + f2 * a,
                sun + glow * c + f1 * 0.82 + f2 * b,
            );
        }
    }
}

fn sharpen(data: &mut [u8], w: usize, h: usize, s: &[f64], scale: f64) {
    if get(s, S_AMOUNT) == 0.0 {
        return;
    }
    let src = data.to_vec();
    let r = (get(s, S_DETAIL) * scale).round().max(1.0) as usize;
    let amount = get(s, S_AMOUNT) * 0.01;
    let cutoff = get(s, S_CUTOFF);
    for y in 0..h {
        let up = 4 * w * y.min(r);
        let down = 4 * w * (h - 1 - y).min(r);
        for x in 0..w {
            let i = (y * w + x) * 4;
            if src[i + 3] == 0 {
                continue;
            }
            let a = i as isize - up as isize;
            let b = i as isize + down as isize;
            let c = i as isize - 4 * x.min(r) as isize;
            let d = i as isize + 4 * (w - 1 - x).min(r) as isize;
            let weight = src[a as usize + 3] as f64
                + src[b as usize + 3] as f64
                + src[c as usize + 3] as f64
                + src[d as usize + 3] as f64;
            if weight == 0.0 {
                continue;
            }
            for j in 0..3 {
                let avg = (src[a as usize + j] as f64 * src[a as usize + 3] as f64
                    + src[b as usize + j] as f64 * src[b as usize + 3] as f64
                    + src[c as usize + j] as f64 * src[c as usize + 3] as f64
                    + src[d as usize + j] as f64 * src[d as usize + 3] as f64)
                    / weight;
                let diff = src[i + j] as f64 - avg;
                data[i + j] = clamp_byte(
                    data[i + j] as f64
                        + amount * diff.signum() * (diff.abs() - cutoff).max(0.0),
                );
            }
        }
    }
}

/** Two-pass Manhattan distance to the silhouette. */
fn outline(data: &mut [u8], w: usize, h: usize, radius: f64, ink: &[f64]) {
    let mut dist = vec![0.0f64; w * h];
    let d2 = 1.4142135623730951;
    let far = radius + 2.0;
    for y in 0..h {
        for x in 0..w {
            let p = y * w + x;
            let a = data[p * 4 + 3];
            let mut r = if a != 0 { 1.0 - a as f64 / 255.0 } else { far };
            if x > 0 {
                r = r.min(dist[p - 1] + 1.0);
            }
            if y > 0 {
                r = r.min(dist[p - w] + 1.0);
                if x > 0 {
                    r = r.min(dist[p - w - 1] + d2);
                }
                if x + 1 < w {
                    r = r.min(dist[p - w + 1] + d2);
                }
            }
            dist[p] = r;
        }
    }
    for y in (0..h).rev() {
        for x in (0..w).rev() {
            let p = y * w + x;
            let mut r = dist[p];
            if x + 1 < w {
                r = r.min(dist[p + 1] + 1.0);
            }
            if y + 1 < h {
                r = r.min(dist[p + w] + 1.0);
                if x > 0 {
                    r = r.min(dist[p + w - 1] + d2);
                }
                if x + 1 < w {
                    r = r.min(dist[p + w + 1] + d2);
                }
            }
            dist[p] = r;
            let i = p * 4;
            let a = data[i + 3] as f64 / 255.0;
            let b = unit(radius + 1.0 - r) - a;
            let b = b.max(0.0);
            if b == 0.0 {
                continue;
            }
            for j in 0..3 {
                data[i + j] = clamp_byte((data[i + j] as f64 * a + ink[j] * b) / (a + b));
            }
            data[i + 3] = clamp_byte((a + b) * 255.0);
        }
    }
}

/** Separable running-sum alpha matte; r is an integer radius. */
fn box_matte(a_in: &[u8], w: usize, h: usize, r: usize) -> Vec<u8> {
    let mut a = a_in.to_vec();
    let span = 2 * r + 1;
    let mut b = vec![0u8; w * h];
    for y in 0..h {
        let mut acc: usize = 0;
        for x in -(r as isize)..(w as isize) {
            if x + (r as isize) < w as isize {
                acc += a[y * w + (x + r as isize) as usize] as usize;
            }
            if x > (r as isize) {
                acc -= a[y * w + (x - (r as isize) - 1) as usize] as usize;
            }
            if x >= 0 {
                b[y * w + x as usize] = (acc as f64 / span as f64) as u8;
            }
        }
    }
    for x in 0..w {
        let mut acc: usize = 0;
        for y in -(r as isize)..(h as isize) {
            if y + (r as isize) < h as isize {
                acc += b[((y + r as isize) as usize) * w + x] as usize;
            }
            if y > (r as isize) {
                acc -= b[((y - (r as isize) - 1) as usize) * w + x] as usize;
            }
            if y >= 0 {
                a[(y as usize) * w + x] = (acc as f64 / span as f64) as u8;
            }
        }
    }
    a
}

/** Blurred alpha matte. Three smaller box passes approximate a gaussian
 * bell (σ matched to the old single box), mirroring @/fx/pixels matte. */
fn matte(data: &[u8], w: usize, h: usize, r: usize) -> Vec<u8> {
    let mut a = vec![0u8; w * h];
    for p in 0..(w * h) {
        a[p] = data[p * 4 + 3];
    }
    if r == 0 {
        return a;
    }
    if r < 2 {
        return box_matte(&a, w, h, r);
    }
    let rb = ((r as f64 * 0.58).round() as usize).max(1);
    box_matte(&box_matte(&box_matte(&a, w, h, rb), w, h, rb), w, h, rb)
}

fn relief(data: &mut [u8], w: usize, h: usize, s: &[f64], scale: f64, bevel: bool, ink: &[f64]) {
    let distance = if bevel {
        get(s, S_WIDTH)
    } else {
        get(s, S_DISTANCE)
    } * scale;
    let angle = get(s, S_ANGLE) * RAD;
    let r = (if bevel {
        distance * 0.52
    } else {
        get(s, S_FEATHER) * scale
    })
    .round() as usize;
    let a = matte(data, w, h, r);
    let mut dx = (angle.cos() * distance).round() as isize;
    let mut dy = (angle.sin() * distance).round() as isize;
    if dx == 0 && dy == 0 && distance > 0.0 {
        if angle.cos().abs() > 0.707 {
            dx = angle.cos().signum() as isize;
        } else {
            dy = angle.sin().signum() as isize;
        }
    }
    let depth = get(s, S_DEPTH);
    let gloss = get(s, S_GLOSS);
    let opacity = get(s, S_OPACITY);
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) * 4;
            if data[i + 3] == 0 {
                continue;
            }
            let at = |px: isize, py: isize| -> u8 {
                if px < 0 || px >= w as isize || py < 0 || py >= h as isize {
                    0
                } else {
                    a[py as usize * w + px as usize]
                }
            };
            let sval = at(x as isize - dx, y as isize - dy);
            if bevel {
                let light = ((at(x as isize + dx, y as isize + dy) as f64 - sval as f64) * depth) / 25500.0;
                for j in 0..3 {
                    data[i + j] = if light < 0.0 {
                        clamp_byte(data[i + j] as f64 * (1.0 + light * 0.82).max(0.0))
                    } else {
                        clamp_byte(mix(data[i + j] as f64, 255.0, unit(light * gloss * 0.01)))
                    };
                }
            } else {
                let t = ((1.0 - sval as f64 / 255.0) * opacity) / 100.0;
                for j in 0..3 {
                    data[i + j] = clamp_byte(mix(data[i + j] as f64, ink[j], t));
                }
            }
        }
    }
}

fn ink_edges(data: &mut [u8], w: usize, h: usize, s: &[f64], scale: f64, ink: &[f64]) {
    let r = (get(s, S_WEIGHT) * scale).round().max(1.0) as usize;
    let sensitivity = get(s, S_SENSITIVITY) / 100.0;
    let mut lum = vec![0u8; w * h];
    for p in 0..(w * h) {
        let i = p * 4;
        lum[p] = clamp_byte(
            luma3(data[i] as f64, data[i + 1] as f64, data[i + 2] as f64) * data[i + 3] as f64 / 255.0,
        );
    }
    let contrast_gradient = |data: &[u8], p: usize, q: usize| -> f64 {
        (lum[p] as f64 - lum[q] as f64).abs()
            + (data[p * 4 + 3] as f64 - data[q * 4 + 3] as f64).abs()
    };
    for y in 0..h {
        for x in 0..w {
            let p = y * w + x;
            let i = p * 4;
            if data[i + 3] == 0 {
                continue;
            }
            let contrast = contrast_gradient(data, p - x.min(r), p + r.min(w - x - 1))
                + contrast_gradient(data, p - w * y.min(r), p + w * r.min(h - y - 1));
            let amount = unit((contrast - 95.0 * (1.0 - sensitivity).powi(2))
                / (95.0 - 78.0 * sensitivity))
                * get(s, S_AMOUNT)
                / 100.0;
            for j in 0..3 {
                data[i + j] = clamp_byte(mix(data[i + j] as f64, ink[j], amount));
            }
        }
    }
}

fn print(data: &mut [u8], w: usize, h: usize, s: &[f64], scale: f64) {
    let cell = (get(s, S_CELL) * scale).max(1.0);
    let a = (get(s, S_ANGLE) * RAD).cos() / cell;
    let b = (get(s, S_ANGLE) * RAD).sin() / cell;
    let contrast = 1.0 + get(s, S_CONTRAST) / 100.0;
    let original = get(s, S_CHROMA) / 100.0;
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) * 4;
            if data[i + 3] == 0 {
                continue;
            }
            let ss = x as f64 * a + y as f64 * b;
            let tt = x as f64 * b - y as f64 * a;
            let dist = ((ss - ss.round()).powi(2) + (tt - tt.round()).powi(2)).sqrt();
            let black = unit(0.5 + (0.5 - luma3(data[i] as f64, data[i + 1] as f64, data[i + 2] as f64) / 255.0) * contrast);
            let dot = unit(0.5 + cell * (black.sqrt() * (0.533 + 0.18 * black.powi(3)) - dist));
            for j in 0..3 {
                let c = data[i + j] as f64;
                data[i + j] = clamp_byte(mix(mix(251.0, 13.0, dot), mix(0.6 * c + 102.0, 0.65 * c, dot), original));
            }
        }
    }
}

fn warp(data: &mut [u8], w: usize, h: usize, kind: u32, s: &[f64]) {
    let strength = get(s, S_STRENGTH);
    let twist = get(s, S_TWIST);
    if strength == 0.0 || twist == 0.0 {
        return;
    }
    let src = data.to_vec();
    let cx = get(s, S_CENTERX) * (w - 1) as f64 / 100.0;
    let cy = get(s, S_CENTERY) * (h - 1) as f64 / 100.0;
    let size = (w.min(h) as f64 * get(s, S_SIZE).max(100.0)) / 100.0;
    let turn = get(s, S_ROTATE) * RAD;
    let strength = strength / 100.0;
    let section = (2.0 * PI) / get(s, S_SECTORS).max(2.0);
    let rotate = get(s, S_ROTATE) * RAD;
    let zoom = get(s, S_ZOOM) / 100.0;
    for y in 0..h {
        for x in 0..w {
            let i = (y * w + x) * 4;
            let dx = x as f64 - cx;
            let dy = y as f64 - cy;
            let r = (dx * dx + dy * dy).sqrt();
            if kind == K_KALEIDOSCOPE {
                let angle = mod_pos(
                    (dy as f64).atan2(dx as f64) - rotate + 0.5 * section,
                    section,
                ) - 0.5 * section
                    + rotate;
                read(
                    &src,
                    w,
                    h,
                    data,
                    i,
                    cx + r * angle.cos() / zoom,
                    cy + r * angle.sin() / zoom,
                    false,
                );
            } else if r < size {
                let falloff = (1.0 - r / size).powi(2);
                if kind == K_BULGE {
                    let z = 1.0 - strength * (if strength < 0.0 { 2.5 } else { 1.0 }) * falloff;
                    read(&src, w, h, data, i, cx + dx * z, cy + dy * z, false);
                } else {
                    let a = turn * falloff;
                    let c = a.cos();
                    let s2 = a.sin();
                    read(&src, w, h, data, i, cx + dx * c + dy * s2, cy + dy * c - dx * s2, false);
                }
            }
        }
    }
}

fn raster(data: &mut [u8], w: usize, h: usize, s: &[f64], frame: f64, scale: f64) {
    let pitch = (get(s, S_PITCH) * scale).max(1e-3);
    let duty = get(s, S_DUTY) / 100.0;
    let area = |t: f64| -> f64 { t.floor() * duty + duty.min(t - t.floor()) };
    for y in 0..h {
        let pos = y as f64 / pitch - (frame * get(s, S_ROLL)) / 100.0;
        let g = 1.0 - get(s, S_AMOUNT) * 0.01
            * unit((area(pos + 1.0 / pitch) - area(pos)) * pitch);
        for x in 0..w {
            let i = (y * w + x) * 4;
            for j in 0..3 {
                data[i + j] = clamp_byte(data[i + j] as f64 * g);
            }
        }
    }
}

fn glitch(data: &mut [u8], w: usize, h: usize, s: &[f64], frame: f64, scale: f64) {
    if get(s, S_AMOUNT) == 0.0 {
        return;
    }
    let src = data.to_vec();
    let phase = (frame / get(s, S_HOLD)).floor() as u32;
    for y in 0..h {
        let mut seed: u32 = imul32(phase.wrapping_add(843), 413053)
            ^ imul32((get(s, S_SEED) as u32).wrapping_add(1), 109903)
            ^ imul32(
                1u32.wrapping_add((y as f64 * get(s, S_BANDS) / h as f64) as u32),
                1013904223,
            );
        let mut next = || -> f64 {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            seed as f64 / 4294967296.0
        };
        if next() * 100.0 > get(s, S_CHANCE) {
            continue;
        }
        let dx = (get(s, S_AMOUNT) * scale * (next() * 2.0 - 1.0)).round() as isize;
        let diff = (get(s, S_SPLIT) * scale * (0.3 + next())).round() as isize;
        let row = y * w;
        for x in 0..w {
            let p = x as isize + dx;
            let i = (row + x) * 4;
            let q = (row + mod_i32(p, w)) * 4;
            let r = (row + mod_i32(p + diff, w)) * 4;
            let b = (row + mod_i32(p - diff, w)) * 4;
            data[i] = if src[r + 3] != 0 { src[r] } else { 0 };
            data[i + 1] = src[q + 1];
            data[i + 2] = if src[b + 3] != 0 { src[b + 2] } else { 0 };
            data[i + 3] = src[q + 3];
        }
    }
}

pub fn process_lens_pixels(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < HEADER + SETTINGS * 8 || input.len() > MAX_REQUEST {
        return Err("Invalid lens pixel request size".into());
    }
    let width = u32::from_le_bytes(input[0..4].try_into().unwrap()) as usize;
    let height = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let frame = f64::from_le_bytes(input[8..16].try_into().unwrap());
    let scale = f64::from_le_bytes(input[16..24].try_into().unwrap());
    let kind = u32::from_le_bytes(input[24..28].try_into().unwrap());
    let count = width.checked_mul(height).ok_or("Invalid image dimensions")?;
    let expected = count.checked_mul(4).and_then(|n| n.checked_add(HEADER + SETTINGS * 8));
    if width == 0 || height == 0 || expected != Some(input.len()) {
        return Err("Invalid lens pixel dimensions".into());
    }
    if !frame.is_finite() || !scale.is_finite() {
        return Err("Invalid lens frame or scale".into());
    }
    let mut settings = [0.0f64; SETTINGS];
    for (i, slot) in settings.iter_mut().enumerate() {
        let at = HEADER + i * 8;
        *slot = f64::from_le_bytes(input[at..at + 8].try_into().unwrap());
        if !slot.is_finite() {
            *slot = 0.0;
        }
    }
    let mix = get(&settings, S_MIX);

    let mut out = input[HEADER + SETTINGS * 8..].to_vec();
    if out.len() != count * 4 {
        return Err("Invalid lens pixel payload".into());
    }

    let before = if mix < 100.0 { Some(out.clone()) } else { None };

    let ink = || color(get(&settings, S_INKHUE), get(&settings, S_INKSAT) / 100.0, get(&settings, S_INKLIGHT) / 100.0);

    match kind {
        K_DIRBLUR => streak_blur(
            &mut out,
            width,
            height,
            get(&settings, S_LENGTH) * scale,
            get(&settings, S_ANGLE) * RAD,
            0.0,
            0.0,
            false,
            get(&settings, S_FALLOFF),
        ),
        K_ZOOMBLUR => streak_blur(
            &mut out,
            width,
            height,
            get(&settings, S_AMOUNT) * 0.0082,
            0.0,
            get(&settings, S_CENTERX) * (width - 1) as f64 / 100.0,
            get(&settings, S_CENTERY) * (height - 1) as f64 / 100.0,
            true,
            get(&settings, S_FALLOFF),
        ),
        K_GAUSSBLUR => gaussian_blur(
            &mut out,
            width,
            height,
            get(&settings, S_RADIUS) * scale,
            get(&settings, S_FALLOFF), // stretch rides the falloff slot for this kind
        ),
        K_FROSTGLASS => frost_glass(&mut out, width, height, &settings, scale),
        K_SHARPEN => sharpen(&mut out, width, height, &settings, scale),
        K_RAYS => rays(&mut out, width, height, &settings),
        K_FLARE => flare(&mut out, width, height, &settings),
        K_OUTLINE => outline(&mut out, width, height, get(&settings, S_WIDTH) * scale, &ink()),
        K_INNERSHADOW => relief(&mut out, width, height, &settings, scale, false, &ink()),
        K_BEVEL => relief(&mut out, width, height, &settings, scale, true, &[]),
        K_HALFTONE => print(&mut out, width, height, &settings, scale),
        K_INK => ink_edges(&mut out, width, height, &settings, scale, &ink()),
        K_TWIRL | K_BULGE | K_KALEIDOSCOPE => warp(&mut out, width, height, kind, &settings),
        K_SCANLINES => raster(&mut out, width, height, &settings, frame, scale),
        K_GLITCH => glitch(&mut out, width, height, &settings, frame, scale),
        _ => return Err("Invalid lens kind".into()),
    }

    if let Some(before) = before {
        crossfade(&mut out, &before, mix / 100.0);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request_payload(
        width: u32,
        height: u32,
        frame: f64,
        scale: f64,
        kind: u32,
        settings: &[f64; SETTINGS],
        pixels: &[u8],
    ) -> Vec<u8> {
        let mut input = Vec::new();
        input.extend_from_slice(&width.to_le_bytes());
        input.extend_from_slice(&height.to_le_bytes());
        input.extend_from_slice(&frame.to_le_bytes());
        input.extend_from_slice(&scale.to_le_bytes());
        input.extend_from_slice(&kind.to_le_bytes());
        for v in settings {
            input.extend_from_slice(&v.to_le_bytes());
        }
        input.extend_from_slice(pixels);
        input
    }

    #[test]
    fn sharpen_zero_amount_is_identity() {
        let mut s = [0.0f64; SETTINGS];
        let pixels = &[100, 150, 200, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_SHARPEN, &s, pixels);
        let out = process_lens_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn poster_halftone_buckets() {
        let mut s = [0.0f64; SETTINGS];
        s[S_CELL] = 1.0;
        s[S_CONTRAST] = 100.0;
        s[S_CHROMA] = 0.0;
        let pixels = &[100, 100, 100, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_HALFTONE, &s, pixels);
        let out = process_lens_pixels(&bytes).unwrap();
        assert_eq!(out.len(), 4);
    }

    #[test]
    fn outline_zero_radius_no_ink() {
        let mut s = [0.0f64; SETTINGS];
        let pixels = &[100, 150, 200, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_OUTLINE, &s, pixels);
        let out = process_lens_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn glitch_zero_amount_is_identity() {
        let mut s = [0.0f64; SETTINGS];
        let pixels = &[10, 20, 30, 255];
        let bytes = request_payload(1, 1, 5.0, 1.0, K_GLITCH, &s, pixels);
        let out = process_lens_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn scanlines_zero_amount_is_identity() {
        let mut s = [0.0f64; SETTINGS];
        let pixels = &[10, 20, 30, 255];
        let bytes = request_payload(1, 1, 5.0, 1.0, K_SCANLINES, &s, pixels);
        let out = process_lens_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn rays_zero_intensity_is_identity() {
        let mut s = [0.0f64; SETTINGS];
        let pixels = &[10, 20, 30, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_RAYS, &s, pixels);
        let out = process_lens_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn gaussian_blur_zero_radius_is_identity() {
        let mut s = [0.0f64; SETTINGS];
        s[S_RADIUS] = 0.0;
        s[S_MIX] = 100.0;
        let pixels = &[100, 150, 200, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_GAUSSBLUR, &s, pixels);
        let out = process_lens_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn frost_glass_zero_effects_keep_silhouette() {
        let mut s = [0.0f64; SETTINGS];
        s[S_RADIUS] = 4.0;
        s[S_MILK] = 0.0;
        s[S_SATURATION] = 0.0;
        s[S_EDGE] = 0.0;
        s[S_MIX] = 100.0;
        let pixels = &[100, 150, 200, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_FROSTGLASS, &s, pixels);
        let out = process_lens_pixels(&bytes).unwrap();
        assert_eq!(out[3], 255);
    }

    #[test]
    fn rejects_truncated_and_zero_dimensions() {
        assert!(process_lens_pixels(&[]).is_err());
        assert!(process_lens_pixels(&request_payload(0, 1, 0.0, 1.0, K_SHARPEN, &[0.0; SETTINGS], &[])).is_err());
        assert!(process_lens_pixels(&request_payload(1, 1, f64::NAN, 1.0, K_SHARPEN, &[0.0; SETTINGS], &[0; 4])).is_err());
    }
}
