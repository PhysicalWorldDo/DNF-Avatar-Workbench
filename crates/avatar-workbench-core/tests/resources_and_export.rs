use std::fs;
use std::io::Cursor;

use avatar_workbench_core::{
    export_img_file, export_npk_file, inspect_asset_color_blocks, inspect_npk, inspect_npk_assets,
    inspect_npk_entry, inspect_standalone_img, load_asset_frame_page, FramePolicy, Project,
    QueueItem,
};
use base64::Engine as _;
use dnf_assets::NpkEntryIndex;
use dnflib::{compiled_source_dir, Compression, ImageFormat, Img, ImgBuilder, NpkBuilder};

fn sample_img_bytes() -> Vec<u8> {
    let mut builder = ImgBuilder::new().expect("IMG builder");
    builder
        .add_frame_rgba(
            &[255, 0, 0, 255, 0, 0, 255, 255],
            2,
            1,
            0,
            0,
            2,
            1,
            ImageFormat::Argb8888,
            Compression::Zlib,
        )
        .expect("first frame");
    builder
        .add_frame_rgba(
            &[0, 255, 0, 255, 255, 255, 0, 255],
            2,
            1,
            0,
            0,
            2,
            1,
            ImageFormat::Argb8888,
            Compression::Zlib,
        )
        .expect("second frame");
    builder.save_to_vec().expect("IMG bytes")
}

fn transparent_then_visible_img_bytes() -> Vec<u8> {
    let mut builder = ImgBuilder::new().expect("IMG builder");
    builder
        .add_frame_rgba(
            &[0; 8],
            2,
            1,
            0,
            0,
            2,
            1,
            ImageFormat::Argb8888,
            Compression::Zlib,
        )
        .expect("transparent frame");
    builder
        .add_frame_rgba(
            &[255, 0, 0, 255, 0, 255, 0, 255],
            2,
            1,
            0,
            0,
            2,
            1,
            ImageFormat::Argb8888,
            Compression::Zlib,
        )
        .expect("visible frame");
    builder.save_to_vec().expect("IMG bytes")
}

fn transparent_img_bytes() -> Vec<u8> {
    let mut builder = ImgBuilder::new().expect("IMG builder");
    builder
        .add_frame_rgba(
            &[0; 8],
            2,
            1,
            0,
            0,
            2,
            1,
            ImageFormat::Argb8888,
            Compression::Zlib,
        )
        .expect("transparent frame");
    builder.save_to_vec().expect("IMG bytes")
}

fn large_visible_img_bytes() -> Vec<u8> {
    let width = 320_i32;
    let height = 160_i32;
    let pixels = vec![255; 320 * 160 * 4];
    let mut builder = ImgBuilder::new().expect("IMG builder");
    builder
        .add_frame_rgba(
            &pixels,
            width,
            height,
            0,
            0,
            width,
            height,
            ImageFormat::Argb8888,
            Compression::Zlib,
        )
        .expect("large visible frame");
    builder.save_to_vec().expect("IMG bytes")
}

fn thumbnail_dimensions(data_url: &str) -> (u32, u32) {
    let encoded = data_url
        .strip_prefix("data:image/png;base64,")
        .expect("PNG data URL");
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .expect("base64 thumbnail");
    let decoder = png::Decoder::new(Cursor::new(bytes));
    let reader = decoder.read_info().expect("PNG thumbnail");
    (reader.info().width, reader.info().height)
}

fn positioned_img_bytes(canvas_width: i32, canvas_height: i32) -> Vec<u8> {
    fn push_i32(bytes: &mut Vec<u8>, value: i32) {
        bytes.extend_from_slice(&value.to_le_bytes());
    }

    let mut bytes = Vec::new();
    bytes.extend_from_slice(b"Neople Img File\0");
    push_i32(&mut bytes, 36);
    push_i32(&mut bytes, 0);
    push_i32(&mut bytes, 2);
    push_i32(&mut bytes, 1);
    push_i32(&mut bytes, 0x0e);
    push_i32(&mut bytes, 0x05);
    push_i32(&mut bytes, 2);
    push_i32(&mut bytes, 1);
    push_i32(&mut bytes, 4);
    push_i32(&mut bytes, 5);
    push_i32(&mut bytes, 7);
    push_i32(&mut bytes, canvas_width);
    push_i32(&mut bytes, canvas_height);
    bytes.extend_from_slice(&[0xff, 0xff, 0x00, 0x00]);
    bytes
}

