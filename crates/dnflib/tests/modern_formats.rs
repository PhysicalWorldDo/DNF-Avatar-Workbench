use dnflib::Img;

fn fields(bytes: &mut Vec<u8>, values: &[i32]) {
    bytes.extend(values.iter().flat_map(|v| v.to_le_bytes()));
}

fn dds_bc7(prepared: bool) -> Vec<u8> {
    let mut dds = vec![0; 148];
    dds[..4].copy_from_slice(b"DDS ");
    dds[84..88].copy_from_slice(b"DX10");
    for (offset, value) in [
        (4, 124_i32),
        (12, 4),
        (16, 4),
        (76, 32),
        (128, 98),
        (132, 3),
        (140, 1),
    ] {
        dds[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    }
    if prepared {
        // BC7Prep mode 9 encodes a solid block using a single RGBA value.
        fields(&mut dds, &[0x7bc, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
        dds.extend_from_slice(&[23, 51, 89, 213, 9]);
    } else {
        // BC7 mode 6, both endpoints opaque white.
        dds.push(0xc0);
        dds.extend_from_slice(&[0xff; 15]);
    }
    dds
}

fn sprite_img(format: i32, raw_size: usize, data: &[u8]) -> Vec<u8> {
    let mut bytes = b"Neople Img File\0".to_vec();
    fields(&mut bytes, &[80, 0, 5, 3, 1, 152 + data.len() as i32, 0]);
    fields(
        &mut bytes,
        &[0, format, 0, data.len() as i32, raw_size as i32, 4, 4],
    );
    fields(&mut bytes, &[format, 7, 2, 2, 0, 3, 5, 16, 20]);
    fields(&mut bytes, &[0, 0, 1, 1, 3, 3, 0]);
    fields(&mut bytes, &[0x11, 0, 0x11, 1]);
    bytes.extend_from_slice(data);
    bytes
}

#[test]
fn bc7_and_oodle_wrapped_bc7prep_follow_link_chains() {
    for prepared in [false, true] {
        let mut data = dds_bc7(prepared);
        let raw_size = data.len();
        if prepared {
            data.splice(..0, [0xcc, 0x0c]); // Uncompressed Oodle block.
        }
        let img = Img::open_bytes(&sprite_img(0x18, raw_size, &data)).unwrap();
        let color = if prepared {
            [23, 51, 89, 213]
        } else {
            [255; 4]
        };
        let frame = img.decode_rgba(2).unwrap();
        assert_eq!(frame.pixels, color.repeat(4));
        assert_eq!((frame.width, frame.height, frame.x, frame.y), (2, 2, 3, 5));
        assert_eq!((frame.canvas_width, frame.canvas_height), (16, 20));
        assert_eq!(
            img.frame_metadata(2).unwrap(),
            img.frame_metadata(0).unwrap()
        );
        assert_eq!(img.decode_rgba(0).unwrap(), frame);
    }
}

#[test]
fn corrupt_bc7_atlas_and_cyclic_links_are_rejected() {
    let mut dds = dds_bc7(false);
    dds.pop();
    let mut bytes = sprite_img(0x18, dds.len(), &dds);
    let img = Img::open_bytes(&bytes).unwrap();
    assert!(img.decode_rgba(1).is_err());
    bytes[140..144].copy_from_slice(&2_i32.to_le_bytes());
    let img = Img::open_bytes(&bytes).unwrap();
    assert!(img.frame_metadata(2).is_err());
    assert!(img.decode_rgba(2).is_err());
}

#[test]
fn raw_argb_atlas_crops_the_correct_rows_and_columns() {
    let mut data = vec![0xcc, 0x0c];
    data.extend((0..16).flat_map(|i| [0, 0, i, 255]));
    let img = Img::open_bytes(&sprite_img(0x10, 64, &data)).unwrap();
    let expected: Vec<_> = [5, 6, 9, 10]
        .into_iter()
        .flat_map(|i| [i, 0, 0, 255])
        .collect();
    for index in [0, 1, 2] {
        assert_eq!(img.decode_rgba(index).unwrap().pixels, expected);
    }
}

fn pixel_img(version: i32, palette_len: i32, size: i32, data: &[u8]) -> Vec<u8> {
    let mut bytes = b"Neople Img File\0".to_vec();
    fields(&mut bytes, &[36, 0, version, 1]);
    if version == 5 {
        fields(&mut bytes, &[0, 80 + palette_len * 4 + data.len() as i32]);
    } else if version == 6 {
        fields(&mut bytes, &[1]);
    }
    if version >= 4 {
        fields(&mut bytes, &[palette_len]);
        bytes.extend((0..palette_len as u8).flat_map(|i| [i, 0, 0, 255]));
    }
    fields(
        &mut bytes,
        &[0x0e, 6, size, size, data.len() as i32, 0, 0, size, size],
    );
    bytes.extend_from_slice(data);
    bytes
}

#[test]
fn direct_and_palette_oodle_use_their_own_pixel_sizes() {
    for version in [2, 5] {
        let img = Img::open_bytes(&pixel_img(version, 0, 1, &[0xcc, 0x0c, 0, 0xfc])).unwrap();
        assert_eq!(img.decode_rgba(0).unwrap().pixels, [255, 0, 0, 255]);
    }
    for version in [4, 5, 6] {
        // A Leviathan memset quantum containing palette index 1.
        let img =
            Img::open_bytes(&pixel_img(version, 2, 4, &[0x8c, 0x0c, 7, 255, 255, 1])).unwrap();
        assert_eq!(
            img.decode_rgba(0).unwrap().pixels,
            [1, 0, 0, 255].repeat(16)
        );
    }
    let img = Img::open_bytes(&pixel_img(4, 2, 4, &[0xcc, 0x0c, 1])).unwrap();
    assert!(img.decode_rgba(0).is_err());
}

#[test]
fn embedded_zlib_stream_does_not_hide_an_oodle_block() {
    // The first 12 bytes of these 16 palette indices are also a zlib stream
    // that expands to 100 zeroes, far larger than the expected pixel count.
    let block = [
        0xcc, 0x0c, 0x78, 0x9c, 0x63, 0x60, 0xa0, 0x3d, 0, 0, 0, 0x64, 0, 1, 2, 3, 4, 5,
    ];
    let img = Img::open_bytes(&pixel_img(4, 200, 4, &block)).unwrap();
    let expected: Vec<_> = block[2..].iter().flat_map(|&i| [i, 0, 0, 255]).collect();
    assert_eq!(img.decode_rgba(0).unwrap().pixels, expected);
}

#[test]
fn rotated_zlib_with_an_oodle_prefix_remains_decodable() {
    // Avatar Studio's rotated zlib regression vector.
    let stored = [
        0x8c, 0x0c, 0x0c, 0x00, 0x02, 0x2f, 0x00, 0x3e, 0x78, 0x9c, 0x63, 0x60, 0x62, 0x66, 0x66,
        0x67, 0xe7, 0x60, 0x01, 0x12, 0x8c, 0x1c,
    ];
    let img = Img::open_bytes(&pixel_img(4, 9, 4, &stored)).unwrap();
    let indices = [0, 2, 3, 3, 7, 7, 8, 4, 3, 7, 7, 1, 8, 1, 0, 0];
    let expected: Vec<_> = indices.into_iter().flat_map(|i| [i, 0, 0, 255]).collect();
    assert_eq!(img.decode_rgba(0).unwrap().pixels, expected);
}

#[test]
fn empty_payload_is_only_allowed_for_placeholder_geometry() {
    for version in [2, 4, 5] {
        let mut bytes = pixel_img(version, 0, 1, &[]);
        assert!(Img::open_bytes(&bytes).unwrap().decode_rgba(0).is_err());
        let offset = bytes.len() - 16;
        bytes[offset..offset + 4].copy_from_slice(&1_i32.to_le_bytes());
        let img = Img::open_bytes(&bytes).unwrap();
        assert_eq!(img.decode_rgba(0).unwrap().pixels, [0; 4]);
    }
}
