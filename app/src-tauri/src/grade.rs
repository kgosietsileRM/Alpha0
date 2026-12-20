//! Grade/pixel processing for desktop export. Mirrors @/reel/grade::processPixels
//! for the non-lens kinds (grade, key, tone, grain, split, crop, poster, tint).
//! Lens kinds stay in TypeScript via fx/pixels::processLens.
//!
//! Request (little-endian):
//!   u32  width
//!   u32  height
//!   f64  frame
//!   f64  scale
//!   u32  kind (0=grade 1=key 2=tone 3=grain 4=split 5=crop 6=poster 7=tint)
//!   26 x f64 settings (see SETTINGS below)
//! Output: width*height*4 RGBA bytes (input processed in place conceptually).

const MAX_REQUEST: usize = 64 * 1024 * 1024;

const K_GRADE: u32 = 0;
const K_KEY: u32 = 1;
const K_TONE: u32 = 2;
const K_GRAIN: u32 = 3;
const K_SPLIT: u32 = 4;
const K_CROP: u32 = 5;
const K_POSTER: u32 = 6;
const K_TINT: u32 = 7;

// Setting slot indices into the 26 f64 trailer.
const S_EXPOSURE: usize = 0;
const S_CONTRAST: usize = 1;
const S_SAT: usize = 2;
const S_WARM: usize = 3;
const S_TINT: usize = 4;
const S_FLOOR: usize = 5;
const S_HUE: usize = 6;
const S_TOLERANCE: usize = 7;
const S_SOFT: usize = 8;
const S_SPILL: usize = 9;
const S_GAMMA: usize = 10;
const S_SHADOWS: usize = 11;
const S_HIGHLIGHTS: usize = 12;
const S_STEPS: usize = 13;
const S_SIZE: usize = 14;
const S_OFFSET: usize = 15;
const S_SEED: usize = 16;
const S_AMOUNT: usize = 17;
const S_LEFT: usize = 18;
const S_RIGHT: usize = 19;
const S_TOP: usize = 20;
const S_BOTTOM: usize = 21;
const S_INKHUE: usize = 22;
const S_MIX: usize = 23;

const HEADER: usize = 28; // w, h, frame, scale, kind
const SETTINGS: usize = 26;
const TRAILER: usize = SETTINGS * 8; // 208

fn clamp01(v: f64) -> f64 {
    v.clamp(0.0, 1.0)
}

fn mix(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}

fn hue(h: f64) -> [f64; 3] {
    let f = |k: f64| {
        let t = (k + h / 30.0) % 12.0;
        let m = (t - 3.0).min(9.0 - t);
        1.0 - m.clamp(0.0, 1.0)
    };
    [f(0.0), f(8.0), f(4.0)]
}

fn get(s: &[f64], i: usize) -> f64 {
    s.get(i).copied().unwrap_or(0.0)
}

pub fn process_grade_pixels(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < HEADER + TRAILER || input.len() > MAX_REQUEST {
        return Err("Invalid grade pixel request size".into());
    }
    let width = u32::from_le_bytes(input[0..4].try_into().unwrap()) as usize;
    let height = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let frame = f64::from_le_bytes(input[8..16].try_into().unwrap());
    let scale = f64::from_le_bytes(input[16..24].try_into().unwrap());
    let kind = u32::from_le_bytes(input[24..28].try_into().unwrap());
    let count = width.checked_mul(height).ok_or("Invalid image dimensions")?;
    let expected = count.checked_mul(4).and_then(|n| n.checked_add(HEADER + TRAILER));
    if width == 0 || height == 0 || expected != Some(input.len()) {
        return Err("Invalid grade pixel dimensions".into());
    }
    if !frame.is_finite() || !scale.is_finite() {
        return Err("Invalid grade frame or scale".into());
    }

    let mut settings = [0.0f64; SETTINGS];
    for (i, slot) in settings.iter_mut().enumerate() {
        let at = HEADER + i * 8;
        *slot = f64::from_le_bytes(input[at..at + 8].try_into().unwrap());
        if !slot.is_finite() {
            *slot = 0.0;
        }
    }

    let mut out = input[HEADER + TRAILER..].to_vec();
    let src = &input[HEADER + TRAILER..]; // original, for split lookups
    if out.len() != count * 4 {
        return Err("Invalid grade pixel payload".into());
    }

    match kind {
        K_GRADE => process_grade(&mut out, width, height, &settings),
        K_KEY => process_key(&mut out, width, height, &settings),
        K_TONE => process_tone(&mut out, width, height, &settings),
        K_GRAIN => process_grain(&mut out, width, height, frame, scale, &settings),
        K_SPLIT => process_split(&mut out, src, width, height, scale, &settings),
        K_CROP => process_crop(&mut out, width, height, &settings),
        K_POSTER => process_poster(&mut out, width, height, &settings),
        K_TINT => process_tint(&mut out, width, height, &settings),
        _ => return Err("Invalid grade kind".into()),
    }
    Ok(out)
}

