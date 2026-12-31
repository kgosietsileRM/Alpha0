mod archive;
mod audio;
mod beats;
mod coverage;
mod device;
mod draw_gradient;
mod draw_move;
mod draw_project;
mod gif;
mod grade;
mod lens;
mod geometry;
mod graph_mix;
mod image;
mod mixer;
mod motion;
mod regions;
mod save_destination;
mod timeline;
mod project_file;

use std::sync::Mutex;
use tauri::{Emitter, Manager};

const ASSOCIATED_EXTENSIONS: [&str; 5] = ["a0", "a0t", "aa0", "and", "a0x"];

#[derive(Default)]
struct OpenFiles(Mutex<Vec<String>>);

fn is_associated_file(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| {
            ASSOCIATED_EXTENSIONS
                .iter()
                .any(|known| known.eq_ignore_ascii_case(extension))
        })
        .unwrap_or(false)
}

fn argument_file(args: impl Iterator<Item = String>) -> Option<String> {
    args.into_iter().find(|arg| {
        let path = std::path::Path::new(arg);
        path.is_file() && is_associated_file(path)
    })
}

fn queue_open_file(app: &tauri::AppHandle, path: String) {
    let path_buf = std::path::PathBuf::from(&path);
    if !path_buf.is_file() || !is_associated_file(&path_buf) {
        return;
    }
    #[cfg(desktop)]
    {
        use tauri_plugin_fs::FsExt;
        let _ = app.fs_scope().allow_file(&path_buf);
    }
    if let Some(files) = app.try_state::<OpenFiles>() {
        if let Ok(mut queued) = files.0.lock() {
            if !queued.contains(&path) {
                queued.push(path);
            }
        }
    }
    let _ = app.emit("alpha0-open-file", ());
}

#[tauri::command]
fn take_open_files(
    app: tauri::AppHandle,
    files: tauri::State<'_, OpenFiles>,
) -> Vec<String> {
    let mut paths = files
        .0
        .lock()
        .map(|mut queued| std::mem::take(&mut *queued))
        .unwrap_or_default();

    #[cfg(target_os = "android")]
    if let Ok(cache_dir) = app.path().app_cache_dir() {
        let queue_dir = cache_dir.join("alpha0-open-queue");
        if let Ok(entries) = std::fs::read_dir(&queue_dir) {
            let mut queued_paths: Vec<std::path::PathBuf> = entries
                .filter_map(|entry| entry.ok().map(|item| item.path()))
                .filter(|path| {
                    path.extension()
                        .and_then(|extension| extension.to_str())
                        == Some("queue")
                })
                .collect();
            queued_paths.sort();
            for queue_file in queued_paths {
                if let Ok(contents) = std::fs::read_to_string(&queue_file) {
                    let path = contents.trim().to_string();
                    let path_buf = std::path::PathBuf::from(&path);
                    if path_buf.is_file() && is_associated_file(&path_buf) {
                        if let Some(existing) = paths.iter().position(|item| {
                            std::path::Path::new(item)
                                .canonicalize()
                                .ok()
                                == path_buf.canonicalize().ok()
                        }) {
                            paths.remove(existing);
                        }
                        paths.push(path);
                    }
                }
                let _ = std::fs::remove_file(queue_file);
            }
        }
    }

    #[cfg(not(target_os = "android"))]
    let _ = app;

    paths
}

#[cfg(all(windows, not(debug_assertions)))]
fn register_file_associations(app: &tauri::AppHandle) {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
    use winreg::RegKey;

    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let Ok(data) = app.path().app_data_dir() else {
        return;
    };
    let icon_dir = data.join("file-icons");
    if std::fs::create_dir_all(&icon_dir).is_err() {
        return;
    }
    let kinds: [(&str, &str, &str, &[u8]); 5] = [
        (
            "a0",
            "Alpha0.a0",
            "Alpha0 Project",
            include_bytes!("../icons/file-types/a0.ico"),
        ),
        (
            "a0t",
            "Alpha0.a0t",
            "Alpha0 Template",
            include_bytes!("../icons/file-types/a0t.ico"),
        ),
        (
            "aa0",
            "Alpha0.aa0",
            "Alpha0 Asset",
            include_bytes!("../icons/file-types/aa0.ico"),
        ),
        (
            "and",
            "Alpha0.and",
            "Alpha0 Node Graph",
            include_bytes!("../icons/file-types/and.ico"),
        ),
        (
            "a0x",
            "Alpha0.a0x",
            "Alpha0 Plugin",
            include_bytes!("../icons/file-types/a0x.ico"),
        ),
    ];
    let Ok(classes) = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags("Software\\Classes", KEY_READ | KEY_WRITE)
    else {
        return;
    };
    for (ext, prog_id, description, bytes) in kinds {
        let icon = icon_dir.join(format!("{ext}.ico"));
        if std::fs::write(&icon, bytes).is_err() {
            continue;
        }
        let _ = classes
            .create_subkey(format!(".{ext}"))
            .and_then(|(key, _)| key.set_value("", &prog_id));
        let _ = classes
            .create_subkey(prog_id)
            .and_then(|(key, _)| key.set_value("", &description));
        let _ = classes
            .create_subkey(format!("{prog_id}\\DefaultIcon"))
            .and_then(|(key, _)| key.set_value("", &format!("{},0", icon.display())));
        let _ = classes
            .create_subkey(format!("{prog_id}\\shell\\open\\command"))
            .and_then(|(key, _)| {
                key.set_value("", &format!("\"{}\" \"%1\"", exe.display()))
            });
    }
    unsafe {
        windows_sys::Win32::UI::Shell::SHChangeNotify(
            windows_sys::Win32::UI::Shell::SHCNE_ASSOCCHANGED as i32,
            windows_sys::Win32::UI::Shell::SHCNF_IDLIST,
            std::ptr::null(),
            std::ptr::null(),
        );
    }
}

