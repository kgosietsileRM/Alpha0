//! Bounded, binary PCM conversion shared by desktop audio export commands.
const MAX_REQUEST: usize = 64 * 1024 * 1024;

/// Input: little-endian sample rate and frame count (u32), followed by
/// interleaved stereo f32 samples. Output: a stereo PCM16 RIFF/WAVE file.
pub fn encode_wav(input: &[u8]) -> Result<Vec<u8>, String> {
    encode_wav_layout(input, false)
}
/// The v2 request stores left then right channel as planar little-endian f32.
/// Keep the original command for older desktop frontends during development.
pub fn encode_wav_planar(input: &[u8]) -> Result<Vec<u8>, String> {
    encode_wav_layout(input, true)
}
fn encode_wav_layout(input: &[u8], planar: bool) -> Result<Vec<u8>, String> {
    if input.len() < 8 || input.len() > MAX_REQUEST {
        return Err("Invalid PCM request size".into());
    }
    let rate = u32::from_le_bytes(input[0..4].try_into().unwrap());
    let frames = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let expected = frames.checked_mul(8).and_then(|n| n.checked_add(8));
    if !(8_000..=192_000).contains(&rate) || expected != Some(input.len()) {
        return Err("Invalid PCM request".into());
    }
    let size = (frames * 4) as u32;
    let mut out = Vec::with_capacity(44 + size as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(size + 36).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes());
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * 4).to_le_bytes());
    out.extend_from_slice(&4u16.to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&size.to_le_bytes());
    for frame in 0..frames {
        for channel in 0..2 {
            let index = if planar {
                channel * frames + frame
            } else {
                frame * 2 + channel
            };
            let at = 8 + index * 4;
            let sample = f32::from_le_bytes(input[at..at + 4].try_into().unwrap()) as f64;
            // JS DataView.setInt16 truncates toward zero; a NaN becomes zero.
            let pcm = if sample.is_nan() {
                0
            } else {
                (sample.clamp(-1.0, 1.0) * 32767.0) as i16
            };
            out.extend_from_slice(&pcm.to_le_bytes());
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn writes_stereo_wav_and_clamps_samples() {
        let mut input = Vec::new();
        input.extend_from_slice(&32000u32.to_le_bytes());
        input.extend_from_slice(&2u32.to_le_bytes());
        for n in [-1.5f32, 0.5, 1.5, f32::NAN] {
            input.extend_from_slice(&n.to_le_bytes());
        }
        let wav = encode_wav(&input).unwrap();
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..16], b"WAVEfmt ");
        assert_eq!(u32::from_le_bytes(wav[40..44].try_into().unwrap()), 8);
        assert_eq!(&wav[44..], &[1, 128, 255, 63, 255, 127, 0, 0]);
    }
    #[test]
    fn planar_and_interleaved_requests_make_identical_wavs() {
        let mut planar = Vec::new();
        planar.extend_from_slice(&32000u32.to_le_bytes());
        planar.extend_from_slice(&2u32.to_le_bytes());
        for n in [-1.5f32, 1.5, 0.5, f32::NAN] {
            planar.extend_from_slice(&n.to_le_bytes());
        }
        let mut interleaved = Vec::new();
        interleaved.extend_from_slice(&32000u32.to_le_bytes());
        interleaved.extend_from_slice(&2u32.to_le_bytes());
        for n in [-1.5f32, 0.5, 1.5, f32::NAN] {
            interleaved.extend_from_slice(&n.to_le_bytes());
        }
        assert_eq!(
            encode_wav_planar(&planar).unwrap(),
            encode_wav(&interleaved).unwrap()
        );
    }
    #[test]
    fn rejects_bad_input() {
        assert!(encode_wav(&[]).is_err());
        let mut bad = Vec::new();
        bad.extend_from_slice(&32000u32.to_le_bytes());
        bad.extend_from_slice(&1u32.to_le_bytes());
        assert!(encode_wav(&bad).is_err());
        bad[0..4].copy_from_slice(&0u32.to_le_bytes());
        assert!(encode_wav(&bad).is_err());
    }
}

