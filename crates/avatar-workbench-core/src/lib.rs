use std::collections::HashMap;
use std::path::Path;

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum WorkbenchError {
    #[error("not implemented")]
    NotImplemented,
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanvasSize {
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SourceKind {
    StandaloneImg { path: String },
    NpkEntry {
        npk_path: String,
        entry_index: usize,
        logical_path: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub id: String,
    pub display_name: String,
    pub logical_path: String,
    pub slot: String,
    pub kind: SourceKind,
    pub frame_count: usize,
    pub canvas: CanvasSize,
    pub version: i32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FramePolicy {
    TransparentAfterEnd,
    HoldLast,
    Loop,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DyeRecipe {
    pub color: [u8; 3],
    pub strength: f32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueItem {
    pub instance_id: String,
    pub asset_id: String,
    pub visible: bool,
    pub locked: bool,
    pub slot: String,
    pub offset_x: i32,
    pub offset_y: i32,
    pub frame_policy: FramePolicy,
    pub dye: Option<DyeRecipe>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub schema_version: u32,
    pub project_id: String,
    pub project_name: String,
    pub assets: Vec<Asset>,
    pub queue: Vec<QueueItem>,
    pub canvas: Option<CanvasSize>,
}

impl Project {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            schema_version: 1,
            project_id: "pending".into(),
            project_name: name.into(),
            assets: Vec::new(),
            queue: Vec::new(),
            canvas: None,
        }
    }

    pub fn to_json(&self) -> Result<String, WorkbenchError> {
        Ok("{}".into())
    }

    pub fn from_json(_source: &str) -> Result<Self, WorkbenchError> {
        Err(WorkbenchError::NotImplemented)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceFrame {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub pixels: Vec<u8>,
}

impl SourceFrame {
    pub fn solid(canvas: CanvasSize, rgba: [u8; 4]) -> Self {
        let mut pixels = Vec::new();
        for _ in 0..canvas.width.saturating_mul(canvas.height) {
            pixels.extend_from_slice(&rgba);
        }
        Self {
            width: canvas.width,
            height: canvas.height,
            x: 0,
            y: 0,
            pixels,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderedFrame {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Diagnostic {
    pub code: String,
    pub message: String,
    pub blocking: bool,
}

pub fn validate_project(_project: &Project) -> Vec<Diagnostic> {
    Vec::new()
}

pub fn compose_frames(
    _project: &Project,
    _sources: &HashMap<String, Vec<SourceFrame>>,
) -> Result<Vec<RenderedFrame>, WorkbenchError> {
    Ok(Vec::new())
}

pub fn save_project_file(
    _path: &Path,
    _project: &Project,
    _overwrite: bool,
) -> Result<(), WorkbenchError> {
    Err(WorkbenchError::NotImplemented)
}

pub fn load_project_file(_path: &Path) -> Result<Project, WorkbenchError> {
    Err(WorkbenchError::NotImplemented)
}

