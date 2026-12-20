//! Pure bounded lossless codec. One serialized processing lane bounds temporary buffers.
use crate::clipboard::{ImageData, ImageInfo};
use image::{ImageDecoder, ImageEncoder};
use std::{
    io::Write,
    sync::{Arc, Mutex},
};
pub const MAX_DIMENSION: u32 = 8192;
pub const MAX_PIXELS: u64 = 8_388_608;
pub const MAX_RGBA_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_STORED_BYTES: usize = 34 * 1024 * 1024;
pub const MAX_DIB_BYTES: usize = 36 * 1024 * 1024;
pub const MAX_THUMBNAIL_BYTES: usize = 64 * 1024;
pub const MAX_THUMBNAIL_CACHE_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_UNDO_BYTES: usize = MAX_STORED_BYTES + MAX_THUMBNAIL_BYTES + 128;
// Codec input copies + capped decoder + output, or encoded preview serialization.
// Does not claim total RSS/WebView/Windows clipboard memory is limited to this number.
pub const MAX_TEMPORARY_BYTES: usize = 192 * 1024 * 1024;
const _: () = assert!(MAX_DIB_BYTES * 2 + MAX_RGBA_BYTES * 3 <= MAX_TEMPORARY_BYTES);
pub static PROCESSING: Mutex<()> = Mutex::new(());
pub fn rgba_bytes(width: u32, height: u32) -> Result<usize, &'static str> {
    let pixels = u64::from(width) * u64::from(height);
    if width == 0
        || height == 0
        || width > MAX_DIMENSION
        || height > MAX_DIMENSION
        || pixels > MAX_PIXELS
    {
        return Err("Image exceeds 8192px or 8,388,608 pixels; not recorded.");
    }
    Ok(pixels as usize * 4)
}
struct Bounded {
    bytes: Vec<u8>,
    limit: usize,
}
impl Write for Bounded {
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        if self.bytes.len().saturating_add(data.len()) > self.limit {
            return Err(std::io::Error::other("Image encoding limit exceeded"));
        }
        self.bytes
            .try_reserve_exact(data.len())
            .map_err(|_| std::io::Error::other("Image memory unavailable"))?;
        self.bytes.extend_from_slice(data);
        Ok(data.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
fn png(rgba: &[u8], width: u32, height: u32, limit: usize) -> Result<Vec<u8>, &'static str> {
    let mut out = Bounded {
        bytes: Vec::new(),
        limit,
    };
    image::codecs::png::PngEncoder::new_with_quality(
        &mut out,
        image::codecs::png::CompressionType::Fast,
        image::codecs::png::FilterType::Sub,
    )
    .write_image(rgba, width, height, image::ExtendedColorType::Rgba8)
    .map_err(|_| "Image encoding exceeds storage limit or failed.")?;
    Ok(out.bytes)
}
pub fn prepare(
    rgba: Vec<u8>,
    width: u32,
    height: u32,
) -> Result<(ImageData, ImageInfo), &'static str> {
    let bytes = rgba_bytes(width, height)?;
    if rgba.len() != bytes {
        return Err("Invalid image pixels.");
    }
    let bitmap = image::RgbaImage::from_raw(width, height, rgba).ok_or("Invalid image.")?;
    // A bounded nearest-sample cache touches at most 96×96 pixels, not all 4K pixels.
    let scale = 96.0 / f64::from(width.max(height));
    let tw = (f64::from(width) * scale.min(1.0)).round().max(1.0) as u32;
    let th = (f64::from(height) * scale.min(1.0)).round().max(1.0) as u32;
    let thumbnail = image::RgbaImage::from_fn(tw, th, |x, y| {
        *bitmap.get_pixel(
            ((u64::from(x) * u64::from(width)) / u64::from(tw)) as u32,
            ((u64::from(y) * u64::from(height)) / u64::from(th)) as u32,
        )
    });
    let encoded = png(bitmap.as_raw(), width, height, MAX_STORED_BYTES)?;
    let small = png(
        thumbnail.as_raw(),
        thumbnail.width(),
        thumbnail.height(),
        48 * 1024,
    )?;
    use base64::Engine;
    let info = ImageInfo {
        width,
        height,
        bytes,
        thumbnail: format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(small)
        ),
    };
    if info.thumbnail.len() > MAX_THUMBNAIL_BYTES {
        return Err("Thumbnail exceeds cache limit.");
    }
    Ok((
        ImageData {
            png: Arc::new(encoded),
            info: ImageInfo {
                thumbnail: String::new(),
                ..info.clone()
            },
        },
        info,
    ))
}
pub fn decode(data: &ImageData) -> Result<Vec<u8>, &'static str> {
    let bytes = rgba_bytes(data.info.width, data.info.height)?;
    if data.png.len() > MAX_STORED_BYTES {
        return Err("Stored image exceeds limit.");
    }
    let mut reader = image::ImageReader::with_format(
        std::io::Cursor::new(data.png.as_slice()),
        image::ImageFormat::Png,
    );
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_DIMENSION);
    limits.max_image_height = Some(MAX_DIMENSION);
    limits.max_alloc = Some((MAX_RGBA_BYTES * 2) as u64);
    reader.limits(limits);
    let decoder = reader
        .into_decoder()
        .map_err(|_| "Stored image header is corrupt.")?;
    let (width, height) = decoder.dimensions();
    rgba_bytes(width, height)?;
    if (width, height) != (data.info.width, data.info.height) {
        return Err("Stored image header dimensions changed.");
    }
    let decoded = image::DynamicImage::from_decoder(decoder)
        .map_err(|_| "Stored image is corrupt or exceeds decoding limit.")?
        .into_rgba8();
    if decoded.width() != data.info.width
        || decoded.height() != data.info.height
        || decoded.len() != bytes
    {
        return Err("Invalid stored image dimensions.");
    }
    Ok(decoded.into_raw())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounds_and_corrupt_data_are_rejected() {
        assert_eq!(rgba_bytes(3840, 2160).unwrap(), 33_177_600);
        for (w, h) in [(0, 1), (8193, 1), (8192, 8192), (u32::MAX, u32::MAX)] {
            assert!(rgba_bytes(w, h).is_err());
        }
        assert!(prepare(vec![0; 4], 2, 2).is_err());
        let (data, info) = prepare(vec![1, 2, 3, 0], 1, 1).unwrap();
        assert_eq!(decode(&data).unwrap(), [1, 2, 3, 0]);
        assert!(info.thumbnail.len() <= MAX_THUMBNAIL_BYTES);
        let mut mismatch = data.clone();
        mismatch.info.width = 2;
        assert!(decode(&mismatch).is_err());
        let mut broken = data;
        broken.png = Arc::new(vec![0; 80]);
        assert!(decode(&broken).is_err());
        let mut out = Bounded {
            bytes: Vec::new(),
            limit: 4,
        };
        assert!(out.write_all(&[0; 5]).is_err());
        assert!(out.bytes.is_empty());
    }
    #[test]
    fn synthetic_4k_lossless_measurement() {
        let started = std::time::Instant::now();
        let mut pixels = vec![0u8; rgba_bytes(3840, 2160).unwrap()];
        for (i, p) in pixels.chunks_exact_mut(4).enumerate() {
            p.copy_from_slice(&[
                (i % 251) as u8,
                ((i / 3840) % 251) as u8,
                ((i / 37) % 251) as u8,
                if i % 7 == 0 { 0 } else { 255 },
            ]);
        }
        let start = std::time::Instant::now();
        let (data, info) = prepare(pixels.clone(), 3840, 2160).unwrap();
        let encode = start.elapsed();
        let start = std::time::Instant::now();
        let decoded = decode(&data).unwrap();
        let decode_time = start.elapsed();
        assert_eq!(decoded, pixels);
        println!("SYNTHETIC_4K raw={} stored={} thumbnail={} prepare_ms={} decode_ms={} total_ms={} codec_temp_cap={} history_cap={} undo_cap={}",pixels.len(),data.png.len(),info.thumbnail.len(),encode.as_millis(),decode_time.as_millis(),started.elapsed().as_millis(),MAX_TEMPORARY_BYTES,crate::clipboard::MAX_HISTORY_BYTES,MAX_UNDO_BYTES);
    }
}
