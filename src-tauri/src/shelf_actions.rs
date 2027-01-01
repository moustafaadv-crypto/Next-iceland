//! What the Shelf does with its files: copy them, take a paste, make a smaller
//! picture, link a lost one again. The person's own files are only ever read.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

use image::{DynamicImage, ImageDecoder, ImageReader};
use serde::Serialize;
use tauri::{AppHandle, Emitter, WebviewWindow};
use windows::Win32::Foundation::HGLOBAL;
use windows::Win32::System::DataExchange::{
    CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
};
use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
use windows::Win32::System::Ole::{
    OleFlushClipboard, OleInitialize, OleSetClipboard, OleUninitialize, CF_HDROP, CF_UNICODETEXT,
};
use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

use crate::shelf_files::{self, Found, Known};

/// Longest side of a smaller picture: sharp on a screen, light to send.
const SMALL_SIDE: u32 = 2000;
const SMALL_QUALITY: u8 = 82;
const MAX_TEXT_UNITS: usize = 1 << 17;

fn is_notch(window: &WebviewWindow) -> Result<(), String> {
    (crate::activation::surface(window.label()) == Some("main"))
        .then_some(())
        .ok_or_else(|| "The Shelf is only in the Notch.".into())
}

#[tauri::command]
pub async fn shelf_locate(files: Vec<Known>) -> Vec<Found> {
    shelf_files::locate_all(files).await
}

/// Files or text another part of Bloom puts on the Shelf. One Notch takes them
/// in and tells the others, or each would add its own.
pub fn put(app: &AppHandle, paths: Vec<String>, text: Option<String>) {
    let _ = app.emit_to(
        crate::shelf::lead_notch(app),
        "shelf-put",
        serde_json::json!({ "paths": paths, "text": text }),
    );
}

#[tauri::command]
pub fn shelf_put(app: AppHandle, window: WebviewWindow, paths: Vec<String>) -> Result<(), String> {
    if window.label() != "dock" && !window.label().starts_with("dock-") {
        return Err("Files are put on the Shelf from the Dock.".into());
    }
    put(&app, paths, None);
    Ok(())
}

/// Files go on the Windows clipboard as File Explorer puts them there. The
/// shell may talk to a slow drive for it, so a thread of its own does this.
#[tauri::command]
pub async fn shelf_copy_files(window: WebviewWindow, paths: Vec<String>) -> Result<(), String> {
    is_notch(&window)?;
    let (done, result) = tokio::sync::oneshot::channel();
    std::thread::spawn(move || {
        let _ = done.send(unsafe { copy_files(&paths) });
    });
    match tokio::time::timeout(Duration::from_secs(5), result).await {
        Ok(Ok(result)) => result.map_err(|error| error.message()),
        _ => Err("The files did not answer.".into()),
    }
}

unsafe fn copy_files(paths: &[String]) -> windows::core::Result<()> {
    OleInitialize(None)?;
    let result = crate::dock_drop::data_object(paths).and_then(|data| {
        OleSetClipboard(&data)?;
        // Hands the list to Windows, so it outlives this thread.
        OleFlushClipboard()
    });
    OleUninitialize();
    result
}

#[derive(Default, Debug, Serialize)]
pub struct Pasted {
    paths: Vec<String>,
    text: Option<String>,
}

