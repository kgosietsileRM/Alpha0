//! Selection moves, content-aware reconstruction and texture patches.
const MAX_REQUEST: usize = 64 * 1024 * 1024;
const MAX_PIXELS: usize = 4_000_000;
fn byte(v: f64) -> u8 {
    if v.is_nan() {
        0
    } else {
        v.clamp(0.0, 255.0).round_ties_even() as u8
    }
}
fn adjacent(i: usize, w: usize, n: usize) -> impl Iterator<Item = usize> {
    [
        if i % w != 0 { Some(i - 1) } else { None },
        if i % w != w - 1 { Some(i + 1) } else { None },
        if i >= w { Some(i - w) } else { None },
        if i < n - w { Some(i + w) } else { None },
    ]
    .into_iter()
    .flatten()
}

/// Reconstruct the selected hole from its edges, using the same deterministic
/// nearby patch search as the browser editor. The source mask is not modified.
fn heal(pixels: &mut [u8], mask: &[u8], w: usize, h: usize) {
    let n = w * h;
    let (mut left, mut top, mut right, mut bottom) = (w, h, 0, 0);
    let mut any = false;
    for (i, &v) in mask.iter().enumerate() {
        if v != 0 {
            any = true;
            left = left.min(i % w);
            right = right.max(i % w);
            top = top.min(i / w);
            bottom = bottom.max(i / w);
        }
    }
    if !any {
        return;
    }
    let source = pixels.to_vec();
    let mut unknown = mask.to_vec();
    let mut origin = vec![0usize; n];
    let mut queue = Vec::with_capacity((right - left + 1) * (bottom - top + 1));
    for y in top..=bottom {
        for x in left..=right {
            let i = y * w + x;
            if unknown[i] != 0 {
                for j in adjacent(i, w, n) {
                    if unknown[j] == 0 && origin[i] == 0 {
                        origin[i] = if origin[j] != 0 { origin[j] } else { j + 1 };
                        queue.push(i);
                    }
                }
            }
        }
    }
    let dirs: [isize; 8] = [
        -1,
        1,
        w as isize,
        -(w as isize),
        -(w as isize) - 1,
        -(w as isize) + 1,
        w as isize - 1,
        w as isize + 1,
    ];
    let texture = (right - left + 1) * (bottom - top + 1) < 500000;
    let mut head = 0;
    while head < queue.len() {
        let i = queue[head];
        head += 1;
        let mut cand = origin[i] - 1;
        let mut count = 0usize;
        let mut sums = [0usize; 4];
        for j in adjacent(i, w, n) {
            if unknown[j] == 0 {
                count += 1;
                for c in 0..4 {
                    sums[c] += pixels[4 * j + c] as usize;
                }
            }
        }
        if count == 0 {
            continue;
        }
        if texture {
            let mut cost = f64::INFINITY;
            let first = cand as isize;
            let ex = first % w as isize - (i % w) as isize;
            let ey = first / w as isize - (i / w) as isize;
            for k in -2isize..8 {
                let q = if k == -2 {
                    first
                } else if k == -1 {
                    first + ex + w as isize * ey
                } else {
                    let j = i as isize + dirs[k as usize];
                    if j >= 0
                        && j < n as isize
                        && unknown[j as usize] == 0
                        && origin[j as usize] != 0
                    {
                        origin[j as usize] as isize - 1 - dirs[k as usize]
                    } else {
                        -1
                    }
                };
                if q < 0 || q >= n as isize || mask[q as usize] != 0 {
                    continue;
                }
                let mut sum = 0usize;
                let mut used = 0usize;
                for d in dirs {
                    let v = i as isize + d;
                    let t = q + d;
                    if v < 0
                        || v >= n as isize
                        || t < 0
                        || t >= n as isize
                        || unknown[v as usize] != 0
                        || mask[t as usize] != 0
                    {
                        continue;
                    }
                    used += 1;
                    for c in 0..4 {
                        sum += (pixels[4 * v as usize + c] as i32
                            - source[4 * t as usize + c] as i32)
                            .unsigned_abs() as usize;
                    }
                }
                let e = if used > 0 {
                    sum as f64 / used as f64 + ((8 - used) * 2) as f64
                } else {
                    1e6
                };
                if e < cost {
                    cost = e;
                    cand = q as usize;
                }
            }
        }
        origin[i] = cand + 1;
        for c in 0..4 {
            pixels[4 * i + c] = byte(
                source[4 * cand + c] as f64 * 0.48 + ((1.0 - 0.48) * sums[c] as f64) / count as f64,
            );
        }
        unknown[i] = 0;
        for j in adjacent(i, w, n) {
            if unknown[j] != 0 && origin[j] == 0 {
                origin[j] = origin[i];
                queue.push(j);
            }
        }
    }
}

