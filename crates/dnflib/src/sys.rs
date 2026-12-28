#![allow(non_camel_case_types)]

use std::ffi::{c_char, c_int, c_void};

pub type DnfError = c_int;
pub type DnfImageFormat = c_int;
pub type DnfCompressMode = c_int;

pub const DNF_OK: DnfError = 0;
pub const DNF_ERR_OOM: DnfError = 3;
pub const DNF_ERR_INVALID_INDEX: DnfError = 7;

pub const DNF_FMT_ARGB_1555: DnfImageFormat = 0x0e;
pub const DNF_FMT_ARGB_4444: DnfImageFormat = 0x0f;
pub const DNF_FMT_ARGB_8888: DnfImageFormat = 0x10;
pub const DNF_FMT_LINK: DnfImageFormat = 0x11;

pub const DNF_COMPRESS_NONE: DnfCompressMode = 0x05;
pub const DNF_COMPRESS_ZLIB: DnfCompressMode = 0x06;

#[repr(C)]
#[derive(Debug)]
pub struct ImageFrame {
    pub format: DnfImageFormat,
    pub compress: DnfCompressMode,
    pub w: i32,
    pub h: i32,
    pub x: i32,
    pub y: i32,
    pub mw: i32,
    pub mh: i32,
    pub data: *mut u8,
    pub data_size: i32,
    pub link_index: i32,
}

#[repr(C)]
#[derive(Debug)]
pub struct ImgFile {
    pub version: c_int,
    pub frames: *mut ImageFrame,
    pub frame_count: c_int,
    pub _priv: *mut c_void,
}

#[repr(C)]
#[derive(Debug)]
pub struct NpkEntry {
    pub name: [c_char; 256],
    pub offset: i32,
    pub size: i32,
}

#[repr(C)]
#[derive(Debug)]
pub struct NpkFile {
    pub entries: *mut NpkEntry,
    pub count: c_int,
    pub _priv: *mut c_void,
}

unsafe extern "C" {
    pub fn dnf_set_oodle_decoder(
        decoder: unsafe extern "C" fn(*const u8, usize, *mut u8, usize) -> isize,
    );
    pub fn dnf_npk_create(out: *mut *mut NpkFile) -> DnfError;
    pub fn dnf_npk_add_entry(
        npk: *mut NpkFile,
        name: *const c_char,
        data: *const u8,
        size: i32,
    ) -> DnfError;
    pub fn dnf_npk_save_file(
        path: *const c_char,
        npk: *mut NpkFile,
        group_by_md5: c_int,
    ) -> DnfError;
    pub fn dnf_npk_free(npk: *mut NpkFile);
    pub fn dnf_img_open_file(path: *const c_char, out: *mut *mut ImgFile) -> DnfError;
    pub fn dnf_img_open_mem(buf: *const u8, len: usize, out: *mut *mut ImgFile) -> DnfError;
    pub fn dnf_img_create(out: *mut *mut ImgFile) -> DnfError;
    pub fn dnf_img_add_frame_rgba(
        img: *mut ImgFile,
        rgba: *const u8,
        w: c_int,
        h: c_int,
        x: c_int,
        y: c_int,
        mw: c_int,
        mh: c_int,
        format: DnfImageFormat,
        compress: DnfCompressMode,
    ) -> DnfError;
    pub fn dnf_img_add_link_frame(img: *mut ImgFile, link_index: c_int) -> DnfError;
    pub fn dnf_img_save_file(path: *const c_char, img: *mut ImgFile) -> DnfError;
    pub fn dnf_img_save_mem(
        img: *mut ImgFile,
        out_data: *mut *mut u8,
        out_size: *mut usize,
    ) -> DnfError;
    pub fn dnf_img_free(img: *mut ImgFile);
    pub fn dnf_image_decode_limited(
        img: *mut ImgFile,
        frame_index: c_int,
        max_working_bytes: usize,
        out_rgba: *mut *mut u8,
        out_w: *mut c_int,
        out_h: *mut c_int,
    ) -> DnfError;
    pub fn dnf_free(ptr: *mut c_void);
}
