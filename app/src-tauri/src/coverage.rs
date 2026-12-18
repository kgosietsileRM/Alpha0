//! Connected silhouette labels for mesh binding and weight-paint coverage.
const MAX_PIXELS: usize = 512 * 512;
/// Request: width, height, run count, then run lengths as little-endian u32.
/// Response: one little-endian i32 component label per pixel (zero transparent).
pub fn labels(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 12 {
        return Err("Invalid coverage request".into());
    }
    let read = |at: usize| u32::from_le_bytes(input[at..at + 4].try_into().unwrap()) as usize;
    let width = read(0);
    let height = read(4);
    let runs = read(8);
    let size = width
        .checked_mul(height)
        .ok_or("Invalid coverage dimensions")?;
    if width == 0
        || height == 0
        || width > 512
        || height > 512
        || size > MAX_PIXELS
        || runs < 2
        || runs > size + 1
        || runs.checked_mul(4).and_then(|n| n.checked_add(12)) != Some(input.len())
    {
        return Err("Invalid coverage request".into());
    }
    let mut ids = vec![0i32; size];
    let mut at = 0usize;
    for i in 0..runs {
        let count = read(12 + i * 4);
        if i > 0 && count == 0 {
            return Err("Invalid coverage run".into());
        }
        let end = at
            .checked_add(count)
            .filter(|&n| n <= size)
            .ok_or("Invalid coverage run")?;
        if i % 2 == 1 {
            ids[at..end].fill(-1);
        }
        at = end;
    }
    if at != size {
        return Err("Incomplete coverage".into());
    }
    let mut queue = Vec::with_capacity(size);
    let mut id = 0i32;
    for i in 0..size {
        if ids[i] != -1 {
            continue;
        }
        id += 1;
        ids[i] = id;
        queue.clear();
        queue.push(i);
        let mut head = 0;
        while head < queue.len() {
            let j = queue[head];
            head += 1;
            let mut visit = |next: usize| {
                if ids[next] == -1 {
                    ids[next] = id;
                    queue.push(next);
                }
            };
            if j % width != 0 {
                visit(j - 1);
            }
            if j % width != width - 1 {
                visit(j + 1);
            }
            if j + width < size {
                visit(j + width);
            }
            if j >= width {
                visit(j - width);
            }
        }
    }
    let mut out = Vec::with_capacity(size * 4);
    for id in ids {
        out.extend_from_slice(&id.to_le_bytes());
    }
    Ok(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    fn request(w: u32, h: u32, runs: &[u32]) -> Vec<u8> {
        let mut input = Vec::new();
        for n in [w, h, runs.len() as u32] {
            input.extend_from_slice(&n.to_le_bytes());
        }
        for n in runs {
            input.extend_from_slice(&n.to_le_bytes());
        }
        input
    }
    #[test]
    fn labels_separate_islands_in_reading_order() {
        // ##.## / #...# / ##.##
        let out = labels(&request(5, 3, &[0, 2, 1, 3, 3, 3, 1, 2])).unwrap();
        let ids: Vec<i32> = out
            .chunks_exact(4)
            .map(|v| i32::from_le_bytes(v.try_into().unwrap()))
            .collect();
        assert_eq!(ids, [1, 1, 0, 2, 2, 1, 0, 0, 0, 2, 1, 1, 0, 2, 2]);
    }
    #[test]
    fn rejects_bad_runs_and_dimensions() {
        assert!(labels(&request(0, 1, &[0, 1])).is_err());
        assert!(labels(&request(2, 2, &[0, 5])).is_err());
        assert!(labels(&request(2, 2, &[0, 2, 0, 2])).is_err());
        assert!(labels(&request(2, 2, &[0, 2])).is_err());
    }
}

/// Request: width and height u32, followed by RGBA bytes. Response: run count,
/// u32 run lengths and i32 component labels. Threshold matches the editor.
pub fn mask_and_labels(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 8 {
        return Err("Invalid alpha request".into());
    }
    let width = u32::from_le_bytes(input[0..4].try_into().unwrap()) as usize;
    let height = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let count = width
        .checked_mul(height)
        .ok_or("Invalid alpha dimensions")?;
    if width == 0
        || height == 0
        || width > 512
        || height > 512
        || count > MAX_PIXELS
        || count.checked_mul(4).and_then(|n| n.checked_add(8)) != Some(input.len())
    {
        return Err("Invalid alpha request".into());
    }
    let mut runs = Vec::<u32>::new();
    let mut filled = false;
    let mut length = 0u32;
    for pixel in input[8..].chunks_exact(4) {
        let on = pixel[3] >= 8;
        if on != filled {
            runs.push(length);
            length = 0;
            filled = on;
        }
        length += 1;
    }
    runs.push(length);
    if runs.len() == 1 {
        return Err("No visible artwork here. Choose a non-empty frame.".into());
    }
    let mut request = Vec::with_capacity(12 + runs.len() * 4);
    for n in [width as u32, height as u32, runs.len() as u32] {
        request.extend_from_slice(&n.to_le_bytes());
    }
    for n in &runs {
        request.extend_from_slice(&n.to_le_bytes());
    }
    let ids = labels(&request)?;
    let mut out = Vec::with_capacity(4 + runs.len() * 4 + ids.len());
    out.extend_from_slice(&(runs.len() as u32).to_le_bytes());
    for n in runs {
        out.extend_from_slice(&n.to_le_bytes());
    }
    out.extend_from_slice(&ids);
    Ok(out)
}
#[cfg(test)]
mod mask_tests {
    use super::*;
    #[test]
    fn threshold_and_runs_match_component_labels() {
        let mut input = Vec::new();
        input.extend_from_slice(&4u32.to_le_bytes());
        input.extend_from_slice(&1u32.to_le_bytes());
        for alpha in [0, 8, 7, 255] {
            input.extend_from_slice(&[1, 2, 3, alpha]);
        }
        let out = mask_and_labels(&input).unwrap();
        let values: Vec<u32> = out
            .chunks_exact(4)
            .map(|v| u32::from_le_bytes(v.try_into().unwrap()))
            .collect();
        assert_eq!(values, [4, 1, 1, 1, 1, 0, 1, 0, 2]);
        input[11] = 0;
        input[15] = 0;
        input[19] = 0;
        input[23] = 0;
        assert!(mask_and_labels(&input).is_err());
        assert!(mask_and_labels(&input[..9]).is_err());
    }
}
