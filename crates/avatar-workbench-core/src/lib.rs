use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{Cursor, Write};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use dnf_assets::{NpkEntryIndex, NpkIndexError};
use dnflib::{Compression, DnfLibError, ImageFormat, Img, ImgBuilder, NpkBuilder};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use thiserror::Error;

pub use dnflib::CODEC_NOTICES;

const DYE_COLOR_BLOCK_LIMIT: usize = 512;
const THUMBNAIL_MAX_DIMENSION: u32 = 96;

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
    #[error("IMG contains no frames")]
    EmptyImg,
    #[error("IMG frames do not share one logical canvas")]
    InconsistentCanvas,
    #[error("NPK entry {0} is outside the archive index")]
    EntryOutOfRange(usize),
    #[error("NPK entry {0} is not an IMG resource")]
    NotImgEntry(usize),
    #[error("unsafe NPK IMG entry path")]
    UnsafeEntryPath,
    #[error("export verification failed: {0}")]
    Verification(String),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    DnfLib(#[from] DnfLibError),
    #[error(transparent)]
    NpkIndex(#[from] NpkIndexError),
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
    StandaloneImg {
        path: String,
    },
    NpkEntry {
        #[serde(rename = "npkPath", alias = "npk_path")]
        npk_path: String,
        #[serde(rename = "entryIndex", alias = "entry_index")]
        entry_index: usize,
        #[serde(rename = "logicalPath", alias = "logical_path")]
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
pub struct DyeColorOverride {
    pub source: [u8; 4],
    pub target: [u8; 4],
}

fn default_preserve_luminance() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DyeRecipe {
    pub color: [u8; 3],
    pub strength: f32,
    #[serde(default)]
    pub brightness: i16,
    #[serde(default)]
    pub hue: i16,
    #[serde(default)]
    pub saturation: i16,
    #[serde(default)]
    pub lightness: i16,
    #[serde(default)]
    pub contrast: i16,
    #[serde(default = "default_preserve_luminance")]
    pub preserve_luminance: bool,
    #[serde(default)]
    pub linear_dodge: bool,
    #[serde(default)]
    pub exact_overrides: Vec<DyeColorOverride>,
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostic {
    pub code: String,
    pub message: String,
    pub blocking: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetInspection {
    pub asset: Asset,
    pub thumbnail_data_url: Option<String>,
    pub thumbnail_frame_index: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DyeColorBlock {
    pub source: [u8; 4],
    pub pixel_count: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NpkImgEntry {
    pub entry_index: usize,
    pub logical_path: String,
    pub byte_size: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NpkInspection {
    pub npk_path: String,
    pub npk_name: String,
    pub entries: Vec<NpkImgEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NpkAssetError {
    pub entry_index: usize,
    pub logical_path: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NpkAssetBatch {
    pub inspection: NpkInspection,
    pub assets: Vec<AssetInspection>,
    pub errors: Vec<NpkAssetError>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub output_path: String,
    pub sha256: String,
    pub size: u64,
    pub frame_count: usize,
    pub img_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameThumbnail {
    pub frame_index: usize,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub canvas_width: i32,
    pub canvas_height: i32,
    pub data_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FramePage {
    pub total_frames: usize,
    pub start_index: usize,
    pub frames: Vec<FrameThumbnail>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewPayload {
    pub frame_index: usize,
    pub frame_count: usize,
    pub width: u32,
    pub height: u32,
    pub data_url: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WardrobeCard {
    pub id: String,
    pub name: String,
    pub group: String,
    pub favorite: bool,
    pub note: String,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub project: Project,
}

impl WardrobeCard {
    pub fn new(name: impl Into<String>, group: impl Into<String>, project: Project) -> Self {
        let timestamp = current_timestamp_ms();
        Self {
            id: format!("wardrobe-{:x}", unique_stamp()),
            name: name.into(),
            group: group.into(),
            favorite: false,
            note: String::new(),
            created_at_ms: timestamp,
            updated_at_ms: timestamp,
            project,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WardrobeStore {
    pub schema_version: u32,
    pub cards: Vec<WardrobeCard>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmokePayload {
    pub version: String,
    pub empty_startup: bool,
    pub capabilities: Vec<String>,
}

impl Default for WardrobeStore {
    fn default() -> Self {
        Self {
            schema_version: 1,
            cards: Vec::new(),
        }
    }
}

pub fn smoke_test() -> Result<SmokePayload, WorkbenchError> {
    let project = Project::new("smoke");
    let empty_startup =
        project.assets.is_empty() && project.queue.is_empty() && project.canvas.is_none();
    if !empty_startup {
        return Err(WorkbenchError::Validation(
            "new project is not an empty workbench".into(),
        ));
    }
    Ok(SmokePayload {
        version: env!("CARGO_PKG_VERSION").into(),
        empty_startup,
        capabilities: [
            "npk-index",
            "standalone-img",
            "single-img",
            "single-img-npk",
            "pixel-dye",
            "plain-json-project",
            "plain-json-wardrobe",
        ]
        .into_iter()
        .map(str::to_string)
        .collect(),
    })
}

pub fn wardrobe_path_from_executable(executable: &Path) -> std::path::PathBuf {
    let executable_directory = executable.parent().unwrap_or_else(|| Path::new("."));
    let root = if executable_directory
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("app"))
        && executable_directory
            .parent()
            .and_then(Path::file_name)
            .is_some_and(|name| name.eq_ignore_ascii_case("bin"))
    {
        executable_directory
            .parent()
            .and_then(Path::parent)
            .unwrap_or(executable_directory)
    } else {
        executable_directory
    };
    root.join("data").join("wardrobe.json")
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
                message: format!(
                    "queue item '{}' references a missing asset",
                    item.instance_id
                ),
                blocking: true,
            });
            continue;
        };
        if let Some(canvas) = project.canvas {
            if asset.canvas.width > canvas.width || asset.canvas.height > canvas.height {
                diagnostics.push(Diagnostic {
                    code: "canvas_too_small".into(),
                    message: format!(
                        "{} needs {}×{} but the project canvas is only {}×{}",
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
            let Some(source_index) =
                resolve_frame_index(item.frame_policy, output_index, frames.len())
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
    if let Err(error) = file
        .write_all(json.as_bytes())
        .and_then(|_| file.sync_all())
    {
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

pub fn inspect_standalone_img(path: &Path) -> Result<AssetInspection, WorkbenchError> {
    let image = Img::open_file(path)?;
    let display_name = path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| WorkbenchError::Validation("IMG path has no UTF-8 file name".into()))?
        .to_string();
    inspect_image(
        image,
        display_name.clone(),
        display_name,
        SourceKind::StandaloneImg {
            path: path.display().to_string(),
        },
    )
}

pub fn inspect_npk(path: &Path) -> Result<NpkInspection, WorkbenchError> {
    let index = NpkEntryIndex::load(path)?;
    inspect_npk_index(path, &index)
}

fn inspect_npk_index(path: &Path, index: &NpkEntryIndex) -> Result<NpkInspection, WorkbenchError> {
    let mut entries = index
        .entries()
        .iter()
        .enumerate()
        .filter_map(|(entry_index, entry)| {
            let logical_path = decode_entry_name(entry.raw_name());
            logical_path
                .to_ascii_lowercase()
                .ends_with(".img")
                .then_some(NpkImgEntry {
                    entry_index,
                    logical_path,
                    byte_size: entry.size,
                })
        })
        .collect::<Vec<_>>();
    entries.sort_by(|left, right| {
        left.logical_path
            .to_ascii_lowercase()
            .cmp(&right.logical_path.to_ascii_lowercase())
            .then(left.entry_index.cmp(&right.entry_index))
    });
    let npk_name = path
        .file_name()
        .and_then(|value| value.to_str())
        .ok_or_else(|| WorkbenchError::Validation("NPK path has no UTF-8 file name".into()))?
        .to_string();
    Ok(NpkInspection {
        npk_path: path.display().to_string(),
        npk_name,
        entries,
    })
}

pub fn inspect_npk_entry(
    path: &Path,
    entry_index: usize,
) -> Result<AssetInspection, WorkbenchError> {
    let index = NpkEntryIndex::load(path)?;
    inspect_npk_entry_from_index(path, &index, entry_index)
}

fn inspect_npk_entry_from_index(
    path: &Path,
    index: &NpkEntryIndex,
    entry_index: usize,
) -> Result<AssetInspection, WorkbenchError> {
    let entry = index
        .entries()
        .get(entry_index)
        .ok_or(WorkbenchError::EntryOutOfRange(entry_index))?;
    let logical_path = decode_entry_name(entry.raw_name());
    if !logical_path.to_ascii_lowercase().ends_with(".img") {
        return Err(WorkbenchError::NotImgEntry(entry_index));
    }
    let bytes = index.read_entry(path, entry)?;
    let image = Img::open_bytes(&bytes)?;
    let display_name = logical_path
        .rsplit('/')
        .next()
        .unwrap_or(&logical_path)
        .to_string();
    inspect_image(
        image,
        display_name,
        logical_path.clone(),
        SourceKind::NpkEntry {
            npk_path: path.display().to_string(),
            entry_index,
            logical_path,
        },
    )
}

pub fn inspect_npk_assets(
    path: &Path,
    mut report_progress: impl FnMut(usize, usize),
) -> Result<NpkAssetBatch, WorkbenchError> {
    let index = NpkEntryIndex::load(path)?;
    let inspection = inspect_npk_index(path, &index)?;
    let total = inspection.entries.len();
    let mut assets = Vec::with_capacity(total);
    let mut errors = Vec::new();

    for (position, entry) in inspection.entries.iter().enumerate() {
        match inspect_npk_entry_from_index(path, &index, entry.entry_index) {
            Ok(asset) => assets.push(asset),
            Err(error) => errors.push(NpkAssetError {
                entry_index: entry.entry_index,
                logical_path: entry.logical_path.clone(),
                message: error.to_string(),
            }),
        }
        report_progress(position + 1, total);
    }

    Ok(NpkAssetBatch {
        inspection,
        assets,
        errors,
    })
}

pub fn load_project_sources(
    project: &Project,
) -> Result<HashMap<String, Vec<SourceFrame>>, WorkbenchError> {
    let visible_asset_ids = project
        .queue
        .iter()
        .filter(|item| item.visible)
        .map(|item| item.asset_id.as_str())
        .collect::<HashSet<_>>();
    let mut sources = HashMap::new();
    for asset in project
        .assets
        .iter()
        .filter(|asset| visible_asset_ids.contains(asset.id.as_str()))
    {
        let image = open_asset_image(asset)?;
        let mut frames = Vec::with_capacity(image.frame_count());
        for frame_index in 0..image.frame_count() {
            let decoded = image.decode_rgba(frame_index)?;
            verify_decoded_canvas(asset, decoded.canvas_width, decoded.canvas_height)?;
            frames.push(SourceFrame {
                width: decoded.width,
                height: decoded.height,
                x: decoded.x,
                y: decoded.y,
                pixels: decoded.pixels,
            });
        }
        sources.insert(asset.id.clone(), frames);
    }
    Ok(sources)
}

pub fn load_asset_frame_page(
    asset: &Asset,
    start_index: usize,
    count: usize,
) -> Result<FramePage, WorkbenchError> {
    if count == 0 || count > 64 {
        return Err(WorkbenchError::Validation(
            "frame page size must be between 1 and 64".into(),
        ));
    }
    let image = open_asset_image(asset)?;
    let total_frames = image.frame_count();
    if start_index > total_frames {
        return Err(WorkbenchError::Validation(format!(
            "frame start {start_index} exceeds frame count {total_frames}"
        )));
    }
    let end = start_index.saturating_add(count).min(total_frames);
    let frames = (start_index..end)
        .map(|frame_index| {
            let decoded = image.decode_rgba(frame_index)?;
            let canvas = verify_decoded_canvas(asset, decoded.canvas_width, decoded.canvas_height)?;
            let png = encode_png(decoded.width, decoded.height, &decoded.pixels)?;
            Ok(FrameThumbnail {
                frame_index,
                width: decoded.width,
                height: decoded.height,
                x: decoded.x,
                y: decoded.y,
                canvas_width: i32::try_from(canvas.width)
                    .map_err(|_| WorkbenchError::SizeOverflow)?,
                canvas_height: i32::try_from(canvas.height)
                    .map_err(|_| WorkbenchError::SizeOverflow)?,
                data_url: format!(
                    "data:image/png;base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(png)
                ),
            })
        })
        .collect::<Result<Vec<_>, WorkbenchError>>()?;
    Ok(FramePage {
        total_frames,
        start_index,
        frames,
    })
}

pub fn inspect_asset_color_blocks(asset: &Asset) -> Result<Vec<DyeColorBlock>, WorkbenchError> {
    let image = open_asset_image(asset)?;
    for frame_index in 0..image.frame_count() {
        let decoded = image.decode_rgba(frame_index)?;
        verify_decoded_canvas(asset, decoded.canvas_width, decoded.canvas_height)?;
        let mut counts = HashMap::<[u8; 4], u64>::new();
        for pixel in decoded.pixels.chunks_exact(4) {
            if pixel[3] == 0 {
                continue;
            }
            let rgba = [pixel[0], pixel[1], pixel[2], pixel[3]];
            counts
                .entry(rgba)
                .and_modify(|count| *count = count.saturating_add(1))
                .or_insert(1);
        }
        if counts.is_empty() {
            continue;
        }
        let mut blocks = counts
            .into_iter()
            .map(|(source, pixel_count)| DyeColorBlock {
                source,
                pixel_count,
            })
            .collect::<Vec<_>>();
        blocks.sort_by(|left, right| {
            right
                .pixel_count
                .cmp(&left.pixel_count)
                .then_with(|| left.source.cmp(&right.source))
        });
        blocks.truncate(DYE_COLOR_BLOCK_LIMIT);
        return Ok(blocks);
    }
    Ok(Vec::new())
}

pub fn preview_project_frame(
    project: &Project,
    frame_index: usize,
) -> Result<PreviewPayload, WorkbenchError> {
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
    let canvas = project
        .canvas
        .ok_or_else(|| WorkbenchError::Validation("project canvas is not set".into()))?;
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
    if frame_index >= frame_count {
        return Err(WorkbenchError::Validation(format!(
            "preview frame {frame_index} exceeds frame count {frame_count}"
        )));
    }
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
    let mut pixels = vec![0_u8; byte_count];
    for item in visible.iter().rev() {
        let Some(asset) = assets.get(item.asset_id.as_str()) else {
            continue;
        };
        let image = open_asset_image(asset)?;
        let Some(source_index) =
            resolve_frame_index(item.frame_policy, frame_index, image.frame_count())
        else {
            continue;
        };
        let decoded = image.decode_rgba(source_index)?;
        verify_decoded_canvas(asset, decoded.canvas_width, decoded.canvas_height)?;
        let source = SourceFrame {
            width: decoded.width,
            height: decoded.height,
            x: decoded.x,
            y: decoded.y,
            pixels: decoded.pixels,
        };
        draw_source(&mut pixels, canvas, &source, item)?;
    }
    let frame = RenderedFrame {
        width: canvas.width,
        height: canvas.height,
        pixels,
    };
    let png = encode_png(frame.width, frame.height, &frame.pixels)?;
    Ok(PreviewPayload {
        frame_index,
        frame_count,
        width: frame.width,
        height: frame.height,
        data_url: format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(png)
        ),
    })
}

pub fn load_wardrobe(path: &Path) -> Result<WardrobeStore, WorkbenchError> {
    if !path.exists() {
        return Ok(WardrobeStore::default());
    }
    Ok(serde_json::from_str(&fs::read_to_string(path)?)?)
}

pub fn save_wardrobe_card(
    path: &Path,
    mut card: WardrobeCard,
) -> Result<WardrobeStore, WorkbenchError> {
    let mut store = load_wardrobe(path)?;
    if let Some(existing) = store
        .cards
        .iter_mut()
        .find(|existing| existing.id == card.id)
    {
        card.updated_at_ms = current_timestamp_ms();
        *existing = card;
    } else {
        store.cards.insert(0, card);
    }
    write_plain_json_atomic(path, &store)?;
    Ok(store)
}

pub fn delete_wardrobe_card(path: &Path, card_id: &str) -> Result<WardrobeStore, WorkbenchError> {
    let mut store = load_wardrobe(path)?;
    store.cards.retain(|card| card.id != card_id);
    write_plain_json_atomic(path, &store)?;
    Ok(store)
}

pub fn export_img_file(
    project: &Project,
    output_path: &Path,
) -> Result<ExportResult, WorkbenchError> {
    protect_new_output(output_path)?;
    let sources = load_project_sources(project)?;
    let rendered = compose_frames(project, &sources)?;
    if rendered.is_empty() {
        return Err(WorkbenchError::Validation(
            "project has no visible output frames".into(),
        ));
    }
    let bytes = build_output_img(project, &rendered)?;
    let parent = output_path.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent)?;
    let staging = tempfile::Builder::new()
        .prefix(".dnf-avatar-workbench-img-")
        .tempdir_in(parent)?;
    let staged_path = staging.path().join("output.img");
    fs::write(&staged_path, &bytes)?;
    verify_output_img(project, &rendered, &staged_path)?;
    fs::rename(&staged_path, output_path)?;
    export_result(output_path, &bytes, rendered.len())
}

pub fn export_npk_file(
    project: &Project,
    output_path: &Path,
    entry_path: &str,
) -> Result<ExportResult, WorkbenchError> {
    validate_entry_path(entry_path)?;
    protect_new_output(output_path)?;
    let sources = load_project_sources(project)?;
    let rendered = compose_frames(project, &sources)?;
    if rendered.is_empty() {
        return Err(WorkbenchError::Validation(
            "project has no visible output frames".into(),
        ));
    }
    let img_bytes = build_output_img(project, &rendered)?;
    let parent = output_path.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent)?;
    let staging = tempfile::Builder::new()
        .prefix(".dnf-avatar-workbench-npk-")
        .tempdir_in(parent)?;
    let staged_path = staging.path().join("output.npk");
    let mut npk = NpkBuilder::new()?;
    npk.add_entry(entry_path, &img_bytes)?;
    npk.save_file(&staged_path, true)?;
    verify_output_npk(project, &rendered, &staged_path, entry_path)?;
    fs::rename(&staged_path, output_path)?;
    let bytes = fs::read(output_path)?;
    export_result(output_path, &bytes, rendered.len())
}

fn resolve_frame_index(
    policy: FramePolicy,
    output_index: usize,
    frame_count: usize,
) -> Option<usize> {
    if output_index < frame_count {
        return Some(output_index);
    }
    match policy {
        FramePolicy::TransparentAfterEnd => None,
        FramePolicy::HoldLast => frame_count.checked_sub(1),
        FramePolicy::Loop => (frame_count > 0).then_some(output_index % frame_count),
    }
}

fn inspect_image(
    image: Img,
    display_name: String,
    logical_path: String,
    kind: SourceKind,
) -> Result<AssetInspection, WorkbenchError> {
    let frame_count = image.frame_count();
    if frame_count == 0 {
        return Err(WorkbenchError::EmptyImg);
    }
    let canvas = effective_canvas(&image)?;
    let mut thumbnail_data_url = None;
    let mut thumbnail_frame_index = None;
    for frame_index in 0..frame_count {
        let frame = image.decode_rgba(frame_index)?;
        if !frame.pixels.chunks_exact(4).any(|pixel| pixel[3] != 0) {
            continue;
        }
        let png = encode_thumbnail_png(frame.width, frame.height, &frame.pixels)?;
        thumbnail_data_url = Some(format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(png)
        ));
        thumbnail_frame_index = Some(frame_index);
        break;
    }
    let id_material = match &kind {
        SourceKind::StandaloneImg { path } => format!("img:{path}"),
        SourceKind::NpkEntry {
            npk_path,
            entry_index,
            logical_path,
        } => format!("npk:{npk_path}:{entry_index}:{logical_path}"),
    };
    let id = format!("asset-{:x}", Sha256::digest(id_material.as_bytes()));
    Ok(AssetInspection {
        asset: Asset {
            id,
            display_name,
            logical_path,
            slot: "未分类".into(),
            kind,
            frame_count,
            canvas,
            version: image.version(),
        },
        thumbnail_data_url,
        thumbnail_frame_index,
    })
}

fn effective_canvas(image: &Img) -> Result<CanvasSize, WorkbenchError> {
    let mut declared_width = None;
    let mut declared_height = None;
    let mut inferred_width = 0_i64;
    let mut inferred_height = 0_i64;

    for frame_index in 0..image.frame_count() {
        let metadata = image.frame_metadata(frame_index)?;
        merge_declared_dimension(&mut declared_width, metadata.canvas_width)?;
        merge_declared_dimension(&mut declared_height, metadata.canvas_height)?;
        inferred_width = inferred_width.max(inferred_extent(metadata.x, metadata.width));
        inferred_height = inferred_height.max(inferred_extent(metadata.y, metadata.height));
    }

    Ok(CanvasSize {
        width: effective_canvas_dimension(declared_width, inferred_width)?,
        height: effective_canvas_dimension(declared_height, inferred_height)?,
    })
}

fn merge_declared_dimension(
    declared: &mut Option<i32>,
    candidate: i32,
) -> Result<(), WorkbenchError> {
    if candidate == 0 {
        return Ok(());
    }
    if candidate < 0 {
        return Err(WorkbenchError::SizeOverflow);
    }
    if declared.is_some_and(|value| value != candidate) {
        return Err(WorkbenchError::InconsistentCanvas);
    }
    *declared = Some(candidate);
    Ok(())
}

fn inferred_extent(offset: i32, frame_size: u32) -> i64 {
    i64::from(frame_size).max(i64::from(offset.max(0)) + i64::from(frame_size))
}

fn effective_canvas_dimension(declared: Option<i32>, inferred: i64) -> Result<u32, WorkbenchError> {
    let dimension = declared.map(i64::from).unwrap_or(inferred);
    i32::try_from(dimension)
        .ok()
        .and_then(|value| u32::try_from(value).ok())
        .filter(|value| *value > 0)
        .ok_or(WorkbenchError::SizeOverflow)
}

fn decoded_canvas_dimension(declared: i32, inferred: u32) -> Result<u32, WorkbenchError> {
    if declared == 0 {
        Ok(inferred)
    } else if declared < 0 {
        Err(WorkbenchError::SizeOverflow)
    } else {
        u32::try_from(declared).map_err(|_| WorkbenchError::SizeOverflow)
    }
}

fn open_asset_image(asset: &Asset) -> Result<Img, WorkbenchError> {
    let image = match &asset.kind {
        SourceKind::StandaloneImg { path } => Img::open_file(path)?,
        SourceKind::NpkEntry {
            npk_path,
            entry_index,
            logical_path,
        } => {
            let index = NpkEntryIndex::load(npk_path)?;
            let entry = index
                .entries()
                .get(*entry_index)
                .ok_or(WorkbenchError::EntryOutOfRange(*entry_index))?;
            let actual_path = decode_entry_name(entry.raw_name());
            if !actual_path.eq_ignore_ascii_case(logical_path) {
                return Err(WorkbenchError::Verification(format!(
                    "NPK entry identity changed: expected '{logical_path}', got '{actual_path}'"
                )));
            }
            Img::open_bytes(&index.read_entry(npk_path, entry)?)?
        }
    };
    if image.version() != asset.version || image.frame_count() != asset.frame_count {
        return Err(WorkbenchError::Verification(format!(
            "source metadata changed for '{}': expected Ver{} with {} frames, got Ver{} with {} frames",
            asset.display_name,
            asset.version,
            asset.frame_count,
            image.version(),
            image.frame_count()
        )));
    }
    Ok(image)
}

fn verify_decoded_canvas(
    asset: &Asset,
    canvas_width: i32,
    canvas_height: i32,
) -> Result<CanvasSize, WorkbenchError> {
    let actual = CanvasSize {
        width: decoded_canvas_dimension(canvas_width, asset.canvas.width)?,
        height: decoded_canvas_dimension(canvas_height, asset.canvas.height)?,
    };
    if actual != asset.canvas {
        return Err(WorkbenchError::Verification(format!(
            "source canvas changed for '{}': expected {}×{}, got {}×{}",
            asset.display_name,
            asset.canvas.width,
            asset.canvas.height,
            actual.width,
            actual.height
        )));
    }
    Ok(actual)
}

fn build_output_img(
    project: &Project,
    frames: &[RenderedFrame],
) -> Result<Vec<u8>, WorkbenchError> {
    let canvas = project
        .canvas
        .ok_or_else(|| WorkbenchError::Validation("project canvas is not set".into()))?;
    let canvas_width = i32::try_from(canvas.width).map_err(|_| WorkbenchError::SizeOverflow)?;
    let canvas_height = i32::try_from(canvas.height).map_err(|_| WorkbenchError::SizeOverflow)?;
    let mut builder = ImgBuilder::new()?;
    for frame in frames {
        let cropped = alpha_crop(frame, canvas)?;
        builder.add_frame_rgba(
            &cropped.pixels,
            cropped.width,
            cropped.height,
            cropped.x,
            cropped.y,
            canvas_width,
            canvas_height,
            ImageFormat::Argb8888,
            Compression::Zlib,
        )?;
    }
    Ok(builder.save_to_vec()?)
}

struct CroppedFrame {
    pixels: Vec<u8>,
    width: i32,
    height: i32,
    x: i32,
    y: i32,
}

fn alpha_crop(frame: &RenderedFrame, canvas: CanvasSize) -> Result<CroppedFrame, WorkbenchError> {
    let width = frame.width as usize;
    let height = frame.height as usize;
    let mut min_x = width;
    let mut min_y = height;
    let mut max_x = 0usize;
    let mut max_y = 0usize;
    let mut found = false;
    for y in 0..height {
        for x in 0..width {
            if frame.pixels[(y * width + x) * 4 + 3] == 0 {
                continue;
            }
            found = true;
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
        }
    }
    if !found {
        return Ok(CroppedFrame {
            pixels: vec![0; 4],
            width: 1,
            height: 1,
            x: i32::try_from(canvas.width).map_err(|_| WorkbenchError::SizeOverflow)?,
            y: 0,
        });
    }
    let crop_width = max_x - min_x + 1;
    let crop_height = max_y - min_y + 1;
    let mut pixels = Vec::with_capacity(crop_width * crop_height * 4);
    for y in min_y..=max_y {
        let start = (y * width + min_x) * 4;
        pixels.extend_from_slice(&frame.pixels[start..start + crop_width * 4]);
    }
    Ok(CroppedFrame {
        pixels,
        width: i32::try_from(crop_width).map_err(|_| WorkbenchError::SizeOverflow)?,
        height: i32::try_from(crop_height).map_err(|_| WorkbenchError::SizeOverflow)?,
        x: i32::try_from(min_x).map_err(|_| WorkbenchError::SizeOverflow)?,
        y: i32::try_from(min_y).map_err(|_| WorkbenchError::SizeOverflow)?,
    })
}

fn verify_output_img(
    project: &Project,
    rendered: &[RenderedFrame],
    path: &Path,
) -> Result<(), WorkbenchError> {
    let image = Img::open_file(path)?;
    verify_reopened_image(project, rendered, &image)
}

fn verify_output_npk(
    project: &Project,
    rendered: &[RenderedFrame],
    path: &Path,
    entry_path: &str,
) -> Result<(), WorkbenchError> {
    let index = NpkEntryIndex::load(path)?;
    if index.entries().len() != 1 {
        return Err(WorkbenchError::Verification(format!(
            "NPK contains {} entries instead of one",
            index.entries().len()
        )));
    }
    let entry = index
        .find_img_entry(entry_path)
        .ok_or_else(|| WorkbenchError::Verification("output IMG entry is missing".into()))?;
    let image = Img::open_bytes(&index.read_entry(path, entry)?)?;
    verify_reopened_image(project, rendered, &image)
}

fn verify_reopened_image(
    project: &Project,
    rendered: &[RenderedFrame],
    image: &Img,
) -> Result<(), WorkbenchError> {
    if image.frame_count() != rendered.len() {
        return Err(WorkbenchError::Verification(format!(
            "frame count {} does not match {}",
            image.frame_count(),
            rendered.len()
        )));
    }
    let canvas = project
        .canvas
        .ok_or_else(|| WorkbenchError::Verification("missing project canvas".into()))?;
    for (index, rendered_frame) in rendered.iter().enumerate() {
        let expected = alpha_crop(rendered_frame, canvas)?;
        let decoded = image.decode_rgba(index)?;
        if decoded.width != expected.width as u32
            || decoded.height != expected.height as u32
            || decoded.x != expected.x
            || decoded.y != expected.y
            || decoded.canvas_width != canvas.width as i32
            || decoded.canvas_height != canvas.height as i32
            || decoded.pixels != expected.pixels
        {
            return Err(WorkbenchError::Verification(format!(
                "frame {index} differs after reopening"
            )));
        }
    }
    Ok(())
}

fn export_result(
    output_path: &Path,
    bytes: &[u8],
    frame_count: usize,
) -> Result<ExportResult, WorkbenchError> {
    Ok(ExportResult {
        output_path: output_path.display().to_string(),
        sha256: format!("{:x}", Sha256::digest(bytes)),
        size: u64::try_from(bytes.len()).map_err(|_| WorkbenchError::SizeOverflow)?,
        frame_count,
        img_count: 1,
    })
}

fn protect_new_output(path: &Path) -> Result<(), WorkbenchError> {
    if path.exists() {
        Err(WorkbenchError::OutputExists(path.display().to_string()))
    } else {
        Ok(())
    }
}

fn validate_entry_path(path: &str) -> Result<(), WorkbenchError> {
    let normalized = path.replace('\\', "/");
    let valid = !normalized.is_empty()
        && normalized.len() <= 255
        && !normalized.starts_with('/')
        && normalized.to_ascii_lowercase().ends_with(".img")
        && !normalized.contains(':')
        && !normalized
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..");
    if valid {
        Ok(())
    } else {
        Err(WorkbenchError::UnsafeEntryPath)
    }
}

fn encode_png(width: u32, height: u32, pixels: &[u8]) -> Result<Vec<u8>, WorkbenchError> {
    let mut bytes = Vec::new();
    {
        let cursor = Cursor::new(&mut bytes);
        let mut encoder = png::Encoder::new(cursor, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder
            .write_header()
            .map_err(|error| WorkbenchError::Verification(error.to_string()))?;
        writer
            .write_image_data(pixels)
            .map_err(|error| WorkbenchError::Verification(error.to_string()))?;
    }
    Ok(bytes)
}

fn encode_thumbnail_png(width: u32, height: u32, pixels: &[u8]) -> Result<Vec<u8>, WorkbenchError> {
    let source_width = usize::try_from(width).map_err(|_| WorkbenchError::SizeOverflow)?;
    let source_height = usize::try_from(height).map_err(|_| WorkbenchError::SizeOverflow)?;
    let expected_bytes = source_width
        .checked_mul(source_height)
        .and_then(|pixels| pixels.checked_mul(4))
        .ok_or(WorkbenchError::SizeOverflow)?;
    if pixels.len() != expected_bytes {
        return Err(WorkbenchError::InvalidSourcePixels);
    }

    let max_dimension = width.max(height);
    if max_dimension <= THUMBNAIL_MAX_DIMENSION {
        return encode_png(width, height, pixels);
    }

    let thumbnail_width = ((u64::from(width) * u64::from(THUMBNAIL_MAX_DIMENSION))
        / u64::from(max_dimension))
    .max(1) as u32;
    let thumbnail_height = ((u64::from(height) * u64::from(THUMBNAIL_MAX_DIMENSION))
        / u64::from(max_dimension))
    .max(1) as u32;
    let target_width =
        usize::try_from(thumbnail_width).map_err(|_| WorkbenchError::SizeOverflow)?;
    let target_height =
        usize::try_from(thumbnail_height).map_err(|_| WorkbenchError::SizeOverflow)?;
    let target_bytes = target_width
        .checked_mul(target_height)
        .and_then(|pixels| pixels.checked_mul(4))
        .ok_or(WorkbenchError::SizeOverflow)?;
    let mut thumbnail = vec![0_u8; target_bytes];

    for target_y in 0..target_height {
        let source_y = target_y * source_height / target_height;
        for target_x in 0..target_width {
            let source_x = target_x * source_width / target_width;
            let source_offset = (source_y * source_width + source_x) * 4;
            let target_offset = (target_y * target_width + target_x) * 4;
            thumbnail[target_offset..target_offset + 4]
                .copy_from_slice(&pixels[source_offset..source_offset + 4]);
        }
    }

    encode_png(thumbnail_width, thumbnail_height, &thumbnail)
}

fn decode_entry_name(raw: &[u8]) -> String {
    let (decoded, _, _) = encoding_rs::EUC_KR.decode(raw);
    decoded.replace('\\', "/")
}

fn write_plain_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), WorkbenchError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(value)?;
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("json");
    let temporary = path.with_extension(format!("{extension}.{}.tmp", std::process::id()));
    if temporary.exists() {
        fs::remove_file(&temporary)?;
    }
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temporary)?;
    if let Err(error) = file
        .write_all(json.as_bytes())
        .and_then(|_| file.sync_all())
    {
        let _ = fs::remove_file(&temporary);
        return Err(error.into());
    }
    drop(file);
    serde_json::from_str::<serde_json::Value>(&fs::read_to_string(&temporary)?)?;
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

fn unique_stamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
}

fn current_timestamp_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .try_into()
        .unwrap_or(u64::MAX)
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
            let linear_dodge = if let Some(recipe) = &item.dye {
                apply_dye(&mut pixel, recipe);
                recipe.linear_dodge
            } else {
                false
            };
            let destination_pixel = &mut destination[destination_index..destination_index + 4];
            if linear_dodge {
                blend_linear_dodge(destination_pixel, pixel);
            } else {
                blend_source_over(destination_pixel, pixel);
            }
        }
    }
    Ok(())
}

fn apply_dye(pixel: &mut [u8; 4], recipe: &DyeRecipe) {
    if pixel[3] == 0 {
        return;
    }
    if let Some(exact) = recipe
        .exact_overrides
        .iter()
        .find(|exact| exact.source == *pixel)
    {
        *pixel = exact.target;
        return;
    }

    let mut output = [pixel[0], pixel[1], pixel[2]];
    let strength = recipe.strength.clamp(0.0, 1.0);
    if strength > 0.0 {
        let source_hsl = rgb_to_hsl(output);
        let target_hsl = rgb_to_hsl(recipe.color);
        let colorized = hsl_to_rgb((
            target_hsl.0,
            target_hsl.1.max(source_hsl.1 * 0.35),
            if recipe.preserve_luminance {
                source_hsl.2
            } else {
                target_hsl.2
            },
        ));
        output = mix_rgb(output, colorized, strength);
    }

    let tuned = rgb_to_hsl(output);
    output = hsl_to_rgb((
        tuned.0 + f32::from(recipe.hue.clamp(-180, 180)),
        tuned.1 + f32::from(recipe.saturation.clamp(-100, 100)),
        tuned.2
            + f32::from(recipe.lightness.clamp(-100, 100))
            + f32::from(recipe.brightness.clamp(-100, 100)),
    ));
    let contrast = 1.0 + f32::from(recipe.contrast.clamp(-100, 100)) / 100.0;
    for (channel, value) in pixel[..3].iter_mut().zip(output) {
        *channel = channel_value((f32::from(value) - 128.0) * contrast + 128.0);
    }
}

fn rgb_to_hsl(rgb: [u8; 3]) -> (f32, f32, f32) {
    let red = f32::from(rgb[0]) / 255.0;
    let green = f32::from(rgb[1]) / 255.0;
    let blue = f32::from(rgb[2]) / 255.0;
    let maximum = red.max(green).max(blue);
    let minimum = red.min(green).min(blue);
    let delta = maximum - minimum;
    let mut hue = if delta <= f32::EPSILON {
        0.0
    } else if (maximum - red).abs() <= f32::EPSILON {
        60.0 * ((green - blue) / delta).rem_euclid(6.0)
    } else if (maximum - green).abs() <= f32::EPSILON {
        60.0 * (((blue - red) / delta) + 2.0)
    } else {
        60.0 * (((red - green) / delta) + 4.0)
    };
    hue = hue.rem_euclid(360.0);
    let lightness = (maximum + minimum) / 2.0;
    let saturation = if delta <= f32::EPSILON {
        0.0
    } else {
        delta / (1.0 - (2.0 * lightness - 1.0).abs())
    };
    (hue, saturation * 100.0, lightness * 100.0)
}

fn hsl_to_rgb(hsl: (f32, f32, f32)) -> [u8; 3] {
    let hue = hsl.0.rem_euclid(360.0);
    let saturation = hsl.1.clamp(0.0, 100.0) / 100.0;
    let lightness = hsl.2.clamp(0.0, 100.0) / 100.0;
    let chroma = (1.0 - (2.0 * lightness - 1.0).abs()) * saturation;
    let x = chroma * (1.0 - ((hue / 60.0).rem_euclid(2.0) - 1.0).abs());
    let offset = lightness - chroma / 2.0;
    let channels = if hue < 60.0 {
        [chroma, x, 0.0]
    } else if hue < 120.0 {
        [x, chroma, 0.0]
    } else if hue < 180.0 {
        [0.0, chroma, x]
    } else if hue < 240.0 {
        [0.0, x, chroma]
    } else if hue < 300.0 {
        [x, 0.0, chroma]
    } else {
        [chroma, 0.0, x]
    };
    [
        channel_value((channels[0] + offset) * 255.0),
        channel_value((channels[1] + offset) * 255.0),
        channel_value((channels[2] + offset) * 255.0),
    ]
}

fn mix_rgb(left: [u8; 3], right: [u8; 3], amount: f32) -> [u8; 3] {
    let ratio = amount.clamp(0.0, 1.0);
    [
        channel_value(f32::from(left[0]) + (f32::from(right[0]) - f32::from(left[0])) * ratio),
        channel_value(f32::from(left[1]) + (f32::from(right[1]) - f32::from(left[1])) * ratio),
        channel_value(f32::from(left[2]) + (f32::from(right[2]) - f32::from(left[2])) * ratio),
    ]
}

fn channel_value(value: f32) -> u8 {
    value.round().clamp(0.0, 255.0) as u8
}

fn linear_dodge_emissive_pixel(source: [u8; 4]) -> Option<[u8; 4]> {
    let red = u32::from(source[0]);
    let green = u32::from(source[1]);
    let blue = u32::from(source[2]);
    let alpha = u32::from(source[3]);
    let intensity = red.max(green).max(blue);
    if intensity == 0 || alpha == 0 {
        return None;
    }

    let output_alpha = (alpha * intensity + 127) / 255;
    if output_alpha == 0 {
        return None;
    }

    Some([
        unmatte_black_channel(red, intensity),
        unmatte_black_channel(green, intensity),
        unmatte_black_channel(blue, intensity),
        output_alpha as u8,
    ])
}

fn unmatte_black_channel(channel: u32, intensity: u32) -> u8 {
    ((channel * 255 + intensity / 2) / intensity).min(255) as u8
}

fn blend_linear_dodge(destination: &mut [u8], source: [u8; 4]) {
    let Some([red, green, blue, alpha]) = linear_dodge_emissive_pixel(source) else {
        return;
    };
    let destination_alpha = u32::from(destination[3]);
    let source_alpha = u32::from(alpha);
    let output_alpha = destination_alpha.max(source_alpha);
    for (channel, source_channel) in [red, green, blue].into_iter().enumerate() {
        let destination_energy = u32::from(destination[channel]) * destination_alpha / 255;
        let source_energy = u32::from(source_channel) * source_alpha / 255;
        destination[channel] = (((destination_energy + source_energy) * 255 + output_alpha / 2)
            / output_alpha)
            .min(255) as u8;
    }
    destination[3] = output_alpha as u8;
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