/// Header: width, height, dx, dy, mode, alt (u32/i32 LE), opacity f64;
/// then RGBA pixels and selection mask. Response: RGBA pixels then mask.
pub fn apply(input: &[u8]) -> Result<Vec<u8>, String> {
    const HEADER: usize = 32;
    if input.len() < HEADER || input.len() > MAX_REQUEST {
        return Err("Invalid move request size".into());
    }
    let u = |i| u32::from_le_bytes(input[i..i + 4].try_into().unwrap());
    let (w, h) = (u(0) as usize, u(4) as usize);
    let (dx, dy) = (u(8) as i32 as i64, u(12) as i32 as i64);
    let (mode, alt) = (u(16), u(20));
    let opacity = f64::from_le_bytes(input[24..32].try_into().unwrap());
    let n = w.checked_mul(h).ok_or("Invalid dimensions")?;
    if w == 0
        || h == 0
        || n > MAX_PIXELS
        || mode > 2
        || alt > 1
        || !opacity.is_finite()
        || !(0.0..=1.0).contains(&opacity)
        || n.checked_mul(5).and_then(|v| v.checked_add(HEADER)) != Some(input.len())
    {
        return Err("Invalid move request".into());
    }
    let source = &input[HEADER..HEADER + 4 * n];
    let mask = &input[HEADER + 4 * n..];
    let mut out = source.to_vec();
    let mut moved = vec![0u8; n];
    let target = |i: usize| -> Option<usize> {
        let x = (i % w) as i64 + dx;
        let y = (i / w) as i64 + dy;
        if x < 0 || x >= w as i64 || y < 0 || y >= h as i64 {
            None
        } else {
            Some(y as usize * w + x as usize)
        }
    };
    if mode < 2 {
        if alt == 0 {
            if mode == 1 {
                heal(&mut out, mask, w, h);
            } else {
                for i in 0..n {
                    if mask[i] != 0 {
                        out[4 * i + 3] =
                            byte(out[4 * i + 3] as f64 * (1.0 - mask[i] as f64 / 255.0));
                    }
                }
            }
        }
        for i in 0..n {
            if mask[i] != 0 {
                if let Some(k) = target(i) {
                    moved[k] = mask[i];
                    let amount = (mask[i] as f64 / 255.0 * source[4 * i + 3] as f64) / 255.0;
                    let alpha = amount + (1.0 - amount) * out[4 * k + 3] as f64 / 255.0;
                    if alpha < 0.00001 {
                        continue;
                    }
                    let t = amount / alpha;
                    for c in 0..3 {
                        let old = out[4 * k + c] as f64;
                        out[4 * k + c] = byte(old + t * (source[4 * i + c] as f64 - old));
                    }
                    out[4 * k + 3] = byte(alpha * 255.0);
                }
            }
        }
    } else {
        moved.copy_from_slice(mask);
        let edge = |i: usize| -> bool {
            i == 0
                || mask[i - 1] == 0
                || i + 1 == n
                || mask[i + 1] == 0
                || i + w >= n
                || mask[i + w] == 0
                || i < w
                || mask[i - w] == 0
        };
        let mut shifts = [0.0f64; 3];
        let mut count = 0usize;
        for i in 0..n {
            if mask[i] != 0 {
                if let Some(p) = target(i) {
                    if edge(i) {
                        for c in 0..3 {
                            shifts[c] += source[4 * i + c] as f64 - source[4 * p + c] as f64;
                        }
                        count += 1;
                    }
                }
            }
        }
        for i in 0..n {
            if mask[i] != 0 {
                let x = ((i % w) as i64 + dx).clamp(0, w as i64 - 1) as usize;
                let y = ((i / w) as i64 + dy).clamp(0, h as i64 - 1) as usize;
                let p = y * w + x;
                let smooth = if edge(i) { 0.55 } else { 1.0 };
                for c in 0..3 {
                    let old = out[4 * i + c] as f64;
                    let amount = (((source[4 * p + c] as f64 - old
                        + (shifts[c] * 0.75) / (count.max(1) as f64))
                        * mask[i] as f64)
                        / 255.0)
                        * opacity
                        * smooth
                        * 1.0;
                    out[4 * i + c] = byte(old + amount);
                }
            }
        }
    }
    out.extend_from_slice(&moved);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request(mode: u32, alt: u32) -> Vec<u8> {
        let mut r = Vec::new();
        for v in [3u32, 1, 1, 0, mode, alt] {
            r.extend_from_slice(&v.to_le_bytes());
        }
        r.extend_from_slice(&1.0f64.to_le_bytes());
        r.extend_from_slice(&[255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0]);
        r.extend_from_slice(&[255, 0, 0]);
        r
    }
    #[test]
    fn moves_or_copies_selection_and_returns_shifted_mask() {
        assert_eq!(
            apply(&request(0, 0)).unwrap(),
            [255, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 0, 0, 255, 0]
        );
        assert_eq!(
            apply(&request(0, 1)).unwrap(),
            [255, 0, 0, 255, 255, 0, 0, 255, 0, 0, 0, 0, 0, 255, 0]
        );
    }
    #[test]
    fn rejects_malformed_requests() {
        assert!(apply(&[]).is_err());
        assert!(apply(&request(3, 0)).is_err());
        assert!(apply(&request(0, 2)).is_err());
    }
}
