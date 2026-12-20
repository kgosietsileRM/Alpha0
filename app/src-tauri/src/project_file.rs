//! Crash-resistant project writes: write and sync a sibling before replacement.
use std::{fs::{self, OpenOptions}, io::Write, path::{Path, PathBuf}, sync::atomic::{AtomicU64, Ordering}};
static NEXT: AtomicU64 = AtomicU64::new(0);
pub const LIMIT: usize = 128 * 1024 * 1024;

pub fn decode(input: &[u8]) -> Result<(&Path, &[u8]), String> {
    if input.len() < 5 || input.len() > LIMIT + 65540 { return Err("Invalid project write request size".into()); }
    let n = u32::from_le_bytes(input[..4].try_into().unwrap()) as usize;
    if n == 0 || n > 65536 || 4+n > input.len() || input.len()-4-n > LIMIT { return Err("Invalid project path or size".into()); }
    let path = std::str::from_utf8(&input[4..4+n]).map_err(|_| "Invalid project path")?;
    if path.contains('\0') { return Err("Invalid project path".into()); }
    let path = Path::new(path);
    if !path.is_absolute() || path.file_name().is_none() { return Err("Expected an absolute project path".into()); }
    Ok((path, &input[4+n..]))
}

pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if bytes.len() > LIMIT { return Err("Project exceeds the 128 MiB safe-write limit".into()); }
    let parent = path.parent().ok_or("Invalid project path")?;
    let metadata = match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() || !meta.is_file() => return Err("Project destination must be a regular file, not a link".into()),
        Ok(meta) => Some(meta),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(format!("Cannot inspect project: {e}")),
    };
    let mut temp: Option<(PathBuf, fs::File)> = None;
    for _ in 0..32 {
        let name = format!(".alpha0-save-{}-{}.tmp", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
        let candidate = parent.join(name);
        match OpenOptions::new().write(true).create_new(true).open(&candidate) {
            Ok(file) => { temp = Some((candidate, file)); break; }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Cannot create temporary project file: {e}")),
        }
    }
    let (tmp, mut file) = temp.ok_or("Cannot allocate temporary project file")?;
    let result = (|| -> Result<(), String> {
        if let Some(meta) = metadata { file.set_permissions(meta.permissions()).map_err(|e|format!("Cannot set file permissions: {e}"))?; }
        file.write_all(bytes).map_err(|e|format!("Cannot write project: {e}"))?;
        file.sync_all().map_err(|e|format!("Cannot sync project: {e}"))?;
        drop(file);
        fs::rename(&tmp, path).map_err(|e|format!("Cannot replace project: {e}"))?;
        // Persist the directory entry after the atomic replacement where the
        // platform supports syncing directories.
        #[cfg(unix)]
        fs::File::open(parent).and_then(|dir| dir.sync_all()).map_err(|e|format!("Project replaced but directory sync failed: {e}"))?;
        Ok(())
    })();
    if result.is_err() { let _ = fs::remove_file(&tmp); }
    result
}
#[cfg(test)] mod tests {
    use super::*;
    #[test] fn replaces_file_and_rejects_invalid_input() {
        let root=std::env::temp_dir().join(format!("alpha0-atomic-test-{}",std::process::id()));
        fs::create_dir_all(&root).unwrap(); let path=root.join("project.a0");
        fs::write(&path,b"old").unwrap();write_atomic(&path,b"new").unwrap();assert_eq!(fs::read(&path).unwrap(),b"new");
        assert_eq!(fs::read_dir(&root).unwrap().count(),1);
        assert!(decode(&[]).is_err()); assert!(write_atomic(&root,b"bad").is_err());
        fs::remove_dir_all(root).unwrap();
    }
    #[test] fn creates_file_and_rejects_bad_requests_without_replacing() {
        let root = std::env::temp_dir().join(format!("alpha0-atomic-create-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let path = root.join("new.a0");
        write_atomic(&path, b"first").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"first");
        let mut request = Vec::new();
        let path_string = path.to_str().unwrap();
        request.extend_from_slice(&(path_string.len() as u32).to_le_bytes());
        request.extend_from_slice(path_string.as_bytes());
        request.extend_from_slice(b"next");
        let (decoded_path, contents) = decode(&request).unwrap();
        assert_eq!(decoded_path, path);
        assert_eq!(contents, b"next");
        assert!(decode(&[1, 0, 0, 0, 0]).is_err());
        assert!(decode(&[4, 0, 0, 0, b'a']).is_err());
        assert!(decode(&[3, 0, 0, 0, b'a', b'b', b'c']).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"first");
        fs::remove_dir_all(root).unwrap();
    }
    #[cfg(unix)]
    #[test] fn refuses_symlink_destinations_without_touching_the_target() {
        use std::os::unix::fs::symlink;
        let root = std::env::temp_dir().join(format!("alpha0-atomic-link-test-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let target = root.join("original.a0");
        let link = root.join("link.a0");
        fs::write(&target, b"original").unwrap();
        symlink(&target, &link).unwrap();
        assert!(write_atomic(&link, b"new").is_err());
        assert_eq!(fs::read(&target).unwrap(), b"original");
        fs::remove_dir_all(root).unwrap();
    }

}
