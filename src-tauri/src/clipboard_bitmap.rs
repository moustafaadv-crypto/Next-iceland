//! Bounded, pure DIB decoding. No clipboard, window, file or network access.
pub fn decode(dib: &[u8]) -> Result<(Vec<u8>, u32, u32), &'static str> {
    if !(40..=crate::clipboard_image::MAX_DIB_BYTES).contains(&dib.len()) {
        return Err("Image is too large or invalid.");
    }
    let width = i32::from_le_bytes(dib[4..8].try_into().unwrap());
    let signed_height = i32::from_le_bytes(dib[8..12].try_into().unwrap());
    let height = signed_height.unsigned_abs();
    if width <= 0
        || height == 0
        || width > crate::clipboard_image::MAX_DIMENSION as i32
        || height > crate::clipboard_image::MAX_DIMENSION
        || width as u64 * height as u64 * 4 > crate::clipboard::MAX_IMAGE_BYTES as u64
    {
        return Err("Image exceeds the 32 MiB decoded or dimension limit.");
    }
    let width = width as u32;
    let header_size = u32::from_le_bytes(dib[0..4].try_into().unwrap()) as usize;
    let bits = u16::from_le_bytes(dib[14..16].try_into().unwrap());
    let compression = u32::from_le_bytes(dib[16..20].try_into().unwrap());
    let colors = u32::from_le_bytes(dib[32..36].try_into().unwrap());
    if ![40, 108, 124].contains(&header_size)
        || ![24, 32].contains(&bits)
        || ![0, 3, 6].contains(&compression)
        || colors != 0
    {
        return Err("Unsupported clipboard bitmap format.");
    }
    let offset = 14
        + header_size
        + if header_size == 40 {
            match compression {
                3 => 12,
                6 => 16,
                _ => 0,
            }
        } else {
            0
        };
    if offset >= dib.len() + 14 {
        return Err("Invalid clipboard bitmap.");
    }
    let mut bmp = Vec::with_capacity(14 + dib.len());
    bmp.extend_from_slice(b"BM");
    bmp.extend_from_slice(&((dib.len() + 14) as u32).to_le_bytes());
    bmp.extend_from_slice(&[0; 4]);
    bmp.extend_from_slice(&(offset as u32).to_le_bytes());
    bmp.extend_from_slice(dib);
    let mut reader =
        image::ImageReader::with_format(std::io::Cursor::new(bmp), image::ImageFormat::Bmp);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(crate::clipboard_image::MAX_DIMENSION);
    limits.max_image_height = Some(crate::clipboard_image::MAX_DIMENSION);
    limits.max_alloc = Some((crate::clipboard_image::MAX_RGBA_BYTES * 2) as u64);
    reader.limits(limits);
    let image = reader
        .decode()
        .map_err(|_| "Could not decode clipboard bitmap.")?
        .into_rgba8();
    if image.width() != width || image.height() != height {
        return Err("Invalid image dimensions.");
    }
    Ok((image.into_raw(), width, height))
}
#[cfg(test)]
mod tests {
    use super::*;
    fn bitmap() -> (Vec<u8>, Vec<u8>) {
        let pixels = vec![10, 20, 30, 0, 40, 50, 60, 255];
        let image = image::RgbaImage::from_raw(2, 1, pixels.clone()).unwrap();
        let mut out = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut out, image::ImageFormat::Bmp)
            .unwrap();
        (out.into_inner()[14..].to_vec(), pixels)
    }
    #[test]
    fn rgba_and_transparency_survive_supported_dib_roundtrip() {
        let (dib, pixels) = bitmap();
        let (decoded, w, h) = decode(&dib).unwrap();
        assert_eq!((w, h), (2, 1));
        assert_eq!(decoded, pixels);
    }
    #[test]
    fn malformed_oversized_and_unsupported_headers_fail_before_decoding() {
        assert!(decode(&[0; 39]).is_err());
        let (mut dib, _) = bitmap();
        dib[4..8].copy_from_slice(&i32::MAX.to_le_bytes());
        assert!(decode(&dib).is_err());
        let (mut dib, _) = bitmap();
        dib[14..16].copy_from_slice(&16u16.to_le_bytes());
        assert!(decode(&dib).is_err());
    }
    #[test]
    fn top_down_bitmaps_keep_dimensions_and_pixels() {
        let (mut dib, pixels) = bitmap();
        dib[8..12].copy_from_slice(&(-1i32).to_le_bytes());
        assert_eq!(decode(&dib).unwrap().0, pixels);
    }

    #[test]
    fn four_k_dib_is_preflighted_and_decoded_without_quality_loss() {
        let image = image::RgbaImage::from_fn(3840, 2160, |x, y| {
            image::Rgba([
                (x % 251) as u8,
                (y % 251) as u8,
                33,
                if x % 2 == 0 { 0 } else { 255 },
            ])
        });
        let expected = image.as_raw().clone();
        let mut out = std::io::Cursor::new(Vec::new());
        image::DynamicImage::ImageRgba8(image)
            .write_to(&mut out, image::ImageFormat::Bmp)
            .unwrap();
        let bmp = out.into_inner();
        let (decoded, w, h) = decode(&bmp[14..]).unwrap();
        assert_eq!((w, h), (3840, 2160));
        assert_eq!(decoded, expected);
    }
}
