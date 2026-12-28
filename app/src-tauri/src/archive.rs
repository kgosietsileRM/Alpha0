//! Bounded ZIP (stored entries) construction and strict reading.
use std::collections::HashSet;

const MAX_REQUEST: usize = 64 * 1024 * 1024;
const MAX_FILES: usize = 4096;
pub const CONTAINER_LIMIT: usize = 128 * 1024 * 1024;
pub const MAX_CONTAINER_ENTRIES: usize = 4096;

fn u16le(out: &mut Vec<u8>, value: u16) {
    out.extend_from_slice(&value.to_le_bytes());
}
fn u32le(out: &mut Vec<u8>, value: u32) {
    out.extend_from_slice(&value.to_le_bytes());
}
fn read_u32(input: &[u8], offset: &mut usize) -> Result<usize, String> {
    let end = offset.checked_add(4).ok_or("Invalid archive request")?;
    let bytes = input.get(*offset..end).ok_or("Truncated archive request")?;
    *offset = end;
    Ok(u32::from_le_bytes(bytes.try_into().unwrap()) as usize)
}
fn take<'a>(input: &'a [u8], offset: &mut usize, len: usize) -> Result<&'a [u8], String> {
    let end = offset.checked_add(len).ok_or("Invalid archive request")?;
    let bytes = input.get(*offset..end).ok_or("Truncated archive request")?;
    *offset = end;
    Ok(bytes)
}
fn u16_at(input: &[u8], at: usize) -> Result<u16, String> {
    let end = at.checked_add(2).ok_or("Truncated archive")?;
    let bytes = input.get(at..end).ok_or("Truncated archive")?;
    Ok(u16::from_le_bytes(bytes.try_into().unwrap()))
}
fn u32_at(input: &[u8], at: usize) -> Result<u32, String> {
    let end = at.checked_add(4).ok_or("Truncated archive")?;
    let bytes = input.get(at..end).ok_or("Truncated archive")?;
    Ok(u32::from_le_bytes(bytes.try_into().unwrap()))
}
fn table() -> [u32; 256] {
    let mut table = [0; 256];
    for (i, value) in table.iter_mut().enumerate() {
        let mut n = i as u32;
        for _ in 0..8 {
            n = (n >> 1) ^ (0xedb8_8320 & 0u32.wrapping_sub(n & 1));
        }
        *value = n;
    }
    table
}
fn crc32(data: &[u8], table: &[u32; 256]) -> u32 {
    let mut crc = !0u32;
    for b in data {
        crc = (crc >> 8) ^ table[((crc ^ *b as u32) & 255) as usize];
    }
    !crc
}
fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 255
        && !name.starts_with('/')
        && !name.ends_with('/')
        && !name.contains('\\')
        && !name.chars().any(|c| (c as u32) < 0x20 || c as u32 == 0x7f)
        && name
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
}
/// Request: u32 file count, followed by u32 name length, u32 data length,
/// UTF-8 name bytes and data bytes for each file. All integers little-endian.
fn request_entries<'a>(
    input: &'a [u8],
    limit: usize,
    strict: bool,
) -> Result<Vec<(&'a [u8], &'a [u8])>, String> {
    if input.len() < 4 || input.len() > limit {
        return Err("Invalid archive request size".into());
    }
    let mut at = 0;
    let count = read_u32(input, &mut at)?;
    if count > MAX_FILES {
        return Err("Too many archive entries".into());
    }
    let mut entries = Vec::with_capacity(count);
    let mut names = HashSet::new();
    for _ in 0..count {
        let name_len = read_u32(input, &mut at)?;
        let data_len = read_u32(input, &mut at)?;
        if name_len == 0 || name_len > u16::MAX as usize {
            return Err("Invalid archive name".into());
        }
        let name = take(input, &mut at, name_len)?;
        let text = std::str::from_utf8(name).map_err(|_| "Invalid archive name")?;
        if strict && !valid_name(text) {
            return Err("Invalid archive entry name".into());
        }
        if strict && !names.insert(name) {
            return Err("Duplicate archive entry name".into());
        }
        let data = take(input, &mut at, data_len)?;
        entries.push((name, data));
    }
    if at != input.len() {
        return Err("Unexpected archive data".into());
    }
    Ok(entries)
}
fn write_zip(entries: &[(&[u8], &[u8])], max_output: Option<usize>) -> Result<Vec<u8>, String> {
    let lookup = table();
    let mut data_total = 0usize;
    let mut overhead = 22usize;
    for (name, data) in entries {
        data_total = data_total
            .checked_add(data.len())
            .ok_or("Archive exceeds its size limit")?;
        overhead = overhead
            .checked_add(76)
            .and_then(|n| n.checked_add(name.len().checked_mul(2)?))
            .ok_or("Archive exceeds its size limit")?;
        if data.len() > CONTAINER_LIMIT {
            return Err("Archive entry is too large".into());
        }
    }
    let total = overhead
        .checked_add(data_total)
        .ok_or("Archive exceeds its size limit")?;
    if let Some(max) = max_output {
        if total > max {
            return Err("Archive exceeds its size limit".into());
        }
    }
    let mut out = Vec::with_capacity(total);
    let mut directory = Vec::new();
    for (name, data) in entries {
        let offset = u32::try_from(out.len()).map_err(|_| "Archive is too large")?;
        let crc = crc32(data, &lookup);
        let size = u32::try_from(data.len()).map_err(|_| "Archive entry is too large")?;
        let n = u16::try_from(name.len()).map_err(|_| "Invalid archive name")?;
        u32le(&mut out, 0x04034b50);
        for v in [20, 0x0800, 0, 0, 33] {
            u16le(&mut out, v);
        }
        for v in [crc, size, size] {
            u32le(&mut out, v);
        }
        u16le(&mut out, n);
        u16le(&mut out, 0);
        out.extend_from_slice(name);
        out.extend_from_slice(data);
        u32le(&mut directory, 0x02014b50);
        for v in [20, 20, 0x0800, 0, 0, 33] {
            u16le(&mut directory, v);
        }
        for v in [crc, size, size] {
            u32le(&mut directory, v);
        }
        for v in [n, 0, 0, 0, 0] {
            u16le(&mut directory, v);
        }
        u32le(&mut directory, 0);
        u32le(&mut directory, offset);
        directory.extend_from_slice(name);
    }
    let directory_offset = u32::try_from(out.len()).map_err(|_| "Archive is too large")?;
    let directory_size = u32::try_from(directory.len()).map_err(|_| "Archive is too large")?;
    out.extend_from_slice(&directory);
    u32le(&mut out, 0x06054b50);
    for v in [0, 0, entries.len() as u16, entries.len() as u16] {
        u16le(&mut out, v);
    }
    u32le(&mut out, directory_size);
    u32le(&mut out, directory_offset);
    u16le(&mut out, 0);
    if let Some(max) = max_output {
        if out.len() > max {
            return Err("Archive exceeds its size limit".into());
        }
    }
    Ok(out)
}
/// Existing sequence/artboard export writer. Keeps its 64 MiB request bound.
pub fn build_zip(input: &[u8]) -> Result<Vec<u8>, String> {
    write_zip(&request_entries(input, MAX_REQUEST, false)?, None)
}
/// Strict project/asset container writer with the same rules as the TypeScript one.
pub fn build_container(input: &[u8]) -> Result<Vec<u8>, String> {
    write_zip(
        &request_entries(input, CONTAINER_LIMIT, true)?,
        Some(CONTAINER_LIMIT),
    )
}
/// Strictly read a stored-only project/asset container. Returns entries in
/// local-header order and rejects compression, encryption, ZIP64, duplicates,
/// unsafe paths, checksum or size mismatches, overlap and trailing bytes.
pub fn read_container(input: &[u8]) -> Result<Vec<(String, Vec<u8>)>, String> {
    if input.len() < 22 || input.len() > CONTAINER_LIMIT {
        return Err("Invalid archive size or limit".into());
    }
    let eocd = input.len() - 22;
    if u32_at(input, eocd)? != 0x06054b50 {
        return Err("Archive has an invalid end record".into());
    }
    let disk = u16_at(input, eocd + 4)?;
    let cd_disk = u16_at(input, eocd + 6)?;
    let count = u16_at(input, eocd + 8)? as usize;
    let total = u16_at(input, eocd + 10)? as usize;
    let cd_size = u32_at(input, eocd + 12)? as usize;
    let cd_offset = u32_at(input, eocd + 16)? as usize;
    let comment = u16_at(input, eocd + 20)?;
    if disk != 0 || cd_disk != 0 || count != total || comment != 0 {
        return Err("Unsupported archive directory".into());
    }
    if count > MAX_CONTAINER_ENTRIES {
        return Err("Too many archive entries".into());
    }
    let cd_end = cd_offset
        .checked_add(cd_size)
        .ok_or("Archive directory has an invalid size")?;
    if cd_end != eocd {
        return Err("Archive directory has an invalid size".into());
    }
    let lookup = table();
    let mut at = cd_offset;
    let mut names = HashSet::new();
    let mut records = Vec::with_capacity(count);
    let mut declared = 0usize;
    for _ in 0..count {
        if at + 46 > cd_end || u32_at(input, at)? != 0x02014b50 {
            return Err("Archive has an invalid central directory".into());
        }
        let made = u16_at(input, at + 4)?;
        let needed = u16_at(input, at + 6)?;
        let flags = u16_at(input, at + 8)?;
        let method = u16_at(input, at + 10)?;
        let crc = u32_at(input, at + 16)?;
        let packed = u32_at(input, at + 20)? as usize;
        let size = u32_at(input, at + 24)? as usize;
        let name_len = u16_at(input, at + 28)? as usize;
        let extra_len = u16_at(input, at + 30)? as usize;
        let comment_len = u16_at(input, at + 32)? as usize;
        let start_disk = u16_at(input, at + 34)?;
        let local_offset = u32_at(input, at + 42)? as usize;
        if made > 20
            || needed > 20
            || flags & !0x0800 != 0
            || method != 0
            || packed != size
            || start_disk != 0
        {
            return Err("Unsupported archive entry encoding".into());
        }
        let name_start = at + 46;
        let name_end = name_start
            .checked_add(name_len)
            .filter(|end| *end <= cd_end)
            .ok_or("Truncated archive name")?;
        let name_bytes = input
            .get(name_start..name_end)
            .ok_or("Truncated archive name")?;
        if name_len == 0 {
            return Err("Invalid archive entry name".into());
        }
        let name =
            std::str::from_utf8(name_bytes).map_err(|_| "Invalid archive entry name encoding")?;
        if !valid_name(name) || !names.insert(name.to_string()) {
            return Err("Invalid or duplicate archive entry name".into());
        }
        at = name_end
            .checked_add(extra_len)
            .and_then(|n| n.checked_add(comment_len))
            .filter(|end| *end <= cd_end)
            .ok_or("Truncated archive directory entry")?;
        let local_end = local_offset
            .checked_add(30)
            .filter(|end| *end <= cd_offset)
            .ok_or("Invalid archive entry offset")?;
        if u32_at(input, local_offset)? != 0x04034b50 {
            return Err("Invalid local archive header".into());
        }
        let l_flags = u16_at(input, local_offset + 6)?;
        let l_method = u16_at(input, local_offset + 8)?;
        let l_crc = u32_at(input, local_offset + 14)?;
        let l_packed = u32_at(input, local_offset + 18)? as usize;
        let l_size = u32_at(input, local_offset + 22)? as usize;
        let l_name_len = u16_at(input, local_offset + 26)? as usize;
        let l_extra_len = u16_at(input, local_offset + 28)? as usize;
        if l_flags != flags
            || l_method != 0
            || l_crc != crc
            || l_packed != size
            || l_size != size
            || l_name_len != name_len
        {
            return Err("Archive local header does not match its directory".into());
        }
        let local_name_end = local_end
            .checked_add(l_name_len)
            .filter(|end| *end <= cd_offset)
            .ok_or("Truncated archive entry name")?;
        if input.get(local_end..local_name_end) != Some(name_bytes) {
            return Err("Archive entry name does not match its directory".into());
        }
        let data_start = local_name_end
            .checked_add(l_extra_len)
            .filter(|start| *start <= cd_offset)
            .ok_or("Truncated archive entry")?;
        let data_end = data_start
            .checked_add(size)
            .filter(|end| *end <= cd_offset)
            .ok_or("Truncated archive entry")?;
        declared = declared
            .checked_add(size)
            .filter(|sum| *sum <= CONTAINER_LIMIT)
            .ok_or("Archive expands beyond the size limit")?;
        let data = input
            .get(data_start..data_end)
            .ok_or("Truncated archive entry")?;
        if crc32(data, &lookup) != crc {
            return Err("Archive entry checksum mismatch".into());
        }
        records.push((name.to_string(), data.to_vec(), local_offset, data_end));
    }
    if at != cd_end {
        return Err("Unexpected archive directory data".into());
    }
    records.sort_by_key(|entry| entry.2);
    let mut cursor = 0usize;
    for (_, _, offset, end) in &records {
        if *offset < cursor || *end > cd_offset {
            return Err("Overlapping archive entries".into());
        }
        cursor = *end;
    }
    Ok(records
        .into_iter()
        .map(|(name, data, _, _)| (name, data))
        .collect())
}

