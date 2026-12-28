use std::path::{Path, PathBuf};

use avatar_workbench_core::{
    delete_wardrobe_card as delete_wardrobe_card_inner, export_img_file as export_img_file_inner,
    export_npk_file as export_npk_file_inner,
    inspect_asset_color_blocks as inspect_asset_color_blocks_inner,
    inspect_npk as inspect_npk_inner, inspect_npk_assets as inspect_npk_assets_inner,
    inspect_npk_entry as inspect_npk_entry_inner,
    inspect_standalone_img as inspect_standalone_img_inner,
    load_asset_frame_page as load_asset_frame_page_inner,
    load_project_file as load_project_file_inner, load_wardrobe as load_wardrobe_inner,
    preview_project_frame as preview_project_frame_inner,
    save_project_file as save_project_file_inner, save_wardrobe_card as save_wardrobe_card_inner,
    validate_project, wardrobe_path_from_executable, Asset, AssetInspection, Diagnostic,
    DyeColorBlock, ExportResult, FramePage, NpkAssetBatch, NpkInspection, PreviewPayload, Project,
    WardrobeCard, WardrobeStore,
};
pub use avatar_workbench_core::{smoke_test, SmokePayload};
use serde::Serialize;
use tauri::Emitter;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NpkImportProgress {
    path: String,
    completed: usize,
    total: usize,
}

fn wardrobe_path() -> Result<PathBuf, String> {
    std::env::current_exe()
        .map(|path| wardrobe_path_from_executable(&path))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn new_project() -> Project {
    Project::new("未命名拼合")
}

#[tauri::command]
fn inspect_npk(path: String) -> Result<NpkInspection, String> {
    inspect_npk_inner(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
fn inspect_npk_entry(path: String, entry_index: usize) -> Result<AssetInspection, String> {
    inspect_npk_entry_inner(Path::new(&path), entry_index).map_err(|error| error.to_string())
}

#[tauri::command]
async fn inspect_npk_assets(app: tauri::AppHandle, path: String) -> Result<NpkAssetBatch, String> {
    let progress_path = path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        inspect_npk_assets_inner(Path::new(&path), |completed, total| {
            let _ = app.emit(
                "npk-import-progress",
                NpkImportProgress {
                    path: progress_path.clone(),
                    completed,
                    total,
                },
            );
        })
        .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| format!("NPK import task failed: {error}"))?
}

#[tauri::command]
fn inspect_standalone_img(path: String) -> Result<AssetInspection, String> {
    inspect_standalone_img_inner(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
async fn inspect_asset_color_blocks(asset: Asset) -> Result<Vec<DyeColorBlock>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        inspect_asset_color_blocks_inner(&asset).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| format!("color-block inspection task failed: {error}"))?
}

#[tauri::command]
fn load_asset_frame_page(
    asset: Asset,
    start_index: usize,
    count: usize,
) -> Result<FramePage, String> {
    load_asset_frame_page_inner(&asset, start_index, count).map_err(|error| error.to_string())
}

#[tauri::command]
fn preview_project_frame(project: Project, frame_index: usize) -> Result<PreviewPayload, String> {
    preview_project_frame_inner(&project, frame_index).map_err(|error| error.to_string())
}

#[tauri::command]
fn validate_project_command(project: Project) -> Vec<Diagnostic> {
    validate_project(&project)
}

#[tauri::command]
fn open_project(path: String) -> Result<Project, String> {
    load_project_file_inner(Path::new(&path)).map_err(|error| error.to_string())
}

#[tauri::command]
fn save_project(path: String, project: Project, overwrite: bool) -> Result<(), String> {
    save_project_file_inner(Path::new(&path), &project, overwrite)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn export_img(project: Project, output_path: String) -> Result<ExportResult, String> {
    export_img_file_inner(&project, Path::new(&output_path)).map_err(|error| error.to_string())
}

#[tauri::command]
fn export_npk(
    project: Project,
    output_path: String,
    entry_path: String,
) -> Result<ExportResult, String> {
    export_npk_file_inner(&project, Path::new(&output_path), &entry_path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn wardrobe_list() -> Result<WardrobeStore, String> {
    load_wardrobe_inner(&wardrobe_path()?).map_err(|error| error.to_string())
}

#[tauri::command]
fn wardrobe_save(card: WardrobeCard) -> Result<WardrobeStore, String> {
    save_wardrobe_card_inner(&wardrobe_path()?, card).map_err(|error| error.to_string())
}

#[tauri::command]
fn wardrobe_delete(card_id: String) -> Result<WardrobeStore, String> {
    delete_wardrobe_card_inner(&wardrobe_path()?, &card_id).map_err(|error| error.to_string())
}

#[tauri::command]
fn codec_notices() -> &'static str {
    avatar_workbench_core::CODEC_NOTICES
}

#[tauri::command]
fn smoke_test_command() -> Result<SmokePayload, String> {
    smoke_test().map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            new_project,
            inspect_npk,
            inspect_npk_assets,
            inspect_npk_entry,
            inspect_standalone_img,
            inspect_asset_color_blocks,
            load_asset_frame_page,
            preview_project_frame,
            validate_project_command,
            open_project,
            save_project,
            export_img,
            export_npk,
            wardrobe_list,
            wardrobe_save,
            wardrobe_delete,
            codec_notices,
            smoke_test_command
        ])
        .run(tauri::generate_context!())
        .expect("error while running DNF 时装拼合");
}
