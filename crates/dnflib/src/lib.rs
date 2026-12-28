use std::ffi::{c_void, CString};
use std::io::Cursor;
use std::path::Path;
use std::ptr::{self, NonNull};
use std::sync::Once;

use thiserror::Error;

mod sys;

const DECODE_WORKING_BYTES: usize = 256 << 20;

pub const CODEC_NOTICES: &str = include_str!(concat!(
    env!("DNFLIB_COMPILED_SOURCE_DIR"),
    "/codec/CODEC_THIRD_PARTY_NOTICES.txt"
));

#[derive(Debug, Error)]
pub enum DnfLibError {
    #[error("dnflib returned error code {0}")]
    Library(i32),
    #[error("path is not valid UTF-8 or contains a NUL byte")]
    InvalidPath,
    #[error("RGBA byte length must be exactly {expected}, got {actual}")]
    InvalidRgbaLength { expected: usize, actual: usize },
    #[error("image dimensions or buffer size overflow")]
    SizeOverflow,
    #[error("NPK entry name cannot be encoded as EUC-KR or exceeds 255 bytes")]
    InvalidEntryName,
    #[error("NPK entry payload must contain 1..={0} bytes")]
    InvalidEntrySize(usize),
}

pub type Result<T> = std::result::Result<T, DnfLibError>;

pub fn compiled_source_dir() -> &'static str {
    env!("DNFLIB_COMPILED_SOURCE_DIR")
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ImageFormat {
    Argb1555,
    Argb4444,
    Argb8888,
}