/// Decode the simple PCM16 WAV subset used by recorded takes. Return four
/// little-endian u32 header fields (rate, channels, frames, peaks), planar
/// float samples, then waveform peaks. Invalid input never allocates output.
pub fn decode_local_pcm(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() <= 44 || input.len() > MAX_REQUEST {
        return Err("Invalid WAV request size".into());
    }
    let u16_at = |i| u16::from_le_bytes(input[i..i + 2].try_into().unwrap());
    let u32_at = |i| u32::from_le_bytes(input[i..i + 4].try_into().unwrap());
    let channels = u16_at(22) as usize;
    let rate = u32_at(24);
    if &input[0..4] != b"RIFF"
        || &input[8..16] != b"WAVEfmt "
        || u32_at(16) != 16
        || u16_at(20) != 1
        || u16_at(34) != 16
        || &input[36..40] != b"data"
        || u32_at(40) as usize != input.len() - 44
        || !(1..=2).contains(&channels)
        || !(8_000..=192_000).contains(&rate)
        || (input.len() - 44) % (channels * 2) != 0
    {
        return Err("Unsupported local PCM WAV".into());
    }
    let frames = (input.len() - 44) / (channels * 2);
    let peaks_len = (frames / 32).clamp(1, 10_000);
    let mut peaks = vec![0f32; peaks_len];
    let mut out = Vec::with_capacity(16 + (frames * channels + peaks_len) * 4);
    for n in [rate, channels as u32, frames as u32, peaks_len as u32] {
        out.extend_from_slice(&n.to_le_bytes());
    }
    for channel in 0..channels {
        for i in 0..frames {
            let at = 44 + (i * channels + channel) * 2;
            let value = i16::from_le_bytes(input[at..at + 2].try_into().unwrap()) as f32 / 32768.0;
            let bin = (i as u64 * peaks_len as u64 / frames as u64) as usize;
            peaks[bin] = peaks[bin].max(value.abs());
            out.extend_from_slice(&value.to_le_bytes());
        }
    }
    for value in peaks {
        out.extend_from_slice(&value.to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod decode_tests {
    use super::*;
    #[test]
    fn decodes_stereo_and_peaks() {
        let mut wav = vec![0u8; 44];
        wav[0..4].copy_from_slice(b"RIFF");
        wav[8..16].copy_from_slice(b"WAVEfmt ");
        wav[16..20].copy_from_slice(&16u32.to_le_bytes());
        wav[20..22].copy_from_slice(&1u16.to_le_bytes());
        wav[22..24].copy_from_slice(&2u16.to_le_bytes());
        wav[24..28].copy_from_slice(&32000u32.to_le_bytes());
        wav[34..36].copy_from_slice(&16u16.to_le_bytes());
        wav[36..40].copy_from_slice(b"data");
        wav[40..44].copy_from_slice(&8u32.to_le_bytes());
        for sample in [-32768i16, 16384, 8192, -16384] {
            wav.extend_from_slice(&sample.to_le_bytes());
        }
        let result = decode_local_pcm(&wav).unwrap();
        assert_eq!(u32::from_le_bytes(result[4..8].try_into().unwrap()), 2);
        let numbers: Vec<f32> = result[16..]
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
            .collect();
        assert_eq!(numbers, [-1.0, 0.25, 0.5, -0.5, 1.0]);
        wav[34] = 8;
        assert!(decode_local_pcm(&wav).is_err());
        assert!(decode_local_pcm(&wav[..20]).is_err());
    }
}

/// Calculate display peaks from planar f32 channels. The request is u32 frame
/// count, u32 channel count, then little-endian samples; the response is a
/// u32 peak count followed by little-endian f32 peaks.
pub fn waveform_peaks(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 8 || input.len() > MAX_REQUEST {
        return Err("Invalid waveform request size".into());
    }
    let frames = u32::from_le_bytes(input[0..4].try_into().unwrap()) as usize;
    let channels = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let expected = frames
        .checked_mul(channels)
        .and_then(|n| n.checked_mul(4))
        .and_then(|n| n.checked_add(8));
    if !(1..=2).contains(&channels) || expected != Some(input.len()) {
        return Err("Invalid waveform request".into());
    }
    let count = (frames / 32).clamp(1, 10_000);
    let mut peaks = vec![0.0f32; count];
    for channel in 0..channels {
        let start = 8 + channel * frames * 4;
        for i in 0..frames {
            let at = start + i * 4;
            let value = f32::from_le_bytes(input[at..at + 4].try_into().unwrap()).abs();
            let bin = (i as u64 * count as u64 / frames as u64) as usize;
            // Math.max in the browser propagates NaN for the remainder of a bin.
            if value.is_nan() || peaks[bin].is_nan() {
                peaks[bin] = f32::NAN;
            } else {
                peaks[bin] = peaks[bin].max(value);
            }
        }
    }
    let mut out = Vec::with_capacity(4 + count * 4);
    out.extend_from_slice(&(count as u32).to_le_bytes());
    for value in peaks {
        out.extend_from_slice(&value.to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod waveform_tests {
    use super::*;
    fn input(frames: u32, channels: u32, samples: &[f32]) -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(&frames.to_le_bytes());
        bytes.extend_from_slice(&channels.to_le_bytes());
        for s in samples {
            bytes.extend_from_slice(&s.to_le_bytes());
        }
        bytes
    }
    #[test]
    fn handles_stereo_empty_and_nan() {
        let result = waveform_peaks(&input(2, 2, &[-0.5, 0.25, 0.75, -1.0])).unwrap();
        assert_eq!(u32::from_le_bytes(result[0..4].try_into().unwrap()), 1);
        assert_eq!(f32::from_le_bytes(result[4..8].try_into().unwrap()), 1.0);
        assert_eq!(waveform_peaks(&input(0, 1, &[])).unwrap().len(), 8);
        let result = waveform_peaks(&input(2, 1, &[f32::NAN, 1.0])).unwrap();
        assert!(f32::from_le_bytes(result[4..8].try_into().unwrap()).is_nan());
        assert!(waveform_peaks(&input(2, 2, &[0.0])).is_err());
        assert!(waveform_peaks(&input(0, 0, &[])).is_err());
    }
}

/// Studio take request: sample rate, frame count and channel count as u32 LE,
/// followed by planar f32 samples. Uses the studio encoder's Math.round rule.
pub fn encode_studio_pcm(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 12 || input.len() > MAX_REQUEST {
        return Err("Invalid studio PCM size".into());
    }
    let rate = u32::from_le_bytes(input[0..4].try_into().unwrap());
    let frames = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let channels = u32::from_le_bytes(input[8..12].try_into().unwrap()) as usize;
    let expected = frames
        .checked_mul(channels)
        .and_then(|n| n.checked_mul(4))
        .and_then(|n| n.checked_add(12));
    if !(8000..=192000).contains(&rate)
        || !(1..=2).contains(&channels)
        || expected != Some(input.len())
    {
        return Err("Invalid studio PCM request".into());
    }
    let size = (frames * channels * 2) as u32;
    let mut out = Vec::with_capacity(44 + size as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&(size + 36).to_le_bytes());
    out.extend_from_slice(b"WAVEfmt ");
    out.extend_from_slice(&16u32.to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&(channels as u16).to_le_bytes());
    out.extend_from_slice(&rate.to_le_bytes());
    out.extend_from_slice(&(rate * channels as u32 * 2).to_le_bytes());
    out.extend_from_slice(&((channels * 2) as u16).to_le_bytes());
    out.extend_from_slice(&16u16.to_le_bytes());
    out.extend_from_slice(b"data");
    out.extend_from_slice(&size.to_le_bytes());
    for frame in 0..frames {
        for channel in 0..channels {
            let at = 12 + (channel * frames + frame) * 4;
            let sample = f32::from_le_bytes(input[at..at + 4].try_into().unwrap()) as f64;
            let pcm = if sample.is_nan() {
                0
            } else {
                let n = sample.clamp(-1.0, 1.0) * 32767.0;
                let floor = n.floor();
                (floor + if n - floor >= 0.5 { 1.0 } else { 0.0 }) as i16
            };
            out.extend_from_slice(&pcm.to_le_bytes());
        }
    }
    Ok(out)
}

#[cfg(test)]
mod studio_tests {
    use super::*;
    #[test]
    fn encodes_mono_and_rounds_like_math_round() {
        let mut req = Vec::new();
        for n in [32000u32, 5, 1] {
            req.extend_from_slice(&n.to_le_bytes());
        }
        for sample in [-1.0f32, -0.5, 0.5, 1.0, f32::NAN] {
            req.extend_from_slice(&sample.to_le_bytes());
        }
        let wav = encode_studio_pcm(&req).unwrap();
        assert_eq!(u16::from_le_bytes(wav[22..24].try_into().unwrap()), 1);
        let values: Vec<i16> = wav[44..]
            .chunks_exact(2)
            .map(|b| i16::from_le_bytes(b.try_into().unwrap()))
            .collect();
        assert_eq!(values, [-32767, -16383, 16384, 32767, 0]);
    }
    #[test]
    fn rejects_bad_data() {
        assert!(encode_studio_pcm(&[]).is_err());
        let mut req = Vec::new();
        for n in [32000u32, 1, 1] {
            req.extend_from_slice(&n.to_le_bytes());
        }
        assert!(encode_studio_pcm(&req).is_err());
    }
}

const MAX_MIX_FRAMES: usize = 24_000_000;
const MAX_MIX_SOURCES: usize = 4096;
const MIX_LAYER_BYTES: usize = 76;

fn mix_u32(input: &[u8], at: &mut usize) -> Result<u32, String> {
    if input.len().saturating_sub(*at) < 4 {
        return Err("Invalid native mix request".into());
    }
    let value = u32::from_le_bytes(input[*at..*at + 4].try_into().unwrap());
    *at += 4;
    Ok(value)
}

fn mix_f64(input: &[u8], at: &mut usize) -> Result<f64, String> {
    if input.len().saturating_sub(*at) < 8 {
        return Err("Invalid native mix request".into());
    }
    let value = f64::from_le_bytes(input[*at..*at + 8].try_into().unwrap());
    *at += 8;
    Ok(value)
}

struct MixSource {
    left: Vec<f32>,
    right: Vec<f32>,
}

/// Render a bounded direct-clip offline plan to planar stereo f32.
/// Request: sr, frames, source count; each source is rate, sample count,
/// left f32 samples, right f32 samples. Then event count; each event is
/// start, count, layer count; each layer is source id and nine f64 fields:
/// from-minus-frame, output step, source start, source delta, source frame
/// size, left gain, left fade, right gain, right fade. Response: stereo f32.
pub fn mix_direct_audio(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 12 || input.len() > MAX_REQUEST {
        return Err("Invalid native mix request size".into());
    }
    let mut at = 0usize;
    let sr = mix_u32(input, &mut at)?;
    let frames = mix_u32(input, &mut at)? as usize;
    let source_count = mix_u32(input, &mut at)? as usize;
    if !(8_000..=192_000).contains(&sr)
        || frames == 0
        || frames > MAX_MIX_FRAMES
        || source_count > MAX_MIX_SOURCES
    {
        return Err("Invalid native mix request".into());
    }
    let mut sources = Vec::with_capacity(source_count);
    for _ in 0..source_count {
        let source_sr = mix_u32(input, &mut at)?;
        let len = mix_u32(input, &mut at)? as usize;
        if !(8_000..=192_000).contains(&source_sr) || len > MAX_REQUEST / 8 {
            return Err("Invalid native mix source".into());
        }
        let bytes = len
            .checked_mul(8)
            .ok_or_else(|| "Invalid native mix source".to_string())?;
        if input.len().saturating_sub(at) < bytes {
            return Err("Invalid native mix source".into());
        }
        let mut left = Vec::with_capacity(len);
        let mut right = Vec::with_capacity(len);
        for _ in 0..len {
            left.push(f32::from_le_bytes(input[at..at + 4].try_into().unwrap()));
            at += 4;
        }
        for _ in 0..len {
            right.push(f32::from_le_bytes(input[at..at + 4].try_into().unwrap()));
            at += 4;
        }
        sources.push(MixSource { left, right });
    }
    let mut out_left = Vec::new();
    let mut out_right = Vec::new();
    out_left
        .try_reserve_exact(frames)
        .map_err(|_| "Native mix buffer too large")?;
    out_right
        .try_reserve_exact(frames)
        .map_err(|_| "Native mix buffer too large")?;
    out_left.resize(frames, 0.0f32);
    out_right.resize(frames, 0.0f32);
    let event_count = mix_u32(input, &mut at)? as usize;
    for _ in 0..event_count {
        let start = mix_u32(input, &mut at)? as usize;
        let count = mix_u32(input, &mut at)? as usize;
        let layer_count = mix_u32(input, &mut at)? as usize;
        if count == 0
            || start >= frames
            || count > frames - start
            || layer_count > input.len().saturating_sub(at) / MIX_LAYER_BYTES
        {
            return Err("Invalid native mix event".into());
        }
        for _ in 0..layer_count {
            let source_id = mix_u32(input, &mut at)? as usize;
            if source_id >= sources.len() {
                return Err("Invalid native mix layer".into());
            }
            let from_minus_frame = mix_f64(input, &mut at)?;
            let step = mix_f64(input, &mut at)?;
            let source_start = mix_f64(input, &mut at)?;
            let source_delta = mix_f64(input, &mut at)?;
            let frame_size = mix_f64(input, &mut at)?;
            let left_gain = mix_f64(input, &mut at)?;
            let left_fade = mix_f64(input, &mut at)?;
            let right_gain = mix_f64(input, &mut at)?;
            let right_fade = mix_f64(input, &mut at)?;
            let src = &sources[source_id];
            let len = src.left.len();
            for offset in 0..count {
                let i = start + offset;
                let u = from_minus_frame + (i as f64) * step;
                let position = (source_start + u * source_delta) * frame_size;
                let index = (position + 1e-8).floor();
                if !index.is_finite() || index < 0.0 || index >= len as f64 {
                    continue;
                }
                let p = index as usize;
                let fraction = if p + 1 < len {
                    let value = position - index;
                    if value > 0.0 {
                        value
                    } else {
                        0.0
                    }
                } else {
                    0.0
                };
                let left_sample = if fraction != 0.0 {
                    let a = src.left[p] as f64;
                    a + fraction * (src.left[p + 1] as f64 - a)
                } else {
                    src.left[p] as f64
                };
                let right_sample = if fraction != 0.0 {
                    let a = src.right[p] as f64;
                    a + fraction * (src.right[p + 1] as f64 - a)
                } else {
                    src.right[p] as f64
                };
                let left = left_gain + u * left_fade;
                let right = right_gain + u * right_fade;
                out_left[i] = (out_left[i] as f64 + left_sample * left) as f32;
                out_right[i] = (out_right[i] as f64 + right_sample * right) as f32;
            }
        }
    }
    if at != input.len() {
        return Err("Invalid native mix request".into());
    }
    let mut out = Vec::with_capacity(frames * 8);
    for value in out_left {
        out.extend_from_slice(&value.to_le_bytes());
    }
    for value in out_right {
        out.extend_from_slice(&value.to_le_bytes());
    }
    Ok(out)
}

#[cfg(test)]
mod mix_tests {
    use super::*;
    fn put_u32(out: &mut Vec<u8>, value: u32) {
        out.extend_from_slice(&value.to_le_bytes());
    }
    fn put_f64(out: &mut Vec<u8>, value: f64) {
        out.extend_from_slice(&value.to_le_bytes());
    }
    fn request(frames: u32, sources: &[(&[f32], &[f32])]) -> Vec<u8> {
        let mut out = Vec::new();
        put_u32(&mut out, 32000);
        put_u32(&mut out, frames);
        put_u32(&mut out, sources.len() as u32);
        for (left, right) in sources {
            put_u32(&mut out, 32000);
            put_u32(&mut out, left.len() as u32);
            for v in *left {
                out.extend_from_slice(&v.to_le_bytes());
            }
            for v in *right {
                out.extend_from_slice(&v.to_le_bytes());
            }
        }
        out
    }
    fn layer(out: &mut Vec<u8>, source: u32, fields: [f64; 9]) {
        put_u32(out, source);
        for field in fields {
            put_f64(out, field);
        }
    }
    fn values(bytes: &[u8], frames: usize) -> (Vec<f32>, Vec<f32>) {
        let left = bytes[..frames * 4]
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
            .collect();
        let right = bytes[frames * 4..]
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
            .collect();
        (left, right)
    }
    #[test]
    fn mixes_layers_with_gain_fade_and_interpolation() {
        let mut req = request(3, &[(&[1.0, 2.0, 3.0], &[-1.0, -2.0, -3.0])]);
        put_u32(&mut req, 1);
        put_u32(&mut req, 0);
        put_u32(&mut req, 3);
        put_u32(&mut req, 2);
        layer(&mut req, 0, [0.0, 1.0, 0.0, 1.0, 1.0, 0.5, 0.0, 0.25, 0.0]);
        layer(&mut req, 0, [0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0, 0.0, 0.0]);
        let (left, right) = values(&mix_direct_audio(&req).unwrap(), 3);
        assert_eq!(left, vec![0.5, 3.0, 7.5]);
        assert_eq!(right, vec![-0.25, -0.5, -0.75]);

        let mut req = request(2, &[(&[0.0, 2.0], &[0.0, -2.0])]);
        put_u32(&mut req, 1);
        put_u32(&mut req, 0);
        put_u32(&mut req, 2);
        put_u32(&mut req, 1);
        layer(&mut req, 0, [0.0, 1.0, 0.5, 0.0, 1.0, 1.0, 0.0, 1.0, 0.0]);
        let (left, right) = values(&mix_direct_audio(&req).unwrap(), 2);
        assert_eq!(left, vec![1.0, 1.0]);
        assert_eq!(right, vec![-1.0, -1.0]);
    }
    #[test]
    fn rejects_malformed_plans() {
        assert!(mix_direct_audio(&[]).is_err());
        let mut req = request(1, &[(&[1.0], &[1.0])]);
        put_u32(&mut req, 1);
        put_u32(&mut req, 0);
        put_u32(&mut req, 1);
        put_u32(&mut req, 1);
        layer(&mut req, 1, [0.0; 9]);
        assert!(mix_direct_audio(&req).is_err());
        let mut req = request(1, &[(&[1.0], &[1.0])]);
        put_u32(&mut req, 1);
        put_u32(&mut req, 1);
        put_u32(&mut req, 1);
        put_u32(&mut req, 0);
        assert!(mix_direct_audio(&req).is_err());
        let mut req = request(1, &[(&[1.0], &[1.0])]);
        put_u32(&mut req, 0);
        assert!(mix_direct_audio(&req[..req.len() - 1]).is_err());
    }
}