fn process_grade(out: &mut [u8], w: usize, h: usize, s: &[f64]) {
    let light = 2.0f64.powf(get(s, S_EXPOSURE));
    let co = 1.0 + get(s, S_CONTRAST) / 100.0;
    let sat = 1.0 + get(s, S_SAT) / 100.0;
    let temp = get(s, S_WARM) * 0.62;
    let tint = get(s, S_TINT) * 0.45;
    for p in 0..(w * h) {
        let i = p * 4;
        if out[i + 3] == 0 {
            continue;
        }
        let r = out[i] as f64;
        let g = out[i + 1] as f64;
        let b = out[i + 2] as f64;
        let lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
        let base = (lum * light - 127.5) * co + 127.5;
        let slope = sat * light * co;
        out[i] = clamp_byte(base + (r - lum) * slope + temp + tint * 0.4);
        out[i + 1] = clamp_byte(base + (g - lum) * slope - tint);
        out[i + 2] = clamp_byte(base + (b - lum) * slope - temp + tint * 0.4);
    }
}

fn clamp_byte(v: f64) -> u8 {
    if v.is_nan() {
        0
    } else {
        v.clamp(0.0, 255.0).round() as u8
    }
}

fn process_key(out: &mut [u8], w: usize, h: usize, s: &[f64]) {
    let floor = get(s, S_FLOOR) / 100.0;
    let hue = get(s, S_HUE);
    let tolerance = get(s, S_TOLERANCE);
    let soft = get(s, S_SOFT);
    let spill = get(s, S_SPILL);
    for p in 0..(w * h) {
        let i = p * 4;
        if out[i + 3] == 0 {
            continue;
        }
        let r = out[i] as f64;
        let g = out[i + 1] as f64;
        let b = out[i + 2] as f64;
        let top = r.max(g).max(b);
        let bot = r.min(g).min(b);
        let diff = top - bot;
        if diff == 0.0 || diff / top < floor {
            continue;
        }
        let h0 = 60.0 * if top == r {
            (g - b) / diff
        } else if top == g {
            (b - r) / diff
        } else {
            4.0 + (r - g) / diff
        };
        let distance = ((h0 - hue + 540.0) % 360.0 - 180.0).abs();
        let x = clamp01((distance - tolerance) / soft);
        let alpha = x * x * (3.0 - 2.0 * x);
        out[i + 3] = clamp_byte(out[i + 3] as f64 * alpha);
        let clip = ((1.0 - alpha) * spill) / 100.0;
        for j in 0..3 {
            out[i + j] = clamp_byte(mix(out[i + j] as f64, lum_of(&out, i), clip));
        }
    }
}

fn lum_of(out: &[u8], i: usize) -> f64 {
    let r = out[i] as f64;
    let g = out[i + 1] as f64;
    let b = out[i + 2] as f64;
    r * 0.2126 + g * 0.7152 + b * 0.0722
}