#[tauri::command]
async fn encode_pcm_wav(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("PCM request too large".into()),
        _ => return Err("Expected binary PCM data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || audio::encode_wav(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn mix_direct_audio(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Audio mix request too large".into()),
        _ => return Err("Expected binary audio mix data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || audio::mix_direct_audio(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn mix_console_audio(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Console mix request too large".into()),
        _ => return Err("Expected binary console mix data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || mixer::mix_console_audio(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn mix_graph_audio(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Graph mix request too large".into()),
        _ => return Err("Expected binary graph mix data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || graph_mix::mix_graph_audio(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn decode_local_pcm(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("PCM request too large".into()),
        _ => return Err("Expected binary WAV data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || audio::decode_local_pcm(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn build_export_zip(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Archive request too large".into()),
        _ => return Err("Expected binary archive data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || archive::build_zip(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn build_project_container(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 128 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Container request too large".into()),
        _ => return Err("Expected binary container data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || archive::build_container(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

/// Read a stored-only container and return its entries as a binary stream:
/// u32 entry count, then per entry u32 name length, u32 data length, name bytes,
/// data bytes (all little-endian).
#[tauri::command]
async fn read_project_container(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 128 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Container too large".into()),
        _ => return Err("Expected binary container data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let entries = archive::read_container(&bytes)?;
        Ok(archive::encode_entries(&entries))
    })
    .await
    .map_err(|error| error.to_string())?
    .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn build_normal_map(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Image request too large".into()),
        _ => return Err("Expected binary image data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || image::normal_map(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn pack_orm_map(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Image request too large".into()),
        _ => return Err("Expected binary image data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || image::pack_orm(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn calculate_waveform_peaks(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Audio request too large".into()),
        _ => return Err("Expected binary audio data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || audio::waveform_peaks(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn calculate_image_histogram(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Image request too large".into()),
        _ => return Err("Expected binary image data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || image::histogram(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn isolate_image_channel(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Image request too large".into()),
        _ => return Err("Expected binary image data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || image::isolate_channel(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn label_silhouette(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 12 + (512 * 512 + 1) * 4 => {
            bytes.clone()
        }
        tauri::ipc::InvokeBody::Raw(_) => return Err("Coverage request too large".into()),
        _ => return Err("Expected binary coverage data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || coverage::labels(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn build_silhouette(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 8 + 512 * 512 * 4 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Alpha request too large".into()),
        _ => return Err("Expected binary alpha data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || coverage::mask_and_labels(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn encode_pcm_wav_planar(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("PCM request too large".into()),
        _ => return Err("Expected binary PCM data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || audio::encode_wav_planar(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn estimate_footage_motion(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 8 + 176 * 176 * 8 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Motion request too large".into()),
        _ => return Err("Expected binary motion data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || motion::estimate(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn warp_footage_frame(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Motion frame request too large".into()),
        _ => return Err("Expected binary motion frame data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || motion::warp(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn map_gif_palette(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("GIF request too large".into()),
        _ => return Err("Expected binary GIF data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || gif::map_palette(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn encode_studio_take(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Take request too large".into()),
        _ => return Err("Expected binary take data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || audio::encode_studio_pcm(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn analyze_audio_beats(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Beat request too large".into()),
        _ => return Err("Expected binary audio data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || beats::analyze(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn compress_gif_frame(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("GIF frame too large".into()),
        _ => return Err("Expected binary GIF indices".into()),
    };
    tauri::async_runtime::spawn_blocking(move || gif::compress_frame(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn quantize_gif_palette(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("GIF frame too large".into()),
        _ => return Err("Expected binary GIF pixels".into()),
    };
    tauri::async_runtime::spawn_blocking(move || gif::quantize_palette(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn select_pixel_region(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Selection request too large".into()),
        _ => return Err("Expected binary selection data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || regions::region(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn fill_pixel_region(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Fill request too large".into()),
        _ => return Err("Expected binary fill data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || regions::fill(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn crop_or_clear_pixels(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Pixel request too large".into()),
        _ => return Err("Expected binary pixel data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || regions::crop_or_clear(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn select_pixel_subject(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Selection request too large".into()),
        _ => return Err("Expected binary selection data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || regions::subject(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn move_pixel_selection(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Pixel move request too large".into()),
        _ => return Err("Expected binary pixel move data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || draw_move::apply(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn project_pixel_plane(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Pixel projection request too large".into()),
        _ => return Err("Expected binary projection data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || draw_project::project(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn paint_pixel_gradient(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Gradient request too large".into()),
        _ => return Err("Expected binary gradient data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || draw_gradient::paint(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn fill_gradient_region(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Gradient fill request too large".into()),
        _ => return Err("Expected binary gradient fill data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || draw_gradient::bucket(&bytes))
        .await.map_err(|error| error.to_string())?.map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn save_project_atomic(app: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    use tauri_plugin_fs::FsExt;
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= project_file::LIMIT + 65540 => bytes.clone(),
        _ => return Err("Invalid project write request".into()),
    };
    let (path, _) = project_file::decode(&bytes)?;
    if !app.fs_scope().is_allowed(path) { return Err("Project path is not authorized. Choose Save As to select it again.".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let (path, contents) = project_file::decode(&bytes)?;
        project_file::write_atomic(path, contents)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn process_grade_pixels(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Grade pixel request too large".into()),
        _ => return Err("Expected binary grade pixel data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || grade::process_grade_pixels(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn process_lens_pixels(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Lens pixel request too large".into()),
        _ => return Err("Expected binary lens pixel data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || lens::process_lens_pixels(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn sample_timeline_tracks(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Timeline sample request too large".into()),
        _ => return Err("Expected binary timeline sample data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || timeline::sample_tracks(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
async fn process_geometry(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) if bytes.len() <= 64 * 1024 * 1024 => bytes.clone(),
        tauri::ipc::InvokeBody::Raw(_) => return Err("Geometry request too large".into()),
        _ => return Err("Expected binary geometry data".into()),
    };
    tauri::async_runtime::spawn_blocking(move || geometry::process_geometry(&bytes))
        .await
        .map_err(|error| error.to_string())?
        .map(tauri::ipc::Response::new)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
        if let Some(path) = argument_file(argv.into_iter().skip(1)) {
            queue_open_file(app, path);
        }
    }));
    builder
        .manage(OpenFiles::default())
        .setup(|app| {
            #[cfg(all(windows, not(debug_assertions)))]
            register_file_associations(app.handle());
            if let Some(path) = argument_file(std::env::args().skip(1)) {
                queue_open_file(app.handle(), path);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            take_open_files,
            device::device_identity,
            save_project_atomic,
            save_destination::save_platform,
            save_destination::pick_save_destination,
            save_destination::write_save_destination,
            process_grade_pixels,
            process_lens_pixels,
            process_geometry,
            sample_timeline_tracks,
            encode_pcm_wav,
            mix_direct_audio,
            mix_console_audio,
            mix_graph_audio,
            decode_local_pcm,
            build_export_zip,
            build_project_container,
            read_project_container,
            build_normal_map,
            pack_orm_map,
            calculate_waveform_peaks,
            calculate_image_histogram,
            isolate_image_channel,
            label_silhouette,
            build_silhouette,
            encode_pcm_wav_planar,
            estimate_footage_motion,
            warp_footage_frame,
            map_gif_palette,
            encode_studio_take,
            analyze_audio_beats,
            compress_gif_frame,
            quantize_gif_palette,
            select_pixel_region,
            fill_pixel_region,
            crop_or_clear_pixels,
            select_pixel_subject,
            move_pixel_selection,
            project_pixel_plane,
            paint_pixel_gradient,
            fill_gradient_region
        ])
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .build(tauri::generate_context!())
        .expect("error while running Alpha0")
        .run(|app, event| {
            #[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]
            if let tauri::RunEvent::Opened { urls } = event {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        queue_open_file(app, path.to_string_lossy().into_owned());
                    }
                }
            }
            #[cfg(not(any(target_os = "macos", target_os = "ios", target_os = "android")))]
            let _ = (app, event);
        });
}
