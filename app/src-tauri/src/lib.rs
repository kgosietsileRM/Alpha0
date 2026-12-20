mod archive;
mod audio;
mod beats;
mod coverage;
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
mod timeline;
mod project_file;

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
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            save_project_atomic,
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
        .run(tauri::generate_context!())
        .expect("error while running Alpha0");
}
