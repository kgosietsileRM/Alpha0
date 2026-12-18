//! Offline beat detection from bounded planar audio and clip-local sample positions.
const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_WORK: usize = 250_000_000;

/// Header: rate, frames, channels, window count, band, first frame (u32 LE),
/// sensitivity and spacing (f64 LE), window size (u32 LE); then i32 sample
/// starts and planar f32 samples. Output is an array of u32 beat frame indices.
pub fn analyze(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 44 || input.len() > MAX_BYTES {
        return Err("Invalid beat request size".into());
    }
    let u32_at = |i| u32::from_le_bytes(input[i..i + 4].try_into().unwrap());
    let rate = u32_at(0) as usize;
    let frames = u32_at(4) as usize;
    let channels = u32_at(8) as usize;
    let windows = u32_at(12) as usize;
    let band = u32_at(16);
    let first = u32_at(20);
    let sensitivity = f64::from_le_bytes(input[24..32].try_into().unwrap());
    let gap = f64::from_le_bytes(input[32..40].try_into().unwrap());
    let size = u32_at(40) as usize;
    let expected = frames
        .checked_mul(channels)
        .and_then(|v| v.checked_mul(4))
        .and_then(|v| {
            windows
                .checked_mul(4)
                .and_then(|w| w.checked_add(44))
                .and_then(|w| v.checked_add(w))
        });
    if !(8000..=192000).contains(&rate)
        || !(1..=2).contains(&channels)
        || windows > 36000
        || band > 3
        || !sensitivity.is_finite()
        || !gap.is_finite()
        || size == 0
        || size > (rate * 8).div_ceil(100)
        || first.checked_add(windows as u32).is_none()
        || expected != Some(input.len())
        || windows
            .saturating_mul(size + rate * 8 / 1000)
            .saturating_mul(channels)
            > MAX_WORK
    {
        return Err("Invalid beat analysis request".into());
    }
    let coefficient = |hz: f64| {
        let g = (std::f64::consts::PI * (hz / rate as f64).min(0.46)).tan();
        g / (1.0 + g)
    };
    let (bass, mid) = (coefficient(210.0), coefficient(2800.0));
    let offset = 44 + windows * 4;
    let get = |c: usize, i: usize| -> f64 {
        let at = offset + (c * frames + i) * 4;
        f32::from_le_bytes(input[at..at + 4].try_into().unwrap()) as f64
    };
    let mut out = Vec::new();
    let (mut running, mut prior) = (0.0, 0.0);
    let mut previous: Option<u32> = None;
    for i in 0..windows {
        let at = 44 + 4 * i;
        let start = i32::from_le_bytes(input[at..at + 4].try_into().unwrap());
        let mut value = 0.0;
        if start >= 0 && (start as usize) < frames {
            let start = start as usize;
            let stop = start.saturating_add(size).min(frames);
            let mut sums = [0.0; 4];
            for c in 0..channels {
                let (mut z0, mut z1) = (0.0, 0.0);
                for j in start.saturating_sub(rate * 8 / 1000)..stop {
                    let x = get(c, j);
                    let u = bass * (x - z0);
                    let v = mid * (x - z1);
                    let lo = z0 + u;
                    let hi = z1 + v;
                    z0 += 2.0 * u;
                    z1 += 2.0 * v;
                    if j < start {
                        continue;
                    }
                    sums[1] += lo * lo;
                    sums[2] += (hi - lo) * (hi - lo);
                    sums[3] += (x - hi) * (x - hi);
                    sums[0] += x * x;
                }
            }
            let rms = (sums[band as usize] / ((stop - start) * channels) as f64).sqrt() * 1.414;
            value = if rms.is_nan() { f64::NAN } else { rms.min(1.0) };
        }
        let frame = first + i as u32;
        if value > 0.012
            && value > running * (2.35 - sensitivity * 1.29)
            && value - prior > 0.012 * (1.2 - sensitivity)
            && previous.map_or(true, |prev| (frame - prev) as f64 >= gap)
        {
            out.extend_from_slice(&frame.to_le_bytes());
            previous = Some(frame);
            if out.len() >= 1500 * 4 {
                break;
            }
        }
        running += (value - running) * 0.21;
        prior = value;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn detects_simple_pulses() {
        let mut input = Vec::new();
        for n in [8000u32, 4000, 1, 4, 0, 10] {
            input.extend_from_slice(&n.to_le_bytes());
        }
        input.extend_from_slice(&0.6f64.to_le_bytes());
        input.extend_from_slice(&1.0f64.to_le_bytes());
        input.extend_from_slice(&500u32.to_le_bytes());
        for n in [0i32, 1000, 2000, 3000] {
            input.extend_from_slice(&n.to_le_bytes());
        }
        for i in 0..4000 {
            input.extend_from_slice(
                &(if i < 1000 || i >= 3000 { 0.7f32 } else { 0.0 }).to_le_bytes(),
            );
        }
        let out = analyze(&input).unwrap();
        assert_eq!(
            out.chunks_exact(4)
                .map(|v| u32::from_le_bytes(v.try_into().unwrap()))
                .collect::<Vec<_>>(),
            [10, 13]
        );
    }
    #[test]
    fn rejects_invalid_and_excessive_requests() {
        assert!(analyze(&[]).is_err());
        let mut input = vec![0u8; 44];
        for (i, n) in [8000u32, 0, 1, 36001, 0, 0].iter().enumerate() {
            input[i * 4..i * 4 + 4].copy_from_slice(&n.to_le_bytes());
        }
        input[40..44].copy_from_slice(&1u32.to_le_bytes());
        assert!(analyze(&input).is_err());
    }
}