fn process_tone(out: &mut [u8], w: usize, h: usize, s: &[f64]) {
    let gamma = get(s, S_GAMMA);
    let shadows = get(s, S_SHADOWS);
    let highlights = get(s, S_HIGHLIGHTS);
    let mut table = [0u8; 256];
    for x in 0..256 {
        let xf = x as f64 / 255.0;
        let v = 255.0
            * clamp01(
                xf.powf(1.0 / gamma)
                    + shadows * 0.004 * (1.0 - xf).powi(3)
                    + highlights * 0.004 * xf.powi(3),
            );
        table[x] = clamp_byte(v);
    }
    for p in 0..(w * h) {
        let i = p * 4;
        if out[i + 3] == 0 {
            continue;
        }
        out[i] = table[out[i] as usize];
        out[i + 1] = table[out[i + 1] as usize];
        out[i + 2] = table[out[i + 2] as usize];
    }
}

fn process_grain(out: &mut [u8], w: usize, h: usize, frame: f64, scale: f64, s: &[f64]) {
    let step = (get(s, S_SIZE) * scale).round().max(1.0) as usize;
    let seed_term = (frame.floor() + get(s, S_SEED) * 7919.0) as u32;
    for p in 0..(w * h) {
        let i = p * 4;
        if out[i + 3] == 0 {
            continue;
        }
        let mut n = (((p % w) / step) as u32).wrapping_mul(374761393)
            ^ (((p / w / step) as u32).wrapping_mul(668265263))
            ^ seed_term.wrapping_mul(1274126177);
        n = (n ^ (n >> 13)).wrapping_mul(1274126177);
        let noise = (((n ^ (n >> 16)) as f64) / 4294967296.0 - 0.5) * get(s, S_AMOUNT) * 1.75;
        for j in 0..3 {
            out[i + j] = clamp_byte(out[i + j] as f64 + noise);
        }
    }
}

fn process_split(out: &mut [u8], src: &[u8], w: usize, h: usize, scale: f64, s: &[f64]) {
    let _step = (get(s, S_SIZE) * scale).round().max(1.0) as usize;
    let shift = (get(s, S_OFFSET) * scale).round() as isize;
    let strength = get(s, S_MIX) / 100.0;
    let w_isize = w as isize;
    for p in 0..(w * h) {
        let i = p * 4;
        let x = (p % w) as isize;
        let lo = -x;
        let hi = w_isize - 1 - x;
        let a = clamp_isize(shift, lo, hi) as usize;
        let b = clamp_isize(-shift, lo, hi) as usize;
        out[i] = clamp_byte(mix(out[i] as f64, src[i + 4 * a] as f64, strength));
        out[i + 2] = clamp_byte(mix(out[i + 2] as f64, src[i + 2 + 4 * b] as f64, strength));
    }
}

fn clamp_isize(v: isize, lo: isize, hi: isize) -> isize {
    v.clamp(lo, hi)
}

fn process_crop(out: &mut [u8], w: usize, h: usize, s: &[f64]) {
    let left = get(s, S_LEFT);
    let right = get(s, S_RIGHT);
    let top = get(s, S_TOP);
    let bottom = get(s, S_BOTTOM);
    for p in 0..(w * h) {
        let i = p * 4;
        let x = (p % w) as f64 * 100.0 / w as f64;
        let y = (p / w) as f64 * 100.0 / h as f64;
        if x < left || x >= 100.0 - right || y < top || y >= 100.0 - bottom {
            out[i + 3] = 0;
        }
    }
}

fn process_poster(out: &mut [u8], w: usize, h: usize, s: &[f64]) {
    let levels = 255.0 / (get(s, S_STEPS) - 1.0);
    for p in 0..(w * h) {
        let i = p * 4;
        if out[i + 3] == 0 {
            continue;
        }
        for j in 0..3 {
            out[i + j] = clamp_byte((out[i + j] as f64 / levels).round() * levels);
        }
    }
}

