//! Palette mapping for GIF export, matching gifenc's RGB565 cache semantics.
const MAX_REQUEST: usize = 64 * 1024 * 1024;

/// u32 palette length, followed by RGB palette bytes and RGBA source pixels.
pub fn map_palette(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 4 || input.len() > MAX_REQUEST {
        return Err("Invalid GIF request size".into());
    }
    let count = u32::from_le_bytes(input[..4].try_into().unwrap()) as usize;
    if count == 0 || count > 256 {
        return Err("Invalid GIF palette size".into());
    }
    let start = 4 + 3 * count;
    if input.len() < start || (input.len() - start) % 4 != 0 {
        return Err("Invalid GIF pixels".into());
    }
    let palette = &input[4..start];
    let pixels = &input[start..];
    // Each RGB565 key is resolved from its first pixel, not its bin center.
    let mut cache = vec![-1i16; 65536];
    let mut result = Vec::with_capacity(pixels.len() / 4);
    for pixel in pixels.chunks_exact(4) {
        let (r, g, b) = (pixel[0] as usize, pixel[1] as usize, pixel[2] as usize);
        // Preserve gifenc's packing and its tie-breaking (last palette entry wins).
        let key = ((r << 8) & 0xf800) | ((g << 2) & 0x03e0) | (b >> 3);
        if cache[key] < 0 {
            let mut best = i32::MAX;
            let mut index = 0;
            for (i, color) in palette.chunks_exact(3).enumerate() {
                let dr = color[0] as i32 - r as i32;
                let dg = color[1] as i32 - g as i32;
                let db = color[2] as i32 - b as i32;
                let distance = dr * dr + dg * dg + db * db;
                if distance <= best {
                    best = distance;
                    index = i;
                }
            }
            cache[key] = index as i16;
        }
        result.push(cache[key] as u8);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_and_ties_match_gifenc() {
        let mut request = 2u32.to_le_bytes().to_vec();
        request.extend_from_slice(&[0, 0, 0, 2, 0, 0]);
        request.extend_from_slice(&[1, 0, 0, 0, 0, 0, 0, 255]);
        assert_eq!(map_palette(&request).unwrap(), [1, 1]);
    }
    #[test]
    fn rejects_malformed_requests() {
        assert!(map_palette(&[]).is_err());
        assert!(map_palette(&0u32.to_le_bytes()).is_err());
        assert!(map_palette(&257u32.to_le_bytes()).is_err());
        assert!(map_palette(&[1, 0, 0, 0, 1, 2, 3, 4]).is_err());
    }
}

/// GIF LZW data for one non-empty indexed frame, encoded with an 8-bit
/// minimum code size and split into GIF data sub-blocks.
pub fn compress_frame(indices: &[u8]) -> Result<Vec<u8>, String> {
    use std::collections::HashMap;
    if indices.is_empty() || indices.len() > MAX_REQUEST {
        return Err("Invalid GIF frame size".into());
    }
    struct Writer {
        bytes: Vec<u8>,
        bits: u32,
        bit_count: u8,
        width: u8,
    }
    impl Writer {
        fn emit(&mut self, code: u16, next: u16, reset: bool) {
            self.bits |= (code as u32) << self.bit_count;
            self.bit_count += self.width;
            while self.bit_count >= 8 {
                self.bytes.push(self.bits as u8);
                self.bits >>= 8;
                self.bit_count -= 8;
            }
            if reset {
                self.width = 9;
            } else if self.width < 12 && next > (1u16 << self.width) - 1 {
                self.width += 1;
            }
        }
    }
    let mut w = Writer {
        bytes: Vec::new(),
        bits: 0,
        bit_count: 0,
        width: 9,
    };
    let mut table: HashMap<(u16, u8), u16> = HashMap::with_capacity(4096);
    let mut next: u16 = 258;
    w.emit(256, next, false);
    let mut prefix = indices[0] as u16;
    for &symbol in &indices[1..] {
        if let Some(&code) = table.get(&(prefix, symbol)) {
            prefix = code;
            continue;
        }
        w.emit(prefix, next, false);
        if next < 4096 {
            table.insert((prefix, symbol), next);
            next += 1;
        } else {
            table.clear();
            next = 258;
            w.emit(256, next, true);
        }
        prefix = symbol as u16;
    }
    w.emit(prefix, next, false);
    w.emit(257, next, false);
    if w.bit_count > 0 {
        w.bytes.push(w.bits as u8);
    }
    let mut out = Vec::with_capacity(w.bytes.len() + w.bytes.len() / 254 + 3);
    out.push(8);
    for chunk in w.bytes.chunks(254) {
        out.push(chunk.len() as u8);
        out.extend_from_slice(chunk);
    }
    out.push(0);
    Ok(out)
}

#[cfg(test)]
mod lzw_tests {
    use super::*;
    #[test]
    fn encodes_single_pixel() {
        assert_eq!(compress_frame(&[0]).unwrap(), [8, 4, 0, 1, 4, 4, 0]);
    }
    #[test]
    fn matches_gifenc_across_code_widths_and_dictionary_resets() {
        let mut state = 0x12345678u32;
        let input: Vec<u8> = (0..100000)
            .map(|_| {
                state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                (state >> 24) as u8
            })
            .collect();
        let output = compress_frame(&input).unwrap();
        let hash = output.iter().fold(2166136261u32, |acc, b| {
            (acc ^ *b as u32).wrapping_mul(16777619)
        });
        assert_eq!((output.len(), hash), (137386, 0x19495a5c));
    }
    #[test]
    fn rejects_empty_frame() {
        assert!(compress_frame(&[]).is_err());
    }
}

// RGB pairwise-nearest-neighbor quantization, adapted from gifenc's
// pnnquant2.js (MIT; see licenses/Gifenc.LICENSE). The original credits
// Mark Tyler, Dmitry Groshev and Miller Cy Chan.
#[derive(Clone, Default)]
struct Bin {
    r: f64,
    g: f64,
    b: f64,
    count: f64,
    error: f64,
    next: usize,
    prev: usize,
    nearest: usize,
    time: usize,
    modified: usize,
}
fn find_nearest(bins: &mut [Bin], index: usize) {
    let first = &bins[index];
    let (r, g, b, count, mut next) = (first.r, first.g, first.b, first.count, first.next);
    let (mut nearest, mut error) = (0, 1e100);
    while next != 0 {
        let bin = &bins[next];
        let weight = count * bin.count / (count + bin.count);
        if weight < error {
            let dr = bin.r - r;
            let dg = bin.g - g;
            let db = bin.b - b;
            let mut distance = weight * (dr * dr);
            if distance < error {
                distance += weight * (dg * dg);
                if distance < error {
                    distance += weight * (db * db);
                    if distance < error {
                        error = distance;
                        nearest = next;
                    }
                }
            }
        }
        next = bin.next;
    }
    bins[index].error = error;
    bins[index].nearest = nearest;
}

/// Quantize one RGBA frame to at most 256 RGB colors. This matches gifenc's
/// default RGB565 binning, ordering, merge weights and duplicate removal.
/// A limit on distinct bins bounds the quadratic nearest-neighbor step.
pub fn quantize_palette(pixels: &[u8]) -> Result<Vec<u8>, String> {
    const MAX_BINS: usize = 8192;
    const COLORS: usize = 256;
    const DELETED: usize = 65535;
    if pixels.is_empty() || pixels.len() > MAX_REQUEST || pixels.len() % 4 != 0 {
        return Err("Invalid GIF quantization request".into());
    }
    let mut histogram: Vec<Option<Bin>> = vec![None; 65536];
    let mut unique = 0;
    for p in pixels.chunks_exact(4) {
        let (r, g, b) = (p[0] as usize, p[1] as usize, p[2] as usize);
        let key = ((r << 8) & 0xf800) | ((g << 2) & 0x03e0) | (b >> 3);
        if histogram[key].is_none() {
            unique += 1;
            if unique > MAX_BINS {
                return Err("GIF palette has too many distinct bins".into());
            }
            histogram[key] = Some(Bin::default());
        }
        let bin = histogram[key].as_mut().unwrap();
        bin.r += r as f64;
        bin.g += g as f64;
        bin.b += b as f64;
        bin.count += 1.0;
    }
    let mut bins: Vec<Bin> = histogram
        .into_iter()
        .flatten()
        .map(|mut bin| {
            let scale = 1.0 / bin.count;
            bin.r *= scale;
            bin.g *= scale;
            bin.b *= scale;
            bin
        })
        .collect();
    let use_sqrt = (COLORS * COLORS) as f64 / bins.len() as f64 >= 0.022;
    for i in 0..bins.len() {
        if i + 1 < bins.len() {
            bins[i].next = i + 1;
            bins[i + 1].prev = i;
        }
        if use_sqrt {
            bins[i].count = bins[i].count.sqrt();
        }
    }
    let mut heap = vec![0usize; bins.len() + 1];
    let mut heap_len = 0;
    for i in 0..bins.len() {
        find_nearest(&mut bins, i);
        let error = bins[i].error;
        heap_len += 1;
        let mut pos = heap_len;
        while pos > 1 {
            let parent = pos / 2;
            let h = heap[parent];
            if bins[h].error <= error {
                break;
            }
            heap[pos] = h;
            pos = parent;
        }
        heap[pos] = i;
    }
    let mut iteration = 0;
    while iteration < unique.saturating_sub(COLORS) {
        let chosen = loop {
            let mut idx = heap[1];
            if bins[idx].time >= bins[idx].modified
                && bins[bins[idx].nearest].modified <= bins[idx].time
            {
                break idx;
            }
            if bins[idx].modified == DELETED {
                idx = heap[heap_len];
                heap[1] = idx;
                heap_len -= 1;
            } else {
                find_nearest(&mut bins, idx);
                bins[idx].time = iteration;
            }
            let error = bins[idx].error;
            let mut pos = 1;
            while pos * 2 <= heap_len {
                let mut child = pos * 2;
                if child < heap_len && bins[heap[child]].error > bins[heap[child + 1]].error {
                    child += 1;
                }
                let h = heap[child];
                if error <= bins[h].error {
                    break;
                }
                heap[pos] = h;
                pos = child;
            }
            heap[pos] = idx;
        };
        let neighbor = bins[chosen].nearest;
        let n1 = bins[chosen].count;
        let n2 = bins[neighbor].count;
        let d = 1.0 / (n1 + n2);
        bins[chosen].r = d * (n1 * bins[chosen].r + n2 * bins[neighbor].r);
        bins[chosen].g = d * (n1 * bins[chosen].g + n2 * bins[neighbor].g);
        bins[chosen].b = d * (n1 * bins[chosen].b + n2 * bins[neighbor].b);
        bins[chosen].count += n2;
        iteration += 1;
        bins[chosen].modified = iteration;
        let prev = bins[neighbor].prev;
        let next = bins[neighbor].next;
        bins[prev].next = next;
        bins[next].prev = prev;
        bins[neighbor].modified = DELETED;
    }
    let round = |x: f64| -> u8 {
        let lo = x.floor();
        (lo + if x - lo >= 0.5 { 1.0 } else { 0.0 }).clamp(0.0, 255.0) as u8
    };
    let mut palette: Vec<u8> = Vec::with_capacity(COLORS * 3);
    let mut i = 0;
    loop {
        let color = [round(bins[i].r), round(bins[i].g), round(bins[i].b)];
        if !palette.chunks_exact(3).any(|old| old == color) {
            palette.extend_from_slice(&color);
        }
        i = bins[i].next;
        if i == 0 {
            break;
        }
    }
    Ok(palette)
}

#[cfg(test)]
mod quantize_tests {
    use super::*;
    #[test]
    fn ignores_alpha_and_averages_identical_bins() {
        let pixels = [1, 2, 3, 0, 2, 3, 4, 255];
        assert_eq!(quantize_palette(&pixels).unwrap(), [2, 3, 4]);
    }
    #[test]
    fn matches_gifenc_for_merged_histogram() {
        let mut state = 0xdeadbeefu32;
        let data: Vec<u8> = (0..4096 * 4)
            .map(|_| {
                state = state.wrapping_mul(1664525).wrapping_add(1013904223);
                (state >> 24) as u8
            })
            .collect();
        let output = quantize_palette(&data).unwrap();
        let hash = output.iter().fold(2166136261u32, |acc, b| {
            (acc ^ *b as u32).wrapping_mul(16777619)
        });
        assert_eq!((output.len(), hash), (768, 0x07b0f02d));
    }
    #[test]
    fn rejects_too_many_unique_bins() {
        let mut input = Vec::new();
        for i in 0..8193 {
            input.extend_from_slice(&[
                ((i >> 10) * 8) as u8,
                (((i >> 5) & 31) * 8) as u8,
                ((i & 31) * 8) as u8,
                255,
            ]);
        }
        assert!(quantize_palette(&input).is_err());
    }
    #[test]
    fn rejects_bad_input() {
        assert!(quantize_palette(&[]).is_err());
        assert!(quantize_palette(&[1, 2, 3]).is_err());
    }
}