fn missing_canvas_img_bytes() -> Vec<u8> {
    positioned_img_bytes(0, 0)
}

fn queue_item(asset_id: &str) -> QueueItem {
    QueueItem {
        instance_id: "instance-1".into(),
        asset_id: asset_id.into(),
        visible: true,
        locked: false,
        slot: "上衣".into(),
        offset_x: 0,
        offset_y: 0,
        frame_policy: FramePolicy::TransparentAfterEnd,
        dye: None,
    }
}

#[test]
fn dnflib_is_compiled_from_the_latest_library_source() {
    let normalized = compiled_source_dir().replace('\\', "/");
    assert!(
        normalized.ends_with("/DNFlibrary/dnflib"),
        "unexpected dnflib source: {normalized}"
    );
}

#[test]
fn standalone_img_can_be_inspected_without_bundled_data() {
    let directory = tempfile::tempdir().expect("temp directory");
    let img_path = directory.path().join("coat.img");
    fs::write(&img_path, sample_img_bytes()).expect("write IMG fixture");

    let inspected = inspect_standalone_img(&img_path).expect("inspect standalone IMG");

    assert_eq!(inspected.asset.display_name, "coat.img");
    assert_eq!(inspected.asset.frame_count, 2);
    assert_eq!(inspected.asset.canvas.width, 2);
    assert_eq!(inspected.asset.canvas.height, 1);
    assert!(inspected
        .thumbnail_data_url
        .as_deref()
        .expect("visible thumbnail")
        .starts_with("data:image/png;base64,"));
    assert_eq!(inspected.thumbnail_frame_index, Some(0));
}

#[test]
fn thumbnail_uses_first_frame_with_visible_pixels() {
    let directory = tempfile::tempdir().expect("temp directory");
    let img_path = directory.path().join("visible-after-placeholder.img");
    fs::write(&img_path, transparent_then_visible_img_bytes()).expect("write IMG fixture");

    let inspected = inspect_standalone_img(&img_path).expect("inspect IMG");
    assert_eq!(inspected.thumbnail_frame_index, Some(1));
    assert!(inspected.thumbnail_data_url.is_some());
}

#[test]
fn eager_thumbnail_is_bounded_for_large_npk_batches() {
    let directory = tempfile::tempdir().expect("temp directory");
    let img_path = directory.path().join("large.img");
    fs::write(&img_path, large_visible_img_bytes()).expect("write IMG fixture");

    let inspected = inspect_standalone_img(&img_path).expect("inspect IMG");
    let dimensions = thumbnail_dimensions(
        inspected
            .thumbnail_data_url
            .as_deref()
            .expect("visible thumbnail"),
    );
    assert_eq!(dimensions, (96, 48));
}

#[test]
fn all_transparent_img_has_no_thumbnail() {
    let directory = tempfile::tempdir().expect("temp directory");
    let img_path = directory.path().join("transparent.img");
    fs::write(&img_path, transparent_img_bytes()).expect("write IMG fixture");

    let inspected = inspect_standalone_img(&img_path).expect("inspect IMG");
    assert_eq!(inspected.thumbnail_frame_index, None);
    assert_eq!(inspected.thumbnail_data_url, None);
}

#[test]
fn precise_dye_color_blocks_come_from_the_first_visible_frame() {
    let directory = tempfile::tempdir().expect("temp directory");
    let img_path = directory.path().join("color-blocks.img");
    fs::write(&img_path, transparent_then_visible_img_bytes()).expect("write IMG fixture");
    let inspected = inspect_standalone_img(&img_path).expect("inspect IMG");

    let blocks = inspect_asset_color_blocks(&inspected.asset).expect("inspect color blocks");
    assert_eq!(blocks.len(), 2);
    assert!(blocks.iter().any(|block| block.source == [255, 0, 0, 255]));
    assert!(blocks.iter().any(|block| block.source == [0, 255, 0, 255]));
    assert!(blocks.iter().all(|block| block.pixel_count == 1));
}

#[test]
fn missing_declared_canvas_is_inferred_from_frame_geometry() {
    let directory = tempfile::tempdir().expect("temp directory");
    let img_path = directory.path().join("missing-canvas.img");
    fs::write(&img_path, missing_canvas_img_bytes()).expect("write IMG fixture");

    let inspected = inspect_standalone_img(&img_path).expect("inspect IMG without declared canvas");
    assert_eq!(inspected.asset.canvas.width, 7);
    assert_eq!(inspected.asset.canvas.height, 8);

    let page =
        load_asset_frame_page(&inspected.asset, 0, 1).expect("preview inferred-canvas frame");
    assert_eq!(page.frames[0].canvas_width, 7);
    assert_eq!(page.frames[0].canvas_height, 8);
}

