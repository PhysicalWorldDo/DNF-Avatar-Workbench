use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum WorkbenchError {
    #[error("project validation failed: {0}")]
    Validation(String),
    #[error("missing decoded source frames for asset '{0}'")]
    MissingSource(String),
    #[error("source frame pixel buffer has invalid length")]
    InvalidSourcePixels,
    #[error("output already exists: {0}")]
    OutputExists(String),
    #[error("image dimensions or buffer size overflow")]
    SizeOverflow,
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
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        Self {
            schema_version: 1,
            project_id: format!("project-{stamp:x}"),
            project_name: name.into(),
            assets: Vec::new(),
            queue: Vec::new(),
            canvas: None,
        }
    }

    pub fn to_json(&self) -> Result<String, WorkbenchError> {
        Ok(serde_json::to_string_pretty(self)?)
    }

    pub fn from_json(source: &str) -> Result<Self, WorkbenchError> {
        Ok(serde_json::from_str(source)?)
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

pub fn validate_project(project: &Project) -> Vec<Diagnostic> {
    let mut diagnostics = Vec::new();
    let assets = project
        .assets
        .iter()
        .map(|asset| (asset.id.as_str(), asset))
        .collect::<HashMap<_, _>>();

    for item in project.queue.iter().filter(|item| item.visible) {
        let Some(asset) = assets.get(item.asset_id.as_str()) else {
            diagnostics.push(Diagnostic {
                code: "missing_asset".into(),
                message: format!("queue item '{}' references a missing asset", item.instance_id),
                blocking: true,
            });
            continue;
        };
        if let Some(canvas) = project.canvas {
            if asset.canvas != canvas {
                diagnostics.push(Diagnostic {
                    code: "canvas_mismatch".into(),
                    message: format!(
                        "{} uses {}×{} but the project canvas is {}×{}",
                        asset.display_name,
                        asset.canvas.width,
                        asset.canvas.height,
                        canvas.width,
                        canvas.height
                    ),
                    blocking: true,
                });
            }
        }
    }
    diagnostics
}

pub fn compose_frames(
    project: &Project,
    sources: &HashMap<String, Vec<SourceFrame>>,
) -> Result<Vec<RenderedFrame>, WorkbenchError> {
    let diagnostics = validate_project(project);
    if diagnostics.iter().any(|item| item.blocking) {
        return Err(WorkbenchError::Validation(
            diagnostics
                .into_iter()
                .map(|item| item.message)
                .collect::<Vec<_>>()
                .join("; "),
        ));
    }
    let Some(canvas) = project.canvas else {
        return Ok(Vec::new());
    };
    let assets = project
        .assets
        .iter()
        .map(|asset| (asset.id.as_str(), asset))
        .collect::<HashMap<_, _>>();
    let visible = project
        .queue
        .iter()
        .filter(|item| item.visible)
        .collect::<Vec<_>>();
    let frame_count = visible
        .iter()
        .filter_map(|item| assets.get(item.asset_id.as_str()))
        .map(|asset| asset.frame_count)
        .max()
        .unwrap_or(0);
    let pixel_count = usize::try_from(canvas.width)
        .ok()
        .and_then(|width| {
            usize::try_from(canvas.height)
                .ok()
                .and_then(|height| width.checked_mul(height))
        })
        .ok_or(WorkbenchError::SizeOverflow)?;
    let byte_count = pixel_count
        .checked_mul(4)
        .ok_or(WorkbenchError::SizeOverflow)?;
    let mut output = Vec::with_capacity(frame_count);

    for output_index in 0..frame_count {
        let mut pixels = vec![0_u8; byte_count];
        for item in visible.iter().rev() {
            let Some(asset) = assets.get(item.asset_id.as_str()) else {
                continue;
            };
            let frames = sources
                .get(&asset.id)
                .ok_or_else(|| WorkbenchError::MissingSource(asset.id.clone()))?;
            let Some(source_index) = resolve_frame_index(item.frame_policy, output_index, frames.len())
            else {
                continue;
            };
            let source = frames
                .get(source_index)
                .ok_or_else(|| WorkbenchError::MissingSource(asset.id.clone()))?;
            draw_source(&mut pixels, canvas, source, item)?;
        }
        output.push(RenderedFrame {
            width: canvas.width,
            height: canvas.height,
            pixels,
        });
    }
    Ok(output)
}

pub fn save_project_file(
    path: &Path,
    project: &Project,
    overwrite: bool,
) -> Result<(), WorkbenchError> {
    if path.exists() && !overwrite {
        return Err(WorkbenchError::OutputExists(path.display().to_string()));
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let json = project.to_json()?;
    Project::from_json(&json)?;
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("dnfavatar");
    let temporary = path.with_extension(format!("{extension}.{}.tmp", std::process::id()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temporary)?;
    if let Err(error) = file.write_all(json.as_bytes()).and_then(|_| file.sync_all()) {
        let _ = fs::remove_file(&temporary);
        return Err(error.into());
    }
    drop(file);
    if path.exists() {
        let backup = path.with_extension(format!("{extension}.bak"));
        if backup.exists() {
            fs::remove_file(&backup)?;
        }
        fs::rename(path, &backup)?;
        if let Err(error) = fs::rename(&temporary, path) {
            let _ = fs::rename(&backup, path);
            let _ = fs::remove_file(&temporary);
            return Err(error.into());
        }
    } else {
        fs::rename(temporary, path)?;
    }
    Ok(())
}

pub fn load_project_file(path: &Path) -> Result<Project, WorkbenchError> {
    Project::from_json(&fs::read_to_string(path)?)
}

fn resolve_frame_index(policy: FramePolicy, output_index: usize, frame_count: usize) -> Option<usize> {
    if output_index < frame_count {
        return Some(output_index);
    }
    match policy {
        FramePolicy::TransparentAfterEnd => None,
        FramePolicy::HoldLast => frame_count.checked_sub(1),
        FramePolicy::Loop => (frame_count > 0).then_some(output_index % frame_count),
    }
}

fn draw_source(
    destination: &mut [u8],
    canvas: CanvasSize,
    source: &SourceFrame,
    item: &QueueItem,
) -> Result<(), WorkbenchError> {
    let expected = usize::try_from(source.width)
        .ok()
        .and_then(|width| {
            usize::try_from(source.height)
                .ok()
                .and_then(|height| width.checked_mul(height))
        })
        .and_then(|pixels| pixels.checked_mul(4))
        .ok_or(WorkbenchError::SizeOverflow)?;
    if source.pixels.len() != expected {
        return Err(WorkbenchError::InvalidSourcePixels);
    }

    let base_x = source.x.saturating_add(item.offset_x);
    let base_y = source.y.saturating_add(item.offset_y);
    for source_y in 0..source.height {
        let destination_y = base_y.saturating_add(source_y as i32);
        if destination_y < 0 || destination_y >= canvas.height as i32 {
            continue;
        }
        for source_x in 0..source.width {
            let destination_x = base_x.saturating_add(source_x as i32);
            if destination_x < 0 || destination_x >= canvas.width as i32 {
                continue;
            }
            let source_index = (source_y as usize * source.width as usize + source_x as usize) * 4;
            let destination_index =
                (destination_y as usize * canvas.width as usize + destination_x as usize) * 4;
            let mut pixel = [
                source.pixels[source_index],
                source.pixels[source_index + 1],
                source.pixels[source_index + 2],
                source.pixels[source_index + 3],
            ];
            if let Some(recipe) = &item.dye {
                apply_dye(&mut pixel, recipe);
            }
            blend_source_over(&mut destination[destination_index..destination_index + 4], pixel);
        }
    }
    Ok(())
}

fn apply_dye(pixel: &mut [u8; 4], recipe: &DyeRecipe) {
    if pixel[3] == 0 {
        return;
    }
    let strength = recipe.strength.clamp(0.0, 1.0);
    let luminance =
        (u16::from(pixel[0]) * 54 + u16::from(pixel[1]) * 183 + u16::from(pixel[2]) * 19) / 256;
    for (channel, target) in pixel[..3].iter_mut().zip(recipe.color) {
        let dyed = (u16::from(target) * luminance / 255) as f32;
        *channel = (f32::from(*channel) + (dyed - f32::from(*channel)) * strength)
            .round()
            .clamp(0.0, 255.0) as u8;
    }
}

fn blend_source_over(destination: &mut [u8], source: [u8; 4]) {
    let source_alpha = f32::from(source[3]) / 255.0;
    let destination_alpha = f32::from(destination[3]) / 255.0;
    let output_alpha = source_alpha + destination_alpha * (1.0 - source_alpha);
    if output_alpha <= 0.0 {
        destination.copy_from_slice(&[0, 0, 0, 0]);
        return;
    }
    for channel in 0..3 {
        let source_component = f32::from(source[channel]) / 255.0;
        let destination_component = f32::from(destination[channel]) / 255.0;
        destination[channel] = (((source_component * source_alpha
            + destination_component * destination_alpha * (1.0 - source_alpha))
            / output_alpha)
            * 255.0)
            .round()
            .clamp(0.0, 255.0) as u8;
    }
    destination[3] = (output_alpha * 255.0).round().clamp(0.0, 255.0) as u8;
}