/// Encode entries as the IPC response consumed by the TypeScript reader:
/// u32 count, then per entry u32 name length, u32 data length, name bytes,
/// data bytes (all little-endian).
pub fn encode_entries(entries: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut out = Vec::new();
    let push = |out: &mut Vec<u8>, v: usize| out.extend_from_slice(&(v as u32).to_le_bytes());
    push(&mut out, entries.len());
    for (name, data) in entries {
        let name = name.as_bytes();
        push(&mut out, name.len());
        push(&mut out, data.len());
        out.extend_from_slice(name);
        out.extend_from_slice(data);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut input = Vec::new();
        u32le(&mut input, entries.len() as u32);
        for (name, data) in entries {
            u32le(&mut input, name.len() as u32);
            u32le(&mut input, data.len() as u32);
            input.extend_from_slice(name.as_bytes());
            input.extend_from_slice(data);
        }
        input
    }

    #[test]
    fn checksum_and_empty_archive() {
        assert_eq!(crc32(b"123456789", &table()), 0xcbf43926);
        let result = build_zip(&0u32.to_le_bytes()).unwrap();
        assert_eq!(result.len(), 22);
        assert_eq!(&result[..4], b"PK\x05\x06");
        let empty = build_container(&0u32.to_le_bytes()).unwrap();
        assert_eq!(read_container(&empty).unwrap(), Vec::new());
    }
    #[test]
    fn rejects_invalid_requests() {
        assert!(build_zip(&[]).is_err());
        assert!(build_zip(&5000u32.to_le_bytes()).is_err());
        let mut bytes = 1u32.to_le_bytes().to_vec();
        bytes.extend_from_slice(&10u32.to_le_bytes());
        bytes.extend_from_slice(&2u32.to_le_bytes());
        assert!(build_zip(&bytes).is_err());
        assert!(build_zip(&[0, 0, 0, 0, 1]).is_err());
    }
    #[test]
    fn container_writer_matches_export_writer_and_round_trips() {
        let input = request(&[("manifest.json", b"{}"), ("media/0", b"payload")]);
        let container = build_container(&input).unwrap();
        assert_eq!(container, build_zip(&input).unwrap());
        assert_eq!(
            read_container(&container).unwrap(),
            vec![
                ("manifest.json".to_string(), b"{}".to_vec()),
                ("media/0".to_string(), b"payload".to_vec())
            ]
        );
    }
    #[test]
    fn container_rejects_unsafe_or_duplicate_names() {
        for name in [
            "../escape",
            "/absolute",
            "a/../b",
            "a//b",
            "folder/",
            "a\\b",
            "line\nfeed",
        ] {
            assert!(
                build_container(&request(&[(name, b"x")])).is_err(),
                "{name}"
            );
        }
        assert!(build_container(&request(&[("same", b"a"), ("same", b"b")])).is_err());
    }
    #[test]
    fn reader_rejects_corruption_compression_and_trailing_data() {
        let mut bytes = build_container(&request(&[("media/0", b"hello")])).unwrap();
        let at = bytes.windows(5).position(|w| w == b"hello").unwrap();
        bytes[at] ^= 1;
        assert!(read_container(&bytes).unwrap_err().contains("checksum"));
        let mut deflated = build_container(&request(&[("media/0", b"hello")])).unwrap();
        let eocd = deflated.len() - 22;
        let cd = u32::from_le_bytes(deflated[eocd + 16..eocd + 20].try_into().unwrap()) as usize;
        deflated[cd + 10..cd + 12].copy_from_slice(&8u16.to_le_bytes());
        assert!(read_container(&deflated).unwrap_err().contains("encoding"));
        let valid = build_container(&request(&[("media/0", b"hello")])).unwrap();
        assert!(read_container(&valid[..valid.len() - 1]).is_err());
        let mut trailing = valid;
        trailing.push(0);
        assert!(read_container(&trailing).is_err());
    }
    #[test]
    fn encode_entries_round_trips_through_the_read_response_format() {
        let entries = vec![
            ("manifest.json".to_string(), b"{\"a\":1}".to_vec()),
            ("media/0".to_string(), vec![0, 1, 2, 255]),
            ("empty".to_string(), Vec::new()),
        ];
        let encoded = encode_entries(&entries);
        // Parse the response layout back out and compare.
        let mut at = 0;
        let u32 = |out: &mut usize| {
            let v = u32::from_le_bytes(encoded[*out..*out + 4].try_into().unwrap());
            *out += 4;
            v
        };
        let count = u32(&mut at) as usize;
        assert_eq!(count, entries.len());
        for (expected_name, expected_data) in &entries {
            let name_len = u32(&mut at) as usize;
            let data_len = u32(&mut at) as usize;
            assert_eq!(&encoded[at..at + name_len], expected_name.as_bytes());
            at += name_len;
            assert_eq!(&encoded[at..at + data_len], expected_data.as_slice());
            at += data_len;
        }
        assert_eq!(at, encoded.len());
    }
    #[test]
    fn reader_rejects_duplicate_central_names_and_multi_disk() {
        let mut duplicate = build_container(&request(&[("a", b"x"), ("b", b"y")])).unwrap();
        let eocd = duplicate.len() - 22;
        let cd = u32::from_le_bytes(duplicate[eocd + 16..eocd + 20].try_into().unwrap()) as usize;
        duplicate[cd + 47 + 46] = b'a';
        assert!(read_container(&duplicate)
            .unwrap_err()
            .contains("duplicate"));
        let mut multi = 0u32.to_le_bytes().to_vec();
        multi.resize(22, 0);
        multi[..4].copy_from_slice(&0x06054b50u32.to_le_bytes());
        multi[4..6].copy_from_slice(&1u16.to_le_bytes());
        assert!(read_container(&multi).is_err());
    }
}