/// Reads the clipboard once, when the person asks for it.
#[tauri::command]
pub async fn shelf_paste(window: WebviewWindow) -> Result<Pasted, String> {
    is_notch(&window)?;
    tauri::async_runtime::spawn_blocking(|| {
        for _ in 0..5 {
            if unsafe { OpenClipboard(None) }.is_ok() {
                let pasted = unsafe { read_clipboard() };
                let _ = unsafe { CloseClipboard() };
                return Ok(pasted);
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        Err("The clipboard is busy.".to_string())
    })
    .await
    .map_err(|_| "The clipboard is busy.".to_string())?
}

unsafe fn read_clipboard() -> Pasted {
    let mut pasted = Pasted::default();
    if IsClipboardFormatAvailable(CF_HDROP.0 as u32).is_ok() {
        if let Ok(handle) = GetClipboardData(CF_HDROP.0 as u32) {
            let drop = HDROP(handle.0);
            for index in 0..DragQueryFileW(drop, u32::MAX, None) {
                let mut name = vec![0u16; DragQueryFileW(drop, index, None) as usize + 1];
                let length = DragQueryFileW(drop, index, Some(&mut name)) as usize;
                pasted.paths.push(String::from_utf16_lossy(&name[..length]));
            }
        }
    } else if IsClipboardFormatAvailable(CF_UNICODETEXT.0 as u32).is_ok() {
        if let Ok(handle) = GetClipboardData(CF_UNICODETEXT.0 as u32) {
            let memory = HGLOBAL(handle.0);
            let units = (GlobalSize(memory) / 2).min(MAX_TEXT_UNITS);
            let start = GlobalLock(memory) as *const u16;
            if !start.is_null() {
                let units = std::slice::from_raw_parts(start, units);
                if let Some(end) = units.iter().position(|unit| *unit == 0) {
                    let text = String::from_utf16_lossy(&units[..end]);
                    pasted.text = (!text.trim().is_empty()).then_some(text);
                }
                let _ = GlobalUnlock(memory);
            }
        }
    }
    pasted
}

/// Pictures made here, as they were written, so Undo can take back only those.
static MADE: Mutex<Option<HashMap<PathBuf, (u64, SystemTime)>>> = Mutex::new(None);

#[derive(Debug, Serialize)]
pub struct Smaller {
    path: String,
    before: u64,
    after: u64,
}

#[tauri::command]
pub async fn shelf_make_smaller(window: WebviewWindow, path: String) -> Result<Smaller, String> {
    is_notch(&window)?;
    tauri::async_runtime::spawn_blocking(move || make_smaller(Path::new(&path)))
        .await
        .map_err(|_| "Could not make it smaller".to_string())?
}

fn make_smaller(original: &Path) -> Result<Smaller, String> {
    let failed = || "Could not make it smaller".to_string();
    let before = std::fs::metadata(original).map_err(|_| failed())?.len();
    let mut decoder = ImageReader::open(original)
        .and_then(|reader| reader.with_guessed_format())
        .map_err(|_| failed())?
        .into_decoder()
        .map_err(|_| failed())?;
    // A phone writes which way is up beside the pixels, which are kept as they are.
    let orientation = decoder.orientation().map_err(|_| failed())?;
    let profile = decoder.icc_profile().ok().flatten();
    let mut picture = DynamicImage::from_decoder(decoder).map_err(|_| failed())?;
    picture.apply_orientation(orientation);
    if picture.width().max(picture.height()) > SMALL_SIDE {
        picture = picture.resize(
            SMALL_SIDE,
            SMALL_SIDE,
            image::imageops::FilterType::Lanczos3,
        );
    }
    let see_through =
        picture.color().has_alpha() && picture.to_rgba8().pixels().any(|pixel| pixel.0[3] < 255);
    let bytes = encode(&picture, see_through, profile).map_err(|_| failed())?;
    // A second file is only worth it when it saves something.
    if bytes.len() as u64 > before / 10 * 9 {
        return Err("It is already small".into());
    }
    let path = write_beside(original, if see_through { "png" } else { "jpg" }, &bytes)
        .map_err(|_| "Could not write next to the original".to_string())?;
    if let Ok(meta) = std::fs::metadata(&path) {
        if let (Ok(changed), Ok(mut made)) = (meta.modified(), MADE.lock()) {
            made.get_or_insert_default()
                .insert(path.clone(), (meta.len(), changed));
        }
    }
    Ok(Smaller {
        path: path.to_string_lossy().into_owned(),
        before,
        after: bytes.len() as u64,
    })
}

fn encode(
    picture: &DynamicImage,
    see_through: bool,
    profile: Option<Vec<u8>>,
) -> image::ImageResult<Vec<u8>> {
    use image::codecs::{
        jpeg::JpegEncoder,
        png::{CompressionType, FilterType, PngEncoder},
    };
    use image::ImageEncoder;
    let mut bytes = Vec::new();
    // Without its profile a wide-gamut picture would change colour.
    if see_through {
        let mut encoder =
            PngEncoder::new_with_quality(&mut bytes, CompressionType::Best, FilterType::Adaptive);
        if let Some(profile) = profile {
            let _ = encoder.set_icc_profile(profile);
        }
        DynamicImage::from(picture.to_rgba8()).write_with_encoder(encoder)?;
    } else {
        let mut encoder = JpegEncoder::new_with_quality(&mut bytes, SMALL_QUALITY);
        if let Some(profile) = profile {
            let _ = encoder.set_icc_profile(profile);
        }
        DynamicImage::from(picture.to_rgb8()).write_with_encoder(encoder)?;
    }
    Ok(bytes)
}

/// "name-small.jpg", then "name-small 2.jpg": nothing is ever written over.
fn write_beside(original: &Path, extension: &str, bytes: &[u8]) -> std::io::Result<PathBuf> {
    use std::io::{Error, ErrorKind, Write};
    let stem = original.file_stem().unwrap_or_default().to_string_lossy();
    for number in 1..100 {
        let name = if number == 1 {
            format!("{stem}-small.{extension}")
        } else {
            format!("{stem}-small {number}.{extension}")
        };
        let path = original.with_file_name(name);
        match std::fs::File::create_new(&path) {
            Ok(mut file) => {
                if let Err(error) = file.write_all(bytes) {
                    drop(file);
                    let _ = std::fs::remove_file(&path);
                    return Err(error);
                }
                return Ok(path);
            }
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
    Err(Error::from(ErrorKind::AlreadyExists))
}

/// Undo of "Make smaller". Only a picture made here and untouched since goes.
#[tauri::command]
pub async fn shelf_undo_smaller(window: WebviewWindow, path: String) -> Result<(), String> {
    is_notch(&window)?;
    let _ = tauri::async_runtime::spawn_blocking(move || undo_smaller(Path::new(&path))).await;
    Ok(())
}

fn undo_smaller(path: &Path) {
    let written = MADE
        .lock()
        .ok()
        .and_then(|mut made| made.as_mut()?.remove(path));
    let now = std::fs::metadata(path)
        .ok()
        .and_then(|meta| Some((meta.len(), meta.modified().ok()?)));
    if written.is_some() && written == now {
        let _ = std::fs::remove_file(path);
    }
}

/// The person shows where a lost file went.
#[tauri::command]
pub async fn shelf_find(
    app: AppHandle,
    window: WebviewWindow,
    name: String,
) -> Result<Option<Found>, String> {
    use tauri_plugin_dialog::DialogExt;
    is_notch(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title(format!("Find {name}"))
            .set_file_name(&name)
            .blocking_pick_file()
            .and_then(|file| file.into_path().ok())
            .map(|path| {
                shelf_files::locate(&Known {
                    path: path.to_string_lossy().into_owned(),
                    key: None,
                })
            })
    })
    .await
    .map_err(|_| "Could not open the file window".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn folder(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("bloom-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        path
    }
    fn noise(width: u32, height: u32, alpha: u8) -> image::RgbaImage {
        let mut seed = 7u32;
        image::RgbaImage::from_fn(width, height, |_, _| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let [a, b, c, _] = seed.to_be_bytes();
            image::Rgba([a, b, c, alpha])
        })
    }

    #[test]
    fn a_smaller_picture_is_a_new_file_and_undo_takes_back_only_that() {
        let folder = folder("smaller");
        let original = folder.join("poster.png");
        noise(2400, 300, 255).save(&original).unwrap();
        let before = fs::read(&original).unwrap();

        let made = make_smaller(&original).unwrap();
        assert!(made.path.ends_with("poster-small.jpg") && made.after < made.before);
        assert_eq!(image::image_dimensions(&made.path).unwrap(), (2000, 250));
        // A second one never writes over the first.
        let second = make_smaller(&original).unwrap();
        assert!(second.path.ends_with("poster-small 2.jpg"));

        undo_smaller(Path::new(&made.path));
        assert!(!Path::new(&made.path).exists());
        fs::write(&second.path, "edited since").unwrap();
        undo_smaller(Path::new(&second.path));
        assert!(Path::new(&second.path).exists());
        undo_smaller(&original);
        assert_eq!(fs::read(&original).unwrap(), before);
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn a_see_through_picture_stays_see_through_and_a_small_one_is_left_alone() {
        let folder = folder("see-through");
        let original = folder.join("logo.png");
        noise(2200, 60, 128).save(&original).unwrap();
        let made = make_smaller(&original).unwrap();
        assert!(made.path.ends_with("logo-small.png"));
        assert_eq!(
            image::open(&made.path).unwrap().to_rgba8().get_pixel(5, 5)[3],
            128
        );

        let tiny = folder.join("dot.png");
        image::RgbaImage::new(1, 1).save(&tiny).unwrap();
        assert_eq!(make_smaller(&tiny).unwrap_err(), "It is already small");
        assert!(make_smaller(&folder.join("missing.png")).is_err());
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 3);
        fs::remove_dir_all(folder).unwrap();
    }
}
