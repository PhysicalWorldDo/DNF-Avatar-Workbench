use std::collections::HashMap;

use avatar_workbench_core::{
    compose_frames, validate_project, Asset, CanvasSize, FramePolicy, Project, QueueItem,
    SourceFrame, SourceKind,
};

fn asset(id: &str, frame_count: usize, canvas: CanvasSize) -> Asset {
    Asset {
        id: id.into(),
        display_name: format!("{id}.img"),
        logical_path: format!("sprite/avatar/{id}.img"),
        slot: "未分类".into(),
        kind: SourceKind::StandaloneImg {
            path: format!("C:\\fixtures\\{id}.img"),
        },
        frame_count,
        canvas,
        version: 2,
    }
}

fn queue_item(id: &str, asset_id: &str) -> QueueItem {
    QueueItem {
        instance_id: id.into(),
        asset_id: asset_id.into(),
        visible: true,
        locked: false,
        slot: "未分类".into(),
        offset_x: 0,
        offset_y: 0,
        frame_policy: FramePolicy::TransparentAfterEnd,
        dye: None,
    }
}

#[test]
fn new_project_is_empty_and_plain_json_round_trips() {
    let project = Project::new("未命名拼合");

    assert!(project.assets.is_empty());
    assert!(project.queue.is_empty());
    assert_eq!(project.canvas, None);

    let json = project.to_json().expect("serialize project");
    assert!(json.trim_start().starts_with('{'));
    assert!(json.contains("\"schemaVersion\""));

    let reopened = Project::from_json(&json).expect("open project JSON");
    assert_eq!(reopened, project);
}

#[test]
fn queue_first_item_is_front_and_short_sources_become_transparent() {
    let canvas = CanvasSize {
        width: 2,
        height: 1,
    };
    let mut project = Project::new("queue order");
    project.canvas = Some(canvas);
    project.assets = vec![asset("front", 1, canvas), asset("back", 2, canvas)];
    project.queue = vec![
        queue_item("front-instance", "front"),
        queue_item("back-instance", "back"),
    ];

    let mut sources = HashMap::new();
    sources.insert(
        "front".into(),
        vec![SourceFrame::solid(canvas, [255, 0, 0, 128])],
    );
    sources.insert(
        "back".into(),
        vec![
            SourceFrame::solid(canvas, [0, 0, 255, 255]),
            SourceFrame::solid(canvas, [0, 255, 0, 255]),
        ],
    );

    let output = compose_frames(&project, &sources).expect("compose frames");
    assert_eq!(output.len(), 2);
    assert_eq!(&output[0].pixels[..4], &[128, 0, 127, 255]);
    assert_eq!(&output[1].pixels[..4], &[0, 255, 0, 255]);
}

#[test]
fn strict_canvas_validation_blocks_mismatched_assets() {
    let mut project = Project::new("strict canvas");
    project.canvas = Some(CanvasSize {
        width: 500,
        height: 500,
    });
    project.assets = vec![asset(
        "legacy",
        1,
        CanvasSize {
            width: 480,
            height: 480,
        },
    )];
    project.queue = vec![queue_item("legacy-instance", "legacy")];

    let diagnostics = validate_project(&project);
    assert_eq!(diagnostics.len(), 1);
    assert_eq!(diagnostics[0].code, "canvas_mismatch");
    assert!(diagnostics[0].blocking);
}

