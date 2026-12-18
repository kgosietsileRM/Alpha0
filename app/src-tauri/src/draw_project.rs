//! Project a quadrilateral from a frozen pixel plane into its bounding box.
const MAX_PIXELS: usize = 4_000_000;
fn cross(a: [f64; 2], b: [f64; 2]) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}
fn sub(a: [f64; 2], b: [f64; 2]) -> [f64; 2] {
    [a[0] - b[0], a[1] - b[1]]
}

/// Width, height (u32 LE), four points (f64 LE), followed by RGBA.
pub fn project(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 72 || input.len() > 64 * 1024 * 1024 {
        return Err("Invalid projection size".into());
    }
    let w = u32::from_le_bytes(input[0..4].try_into().unwrap()) as usize;
    let h = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let n = w.checked_mul(h).ok_or("Invalid dimensions")?;
    if w == 0
        || h == 0
        || n > MAX_PIXELS
        || n.checked_mul(4).and_then(|v| v.checked_add(72)) != Some(input.len())
    {
        return Err("Invalid projection dimensions".into());
    }
    let mut points = [[0.0; 2]; 4];
    for i in 0..4 {
        for j in 0..2 {
            let k = 8 + (i * 2 + j) * 8;
            points[i][j] = f64::from_le_bytes(input[k..k + 8].try_into().unwrap());
            if !points[i][j].is_finite() || points[i][j].abs() > 1_000_000.0 {
                return Err("Invalid projection point".into());
            }
        }
    }
    // Strict convexity makes the projective denominator nonzero in the image.
    let signs: Vec<_> = (0..4)
        .map(|i| {
            cross(
                sub(points[(i + 1) % 4], points[i]),
                sub(points[(i + 2) % 4], points[i]),
            )
        })
        .collect();
    if !(signs.iter().all(|v| *v > 1.0) || signs.iter().all(|v| *v < -1.0)) {
        return Err("Invalid projection quadrilateral".into());
    }
    let [a, b, c, d] = points;
    let u = sub(b, c);
    let v = sub(d, c);
    let z = [a[0] + c[0] - (b[0] + d[0]), a[1] + c[1] - (b[1] + d[1])];
    let den = cross(u, v);
    let g = if den != 0.0 { cross(z, v) / den } else { 0.0 };
    let q = if den != 0.0 { cross(u, z) / den } else { 0.0 };
    let x = [b[0] * (1.0 + g) - a[0], b[1] * (1.0 + g) - a[1]];
    let y = [d[0] * (1.0 + q) - a[0], d[1] * (1.0 + q) - a[1]];
    let left = points.iter().map(|p| p[0]).fold(f64::INFINITY, f64::min);
    let top = points.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
    let right = points
        .iter()
        .map(|p| p[0])
        .fold(f64::NEG_INFINITY, f64::max);
    let bottom = points
        .iter()
        .map(|p| p[1])
        .fold(f64::NEG_INFINITY, f64::max);
    let r = right - left;
    let s = bottom - top;
    let x0 = left.floor().max(0.0).min(w as f64) as usize;
    let y0 = top.floor().max(0.0).min(h as f64) as usize;
    let x1 = (left + r).ceil().max(0.0).min(w as f64) as usize;
    let y1 = (top + s).ceil().max(0.0).min(h as f64) as usize;
    let mut out = vec![0; 4 * n];
    let source = &input[72..];
    for yy in y0..y1 {
        for xx in x0..x1 {
            let sx = (xx as f64 - left + 0.5) / r;
            let sy = (yy as f64 - top + 0.5) / s;
            let z = 1.0 + g * sx + q * sy;
            let px = (a[0] + x[0] * sx + y[0] * sy) / z;
            let py = (a[1] + x[1] * sx + y[1] * sy) / z;
            if !px.is_finite() || !py.is_finite() {
                return Err("Invalid projection mapping".into());
            }
            let ix = px.floor().clamp(0.0, (w - 1) as f64) as usize;
            let iy = py.floor().clamp(0.0, (h - 1) as f64) as usize;
            let i = 4 * (yy * w + xx);
            let j = 4 * (iy * w + ix);
            out[i..i + 4].copy_from_slice(&source[j..j + 4]);
        }
    }
    Ok(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identity_and_invalid() {
        let mut v = Vec::new();
        v.extend_from_slice(&2u32.to_le_bytes());
        v.extend_from_slice(&2u32.to_le_bytes());
        for x in [0.0f64, 0.0, 2.0, 0.0, 2.0, 2.0, 0.0, 2.0] {
            v.extend_from_slice(&x.to_le_bytes());
        }
        v.extend(0..16);
        assert_eq!(project(&v).unwrap(), (0..16).collect::<Vec<_>>());
        assert!(project(&v[..70]).is_err());
        v[8..16].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(project(&v).is_err());
    }
}