impl ImageFormat {
    fn raw(self) -> sys::DnfImageFormat {
        match self {
            Self::Argb1555 => sys::DNF_FMT_ARGB_1555,
            Self::Argb4444 => sys::DNF_FMT_ARGB_4444,
            Self::Argb8888 => sys::DNF_FMT_ARGB_8888,
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Compression {
    None,
    Zlib,
}

impl Compression {
    fn raw(self) -> sys::DnfCompressMode {
        match self {
            Self::None => sys::DNF_COMPRESS_NONE,
            Self::Zlib => sys::DNF_COMPRESS_ZLIB,
        }
    }
}

#[derive(Debug, Eq, PartialEq)]
pub struct DecodedFrame {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub canvas_width: i32,
    pub canvas_height: i32,
    pub pixels: Vec<u8>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct FrameMetadata {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub canvas_width: i32,
    pub canvas_height: i32,
}

pub struct ImgBuilder {
    raw: NonNull<sys::ImgFile>,
}

pub struct NpkBuilder {
    raw: NonNull<sys::NpkFile>,
}

impl NpkBuilder {
    pub fn new() -> Result<Self> {
        let mut raw = ptr::null_mut();
        check(unsafe { sys::dnf_npk_create(&mut raw) })?;
        Ok(Self {
            raw: NonNull::new(raw).ok_or(DnfLibError::Library(sys::DNF_ERR_OOM))?,
        })
    }

    pub fn add_entry(&mut self, name: &str, data: &[u8]) -> Result<usize> {
        let size = i32::try_from(data.len())
            .ok()
            .filter(|size| *size > 0)
            .ok_or(DnfLibError::InvalidEntrySize(data.len()))?;
        let (encoded, _, had_errors) = encoding_rs::EUC_KR.encode(name);
        if had_errors || encoded.is_empty() || encoded.len() > 255 {
            return Err(DnfLibError::InvalidEntryName);
        }
        let name = CString::new(encoded.as_ref()).map_err(|_| DnfLibError::InvalidEntryName)?;
        let index = self.entry_count();
        check(unsafe {
            sys::dnf_npk_add_entry(self.raw.as_ptr(), name.as_ptr(), data.as_ptr(), size)
        })?;
        Ok(index)
    }

    pub fn entry_count(&self) -> usize {
        unsafe { self.raw.as_ref().count.max(0) as usize }
    }

    pub fn save_file(&self, path: impl AsRef<Path>, group_by_md5: bool) -> Result<()> {
        let path = path_to_c_string(path.as_ref())?;
        check(unsafe {
            sys::dnf_npk_save_file(path.as_ptr(), self.raw.as_ptr(), i32::from(group_by_md5))
        })
    }
}

impl Drop for NpkBuilder {
    fn drop(&mut self) {
        unsafe { sys::dnf_npk_free(self.raw.as_ptr()) };
    }
}

impl ImgBuilder {
    pub fn new() -> Result<Self> {
        let mut raw = ptr::null_mut();
        check(unsafe { sys::dnf_img_create(&mut raw) })?;
        Ok(Self {
            raw: NonNull::new(raw).ok_or(DnfLibError::Library(sys::DNF_ERR_OOM))?,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_frame_rgba(
        &mut self,
        rgba: &[u8],
        width: i32,
        height: i32,
        x: i32,
        y: i32,
        canvas_width: i32,
        canvas_height: i32,
        format: ImageFormat,
        compression: Compression,
    ) -> Result<usize> {
        let expected = rgba_len(width, height)?;
        if rgba.len() != expected {
            return Err(DnfLibError::InvalidRgbaLength {
                expected,
                actual: rgba.len(),
            });
        }
        let index = self.frame_count();
        check(unsafe {
            sys::dnf_img_add_frame_rgba(
                self.raw.as_ptr(),
                rgba.as_ptr(),
                width,
                height,
                x,
                y,
                canvas_width,
                canvas_height,
                format.raw(),
                compression.raw(),
            )
        })?;
        Ok(index)
    }

    pub fn add_link_frame(&mut self, link_index: usize) -> Result<usize> {
        let link_index = i32::try_from(link_index).map_err(|_| DnfLibError::SizeOverflow)?;
        let index = self.frame_count();
        check(unsafe { sys::dnf_img_add_link_frame(self.raw.as_ptr(), link_index) })?;
        Ok(index)
    }

    pub fn frame_count(&self) -> usize {
        unsafe { self.raw.as_ref().frame_count.max(0) as usize }
    }

    pub fn save_file(&self, path: impl AsRef<Path>) -> Result<()> {
        let path = path_to_c_string(path.as_ref())?;
        check(unsafe { sys::dnf_img_save_file(path.as_ptr(), self.raw.as_ptr()) })
    }

    pub fn save_to_vec(&self) -> Result<Vec<u8>> {
        let mut data = ptr::null_mut();
        let mut len = 0usize;
        check(unsafe { sys::dnf_img_save_mem(self.raw.as_ptr(), &mut data, &mut len) })?;
        let data = DnfBuffer::new(data);
        let bytes = if len == 0 {
            Vec::new()
        } else {
            data.copy_to_vec(len)?
        };
        Ok(bytes)
    }
}

impl Drop for ImgBuilder {
    fn drop(&mut self) {
        unsafe { sys::dnf_img_free(self.raw.as_ptr()) };
    }
}

pub struct Img {
    raw: NonNull<sys::ImgFile>,
}

impl Img {
    pub fn open_file(path: impl AsRef<Path>) -> Result<Self> {
        let path = path_to_c_string(path.as_ref())?;
        let mut raw = ptr::null_mut();
        check(unsafe { sys::dnf_img_open_file(path.as_ptr(), &mut raw) })?;
        Self::from_raw(raw)
    }

    pub fn open_bytes(bytes: &[u8]) -> Result<Self> {
        let mut raw = ptr::null_mut();
        check(unsafe { sys::dnf_img_open_mem(bytes.as_ptr(), bytes.len(), &mut raw) })?;
        Self::from_raw(raw)
    }

    pub fn version(&self) -> i32 {
        unsafe { self.raw.as_ref().version }
    }

    pub fn frame_count(&self) -> usize {
        unsafe { self.raw.as_ref().frame_count.max(0) as usize }
    }

    pub fn frame_metadata(&self, frame_index: usize) -> Result<FrameMetadata> {
        let frame_count = self.frame_count();
        if frame_index >= frame_count {
            return Err(DnfLibError::Library(sys::DNF_ERR_INVALID_INDEX));
        }
        let mut resolved = frame_index;
        for _ in 0..frame_count {
            let frame = unsafe { &*self.raw.as_ref().frames.add(resolved) };
            if frame.format == sys::DNF_FMT_LINK {
                resolved = usize::try_from(frame.link_index)
                    .ok()
                    .filter(|index| *index < frame_count)
                    .ok_or(DnfLibError::Library(sys::DNF_ERR_INVALID_INDEX))?;
                continue;
            }
            let width = u32::try_from(frame.w)
                .ok()
                .filter(|value| *value > 0)
                .ok_or(DnfLibError::SizeOverflow)?;
            let height = u32::try_from(frame.h)
                .ok()
                .filter(|value| *value > 0)
                .ok_or(DnfLibError::SizeOverflow)?;
            return Ok(FrameMetadata {
                width,
                height,
                x: frame.x,
                y: frame.y,
                canvas_width: frame.mw,
                canvas_height: frame.mh,
            });
        }
        Err(DnfLibError::Library(sys::DNF_ERR_INVALID_INDEX))
    }

    pub fn decode_rgba(&self, frame_index: usize) -> Result<DecodedFrame> {
        // dnflib shares one decoder callback across images, including atlas frames.
        static INITIALIZE: Once = Once::new();
        INITIALIZE.call_once(|| unsafe { sys::dnf_set_oodle_decoder(decode_oodle) });
        let raw_index = frame_index;
        let frame_index = i32::try_from(frame_index).map_err(|_| DnfLibError::SizeOverflow)?;
        let mut rgba = ptr::null_mut();
        let mut width = 0i32;
        let mut height = 0i32;
        check(unsafe {
            sys::dnf_image_decode_limited(
                self.raw.as_ptr(),
                frame_index,
                DECODE_WORKING_BYTES,
                &mut rgba,
                &mut width,
                &mut height,
            )
        })?;
        let rgba = DnfBuffer::new(rgba);
        let len = rgba_len(width, height)?;
        let pixels = rgba.copy_to_vec(len)?;
        let frame = unsafe { &*self.raw.as_ref().frames.add(raw_index) };
        Ok(DecodedFrame {
            width: width as u32,
            height: height as u32,
            x: frame.x,
            y: frame.y,
            canvas_width: frame.mw,
            canvas_height: frame.mh,
            pixels,
        })
    }

    fn from_raw(raw: *mut sys::ImgFile) -> Result<Self> {
        Ok(Self {
            raw: NonNull::new(raw).ok_or(DnfLibError::Library(sys::DNF_ERR_OOM))?,
        })
    }
}

// dnflib owns both buffers. Never let a Rust unwind cross the C callback boundary.
unsafe extern "C" fn decode_oodle(
    input: *const u8,
    input_len: usize,
    output: *mut u8,
    output_len: usize,
) -> isize {
    const LIMIT: usize = 128 << 20;
    if input.is_null()
        || output.is_null()
        || !(2..=LIMIT).contains(&input_len)
        || !(1..=LIMIT).contains(&output_len)
    {
        return -1;
    }
    std::panic::catch_unwind(|| {
        let source = unsafe { std::slice::from_raw_parts(input, input_len) };
        // The C buffer is freshly allocated, and the decoder reads prior output.
        let destination = unsafe {
            output.write_bytes(0, output_len);
            std::slice::from_raw_parts_mut(output, output_len)
        };
        let mut cursor = Cursor::new(source);
        match oozextract::Extractor::new().read(&mut cursor, destination) {
            Ok(n) if n == output_len && cursor.position() == input_len as u64 => n as isize,
            _ => -1,
        }
    })
    .unwrap_or(-1)
}

impl Drop for Img {
    fn drop(&mut self) {
        unsafe { sys::dnf_img_free(self.raw.as_ptr()) };
    }
}

fn check(status: sys::DnfError) -> Result<()> {
    if status == sys::DNF_OK {
        Ok(())
    } else {
        Err(DnfLibError::Library(status))
    }
}

fn rgba_len(width: i32, height: i32) -> Result<usize> {
    let width = usize::try_from(width).map_err(|_| DnfLibError::SizeOverflow)?;
    let height = usize::try_from(height).map_err(|_| DnfLibError::SizeOverflow)?;
    width
        .checked_mul(height)
        .and_then(|pixels| pixels.checked_mul(4))
        .filter(|len| *len > 0)
        .ok_or(DnfLibError::SizeOverflow)
}

fn path_to_c_string(path: &Path) -> Result<CString> {
    let path = path.to_str().ok_or(DnfLibError::InvalidPath)?;
    CString::new(path).map_err(|_| DnfLibError::InvalidPath)
}

struct DnfBuffer {
    raw: *mut u8,
}

impl DnfBuffer {
    fn new(raw: *mut u8) -> Self {
        Self { raw }
    }

    fn copy_to_vec(&self, len: usize) -> Result<Vec<u8>> {
        if self.raw.is_null() {
            return Err(DnfLibError::Library(sys::DNF_ERR_OOM));
        }
        Ok(unsafe { std::slice::from_raw_parts(self.raw, len).to_vec() })
    }
}

impl Drop for DnfBuffer {
    fn drop(&mut self) {
        unsafe { sys::dnf_free(self.raw.cast::<c_void>()) };
    }
}