fn process_tint(out: &mut [u8], w: usize, h: usize, s: &[f64]) {
    let [a, b, c] = hue(get(s, S_INKHUE));
    let strength = get(s, S_MIX) / 100.0;
    for p in 0..(w * h) {
        let i = p * 4;
        if out[i + 3] == 0 {
            continue;
        }
        let r = out[i] as f64;
        let g = out[i + 1] as f64;
        let bl = out[i + 2] as f64;
        let lum = r * 0.2126 + g * 0.7152 + bl * 0.0722;
        for j in 0..3 {
            let target = mix(8.0 + 36.0 * [a, b, c][j], 152.0 + 103.0 * [a, b, c][j], lum / 255.0);
            out[i + j] = clamp_byte(mix(out[i + j] as f64, target, strength));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(width: u32, height: u32, frame: f64, scale: f64, kind: u32, settings: &[f64; SETTINGS]) -> Vec<u8> {
        let mut input = Vec::new();
        input.extend_from_slice(&width.to_le_bytes());
        input.extend_from_slice(&height.to_le_bytes());
        input.extend_from_slice(&frame.to_le_bytes());
        input.extend_from_slice(&scale.to_le_bytes());
        input.extend_from_slice(&kind.to_le_bytes());
        for v in settings {
            input.extend_from_slice(&v.to_le_bytes());
        }
        let count = (width as usize) * (height as usize);
        let pixels: Vec<u8> = (0..count * 4).map(|i| (i % 256) as u8).collect();
        input.extend_from_slice(&pixels);
        input
    }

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
    fn grade_zero_settings_is_identity() {
        let mut s = [0.0f64; SETTINGS];
        let pixels = &[100, 150, 200, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_GRADE, &s, pixels);
        let out = process_grade_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn tone_identity_gamma_one() {
        let mut s = [0.0f64; SETTINGS];
        s[S_GAMMA] = 1.0;
        let pixels = &[100, 150, 200, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_TONE, &s, pixels);
        let out = process_grade_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn poster_steps_two_buckets_to_0_or_255() {
        let mut s = [0.0f64; SETTINGS];
        s[S_STEPS] = 2.0;
        let pixels = &[100, 150, 200, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_POSTER, &s, pixels);
        let out = process_grade_pixels(&bytes).unwrap();
        assert_eq!(out, &[0, 255, 255, 255]);
    }

    #[test]
    fn tint_ink_hue_zero_mix_full() {
        let mut s = [0.0f64; SETTINGS];
        s[S_INKHUE] = 0.0;
        s[S_MIX] = 100.0;
        let pixels = &[0, 0, 0, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_TINT, &s, pixels);
        let out = process_grade_pixels(&bytes).unwrap();
        assert_eq!(out, &[44, 8, 8, 255]);
    }

    #[test]
    fn crop_left_half_clears_first_two_of_three() {
        let mut s = [0.0f64; SETTINGS];
        s[S_LEFT] = 50.0;
        let pixels = &[1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255];
        let bytes = request_payload(3, 1, 0.0, 1.0, K_CROP, &s, pixels);
        let out = process_grade_pixels(&bytes).unwrap();
        assert_eq!(out, &[1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 255]);
    }

    #[test]
    fn grain_zero_amount_is_identity() {
        let mut s = [0.0f64; SETTINGS];
        s[S_AMOUNT] = 0.0;
        let pixels = &[10, 20, 30, 255];
        let bytes = request_payload(1, 1, 5.0, 1.0, K_GRAIN, &s, pixels);
        let out = process_grade_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn split_zero_mix_is_identity() {
        let mut s = [0.0f64; SETTINGS];
        s[S_MIX] = 0.0;
        let pixels = &[10, 20, 30, 255];
        let bytes = request_payload(1, 1, 0.0, 1.0, K_SPLIT, &s, pixels);
        let out = process_grade_pixels(&bytes).unwrap();
        assert_eq!(out, pixels);
    }

    #[test]
    fn rejects_truncated_and_zero_dimensions() {
        assert!(process_grade_pixels(&[]).is_err());
        assert!(process_grade_pixels(&request(0, 1, 0.0, 1.0, K_GRADE, &[0.0; SETTINGS])).is_err());
        assert!(process_grade_pixels(&request(1, 1, f64::NAN, 1.0, K_GRADE, &[0.0; SETTINGS])).is_err());
    }
}
