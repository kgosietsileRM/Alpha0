//! Bounded gradient painting with the same non-premultiplied blend rules as the editor.
const MAX_PIXELS: usize = 4_000_000;
fn byte(v: f64) -> u8 {
    if v.is_nan() {
        0
    } else {
        v.clamp(0.0, 255.0).round_ties_even() as u8
    }
}
/// w,h,blend,lock,mask,gradient (u32), opacity, a.x,a.y,b.x,b.y (f64), RGB endpoints (6 bytes), two reserved bytes, RGBA and optional mask.
pub fn paint(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 72 || input.len() > 64 * 1024 * 1024 {
        return Err("Invalid gradient request size".into());
    }
    let u = |i| u32::from_le_bytes(input[i..i + 4].try_into().unwrap()) as usize;
    let f = |i| f64::from_le_bytes(input[i..i + 8].try_into().unwrap());
    let (w, h, blend, lock, mask, kind) = (u(0), u(4), u(8), u(12), u(16), u(20));
    let (opacity, ax, ay, bx, by) = (f(24), f(32), f(40), f(48), f(56));
    let n = w.checked_mul(h).ok_or("Invalid gradient dimensions")?;
    if w == 0
        || h == 0
        || n > MAX_PIXELS
        || blend > 5
        || lock > 1
        || mask > 1
        || kind > 4
        || ![opacity, ax, ay, bx, by].iter().all(|v| v.is_finite())
        || !(0.0..=1.0).contains(&opacity)
        || [ax, ay, bx, by].iter().any(|v| v.abs() > 1_000_000.0)
        || n.checked_mul(4 + mask).and_then(|v| v.checked_add(72)) != Some(input.len())
    {
        return Err("Invalid gradient request".into());
    }
    let dx = bx - ax;
    let dy = by - ay;
    let d = dx * dx + dy * dy;
    let d = if d == 0.0 { 1.0 } else { d };
    let selection = if mask == 1 {
        Some(&input[72 + n * 4..])
    } else {
        None
    };
    let mut out = input[72..72 + n * 4].to_vec();
    for i in 0..n {
        let selected = selection.map_or(255, |m| m[i]);
        if selected == 0 {
            continue;
        }
        let xx = (i % w) as f64 + 0.5 - ax;
        let yy = (i / w) as f64 + 0.5 - ay;
        let x = (xx * dx + yy * dy) / d;
        let y = (yy * dx - xx * dy) / d;
        let t = match kind {
            0 => x.clamp(0.0, 1.0),
            1 => x.hypot(y).min(1.0),
            2 => (1.0 + y.atan2(x) / (std::f64::consts::PI * 2.0)) % 1.0,
            3 => x.abs().min(1.0),
            _ => (x.abs() + y.abs()).min(1.0),
        };
        let amount = opacity * (selected as f64 / 255.0);
        let p = i * 4;
        let backdrop = out[p + 3] as f64 / 255.0;
        if lock == 1 && backdrop == 0.0 {
            continue;
        }
        let alpha = amount + (1.0 - amount) * backdrop;
        if alpha == 0.0 {
            continue;
        }
        let weight = if lock == 1 { amount } else { amount / alpha };
        for c in 0..3 {
            let first = input[64 + c] as f64;
            let last = input[67 + c] as f64;
            let src = first + (last - first) * t;
            let base = out[p + c] as f64;
            let tint = match blend {
                1 => base * src / 255.0,
                2 => 255.0 - (255.0 - base) * (255.0 - src) / 255.0,
                3 => {
                    if base < 128.0 {
                        2.0 * base * src / 255.0
                    } else {
                        255.0 - 2.0 * (255.0 - base) * (255.0 - src) / 255.0
                    }
                }
                4 => base.min(src),
                5 => base.max(src),
                _ => src,
            };
            let brush = if lock == 1 {
                tint
            } else {
                src + (tint - src) * backdrop
            };
            out[p + c] = byte(base + (brush - base) * weight);
        }
        if lock == 0 {
            out[p + 3] = byte(255.0 * alpha);
        }
    }
    Ok(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn linear_and_invalid() {
        let mut v = Vec::new();
        for x in [2u32, 1, 0, 0, 0, 0] {
            v.extend_from_slice(&x.to_le_bytes());
        }
        for x in [1.0f64, 0.0, 0.0, 2.0, 0.0] {
            v.extend_from_slice(&x.to_le_bytes());
        }
        v.extend_from_slice(&[0, 0, 0, 200, 100, 0, 0, 0]);
        v.extend_from_slice(&[0; 8]);
        assert_eq!(paint(&v).unwrap(), [50, 25, 0, 255, 150, 75, 0, 255]);
        assert!(paint(&v[..71]).is_err());
        v[20..24].copy_from_slice(&5u32.to_le_bytes());
        assert!(paint(&v).is_err());
    }
}
