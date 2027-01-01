//! Native mobile save destinations.
//!
//! On Android/iOS the webview cannot write arbitrary files, so saving is
//! done here in Rust: `pick_save_destination` shows the platform picker
//! (SAF create-document on Android, the document picker on iOS) and
//! `write_save_destination` copies the staged cache file to the chosen
//! destination — a plain path copies directly, while `content://` (Android
//! SAF) and `file://` (iOS) destinations are written through the fs
//! plugin, which resolves each platform's URI semantics. The frontend stages bytes in the app cache, so no browser-style
//! downloads are involved on mobile, for any file type.

use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

/// Operating system name ('android', 'ios', 'windows', 'linux', 'macos', …)
/// so the frontend can tell the Tauri mobile shells from desktop builds.
#[tauri::command]
pub fn save_platform() -> &'static str {
    std::env::consts::OS
}

fn staged_source(app: &AppHandle, stage: &str, name: &str) -> Result<PathBuf, String> {
    let file_name = Path::new(name)
        .file_name()
        .ok_or_else(|| "Invalid save file name".to_string())?;
    let stage = Path::new(stage)
        .file_name()
        .ok_or_else(|| "Invalid save stage".to_string())?;
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?
        .join("alpha0-save-out")
        .join(stage)
        .join(file_name))
}

/// Show the platform save picker and return the chosen destination as a
/// string: a plain path, a `content://` URI, or a `file://` URL.
/// `None` means the user cancelled.
#[tauri::command]
pub async fn pick_save_destination(
    app: AppHandle,
    name: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let picked = app
            .dialog()
            .file()
            .set_file_name(&name)
            .blocking_save_file();
        Ok(match picked {
            Some(FilePath::Path(path)) => Some(path.to_string_lossy().into_owned()),
            Some(FilePath::Url(url)) => Some(url.to_string()),
            None => None,
        })
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Copy the staged cache file to a destination returned by
/// `pick_save_destination`, then remove the staged copy.
#[tauri::command]
pub async fn write_save_destination(
    app: AppHandle,
    destination: String,
    name: String,
    stage: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let source = staged_source(&app, &stage, &name)?;
        let result = copy_to_destination(&app, &destination, &source);
        let _ = std::fs::remove_file(&source);
        if result.is_ok() {
            if let Some(dir) = source.parent() {
                let _ = std::fs::remove_dir(dir);
            }
        }
        result
    })
    .await
    .map_err(|error| error.to_string())?
}

fn copy_to_destination(app: &AppHandle, destination: &str, source: &Path) -> Result<(), String> {
    // FilePath parses `content://` (Android SAF) and `file://` (iOS)
    // destinations into URL variants; plain paths stay paths.
    let target: FilePath = destination
        .parse()
        .unwrap_or_else(|_: std::convert::Infallible| FilePath::Path(PathBuf::from(destination)));
    match target {
        FilePath::Path(path) => {
            std::fs::copy(source, path).map_err(|error| format!("Could not save the file: {error}"))?;
            Ok(())
        }
        FilePath::Url(url) => {
            // URI destinations go through the fs plugin: on Android it
            // resolves the SAF document to a writable file descriptor
            // (using the grant from the create-document intent); on iOS
            // it takes security-scoped access to the picked file URL.
            #[cfg(desktop)]
            let _ = app.fs_scope().allow_file(Path::new(destination));
            let mut file = app
                .fs()
                .open(
                    FilePath::Url(url),
                    OpenOptions {
                        write: true,
                        create: true,
                        truncate: true,
                        ..Default::default()
                    },
                )
                .map_err(|error| error.to_string())?;
            let mut staged = std::fs::File::open(source).map_err(|error| error.to_string())?;
            std::io::copy(&mut staged, &mut file)
                .map_err(|error| format!("Could not save the file: {error}"))?;
            Ok(())
        }
    }
}
