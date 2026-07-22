use std::collections::HashMap;

use avatar_workbench_core::{
    compose_frames, validate_project, Asset, CanvasSize, DyeColorOverride, DyeRecipe, FramePolicy,
    Project, QueueItem, SourceFrame, SourceKind,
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

fn enable_linear_dodge(project: &Project, queue_index: usize) -> Project {
    let mut value = serde_json::to_value(project).expect("serialize project value");
    value["queue"][queue_index]["dye"]["linearDodge"] = serde_json::Value::Bool(true);
    serde_json::from_value(value).expect("open project with linear dodge")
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
fn npk_source_fields_are_camel_case_and_legacy_snake_case_still_opens() {
    let canvas = CanvasSize {
        width: 500,
        height: 500,
    };
    let mut project = Project::new("NPK JSON");
    project.assets.push(Asset {
        id: "coat".into(),
        display_name: "coat.img".into(),
        logical_path: "sprite/avatar/coat.img".into(),
        slot: "上衣".into(),
        kind: SourceKind::NpkEntry {
            npk_path: r"E:\avatar.npk".into(),
            entry_index: 12,
            logical_path: "sprite/avatar/coat.img".into(),
        },
        frame_count: 180,
        canvas,
        version: 2,
    });

    let json = project.to_json().expect("serialize NPK project");
    assert!(json.contains("\"npkPath\""));
    assert!(json.contains("\"entryIndex\""));
    assert!(json.contains("\"logicalPath\""));
    assert!(!json.contains("\"npk_path\""));

    let mut legacy_value: serde_json::Value =
        serde_json::from_str(&json).expect("parse project JSON value");
    let kind = legacy_value["assets"][0]["kind"]
        .as_object_mut()
        .expect("NPK kind object");
    for (camel, snake) in [
        ("npkPath", "npk_path"),
        ("entryIndex", "entry_index"),
        ("logicalPath", "logical_path"),
    ] {
        let value = kind.remove(camel).expect("camelCase source field");
        kind.insert(snake.into(), value);
    }
    let legacy_json = serde_json::to_string(&legacy_value).expect("legacy project JSON");
    assert_eq!(
        Project::from_json(&legacy_json).expect("open legacy snake_case project"),
        project
    );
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
fn linear_dodge_converts_black_matted_pixels_to_reference_emissive_rgba() {
    let canvas = CanvasSize {
        width: 2,
        height: 1,
    };
    let mut project = Project::new("linear dodge emissive pixels");
    project.canvas = Some(canvas);
    project.assets = vec![asset("glow", 1, canvas)];
    let mut glow = queue_item("glow-instance", "glow");
    glow.dye = Some(DyeRecipe {
        color: [45, 212, 191],
        strength: 0.0,
        brightness: 0,
        hue: 0,
        saturation: 0,
        lightness: 0,
        contrast: 0,
        preserve_luminance: true,
        linear_dodge: false,
        exact_overrides: vec![],
    });
    project.queue = vec![glow];
    let project = enable_linear_dodge(&project, 0);
    let mut sources = HashMap::new();
    sources.insert(
        "glow".into(),
        vec![SourceFrame {
            width: 2,
            height: 1,
            x: 0,
            y: 0,
            pixels: vec![0, 0, 0, 255, 5, 5, 20, 255],
        }],
    );

    let output = compose_frames(&project, &sources).expect("compose linear dodge pixels");

    assert_eq!(&output[0].pixels[..4], &[0, 0, 0, 0]);
    assert_eq!(&output[0].pixels[4..8], &[64, 64, 255, 20]);
}

#[test]
fn linear_dodge_adds_emissive_energy_to_the_layer_behind_it() {
    let canvas = CanvasSize {
        width: 1,
        height: 1,
    };
    let mut project = Project::new("linear dodge blend");
    project.canvas = Some(canvas);
    project.assets = vec![asset("glow", 1, canvas), asset("back", 1, canvas)];
    let mut glow = queue_item("glow-instance", "glow");
    glow.dye = Some(DyeRecipe {
        color: [45, 212, 191],
        strength: 0.0,
        brightness: 0,
        hue: 0,
        saturation: 0,
        lightness: 0,
        contrast: 0,
        preserve_luminance: true,
        linear_dodge: false,
        exact_overrides: vec![],
    });
    project.queue = vec![glow, queue_item("back-instance", "back")];
    let project = enable_linear_dodge(&project, 0);
    let mut sources = HashMap::new();
    sources.insert(
        "glow".into(),
        vec![SourceFrame::solid(canvas, [100, 50, 0, 255])],
    );
    sources.insert(
        "back".into(),
        vec![SourceFrame::solid(canvas, [10, 20, 30, 255])],
    );

    let output = compose_frames(&project, &sources).expect("compose linear dodge blend");

    assert_eq!(&output[0].pixels[..4], &[110, 70, 30, 255]);
}

#[test]
fn larger_project_canvas_accepts_smaller_asset_canvases() {
    let mut project = Project::new("maximum canvas");
    project.canvas = Some(CanvasSize {
        width: 629,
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
    assert!(diagnostics.is_empty());
}

#[test]
fn project_canvas_smaller_than_an_asset_is_blocking() {
    let mut project = Project::new("undersized canvas");
    project.canvas = Some(CanvasSize {
        width: 400,
        height: 400,
    });
    project.assets = vec![asset(
        "large",
        1,
        CanvasSize {
            width: 629,
            height: 451,
        },
    )];
    project.queue = vec![queue_item("large-instance", "large")];

    let diagnostics = validate_project(&project);
    assert_eq!(diagnostics.len(), 1);
    assert_eq!(diagnostics[0].code, "canvas_too_small");
    assert!(diagnostics[0].blocking);
}

#[test]
fn exact_dye_override_supports_transparent_targets_without_removing_the_color_block() {
    let canvas = CanvasSize {
        width: 1,
        height: 1,
    };
    let mut project = Project::new("transparent exact dye");
    project.canvas = Some(canvas);
    project.assets = vec![asset("coat", 1, canvas)];
    let mut item = queue_item("coat-instance", "coat");
    item.dye = Some(DyeRecipe {
        color: [45, 212, 191],
        strength: 0.0,
        brightness: 0,
        hue: 0,
        saturation: 0,
        lightness: 0,
        contrast: 0,
        preserve_luminance: true,
        linear_dodge: false,
        exact_overrides: vec![DyeColorOverride {
            source: [10, 20, 30, 255],
            target: [90, 80, 70, 0],
        }],
    });
    project.queue = vec![item];
    let mut sources = HashMap::new();
    sources.insert(
        "coat".into(),
        vec![SourceFrame::solid(canvas, [10, 20, 30, 255])],
    );

    let output = compose_frames(&project, &sources).expect("compose transparent exact override");
    assert_eq!(&output[0].pixels[..4], &[0, 0, 0, 0]);

    let json = project.to_json().expect("serialize transparent override");
    assert!(json.contains("\"target\": ["));
    assert!(json.contains("90"));
    assert!(json.contains("0"));
}

#[test]
fn exact_dye_override_only_changes_matching_rgba_and_general_dye_preserves_alpha() {
    let canvas = CanvasSize {
        width: 2,
        height: 1,
    };
    let mut project = Project::new("exact and general dye");
    project.canvas = Some(canvas);
    project.assets = vec![asset("coat", 1, canvas)];
    let mut item = queue_item("coat-instance", "coat");
    item.dye = Some(DyeRecipe {
        color: [220, 40, 30],
        strength: 0.0,
        brightness: 10,
        hue: 0,
        saturation: 0,
        lightness: 0,
        contrast: 0,
        preserve_luminance: true,
        linear_dodge: false,
        exact_overrides: vec![DyeColorOverride {
            source: [10, 20, 30, 128],
            target: [1, 2, 3, 64],
        }],
    });
    project.queue = vec![item];
    let mut sources = HashMap::new();
    sources.insert(
        "coat".into(),
        vec![SourceFrame {
            width: 2,
            height: 1,
            x: 0,
            y: 0,
            pixels: vec![10, 20, 30, 128, 40, 50, 60, 96],
        }],
    );

    let output = compose_frames(&project, &sources).expect("compose exact and general dye");
    assert_eq!(&output[0].pixels[..4], &[1, 2, 3, 64]);
    assert_eq!(output[0].pixels[7], 96);
    assert_ne!(&output[0].pixels[4..7], &[40, 50, 60]);
}

#[test]
fn legacy_two_field_dye_recipe_opens_with_safe_adjustment_defaults() {
    let json = r#"{
      "schemaVersion": 1,
      "projectId": "legacy-dye",
      "projectName": "legacy dye",
      "assets": [],
      "queue": [{
        "instanceId": "layer",
        "assetId": "missing",
        "visible": false,
        "locked": false,
        "slot": "未分类",
        "offsetX": 0,
        "offsetY": 0,
        "framePolicy": "transparentAfterEnd",
        "dye": { "color": [45, 212, 191], "strength": 0.72 }
      }],
      "canvas": null
    }"#;

    let project = Project::from_json(json).expect("open legacy dye recipe");
    let dye = project.queue[0].dye.as_ref().expect("legacy dye");
    assert!(dye.preserve_luminance);
    assert!(dye.exact_overrides.is_empty());
    assert_eq!(dye.brightness, 0);
    assert_eq!(dye.contrast, 0);
    assert!(
        project
            .to_json()
            .expect("serialize upgraded legacy project")
            .contains("\"linearDodge\": false"),
        "legacy dye recipes must default linear dodge to disabled"
    );
}
