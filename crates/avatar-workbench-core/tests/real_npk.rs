use std::path::Path;

use avatar_workbench_core::{inspect_npk, inspect_npk_entry, load_asset_frame_page};
use dnf_assets::NpkEntryIndex;
use dnflib::Img;

#[test]
fn configured_real_npk_entries_can_be_inspected_and_previewed() {
    let Ok(path) = std::env::var("DNF_TEST_NPK") else {
        return;
    };
    let path = Path::new(&path);
    let archive = inspect_npk(path).expect("read configured real NPK index");
    assert!(!archive.entries.is_empty(), "real NPK should contain IMG entries");
    let index = NpkEntryIndex::load(path).expect("read configured real NPK entries");

    for entry in archive.entries {
        let indexed_entry = &index.entries()[entry.entry_index];
        let bytes = index
            .read_entry(path, indexed_entry)
            .expect("read configured IMG entry bytes");
        let image = Img::open_bytes(&bytes).expect("open configured IMG entry");
        for frame_index in 0..image.frame_count() {
            let metadata = image.frame_metadata(frame_index).unwrap_or_else(|error| {
                panic!(
                    "metadata for IMG entry {} '{}' frame {} failed: {error}",
                    entry.entry_index, entry.logical_path, frame_index
                )
            });
            assert!(
                metadata.canvas_width > 0 && metadata.canvas_height > 0,
                "IMG entry {} '{}' frame {} has {}x{} pixels at ({}, {}) with declared canvas {}x{}",
                entry.entry_index,
                entry.logical_path,
                frame_index,
                metadata.width,
                metadata.height,
                metadata.x,
                metadata.y,
                metadata.canvas_width,
                metadata.canvas_height
            );
        }
        let inspected = inspect_npk_entry(path, entry.entry_index).unwrap_or_else(|error| {
            panic!(
                "inspect IMG entry {} '{}' failed: {error}",
                entry.entry_index, entry.logical_path
            )
        });
        for start_index in (0..inspected.asset.frame_count).step_by(64) {
            load_asset_frame_page(&inspected.asset, start_index, 64).unwrap_or_else(|error| {
                panic!(
                    "preview IMG entry {} '{}' from frame {} failed: {error}",
                    entry.entry_index, entry.logical_path, start_index
                )
            });
        }
    }
}
