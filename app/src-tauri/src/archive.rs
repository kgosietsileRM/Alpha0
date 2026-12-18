//! Bounded ZIP (stored entries) construction for desktop exports.
const MAX_REQUEST: usize = 64 * 1024 * 1024;
const MAX_FILES: usize = 4096;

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
/// Request: u32 file count, followed by u32 name length, u32 data length,
/// UTF-8 name bytes and data bytes for each file. All integers little-endian.
pub fn build_zip(input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() < 4 || input.len() > MAX_REQUEST {
        return Err("Invalid archive request size".into());
    }
    let mut at = 0;
    let count = read_u32(input, &mut at)?;
    if count > MAX_FILES {
        return Err("Too many archive entries".into());
    }
    let mut entries = Vec::with_capacity(count);
    for _ in 0..count {
        let name_len = read_u32(input, &mut at)?;
        let data_len = read_u32(input, &mut at)?;
        if name_len == 0 || name_len > u16::MAX as usize {
            return Err("Invalid archive name".into());
        }
        let name = take(input, &mut at, name_len)?;
        if std::str::from_utf8(name).is_err() {
            return Err("Invalid archive name".into());
        }
        let data = take(input, &mut at, data_len)?;
        entries.push((name, data));
    }
    if at != input.len() {
        return Err("Unexpected archive data".into());
    }
    let lookup = table();
    let mut out = Vec::with_capacity(input.len());
    let mut directory = Vec::new();
    for (name, data) in entries {
        let offset = out.len() as u32;
        let crc = crc32(data, &lookup);
        let size = data.len() as u32;
        let n = name.len() as u16;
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
    let directory_offset = out.len() as u32;
    let directory_size = directory.len() as u32;
    out.extend_from_slice(&directory);
    u32le(&mut out, 0x06054b50);
    for v in [0, 0, count as u16, count as u16] {
        u16le(&mut out, v);
    }
    u32le(&mut out, directory_size);
    u32le(&mut out, directory_offset);
    u16le(&mut out, 0);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn checksum_and_empty_archive() {
        assert_eq!(crc32(b"123456789", &table()), 0xcbf43926);
        let result = build_zip(&0u32.to_le_bytes()).unwrap();
        assert_eq!(result.len(), 22);
        assert_eq!(&result[..4], b"PK\x05\x06");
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
}