#[test]
fn mixed_frame_canvases_use_axis_maxima_and_keep_frame_positions() {
    let directory = tempfile::tempdir().expect("temp directory");
    let path = directory.path().join("mixed.img");
    let mut builder = ImgBuilder::new().expect("IMG builder");
    for (width, height) in [(8, 2), (3, 7)] {
        builder
            .add_frame_rgba(
                &[255; 4],
                1,
                1,
                width - 1,
                height - 1,
                width,
                height,
                ImageFormat::Argb8888,
                Compression::Zlib,
            )
            .expect("positioned frame");
    }
    builder.add_link_frame(0).expect("linked frame");
    builder.save_file(&path).expect("save mixed canvas IMG");

    let mut asset = inspect_standalone_img(&path).expect("inspect IMG").asset;
    assert_eq!((asset.canvas.width, asset.canvas.height), (8, 7));
    let page = load_asset_frame_page(&asset, 0, 3).expect("preview mixed frames");
    let positions: Vec<_> = page.frames.iter().map(|frame| (frame.x, frame.y)).collect();
    assert_eq!(positions, [(7, 1), (2, 6), (7, 1)]);
    for frame in page.frames {
        assert_eq!((frame.canvas_width, frame.canvas_height), (8, 7));
    }

    asset.canvas.height = 8;
    let error = load_asset_frame_page(&asset, 0, 1).expect_err("reject stale canvas");
    assert!(error.to_string().contains("source canvas changed"));
}

#[test]
fn negative_declared_canvas_is_rejected_as_invalid_metadata() {
    let directory = tempfile::tempdir().expect("temp directory");
    let img_path = directory.path().join("negative-canvas.img");
    fs::write(&img_path, positioned_img_bytes(-1, 0)).expect("write IMG fixture");

    let error = inspect_standalone_img(&img_path).expect_err("negative canvas must remain invalid");
    assert!(error.to_string().contains("overflow"));
}

#[test]
fn npk_index_lists_only_img_entries_and_selected_entry_is_inspected() {
    let directory = tempfile::tempdir().expect("temp directory");
    let npk_path = directory.path().join("avatar.npk");
    let mut npk = NpkBuilder::new().expect("NPK builder");
    npk.add_entry("sprite/avatar/coat.img", &sample_img_bytes())
        .expect("IMG entry");
    npk.add_entry("docs/readme.txt", b"not an image")
        .expect("non IMG entry");
    npk.save_file(&npk_path, true).expect("save NPK");

    let inspection = inspect_npk(&npk_path).expect("inspect NPK");
    assert_eq!(inspection.entries.len(), 1);
    assert_eq!(inspection.entries[0].logical_path, "sprite/avatar/coat.img");

    let selected =
        inspect_npk_entry(&npk_path, inspection.entries[0].entry_index).expect("inspect IMG");
    assert_eq!(selected.asset.frame_count, 2);
    assert_eq!(selected.asset.logical_path, "sprite/avatar/coat.img");
}

#[test]
fn npk_batch_parses_all_img_entries_and_reports_progress_without_stopping_on_errors() {
    let directory = tempfile::tempdir().expect("temp directory");
    let npk_path = directory.path().join("batch.npk");
    let mut npk = NpkBuilder::new().expect("NPK builder");
    npk.add_entry(
        "sprite/avatar/visible.img",
        &transparent_then_visible_img_bytes(),
    )
    .expect("visible IMG entry");
    npk.add_entry("sprite/avatar/broken.img", b"not an IMG")
        .expect("broken IMG entry");
    npk.save_file(&npk_path, true).expect("save NPK");

    let mut progress = Vec::new();
    let batch = inspect_npk_assets(&npk_path, |completed, total| {
        progress.push((completed, total));
    })
    .expect("batch inspect NPK");

    assert_eq!(batch.inspection.entries.len(), 2);
    assert_eq!(batch.assets.len(), 1);
    assert_eq!(batch.errors.len(), 1);
    assert_eq!(batch.assets[0].thumbnail_frame_index, Some(1));
    assert_eq!(progress, vec![(1, 2), (2, 2)]);
}

