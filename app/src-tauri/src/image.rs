//! Image processing for desktop export. Input and output are bounded RGBA bytes.
const MAX_REQUEST: usize = 64 * 1024 * 1024;

/// Request: width u32, height u32, strength f64, DirectX flag u32, RGBA bytes.
/// Integer and float fields are little-endian. Uses the same periodic Sobel
/// stencil and clamped-array rounding as the material preview.
pub fn normal_map(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 20 || input.len() > MAX_REQUEST {
        return Err("Invalid normal map request size".into());
    }
    let width = u32::from_le_bytes(input[0..4].try_into().unwrap()) as usize;
    let height = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let strength = f64::from_le_bytes(input[8..16].try_into().unwrap());
    let direct_x = u32::from_le_bytes(input[16..20].try_into().unwrap());
    let count = width
        .checked_mul(height)
        .ok_or("Invalid image dimensions")?;
    let expected = count.checked_mul(4).and_then(|n| n.checked_add(20));
    if width == 0
        || height == 0
        || !strength.is_finite()
        || direct_x > 1
        || expected != Some(input.len())
    {
        return Err("Invalid normal map request".into());
    }
    let pixels = &input[20..];
    let mut heights = Vec::with_capacity(count);
    for rgba in pixels.chunks_exact(4) {
        let l = 0.2126 * rgba[0] as f64 + 0.7152 * rgba[1] as f64 + 0.0722 * rgba[2] as f64;
        heights.push((l * rgba[3] as f64 / 65025.0) as f32);
    }
    let mut out = vec![0u8; count * 4];
    let scale = strength * 0.25;
    let to_byte = |n: f64| -> u8 {
        if n.is_nan() {
            0
        } else {
            n.clamp(0.0, 255.0).round_ties_even() as u8
        }
    };
    for y in 0..height {
        let top = ((y + height - 1) % height) * width;
        let mid = y * width;
        let bottom = ((y + 1) % height) * width;
        for x in 0..width {
            let l = (x + width - 1) % width;
            let r = (x + 1) % width;
            let a = heights[top + l] as f64;
            let b = heights[top + x] as f64;
            let c = heights[top + r] as f64;
            let u = heights[mid + l] as f64;
            let v = heights[mid + r] as f64;
            let k = heights[bottom + l] as f64;
            let m = heights[bottom + x] as f64;
            let t = heights[bottom + r] as f64;
            let dx = (a + 2.0 * u + k - c - 2.0 * v - t) * scale;
            let dy = (k + 2.0 * m + t - a - 2.0 * b - c)
                * scale
                * if direct_x == 1 { -1.0 } else { 1.0 };
            let z = 127.0 / (1.0 + dx * dx + dy * dy).sqrt();
            let o = (mid + x) * 4;
            out[o] = to_byte(128.0 + z * dx);
            out[o + 1] = to_byte(128.0 + z * dy);
            out[o + 2] = to_byte(128.0 + z);
            out[o + 3] = 255;
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request(width: u32, height: u32, strength: f64, dx: u32, pixels: &[u8]) -> Vec<u8> {
        let mut input = Vec::new();
        input.extend_from_slice(&width.to_le_bytes());
        input.extend_from_slice(&height.to_le_bytes());
        input.extend_from_slice(&strength.to_le_bytes());
        input.extend_from_slice(&dx.to_le_bytes());
        input.extend_from_slice(pixels);
        input
    }
    #[test]
    fn flat_or_single_pixel_points_up() {
        let bytes = request(1, 1, 5.0, 0, &[45, 90, 125, 12]);
        assert_eq!(normal_map(&bytes).unwrap(), [128, 128, 255, 255]);
    }
    #[test]
    fn rejects_invalid_dimensions_and_nonfinite_strength() {
        assert!(normal_map(&[]).is_err());
        assert!(normal_map(&request(0, 1, 1.0, 0, &[])).is_err());
        assert!(normal_map(&request(1, 1, f64::NAN, 0, &[0; 4])).is_err());
        assert!(normal_map(&request(1, 1, 1.0, 0, &[0; 3])).is_err());
    }
}

/// Request: pixel count u32, then three descriptors (present u32, strength
/// f64, bias f64), followed by one RGBA byte array per present channel.
/// Output: packed occlusion, roughness, metallic and opaque alpha bytes.
pub fn pack_orm(input: &[u8]) -> Result<Vec<u8>, String> {
    const HEADER: usize = 64;
    if input.len() < HEADER || input.len() > MAX_REQUEST {
        return Err("Invalid ORM request size".into());
    }
    let count = u32::from_le_bytes(input[0..4].try_into().unwrap()) as usize;
    let bytes = count.checked_mul(4).ok_or("Invalid ORM dimensions")?;
    if count == 0 || bytes > MAX_REQUEST {
        return Err("Invalid ORM dimensions".into());
    }
    let mut descriptors = [(false, 0.0f64, 0.0f64); 3];
    for (i, desc) in descriptors.iter_mut().enumerate() {
        let at = 4 + i * 20;
        let present = u32::from_le_bytes(input[at..at + 4].try_into().unwrap());
        let strength = f64::from_le_bytes(input[at + 4..at + 12].try_into().unwrap());
        let bias = f64::from_le_bytes(input[at + 12..at + 20].try_into().unwrap());
        if present > 1 || !strength.is_finite() || !bias.is_finite() {
            return Err("Invalid ORM settings".into());
        }
        *desc = (present == 1, strength, bias);
    }
    let enabled = descriptors.iter().filter(|d| d.0).count();
    if bytes
        .checked_mul(enabled)
        .and_then(|n| n.checked_add(HEADER))
        != Some(input.len())
    {
        return Err("Invalid ORM input length".into());
    }
    let mut out = vec![0u8; bytes];
    let mut offset = HEADER;
    for (channel, &(present, strength, bias)) in descriptors.iter().enumerate() {
        let source = if present {
            let p = &input[offset..offset + bytes];
            offset += bytes;
            Some(p)
        } else {
            None
        };
        let fallback = [1.0, 0.55, 0.0][channel];
        let low = if channel == 1 { 0.03 } else { 0.0 };
        for i in 0..count {
            let at = i * 4;
            let value = if let Some(src) = source {
                let lum = 0.2126 * src[at] as f64
                    + 0.7152 * src[at + 1] as f64
                    + 0.0722 * src[at + 2] as f64;
                let t = src[at + 3] as f64 * strength / 25500.0;
                fallback + (lum / 255.0 - fallback) * t
            } else {
                fallback
            };
            let v = 255.0 * (value + bias * 0.01).clamp(low, 1.0);
            out[at + channel] = if v.is_nan() {
                0
            } else {
                v.clamp(0.0, 255.0).round_ties_even() as u8
            };
            out[at + 3] = 255;
        }
    }
    Ok(out)
}

#[cfg(test)]
mod orm_tests {
    use super::*;
    #[test]
    fn defaults_and_invalid_inputs() {
        let mut input = vec![0u8; 64];
        input[0..4].copy_from_slice(&1u32.to_le_bytes());
        assert_eq!(pack_orm(&input).unwrap(), [255, 140, 0, 255]);
        input[4..8].copy_from_slice(&2u32.to_le_bytes());
        assert!(pack_orm(&input).is_err());
        assert!(pack_orm(&[0; 63]).is_err());
    }
}

/// RGBA input; output is 64 little-endian f64 bins followed by low, high,
/// average and coverage as u32 values. Transparent pixels are excluded.
pub fn histogram(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() > MAX_REQUEST || input.len() % 4 != 0 {
        return Err("Invalid histogram request".into());
    }
    let mut bins = [0.0f64; 64];
    let mut low = 255u32;
    let mut high = 0u32;
    let mut sum = 0.0f64;
    let mut coverage = 0.0f64;
    for rgba in input.chunks_exact(4) {
        let x = (0.2126 * rgba[0] as f64 + 0.7152 * rgba[1] as f64 + 0.0722 * rgba[2] as f64)
            .round() as u32;
        let a = rgba[3] as f64 / 255.0;
        if a == 0.0 {
            continue;
        }
        bins[(x >> 2) as usize] += a;
        low = low.min(x);
        high = high.max(x);
        sum += x as f64 * a;
        coverage += a;
    }
    let average = (sum / coverage.max(0.001)).round() as u32;
    let percent = (400.0 * coverage / (input.len().max(1) as f64)).round() as u32;
    let mut out = Vec::with_capacity(528);
    for n in bins {
        out.extend_from_slice(&n.to_le_bytes());
    }
    for n in [if coverage > 0.0 { low } else { 0 }, high, average, percent] {
        out.extend_from_slice(&n.to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod histogram_tests {
    use super::*;
    #[test]
    fn counts_alpha_and_rejects_truncated_pixels() {
        let data = histogram(&[255, 255, 255, 255, 0, 0, 0, 128, 10, 20, 30, 0]).unwrap();
        assert_eq!(data.len(), 528);
        assert_eq!(
            f64::from_le_bytes(data[63 * 8..64 * 8].try_into().unwrap()),
            1.0
        );
        assert_eq!(
            f64::from_le_bytes(data[0..8].try_into().unwrap()),
            128.0 / 255.0
        );
        assert_eq!(u32::from_le_bytes(data[512..516].try_into().unwrap()), 0);
        assert_eq!(u32::from_le_bytes(data[516..520].try_into().unwrap()), 255);
        assert_eq!(u32::from_le_bytes(data[520..524].try_into().unwrap()), 170);
        assert_eq!(u32::from_le_bytes(data[524..528].try_into().unwrap()), 50);
        assert!(histogram(&[1, 2, 3]).is_err());
    }
}

/// Request: channel u32 (red, green, blue, alpha or luminance = 0..4),
/// followed by RGBA bytes. Return opaque grayscale RGBA bytes.
pub fn isolate_channel(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 8 || input.len() > MAX_REQUEST || (input.len() - 4) % 4 != 0 {
        return Err("Invalid channel request size".into());
    }
    let channel = u32::from_le_bytes(input[0..4].try_into().unwrap());
    if channel > 4 {
        return Err("Invalid image channel".into());
    }
    let mut out = Vec::with_capacity(input.len() - 4);
    for rgba in input[4..].chunks_exact(4) {
        let value = if channel < 4 {
            rgba[channel as usize]
        } else {
            (0.2126 * rgba[0] as f64 + 0.7152 * rgba[1] as f64 + 0.0722 * rgba[2] as f64)
                .clamp(0.0, 255.0)
                .round_ties_even() as u8
        };
        out.extend_from_slice(&[value, value, value, 255]);
    }
    Ok(out)
}

#[cfg(test)]
mod isolate_tests {
    use super::*;
    #[test]
    fn extracts_channels_and_reveals_alpha() {
        let mut input = 3u32.to_le_bytes().to_vec();
        input.extend_from_slice(&[42, 21, 15, 0, 200, 111, 48, 128]);
        assert_eq!(
            isolate_channel(&input).unwrap(),
            [0, 0, 0, 255, 128, 128, 128, 255]
        );
        input[0..4].copy_from_slice(&4u32.to_le_bytes());
        assert_eq!(
            isolate_channel(&input).unwrap(),
            [25, 25, 25, 255, 125, 125, 125, 255]
        );
        input[0..4].copy_from_slice(&5u32.to_le_bytes());
        assert!(isolate_channel(&input).is_err());
        assert!(isolate_channel(&[0; 5]).is_err());
    }
}
