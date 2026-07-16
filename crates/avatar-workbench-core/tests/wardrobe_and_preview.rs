use std::fs;

use avatar_workbench_core::{
    delete_wardrobe_card, load_asset_frame_page, load_wardrobe, preview_project_frame,
    save_wardrobe_card, CanvasSize, FramePolicy, Project, QueueItem, WardrobeCard,
};
use dnflib::{Compression, ImageFormat, ImgBuilder};

fn write_img(path: &std::path::Path) {
    let mut builder = ImgBuilder::new().expect("IMG builder");
    builder
        .add_frame_rgba(
            &[20, 40, 60, 255],
            1,
            1,
            0,
            0,
            1,
            1,
            ImageFormat::Argb8888,
            Compression::Zlib,
        )
        .expect("frame");
    builder.save_file(path).expect("save IMG");
}

#[test]
fn wardrobe_is_plain_json_and_missing_file_means_empty_store() {
    let directory = tempfile::tempdir().expect("temp directory");
    let path = directory.path().join("data").join("wardrobe.json");
    assert!(load_wardrobe(&path).expect("empty wardrobe").cards.is_empty());

    let card = WardrobeCard::new("蓝色套装", "常用搭配", Project::new("look"));
    save_wardrobe_card(&path, card.clone()).expect("save wardrobe card");

    let raw = fs::read_to_string(&path).expect("read plain JSON");
    assert!(raw.trim_start().starts_with('{'));
    assert!(raw.contains("蓝色套装"));
    assert_eq!(load_wardrobe(&path).expect("reload").cards, vec![card.clone()]);

    delete_wardrobe_card(&path, &card.id).expect("delete card");
    assert!(load_wardrobe(&path).expect("reload empty").cards.is_empty());
}

#[test]
fn frame_page_and_composed_preview_return_png_data_urls() {
    let directory = tempfile::tempdir().expect("temp directory");
    let img_path = directory.path().join("part.img");
    write_img(&img_path);
    let inspected =
        avatar_workbench_core::inspect_standalone_img(&img_path).expect("inspect IMG");

    let page = load_asset_frame_page(&inspected.asset, 0, 12).expect("load frame page");
    assert_eq!(page.total_frames, 1);
    assert_eq!(page.frames.len(), 1);
    assert!(page.frames[0].data_url.starts_with("data:image/png;base64,"));

    let mut project = Project::new("preview");
    project.canvas = Some(CanvasSize {
        width: 1,
        height: 1,
    });
    project.assets.push(inspected.asset.clone());
    project.queue.push(QueueItem {
        instance_id: "preview-layer".into(),
        asset_id: inspected.asset.id.clone(),
        visible: true,
        locked: false,
        slot: "上衣".into(),
        offset_x: 0,
        offset_y: 0,
        frame_policy: FramePolicy::TransparentAfterEnd,
        dye: None,
    });

    let preview = preview_project_frame(&project, 0).expect("preview");
    assert_eq!(preview.frame_count, 1);
    assert!(preview.data_url.starts_with("data:image/png;base64,"));
}

