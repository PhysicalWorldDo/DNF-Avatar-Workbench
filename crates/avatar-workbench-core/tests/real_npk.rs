use std::path::Path;

use avatar_workbench_core::{inspect_npk, inspect_npk_entry, load_asset_frame_page};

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