#[test]
#[ignore = "requires DNF_AVATAR_REAL_NPK to point to a local user-owned NPK"]
fn real_npk_batch_can_be_checked_without_modifying_the_source_file() {
    let path = std::env::var("DNF_AVATAR_REAL_NPK")
        .expect("set DNF_AVATAR_REAL_NPK to the local NPK under test");
    let mut last_progress = (0, 0);
    let batch = inspect_npk_assets(std::path::Path::new(&path), |completed, total| {
        last_progress = (completed, total);
    })
    .expect("inspect real NPK");

    assert!(!batch.inspection.entries.is_empty());
    assert_eq!(
        batch.assets.len() + batch.errors.len(),
        batch.inspection.entries.len()
    );
    assert_eq!(
        last_progress,
        (
            batch.inspection.entries.len(),
            batch.inspection.entries.len()
        )
    );
}

#[test]
fn exports_exactly_one_img_or_one_entry_npk_and_reopens_both() {
    let directory = tempfile::tempdir().expect("temp directory");
    let source_path = directory.path().join("coat.img");
    fs::write(&source_path, sample_img_bytes()).expect("write source IMG");
    let inspected = inspect_standalone_img(&source_path).expect("inspect source");

    let mut project = Project::new("export");
    project.canvas = Some(inspected.asset.canvas);
    project.assets.push(inspected.asset.clone());
    project.queue.push(queue_item(&inspected.asset.id));

    let output_img = directory.path().join("composed.img");
    let img_result = export_img_file(&project, &output_img).expect("export IMG");
    assert_eq!(img_result.img_count, 1);
    assert_eq!(img_result.frame_count, 2);
    assert_eq!(
        Img::open_file(&output_img)
            .expect("reopen IMG")
            .frame_count(),
        2
    );

    let output_npk = directory.path().join("composed.npk");
    let npk_result = export_npk_file(
        &project,
        &output_npk,
        "sprite/character/workbench/avatar/composed.img",
    )
    .expect("export NPK");
    assert_eq!(npk_result.img_count, 1);
    let index = NpkEntryIndex::load(&output_npk).expect("reopen NPK");
    assert_eq!(index.entries().len(), 1);
    assert!(index
        .find_img_entry("sprite/character/workbench/avatar/composed.img")
        .is_some());
}

#[test]
fn export_refuses_existing_output_and_unsafe_npk_entry_path() {
    let directory = tempfile::tempdir().expect("temp directory");
    let source_path = directory.path().join("coat.img");
    fs::write(&source_path, sample_img_bytes()).expect("write source IMG");
    let inspected = inspect_standalone_img(&source_path).expect("inspect source");
    let mut project = Project::new("export safety");
    project.canvas = Some(inspected.asset.canvas);
    project.assets.push(inspected.asset.clone());
    project.queue.push(queue_item(&inspected.asset.id));

    let existing = directory.path().join("existing.img");
    fs::write(&existing, b"keep").expect("existing output");
    assert!(export_img_file(&project, &existing)
        .expect_err("must refuse overwrite")
        .to_string()
        .contains("already exists"));

    let unsafe_npk = directory.path().join("unsafe.npk");
    assert!(export_npk_file(&project, &unsafe_npk, "../escape.img")
        .expect_err("must reject traversal")
        .to_string()
        .contains("unsafe"));
    assert!(!unsafe_npk.exists());
}

#[test]
fn export_only_reads_assets_that_participate_in_the_visible_queue() {
    let directory = tempfile::tempdir().expect("temp directory");
    let source_path = directory.path().join("coat.img");
    fs::write(&source_path, sample_img_bytes()).expect("write source IMG");
    let inspected = inspect_standalone_img(&source_path).expect("inspect source");

    let mut unused_missing_asset = inspected.asset.clone();
    unused_missing_asset.id = "unused-missing".into();
    unused_missing_asset.display_name = "unused-missing.img".into();
    unused_missing_asset.kind = avatar_workbench_core::SourceKind::StandaloneImg {
        path: directory
            .path()
            .join("unused-missing.img")
            .display()
            .to_string(),
    };

    let mut project = Project::new("load only visible queue assets");
    project.canvas = Some(inspected.asset.canvas);
    project.assets = vec![inspected.asset.clone(), unused_missing_asset];
    project.queue.push(queue_item(&inspected.asset.id));

    let output_img = directory.path().join("visible-only.img");
    export_img_file(&project, &output_img)
        .expect("an unused missing library asset must not block export");
    assert!(output_img.exists());
}
