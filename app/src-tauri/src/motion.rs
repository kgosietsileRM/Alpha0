//! Small-frame block matching for footage slow motion.
/// Request: width and height (u32 LE), followed by two RGBA frames. Response:
/// horizontal then vertical signed-byte displacements in row-major block order.
pub fn estimate(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 8 {
        return Err("Invalid motion request".into());
    }
    let w = u32::from_le_bytes(input[0..4].try_into().unwrap()) as usize;
    let h = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    if !(32..=176).contains(&w) || !(32..=176).contains(&h) || input.len() != 8 + w * h * 8 {
        return Err("Invalid motion dimensions".into());
    }
    let count = w * h;
    let lum = |data: &[u8]| -> Vec<u8> {
        data.chunks_exact(4)
            .map(|p| ((p[0] as u32 * 3 + p[1] as u32 * 6 + p[2] as u32) / 10) as u8)
            .collect()
    };
    let a = lum(&input[8..8 + count * 4]);
    let b = lum(&input[8 + count * 4..]);
    let cols = w.div_ceil(8) + 1;
    let rows = h.div_ceil(8) + 1;
    let mut out = vec![0u8; cols * rows * 2];
    for row in 0..rows {
        for col in 0..cols {
            let x = (col * 8).clamp(10, w - 11) as isize;
            let y = (row * 8).clamp(10, h - 11) as isize;
            let mut best = i32::MAX;
            for dy in -6isize..=6 {
                for dx in -6isize..=6 {
                    let mut score = 2 * (dx * dx + dy * dy) as i32;
                    for v in (-4isize..=4).step_by(2) {
                        if score >= best {
                            break;
                        }
                        for u in (-4isize..=4).step_by(2) {
                            let p = (v + y) * w as isize + x + u;
                            let q = p + dy * w as isize + dx;
                            score += (a[p as usize] as i32 - b[q as usize] as i32).abs();
                        }
                    }
                    if score < best {
                        best = score;
                        let i = row * cols + col;
                        out[i] = dx as i8 as u8;
                        out[cols * rows + i] = dy as i8 as u8;
                    }
                }
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn flat_frames_have_zero_motion() {
        let mut input = vec![0; 8 + 32 * 32 * 8];
        input[0..4].copy_from_slice(&32u32.to_le_bytes());
        input[4..8].copy_from_slice(&32u32.to_le_bytes());
        assert_eq!(estimate(&input).unwrap(), vec![0; 50]);
    }
    #[test]
    fn rejects_invalid_sizes() {
        assert!(estimate(&[]).is_err());
        let mut input = vec![0; 8];
        input[0..4].copy_from_slice(&177u32.to_le_bytes());
        input[4..8].copy_from_slice(&32u32.to_le_bytes());
        assert!(estimate(&input).is_err());
        input[0..4].copy_from_slice(&32u32.to_le_bytes());
        assert!(estimate(&input).is_err());
    }
}

/// Request: output width, height, field width, height (u32 LE), blend f64 LE,
/// signed X and Y fields, then two full-resolution RGBA frames.
pub fn warp(input: &[u8]) -> Result<Vec<u8>, String> {
    const LIMIT: usize = 64 * 1024 * 1024;
    if input.len() < 24 || input.len() > LIMIT {
        return Err("Invalid motion frame request size".into());
    }
    let u32_at = |i| u32::from_le_bytes(input[i..i + 4].try_into().unwrap()) as usize;
    let (w, h, fw, fh) = (u32_at(0), u32_at(4), u32_at(8), u32_at(12));
    let t = f64::from_le_bytes(input[16..24].try_into().unwrap());
    if w == 0
        || h == 0
        || !(32..=176).contains(&fw)
        || !(32..=176).contains(&fh)
        || !t.is_finite()
        || !(0.0..=1.0).contains(&t)
    {
        return Err("Invalid motion frame settings".into());
    }
    let cols = fw.div_ceil(8) + 1;
    let count = cols * (fh.div_ceil(8) + 1);
    let pixels = w
        .checked_mul(h)
        .and_then(|v| v.checked_mul(4))
        .ok_or("Invalid motion frame dimensions")?;
    let expected = pixels
        .checked_mul(2)
        .and_then(|v| v.checked_add(24 + count * 2));
    if expected != Some(input.len()) {
        return Err("Invalid motion frame length".into());
    }
    let xfield = &input[24..24 + count];
    let yfield = &input[24 + count..24 + count * 2];
    if xfield
        .iter()
        .chain(yfield)
        .any(|&v| !(-6..=6).contains(&(v as i8)))
    {
        return Err("Invalid motion vector".into());
    }
    let a = &input[24 + count * 2..24 + count * 2 + pixels];
    let b = &input[24 + count * 2 + pixels..];
    let mut out = vec![0u8; pixels];
    let scale_x = w as f64 / fw as f64;
    let scale_y = h as f64 / fh as f64;
    let mix = |a: f64, b: f64, t: f64| a + (b - a) * t;
    let coordinate = js_coordinate;
    for y in 0..h {
        for x in 0..w {
            let xx = x as f64 / scale_x / 8.0;
            let yy = y as f64 / scale_y / 8.0;
            let (u, v) = (xx.fract(), yy.fract());
            let i = yy as usize * cols + xx as usize;
            let sample = |f: &[u8]| {
                let v_at = |j| f[j] as i8 as f64;
                mix(
                    mix(v_at(i), v_at(i + 1), u),
                    mix(v_at(i + cols), v_at(i + cols + 1), u),
                    v,
                )
            };
            let dx = scale_x * sample(xfield);
            let dy = scale_y * sample(yfield);
            let i1 = 4 * (coordinate(y as f64 - dy * t, h) * w + coordinate(x as f64 - dx * t, w));
            let i2 = 4
                * (coordinate(y as f64 + dy * (1.0 - t), h) * w
                    + coordinate(x as f64 + dx * (1.0 - t), w));
            let dest = 4 * (y * w + x);
            for j in 0..4 {
                out[dest + j] = mix(a[i1 + j] as f64, b[i2 + j] as f64, t)
                    .clamp(0.0, 255.0)
                    .round_ties_even() as u8;
            }
        }
    }
    Ok(out)
}

// Math.round rounds ties upward without first adding 0.5 (which can itself round).
fn js_coordinate(n: f64, max: usize) -> usize {
    let floor = n.floor();
    (floor + if n - floor >= 0.5 { 1.0 } else { 0.0 }).clamp(0.0, (max - 1) as f64) as usize
}

#[cfg(test)]
mod warp_tests {
    use super::{js_coordinate, warp};
    #[test]
    fn coordinates_respect_values_just_below_half() {
        assert_eq!(js_coordinate(f64::from_bits(0.5f64.to_bits() - 1), 3), 0);
        assert_eq!(js_coordinate(0.5, 3), 1);
        assert_eq!(js_coordinate(-0.5, 3), 0);
    }
    fn request() -> Vec<u8> {
        let mut input = Vec::new();
        for n in [2u32, 1, 32, 32] {
            input.extend_from_slice(&n.to_le_bytes());
        }
        input.extend_from_slice(&0.5f64.to_le_bytes());
        input.extend_from_slice(&[0; 50]);
        input.extend_from_slice(&[0, 1, 2, 255, 100, 101, 102, 255]);
        input.extend_from_slice(&[1, 2, 3, 255, 101, 102, 103, 255]);
        input
    }
    #[test]
    fn blends_with_clamped_array_ties_to_even() {
        assert_eq!(
            warp(&request()).unwrap(),
            [0, 2, 2, 255, 100, 102, 102, 255]
        );
    }
    #[test]
    fn rejects_malformed_or_unsafe_inputs() {
        let mut input = request();
        assert!(warp(&input[..30]).is_err());
        input[24] = 7;
        assert!(warp(&input).is_err());
        input[24] = 0;
        input[16..24].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(warp(&input).is_err());
        input[16..24].copy_from_slice(&0.5f64.to_le_bytes());
        input[..4].copy_from_slice(&u32::MAX.to_le_bytes());
        input[4..8].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(warp(&input).is_err());
    }
}
