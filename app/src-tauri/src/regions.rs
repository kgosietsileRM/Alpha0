//! Bounded four-connected pixel selection for the desktop editor.
const MAX_PIXELS: usize = 4_000_000;
const MAX_SEEDS: usize = 65536;
const MAX_REQUEST: usize = 64 * 1024 * 1024;

/// u32 width, height, seed count, flags (bit 0 connected, bit 1 adaptive),
/// f64 tolerance; u32 seed indices, then RGBA bytes. Output: one mask byte
/// per pixel. Seeds and neighbor order match the TypeScript implementation.
pub fn region(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 24 || input.len() > MAX_REQUEST {
        return Err("Invalid selection request size".into());
    }
    let u32_at = |i| u32::from_le_bytes(input[i..i + 4].try_into().unwrap()) as usize;
    let (w, h, seeds, flags) = (u32_at(0), u32_at(4), u32_at(8), u32_at(12));
    let tolerance = f64::from_le_bytes(input[16..24].try_into().unwrap());
    let n = w.checked_mul(h).ok_or("Invalid selection dimensions")?;
    let expected = seeds
        .checked_mul(4)
        .and_then(|v| v.checked_add(24))
        .and_then(|v| n.checked_mul(4).and_then(|p| v.checked_add(p)));
    if w == 0
        || h == 0
        || n > MAX_PIXELS
        || seeds == 0
        || seeds > MAX_SEEDS
        || flags > 3
        || !tolerance.is_finite()
        || expected != Some(input.len())
    {
        return Err("Invalid selection request".into());
    }
    let mut points = Vec::with_capacity(seeds);
    for i in 0..seeds {
        let index = u32_at(24 + i * 4);
        if index >= n {
            return Err("Invalid selection seed".into());
        }
        points.push(index);
    }
    let data = &input[24 + seeds * 4..];
    let contrast = |a: usize, b: usize| -> f64 {
        (0..4)
            .map(|c| (data[a * 4 + c] as i32 - data[b * 4 + c] as i32).abs())
            .max()
            .unwrap() as f64
    };
    let mut out = vec![0u8; n];
    if flags & 1 == 0 {
        for i in 0..n {
            if contrast(points[0], i) <= tolerance {
                out[i] = 255;
            }
        }
        return Ok(out);
    }
    let mut queue = Vec::with_capacity(n);
    let mut origins = if flags & 2 != 0 {
        vec![0u32; n]
    } else {
        Vec::new()
    };
    for &i in &points {
        if out[i] == 0 {
            queue.push(i);
            out[i] = 255;
            if !origins.is_empty() {
                origins[i] = i as u32;
            }
        }
    }
    let mut head = 0;
    while head < queue.len() {
        let p = queue[head];
        head += 1;
        let mut push = |i: usize| {
            if out[i] != 0 {
                return;
            }
            if !origins.is_empty() {
                if contrast(p, i) > tolerance * 0.74 + 8.0
                    || contrast(origins[p] as usize, i) > tolerance * 2.0 + 12.0
                {
                    return;
                }
                origins[i] = origins[p];
            } else if contrast(points[0], i) > tolerance {
                return;
            }
            out[i] = 255;
            queue.push(i);
        };
        if p % w != 0 {
            push(p - 1);
        }
        if p % w != w - 1 {
            push(p + 1);
        }
        if p >= w {
            push(p - w);
        }
        if p < n - w {
            push(p + w);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request(flags: u32, tolerance: f64, pixels: &[u8]) -> Vec<u8> {
        let mut input = Vec::new();
        for n in [3u32, 1, 1, flags] {
            input.extend_from_slice(&n.to_le_bytes());
        }
        input.extend_from_slice(&tolerance.to_le_bytes());
        input.extend_from_slice(&0u32.to_le_bytes());
        input.extend_from_slice(pixels);
        input
    }
    #[test]
    fn connected_does_not_cross_a_contrasting_pixel() {
        let px = [0, 0, 0, 255, 100, 0, 0, 255, 0, 0, 0, 255];
        assert_eq!(region(&request(1, 5.0, &px)).unwrap(), [255, 0, 0]);
        assert_eq!(region(&request(0, 5.0, &px)).unwrap(), [255, 0, 255]);
    }
    #[test]
    fn rejects_bad_request() {
        assert!(region(&[]).is_err());
        assert!(region(&request(4, 5.0, &[0; 12])).is_err());
        assert!(region(&request(1, f64::NAN, &[0; 12])).is_err());
        assert!(region(&request(1, 5.0, &[0; 11])).is_err());
    }
}

/// Color bucket or magic erase. Header: width, height, seed, connected u32;
/// tolerance and opacity f64; tool (0 bucket, 1 erase), blend (0..5), alpha
/// lock and selection-present flags u32; RGB and padding (4 bytes), followed
/// by RGBA pixels and optional one-byte-per-pixel selection.
pub fn fill(input: &[u8]) -> Result<Vec<u8>, String> {
    const HEADER: usize = 52;
    if input.len() < HEADER || input.len() > MAX_REQUEST {
        return Err("Invalid fill request size".into());
    }
    let u32_at = |i| u32::from_le_bytes(input[i..i + 4].try_into().unwrap()) as usize;
    let (w, h, seed, connected) = (u32_at(0), u32_at(4), u32_at(8), u32_at(12));
    let tolerance = f64::from_le_bytes(input[16..24].try_into().unwrap());
    let opacity = f64::from_le_bytes(input[24..32].try_into().unwrap());
    let (tool, blend, lock, has_mask) = (u32_at(32), u32_at(36), u32_at(40), u32_at(44));
    let n = w.checked_mul(h).ok_or("Invalid fill dimensions")?;
    let expected = n
        .checked_mul(4 + has_mask)
        .and_then(|v| v.checked_add(HEADER));
    if w == 0
        || h == 0
        || n > MAX_PIXELS
        || seed >= n
        || connected > 1
        || tool > 1
        || blend > 5
        || lock > 1
        || has_mask > 1
        || !tolerance.is_finite()
        || !opacity.is_finite()
        || !(0.0..=1.0).contains(&opacity)
        || expected != Some(input.len())
    {
        return Err("Invalid fill request".into());
    }
    let pixels = &input[HEADER..HEADER + n * 4];
    let mut request = Vec::with_capacity(28 + pixels.len());
    request.extend_from_slice(&(w as u32).to_le_bytes());
    request.extend_from_slice(&(h as u32).to_le_bytes());
    request.extend_from_slice(&1u32.to_le_bytes());
    request.extend_from_slice(&(connected as u32).to_le_bytes());
    request.extend_from_slice(&tolerance.to_le_bytes());
    request.extend_from_slice(&(seed as u32).to_le_bytes());
    request.extend_from_slice(pixels);
    let flood = region(&request)?;
    let selection = if has_mask == 1 {
        Some(&input[HEADER + n * 4..])
    } else {
        None
    };
    let color = &input[48..51];
    let mut out = pixels.to_vec();
    let byte = |n: f64| -> u8 {
        if n.is_nan() {
            0
        } else {
            n.clamp(0.0, 255.0).round_ties_even() as u8
        }
    };
    for i in 0..n {
        let selected = selection.map_or(255, |mask| mask[i]);
        if selected == 0 || flood[i] == 0 {
            continue;
        }
        let amount = opacity * (selected as f64 / 255.0);
        let p = 4 * i;
        if tool == 1 {
            out[p + 3] = byte(out[p + 3] as f64 * (1.0 - amount));
            continue;
        }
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
            let base = out[p + c] as f64;
            let src = color[c] as f64;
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
mod fill_tests {
    use super::*;
    fn request(tool: u32, blend: u32, lock: u32, mask: bool) -> Vec<u8> {
        let mut req = Vec::new();
        for v in [2u32, 1, 0, 1] {
            req.extend_from_slice(&v.to_le_bytes());
        }
        req.extend_from_slice(&255.0f64.to_le_bytes());
        req.extend_from_slice(&0.5f64.to_le_bytes());
        for v in [tool, blend, lock, mask as u32] {
            req.extend_from_slice(&v.to_le_bytes());
        }
        req.extend_from_slice(&[255, 0, 0, 0]);
        req.extend_from_slice(&[0, 0, 0, 255, 0, 0, 0, 0]);
        if mask {
            req.extend_from_slice(&[255, 0]);
        }
        req
    }
    #[test]
    fn fills_or_erases_with_selection_and_alpha_lock() {
        assert_eq!(
            fill(&request(0, 0, 0, true)).unwrap(),
            [128, 0, 0, 255, 0, 0, 0, 0]
        );
        assert_eq!(
            fill(&request(1, 0, 0, true)).unwrap(),
            [0, 0, 0, 128, 0, 0, 0, 0]
        );
        assert_eq!(
            fill(&request(0, 0, 1, false)).unwrap(),
            [128, 0, 0, 255, 0, 0, 0, 0]
        );
    }
    #[test]
    fn rejects_bad_requests() {
        assert!(fill(&[]).is_err());
        let mut req = request(0, 0, 0, false);
        req[44..48].copy_from_slice(&2u32.to_le_bytes());
        assert!(fill(&req).is_err());
    }
}

/// Clear a selection or crop pixels outside a rectangle. Header: width,
/// height, kind (0 clear, 1 crop), mask-present (u32), x/y/width/height f64;
/// then RGBA pixels and an optional one-byte-per-pixel selection.
pub fn crop_or_clear(input: &[u8]) -> Result<Vec<u8>, String> {
    const HEADER: usize = 48;
    if input.len() < HEADER || input.len() > MAX_REQUEST {
        return Err("Invalid pixel operation size".into());
    }
    let u32_at = |i| u32::from_le_bytes(input[i..i + 4].try_into().unwrap()) as usize;
    let (w, h, kind, has_mask) = (u32_at(0), u32_at(4), u32_at(8), u32_at(12));
    let f64_at = |i| f64::from_le_bytes(input[i..i + 8].try_into().unwrap());
    let (x, y, rw, rh) = (f64_at(16), f64_at(24), f64_at(32), f64_at(40));
    let n = w.checked_mul(h).ok_or("Invalid dimensions")?;
    if w == 0
        || h == 0
        || n > MAX_PIXELS
        || kind > 1
        || has_mask > 1
        || ![x, y, rw, rh].iter().all(|v| v.is_finite())
        || rw < 0.0
        || rh < 0.0
        || n.checked_mul(4 + has_mask)
            .and_then(|v| v.checked_add(HEADER))
            != Some(input.len())
    {
        return Err("Invalid pixel operation".into());
    }
    let mut result = input[HEADER..HEADER + n * 4].to_vec();
    if kind == 0 {
        let mask = if has_mask == 1 {
            Some(&input[HEADER + n * 4..])
        } else {
            None
        };
        for i in 0..n {
            let selected = mask.map_or(255, |m| m[i]);
            if selected != 0 {
                let alpha = result[4 * i + 3] as f64 * (1.0 - selected as f64 / 255.0);
                result[4 * i + 3] = alpha.clamp(0.0, 255.0).round_ties_even() as u8;
            }
        }
    } else if rw >= 1.0 && rh >= 1.0 {
        for i in 0..n {
            let px = (i % w) as f64 + 0.5;
            let py = (i / w) as f64 + 0.5;
            if px < x || px >= x + rw || py < y || py >= y + rh {
                result[4 * i + 3] = 0;
            }
        }
    }
    Ok(result)
}

#[cfg(test)]
mod crop_tests {
    use super::*;
    fn request(kind: u32, mask: bool) -> Vec<u8> {
        let mut r = Vec::new();
        for v in [3u32, 1, kind, mask as u32] {
            r.extend_from_slice(&v.to_le_bytes());
        }
        for v in [0.0f64, 0.0, 2.0, 1.0] {
            r.extend_from_slice(&v.to_le_bytes());
        }
        r.extend_from_slice(&[1, 2, 3, 255, 4, 5, 6, 128, 7, 8, 9, 1]);
        if mask {
            r.extend_from_slice(&[255, 128, 0]);
        }
        r
    }
    #[test]
    fn crops_and_clears_without_touching_rgb() {
        assert_eq!(
            crop_or_clear(&request(1, false)).unwrap(),
            [1, 2, 3, 255, 4, 5, 6, 128, 7, 8, 9, 0]
        );
        assert_eq!(
            crop_or_clear(&request(0, true)).unwrap(),
            [1, 2, 3, 0, 4, 5, 6, 64, 7, 8, 9, 1]
        );
    }
    #[test]
    fn rejects_malformed_requests() {
        assert!(crop_or_clear(&[]).is_err());
        assert!(crop_or_clear(&request(2, false)).is_err());
    }
}

/// Object-selection request: width, height, left/right/top/bottom and center
/// pixel (u32), tolerance (f64), then RGBA pixels. Returns a binary mask.
pub fn subject(input: &[u8]) -> Result<Vec<u8>, String> {
    const HEADER: usize = 36;
    if input.len() < HEADER || input.len() > MAX_REQUEST {
        return Err("Invalid subject request size".into());
    }
    let u = |i| u32::from_le_bytes(input[i..i + 4].try_into().unwrap()) as usize;
    let (w, h, left, right, top, bottom, center) = (u(0), u(4), u(8), u(12), u(16), u(20), u(24));
    let tolerance = f64::from_le_bytes(input[28..36].try_into().unwrap());
    let n = w.checked_mul(h).ok_or("Invalid subject dimensions")?;
    if w == 0
        || h == 0
        || n > MAX_PIXELS
        || left > right
        || right >= w
        || top > bottom
        || bottom >= h
        || center >= n
        || !tolerance.is_finite()
        || n.checked_mul(4).and_then(|v| v.checked_add(HEADER)) != Some(input.len())
    {
        return Err("Invalid subject request".into());
    }
    let data = &input[HEADER..];
    let contrast = |a: usize, b: usize| -> f64 {
        (0..4)
            .map(|c| (data[4 * a + c] as i32 - data[4 * b + c] as i32).abs())
            .max()
            .unwrap() as f64
    };
    let mut mask = vec![0u8; n];
    for y in top..=bottom {
        mask[y * w + left..=y * w + right].fill(255);
    }
    let mut queue = Vec::with_capacity((right - left + 1) * (bottom - top + 1));
    let mut palette = Vec::with_capacity(32);
    {
        let mut add_edge = |i: usize| {
            if mask[i] == 0 {
                return;
            }
            if palette.len() < 32
                && !palette
                    .iter()
                    .any(|&p| contrast(p, i) <= tolerance * 0.65 + 5.0)
            {
                palette.push(i);
            }
            mask[i] = 0;
            queue.push(i);
        };
        for x in left..=right {
            add_edge(top * w + x);
            add_edge(bottom * w + x);
        }
        for y in top..=bottom {
            add_edge(y * w + left);
            add_edge(y * w + right);
        }
    }
    let mut head = 0;
    while head < queue.len() {
        let p = queue[head];
        head += 1;
        let mut add = |i: usize| {
            if mask[i] == 0
                || contrast(i, p) > tolerance + 8.0
                || !palette
                    .iter()
                    .any(|&color| contrast(color, i) < tolerance * 1.5 + 12.0)
            {
                return;
            }
            mask[i] = 0;
            queue.push(i);
        };
        if p % w != 0 {
            add(p - 1);
        }
        if p % w < w - 1 {
            add(p + 1);
        }
        if p >= w {
            add(p - w);
        }
        if p < n - w {
            add(p + w);
        }
    }
    if !mask.iter().any(|&v| v != 0) {
        let mut request = Vec::with_capacity(28 + data.len());
        for v in [w as u32, h as u32, 1, 1] {
            request.extend_from_slice(&v.to_le_bytes());
        }
        request.extend_from_slice(&tolerance.to_le_bytes());
        request.extend_from_slice(&(center as u32).to_le_bytes());
        request.extend_from_slice(data);
        let fallback = region(&request)?;
        for y in top..=bottom {
            mask[y * w + left..=y * w + right]
                .copy_from_slice(&fallback[y * w + left..=y * w + right]);
        }
    }
    Ok(mask)
}

#[cfg(test)]
mod subject_tests {
    use super::*;
    #[test]
    fn selects_foreground_inside_a_background_boundary() {
        let mut r = Vec::new();
        for v in [3u32, 3, 0, 2, 0, 2, 4] {
            r.extend_from_slice(&v.to_le_bytes());
        }
        r.extend_from_slice(&10.0f64.to_le_bytes());
        for i in 0..9 {
            r.extend_from_slice(if i == 4 {
                &[255, 255, 255, 255]
            } else {
                &[0, 0, 0, 255]
            });
        }
        assert_eq!(subject(&r).unwrap(), [0, 0, 0, 0, 255, 0, 0, 0, 0]);
        assert!(subject(&r[..40]).is_err());
    }
}
