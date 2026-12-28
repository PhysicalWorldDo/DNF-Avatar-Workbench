use std::path::Path;

use avatar_workbench_core::{
    inspect_asset_color_blocks, inspect_npk, inspect_npk_entry, inspect_standalone_img,
    load_asset_frame_page, load_project_sources, preview_project_frame, FramePolicy, Project,
    QueueItem,
};
use dnf_assets::NpkEntryIndex;
use sha2::{Digest, Sha256};

#[test]
fn configured_real_npk_entries_can_be_inspected_and_previewed() {
    let Ok(path) = std::env::var("DNF_TEST_NPK") else {
        return;
    };
    let path = Path::new(&path);
    let archive = inspect_npk(path).expect("read configured real NPK index");
    assert!(
        !archive.entries.is_empty(),
        "real NPK should contain IMG entries"
    );

    for entry in archive.entries {
        let inspected = inspect_npk_entry(path, entry.entry_index).unwrap_or_else(|error| {
            panic!(
                "inspect IMG entry {} '{}' failed: {error}",
                entry.entry_index, entry.logical_path
            )
        });
        assert!(inspected.asset.canvas.width > 0);
        assert!(inspected.asset.canvas.height > 0);
        for start_index in (0..inspected.asset.frame_count).step_by(64) {
            let page =
                load_asset_frame_page(&inspected.asset, start_index, 64).unwrap_or_else(|error| {
                    panic!(
                        "preview IMG entry {} '{}' from frame {} failed: {error}",
                        entry.entry_index, entry.logical_path, start_index
                    )
                });
            for frame in page.frames {
                assert_eq!(frame.canvas_width, inspected.asset.canvas.width as i32);
                assert_eq!(frame.canvas_height, inspected.asset.canvas.height as i32);
            }
        }
    }
}

// Compare decoded RGBA bytes with Avatar Studio's reference frames, before PNG encoding.
fn check_client_sample(
    path: &Path,
    name: &str,
    version: i32,
    count: usize,
    first_visible: usize,
    hashes: &[(usize, &str)],
) {
    let entry = inspect_npk(path)
        .expect("read NPK index")
        .entries
        .into_iter()
        .find(|entry| entry.logical_path.eq_ignore_ascii_case(name))
        .expect("reference IMG");
    let inspected = inspect_npk_entry(path, entry.entry_index).expect("inspect reference IMG");
    // Exercise the file-based API with the same bytes as the in-memory NPK entry.
    let index = NpkEntryIndex::load(path).unwrap();
    let bytes = index
        .read_entry(path, &index.entries()[entry.entry_index])
        .unwrap();
    let temp = tempfile::tempdir().unwrap();
    let file = temp.path().join("独立时装.img");
    std::fs::write(&file, bytes).unwrap();
    let standalone = inspect_standalone_img(&file).expect("inspect standalone reference IMG");
    assert_eq!(standalone.thumbnail_data_url, inspected.thumbnail_data_url);
    assert_eq!(standalone.asset.canvas, inspected.asset.canvas);
    assert!(!inspect_asset_color_blocks(&standalone.asset)
        .unwrap()
        .is_empty());

    let asset = inspected.asset;
    assert_eq!((asset.version, asset.frame_count), (version, count));
    assert_eq!(inspected.thumbnail_frame_index, Some(first_visible));
    assert!(inspected
        .thumbnail_data_url
        .expect("visible thumbnail")
        .starts_with("data:image/png;base64,"));

    let mut project = Project::new(name);
    project.canvas = Some(asset.canvas);
    project.queue.push(QueueItem {
        instance_id: "sample".into(),
        asset_id: asset.id.clone(),
        visible: true,
        locked: false,
        slot: asset.slot.clone(),
        offset_x: 0,
        offset_y: 0,
        frame_policy: FramePolicy::TransparentAfterEnd,
        dye: None,
    });
    project.assets.push(asset);
    let sources = load_project_sources(&project).expect("decode all source frames");
    let frames = &sources[&project.assets[0].id];
    assert_eq!(frames.len(), count);
    for &(index, expected) in hashes {
        let digest = Sha256::digest(&frames[index].pixels);
        assert_eq!(format!("{digest:x}"), expected, "{name} frame {index}");
    }

    let preview = preview_project_frame(&project, first_visible).expect("compose sample");
    assert_eq!(preview.frame_count, count);
    assert!(preview.data_url.starts_with("data:image/png;base64,"));
    project.queue[0].asset_id = standalone.asset.id.clone();
    project.assets[0] = standalone.asset;
    let from_file = preview_project_frame(&project, first_visible).expect("compose standalone IMG");
    assert_eq!(from_file.data_url, preview.data_url);
}

#[test]
fn korean_bc7_profile_matches_avatar_studio() {
    let Some(path) = std::env::var_os("DNF_TEST_BC7_NPK") else {
        return;
    };
    check_client_sample(
        Path::new(&path),
        "sprite/interface2/profile/profile.img",
        5,
        82,
        1,
        &[
            (
                0,
                "df3f619804a92fdb4057192dc43dd748ea778adc52bc498ce80524c014b81119",
            ),
            (
                1,
                "c16bed59ddf3196ae3ad4f0673b085aba94f93efbdba78ebd46585719597083b",
            ),
            (
                5,
                "0997c7900ca6650bfe59b9cc87bad0f42b9c0203cc9d609bf9e77e35ebecd910",
            ),
        ],
    );
}

#[test]
fn chinese_oodle_skin_matches_avatar_studio() {
    let Some(path) = std::env::var_os("DNF_TEST_PRIEST_SKIN_NPK") else {
        return;
    };
    check_client_sample(
        Path::new(&path),
        "sprite/character/priest/equipment/avatar/skin/pr_body0000.img",
        4,
        197,
        0,
        &[(
            0,
            "cec62ecad5ec499f417e11560aa85ecb09ab51b650af90dafd97649c123658e4",
        )],
    );
}
