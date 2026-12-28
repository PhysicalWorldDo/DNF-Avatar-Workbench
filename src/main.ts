import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open, save } from "@tauri-apps/plugin-dialog";

import {
  addAssetToLibrary,
  addAssetToQueue,
  autoArrangeFashionQueue,
  blockingCanvasItems,
  classifyImportPaths,
  clearDyeColorOverride,
  createEmptyProject,
  defaultDyeRecipe,
  exportActionLabel,
  fashionLayerChoicesForQueue,
  frameRangeLabel,
  groupBrowserItemsByNpk,
  hasSupportedImportPaths,
  normalizeNpkSourcePath,
  pointerDragExceeded,
  queueDropPlacement,
  registerRepeatedClick,
  removeQueueItem,
  recomputeProjectCanvas,
  reorderQueueItem,
  setDyeColorOverride,
  updateQueueItem,
  visibleFrameCount,
  wardrobeGroupOptions,
  type Asset,
  type DyeRecipe,
  type ExportTarget,
  type FashionLayerChoice,
  type Project,
  type QueueItem,
  type RepeatedClickState,
} from "./viewModel";
import {
  createSerialPlaybackLoop,
  DEFAULT_PLAYBACK_INTERVAL_MS,
  normalizePlaybackInterval,
} from "./previewPlayback";
import { hexToRgb, renderAppShell } from "./ui";
import { bindBackdrop, bindTheme } from "./appearance";
import "./styles.css";

type AssetInspection = {
  asset: Asset;
  thumbnailDataUrl: string | null;
  thumbnailFrameIndex: number | null;
};
type NpkEntry = { entryIndex: number; logicalPath: string; byteSize: number };
type NpkInspection = { npkPath: string; npkName: string; entries: NpkEntry[] };
type NpkAssetError = { entryIndex: number; logicalPath: string; message: string };
type NpkAssetBatch = {
  inspection: NpkInspection;
  assets: AssetInspection[];
  errors: NpkAssetError[];
};
type NpkImportProgress = {
  path: string;
  completed: number;
  total: number;
};
type DyeColorBlock = {
  source: [number, number, number, number];
  pixelCount: number;
};
type PreviewPayload = {
  frameIndex: number;
  frameCount: number;
  width: number;
  height: number;
  dataUrl: string;
};
type ExportResult = {
  outputPath: string;
  sha256: string;
  size: number;
  frameCount: number;
  imgCount: number;
};
type WardrobeCard = {
  id: string;
  name: string;
  group: string;
  favorite: boolean;
  note: string;
  createdAtMs: number;
  updatedAtMs: number;
  project: Project;
};
type WardrobeStore = { schemaVersion: number; cards: WardrobeCard[] };
type BrowserItem = {
  key: string;
  name: string;
  path: string;
  sourceType: "NPK" | "IMG";
  slot: string;
  asset?: Asset;
  npkPath?: string;
  entryIndex?: number;
};
type DyeScope = "all" | "img";
type QueuePointerDrag = {
  pointerId: number;
  draggedId: string;
  startX: number;
  startY: number;
  active: boolean;
  targetId: string;
  placement: "before" | "after";
};

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("missing #app");
root.innerHTML = renderAppShell();
bindTheme(el<HTMLButtonElement>("theme-toggle"));
bindBackdrop(el("backdrop-controls"), el("preview-canvas"), (message) => toast(message, true));

let project = createEmptyProject();
let dirty = false;
let npkSources: NpkInspection[] = [];
const expandedNpkSourceKeys = new Set<string>();
let selectedBrowserKey = "";
let selectedAssetId = "";
let selectedQueueId = "";
let selectedDyeInstance = "";
let currentFrame = 0;
let currentPage = "compose";
let previewTimer = 0;
let previewGeneration = 0;
let playbackIntervalMs = DEFAULT_PLAYBACK_INTERVAL_MS;
let dyeScope: DyeScope = "all";
let dyeDraft: DyeRecipe | null = null;
let dyeDraftDirty = false;
let dyeDraftContext = "";
let dyeContextMixed = false;
let dyeColorBlocks: DyeColorBlock[] = [];
let dyeColorBlocksAssetId = "";
let dyeColorBlocksLoading = false;
let dyeColorBlocksError = "";
let dyeColorBlockRequest = 0;
let selectedDyeBlockKey = "";
let wardrobeLoaded = false;
let wardrobeStore: WardrobeStore = { schemaVersion: 1, cards: [] };
let selectedWardrobeId = "";
let wardrobeGroup = "all";
let importBusy = false;
let activeNpkImportPath = "";
let desktopFileDragActive = false;
let queuePointerDrag: QueuePointerDrag | null = null;
let suppressQueueClick = false;
let lastAssetClick: RepeatedClickState = null;
let pendingFashionLayerChoices: FashionLayerChoice[] = [];
const thumbnails = new Map<string, string>();
const assetImportErrors = new Map<string, string>();

function resetSourceSessionState(): void {
  npkSources = [];
  expandedNpkSourceKeys.clear();
  selectedBrowserKey = "";
  selectedAssetId = "";
  lastAssetClick = null;
  activeNpkImportPath = "";
  thumbnails.clear();
  assetImportErrors.clear();
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing #${id}`);
  return node as T;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function makeId(prefix: string): string {
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb.map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0")).join("")}`;
}

function rgbaKey(rgba: [number, number, number, number]): string {
  return rgba.join(",");
}

function rgbaCss(rgba: [number, number, number, number]): string {
  return `rgba(${rgba[0]},${rgba[1]},${rgba[2]},${rgba[3] / 255})`;
}

function cloneDye(recipe: DyeRecipe | null): DyeRecipe | null {
  return recipe ? structuredClone(recipe) : null;
}

function setStatus(message: string, state: "ready" | "busy" | "error" = "ready"): void {
  const status = el("status-state");
  status.className = state;
  status.textContent = state === "ready" ? "● 就绪" : state === "busy" ? "● 处理中" : "● 错误";
  el("status-message").textContent = message;
}

function toast(message: string, error = false): void {
  const node = document.createElement("div");
  node.className = `toast${error ? " error" : ""}`;
  node.textContent = message;
  el("toast-stack").append(node);
  window.setTimeout(() => node.remove(), 3200);
}

function applyAutomaticFashionOrder(
  selectedOrders: Readonly<Record<string, number>> = {},
): void {
  const result = autoArrangeFashionQueue(project, selectedOrders);
  if (result.lockedCount > 0) {
    toast(`请先解锁队列中的 ${result.lockedCount} 个图层，再执行自动拼合。`);
    return;
  }
  if (result.recognizedCount === 0) {
    toast("当前队列中没有识别到时装图层。");
    return;
  }
  if (!result.changed) {
    toast("当前队列已经符合所选时装图层顺序。");
    return;
  }

  project = result.project;
  setDirty();
  renderAll();
  const suffix = result.unrecognizedCount > 0
    ? `；${result.unrecognizedCount} 个未识别 IMG 保持原顺序并移至末尾`
    : "";
  toast(`已重排 ${result.recognizedCount} 个时装 IMG${suffix}。`);
}

function openAutomaticFashionOrder(): void {
  if (!project.queue.length) {
    toast("拼合队列为空。");
    return;
  }
  const lockedCount = project.queue.filter((item) => item.locked).length;
  if (lockedCount > 0) {
    toast(`请先解锁队列中的 ${lockedCount} 个图层，再执行自动拼合。`);
    return;
  }

  pendingFashionLayerChoices = fashionLayerChoicesForQueue(project);
  if (!pendingFashionLayerChoices.length) {
    applyAutomaticFashionOrder();
    return;
  }

  el("auto-arrange-choices").innerHTML = pendingFashionLayerChoices
    .map((choice, index) => `
      <label class="auto-arrange-choice">
        <span class="auto-arrange-choice-info">
          <strong title="${escapeHtml(choice.displayName)}">${escapeHtml(choice.displayName)}</strong>
          <small>${escapeHtml(choice.tag)} · 可选 ${choice.values.join(" / ")}</small>
        </span>
        <select data-auto-arrange-choice="${index}" aria-label="${escapeHtml(choice.displayName)} 图层值">
          ${choice.values.map((value) => `
            <option value="${value}"${value === choice.defaultValue ? " selected" : ""}>${value}</option>
          `).join("")}
        </select>
      </label>
    `)
    .join("");
  el<HTMLDialogElement>("auto-arrange-dialog").showModal();
}

function confirmAutomaticFashionOrder(): void {
  const selectedOrders: Record<string, number> = {};
  pendingFashionLayerChoices.forEach((choice, index) => {
    const select = document.querySelector<HTMLSelectElement>(
      `[data-auto-arrange-choice="${index}"]`,
    );
    selectedOrders[choice.key] = Number(select?.value ?? choice.defaultValue);
  });
  el<HTMLDialogElement>("auto-arrange-dialog").close();
  pendingFashionLayerChoices = [];
  applyAutomaticFashionOrder(selectedOrders);
}

function setImportProgress(label: string, completed = 0, total = 0): void {
  const progress = el("import-progress");
  const fill = el("import-progress-fill");
  progress.classList.remove("hidden");
  progress.classList.toggle("indeterminate", total <= 0);
  fill.style.width = total > 0 ? `${Math.min(100, (completed / total) * 100)}%` : "";
  el("import-progress-label").textContent = label;
}

function hideImportProgress(): void {
  const progress = el("import-progress");
  progress.classList.add("hidden");
  progress.classList.remove("indeterminate");
  el("import-progress-fill").style.width = "0";
}

function setDirty(value = true): void {
  dirty = value;
  const suffix = dirty ? " · 未保存" : "";
  el("project-label").textContent = `${project.projectName}${suffix}`;
}

function inferSlot(path: string): string {
  const normalized = path.replaceAll("\\", "/").toLowerCase();
  const slots: Array<[string, string]> = [
    ["/skin/", "皮肤"], ["/cap/", "帽子"], ["/hair/", "头发"], ["/face/", "脸部"],
    ["/neck/", "胸部"], ["/coat/", "上衣"], ["/belt/", "腰带"], ["/pants/", "裤子"],
    ["/shoes/", "鞋子"], ["/weapon/", "武器"],
  ];
  return slots.find(([token]) => normalized.includes(token))?.[1] ?? "未分类";
}

function kindNpkFields(asset: Asset): { npkPath: string; entryIndex: number; logicalPath: string } | null {
  if (asset.kind.type !== "npkEntry") return null;
  const kind = asset.kind as Asset["kind"] & {
    npkPath?: string; npk_path?: string;
    entryIndex?: number; entry_index?: number;
    logicalPath?: string; logical_path?: string;
  };
  return {
    npkPath: kind.npkPath ?? kind.npk_path ?? "",
    entryIndex: kind.entryIndex ?? kind.entry_index ?? -1,
    logicalPath: kind.logicalPath ?? kind.logical_path ?? asset.logicalPath,
  };
}

function browserItems(): BrowserItem[] {
  const items = new Map<string, BrowserItem>();
  for (const source of npkSources) {
    for (const entry of source.entries) {
      const key = browserKeyForNpkEntry(source.npkPath, entry.entryIndex);
      items.set(key, {
        key,
        name: entry.logicalPath.split("/").pop() ?? entry.logicalPath,
        path: entry.logicalPath,
        sourceType: "NPK",
        slot: inferSlot(entry.logicalPath),
        npkPath: source.npkPath,
        entryIndex: entry.entryIndex,
      });
    }
  }
  for (const asset of project.assets) {
    const npk = kindNpkFields(asset);
    const key = npk
      ? browserKeyForNpkEntry(npk.npkPath, npk.entryIndex)
      : `img:${asset.kind.type === "standaloneImg" ? asset.kind.path.toLowerCase() : asset.id}`;
    items.set(key, {
      key,
      name: asset.displayName,
      path: asset.logicalPath,
      sourceType: npk ? "NPK" : "IMG",
      slot: asset.slot,
      asset,
      npkPath: npk?.npkPath,
      entryIndex: npk?.entryIndex,
    });
  }
  return [...items.values()];
}

function browserKeyForNpkEntry(npkPath: string, entryIndex: number): string {
  return `npk:${normalizeNpkSourcePath(npkPath)}:${entryIndex}`;
}

function assetForBrowserItem(item: BrowserItem): Asset | undefined {
  if (item.asset) return project.assets.find((asset) => asset.id === item.asset?.id);
  return undefined;
}

async function ensureBrowserAsset(item: BrowserItem): Promise<Asset> {
  const existing = assetForBrowserItem(item);
  if (existing) return existing;
  const importError = assetImportErrors.get(item.key);
  if (importError) throw new Error(importError);
  if (!item.npkPath || item.entryIndex === undefined) throw new Error("资源没有可读取的来源");
  setStatus(`正在读取 ${item.name}…`, "busy");
  const inspected = await invoke<AssetInspection>("inspect_npk_entry", {
    path: item.npkPath,
    entryIndex: item.entryIndex,
  });
  inspected.asset.slot = inferSlot(inspected.asset.logicalPath);
  project = addAssetToLibrary(project, inspected.asset);
  if (inspected.thumbnailDataUrl) thumbnails.set(inspected.asset.id, inspected.thumbnailDataUrl);
  else thumbnails.delete(inspected.asset.id);
  setDirty();
  return inspected.asset;
}

function sourceFileName(path: string): string {
  const normalized = path.replaceAll("\\", "/");
  return normalized.split("/").filter(Boolean).pop() ?? path;
}

function npkSourceName(path: string): string {
  const key = normalizeNpkSourcePath(path);
  return npkSources.find((source) => normalizeNpkSourcePath(source.npkPath) === key)?.npkName
    ?? sourceFileName(path);
}

function renderAssetCard(item: BrowserItem): string {
  const asset = assetForBrowserItem(item);
  const blocked = Boolean(project.canvas && asset &&
    (asset.canvas.width > project.canvas.width || asset.canvas.height > project.canvas.height));
  const thumbnail = asset ? thumbnails.get(asset.id) : undefined;
  const importError = assetImportErrors.get(item.key);
  return `
    <article class="asset-card ${item.key === selectedBrowserKey ? "selected" : ""} ${blocked || importError ? "blocked" : ""}" data-browser-key="${escapeHtml(item.key)}">
      <div class="asset-thumb">${thumbnail ? `<img src="${thumbnail}" alt="">` : asset ? "无" : item.sourceType}</div>
      <div>
        <div class="asset-name">${escapeHtml(item.name)}</div>
        <div class="asset-meta">${asset ? `${asset.frameCount} 帧 · ${asset.canvas.width}×${asset.canvas.height} · Ver${asset.version}` : importError ? escapeHtml(importError) : "正在等待解析"}</div>
        <div class="tags"><span class="tag cyan">${escapeHtml(item.slot)}</span><span class="tag">${item.sourceType}</span>${importError ? `<span class="tag danger">解析失败</span>` : ""}</div>
      </div>
    </article>`;
}

function renderAssets(): void {
  const query = el<HTMLInputElement>("asset-search").value.trim().toLowerCase();
  const slot = el<HTMLSelectElement>("slot-filter").value;
  const allItems = browserItems();
  const allGroups = groupBrowserItemsByNpk(allItems);
  const items = allItems.filter((item) => {
    const queryMatches = !query || `${item.name} ${item.path}`.toLowerCase().includes(query);
    const slotMatches = slot === "all" || item.slot === slot;
    return queryMatches && slotMatches;
  });
  const groups = groupBrowserItemsByNpk(items);
  const totalByNpk = new Map(allGroups.npkGroups.map((group) => [group.key, group.items.length]));
  const sourceCount = allGroups.npkGroups.length + allGroups.standaloneItems.length;
  el("asset-count").textContent = `${items.length} 个 IMG`;
  el("source-count").textContent = `${sourceCount} 来源`;
  el("status-sources").textContent = `来源 ${sourceCount}`;
  const list = el("asset-list");
  if (!allItems.length) {
    list.innerHTML = `<div class="empty-block"><div><strong>空工作台</strong><br>导入 NPK 或独立 IMG 开始</div></div>`;
    return;
  }
  if (!items.length) {
    list.innerHTML = `<div class="empty-block"><div><strong>没有匹配的 IMG</strong><br>请调整搜索词或部位筛选</div></div>`;
    return;
  }

  const sections: string[] = [];
  if (groups.standaloneItems.length) {
    sections.push(`
      <section class="asset-source-section">
        <div class="asset-source-label">
          <span>独立 IMG</span>
          <b>${groups.standaloneItems.length}</b>
        </div>
        ${groups.standaloneItems.map(renderAssetCard).join("")}
      </section>`);
  }
  for (const group of groups.npkGroups) {
    const expanded = expandedNpkSourceKeys.has(group.key);
    const total = totalByNpk.get(group.key) ?? group.items.length;
    const countLabel = total === group.items.length
      ? `${total} 个 IMG`
      : `匹配 ${group.items.length} / ${total}`;
    sections.push(`
      <section class="asset-source-group">
        <button
          class="asset-source-toggle"
          type="button"
          data-source-toggle="${escapeHtml(group.key)}"
          aria-expanded="${expanded}"
          title="${escapeHtml(group.npkPath)}"
        >
          <span class="asset-source-chevron">▶</span>
          <span class="asset-source-icon">NPK</span>
          <span class="asset-source-copy">
            <span class="asset-source-name">${escapeHtml(npkSourceName(group.npkPath))}</span>
            <span class="asset-source-path">${escapeHtml(group.npkPath)}</span>
          </span>
          <span class="asset-source-count">${countLabel}</span>
        </button>
        ${expanded ? `<div class="asset-source-items">${group.items.map(renderAssetCard).join("")}</div>` : ""}
      </section>`);
  }
  list.innerHTML = sections.join("");
}

function renderAssetDetail(): void {
  const item = browserItems().find((entry) => entry.key === selectedBrowserKey);
  if (!item) {
    el("asset-detail").innerHTML = `<div class="empty-block">导入并选择一个 IMG</div>`;
    return;
  }
  const asset = assetForBrowserItem(item);
  const familyAvailable = item.sourceType === "NPK" && siblingMaskEntries(item).length > 0;
  el("asset-detail").innerHTML = `
    <strong>${escapeHtml(item.name)}</strong>
    <div class="detail-path">${escapeHtml(item.path)}</div>
    <div class="tags">
      <span class="tag cyan">${escapeHtml(item.slot)}</span>
      <span class="tag">${asset ? `${asset.frameCount} 帧` : "未解析"}</span>
      ${familyAvailable ? `<span class="tag">检测到遮罩</span>` : ""}
    </div>
    <div class="detail-buttons" style="margin-top:9px">
      <button id="add-selected-asset" class="primary">加入基础 IMG</button>
      <button id="add-selected-family" ${familyAvailable ? "" : "disabled"}>基础 + 遮罩</button>
    </div>`;
  el("add-selected-asset").addEventListener("click", () => void addSelectedAsset());
  el("add-selected-family").addEventListener("click", () => void addSelectedFamily());
}

function siblingMaskEntries(item: BrowserItem): BrowserItem[] {
  if (!item.npkPath || item.entryIndex === undefined) return [];
  const slash = item.path.lastIndexOf("/");
  const directory = slash >= 0 ? item.path.slice(0, slash + 1) : "";
  const file = slash >= 0 ? item.path.slice(slash + 1) : item.path;
  const base = file.replace(/_mask\d+(?=\.img$)/i, "").replace(/\.img$/i, "");
  const matcher = new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}_mask\\d+\\.img$`, "i");
  return browserItems()
    .filter((candidate) =>
      candidate.npkPath?.toLowerCase() === item.npkPath?.toLowerCase() &&
      candidate.path.startsWith(directory) &&
      matcher.test(candidate.name),
    )
    .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true }));
}

async function selectBrowserItem(key: string): Promise<void> {
  selectedBrowserKey = key;
  const item = browserItems().find((entry) => entry.key === key);
  if (!item) return;
  try {
    const asset = await ensureBrowserAsset(item);
    selectedAssetId = asset.id;
    setStatus(`已读取 ${asset.displayName}`);
  } catch (error) {
    setStatus(String(error), "error");
    toast(String(error), true);
  }
  renderAssets();
  renderAssetDetail();
}

async function addSelectedAsset(): Promise<void> {
  await addBrowserAssetToQueue(selectedBrowserKey);
}

async function addBrowserAssetToQueue(key: string): Promise<void> {
  selectedBrowserKey = key;
  const item = browserItems().find((entry) => entry.key === key);
  if (!item) return;
  try {
    const asset = await ensureBrowserAsset(item);
    const before = project.queue.length;
    project = addAssetToQueue(project, asset.id);
    selectedQueueId = project.queue.find((entry) => entry.assetId === asset.id)?.instanceId ?? "";
    if (project.queue.length === before) toast("该 IMG 已在拼合队列中。");
    else {
      setDirty();
      toast(`${asset.displayName} 已加入最前层。`);
    }
    renderAll();
  } catch (error) {
    setStatus(String(error), "error");
  }
}

async function addSelectedFamily(): Promise<void> {
  const base = browserItems().find((entry) => entry.key === selectedBrowserKey);
  if (!base) return;
  try {
    const family = [base, ...siblingMaskEntries(base)];
    for (const item of family) {
      const asset = await ensureBrowserAsset(item);
      project = addAssetToQueue(project, asset.id);
      selectedQueueId = project.queue.find((entry) => entry.assetId === asset.id)?.instanceId ?? "";
    }
    setDirty();
    renderAll();
    toast(`已加入基础 IMG 与 ${family.length - 1} 个遮罩。`);
  } catch (error) {
    setStatus(String(error), "error");
  }
}

function renderQueue(): void {
  const assetMap = new Map(project.assets.map((asset) => [asset.id, asset]));
  const blocked = new Set(blockingCanvasItems(project).map((item) => item.instanceId));
  const list = el("queue-list");
  el("status-queue").textContent = `队列 ${project.queue.length}`;
  if (!project.queue.length) {
    list.innerHTML = `<div class="empty-block"><div><strong>还没有拼合图层</strong><br>最终会扁平化为一个 IMG</div></div>`;
    return;
  }
  list.innerHTML = project.queue.map((item) => {
    const asset = assetMap.get(item.assetId);
    return `
      <article class="queue-item ${item.instanceId === selectedQueueId ? "selected" : ""} ${item.visible ? "" : "hidden-layer"} ${blocked.has(item.instanceId) ? "blocked" : ""} ${item.locked ? "locked" : ""}" data-queue-id="${item.instanceId}">
        <span class="drag-mark">⠿</span>
        <div>
          <div class="queue-name">${escapeHtml(asset?.displayName ?? "资源缺失")}</div>
          <div class="queue-meta">${escapeHtml(item.slot)} · ${asset?.frameCount ?? 0} 帧 · ${item.dye ? "已染色" : "原色"}${item.locked ? " · 已锁定" : ""}</div>
        </div>
        <div class="queue-actions">
          <button data-queue-action="toggle" title="${item.visible ? "隐藏图层" : "显示图层"}">${item.visible ? "◉" : "○"}</button>
          <button data-queue-action="lock" title="${item.locked ? "解锁图层" : "锁定图层"}">${item.locked ? "🔒" : "🔓"}</button>
          <button data-queue-action="remove" ${item.locked ? "disabled" : ""} title="移除图层">×</button>
        </div>
      </article>`;
  }).join("");
}

function clearQueueDragStyles(): void {
  document.querySelectorAll<HTMLElement>(".queue-item.dragging, .queue-item.drop-before, .queue-item.drop-after")
    .forEach((item) => item.classList.remove("dragging", "drop-before", "drop-after"));
}

function queueNodeById(instanceId: string): HTMLElement | null {
  return [...el("queue-list").querySelectorAll<HTMLElement>("[data-queue-id]")]
    .find((item) => item.dataset.queueId === instanceId) ?? null;
}

function updateQueuePointerFeedback(clientX: number, clientY: number): void {
  const drag = queuePointerDrag;
  if (!drag?.active) return;
  clearQueueDragStyles();
  queueNodeById(drag.draggedId)?.classList.add("dragging");
  drag.targetId = "";

  const target = document.elementFromPoint(clientX, clientY)
    ?.closest<HTMLElement>("[data-queue-id]") ?? null;
  if (
    !target ||
    !el("queue-list").contains(target) ||
    target.dataset.queueId === drag.draggedId
  ) return;

  const bounds = target.getBoundingClientRect();
  drag.targetId = target.dataset.queueId ?? "";
  drag.placement = queueDropPlacement(clientY, bounds.top, bounds.height);
  target.classList.add(drag.placement === "before" ? "drop-before" : "drop-after");
}

function releaseQueuePointerDrag(list: HTMLElement): void {
  const drag = queuePointerDrag;
  queuePointerDrag = null;
  clearQueueDragStyles();
  if (drag && list.hasPointerCapture(drag.pointerId)) {
    list.releasePointerCapture(drag.pointerId);
  }
}

function renderProperties(): void {
  const item = project.queue.find((entry) => entry.instanceId === selectedQueueId);
  const asset = item && project.assets.find((entry) => entry.id === item.assetId);
  el("selected-kind").textContent = asset ? `Ver${asset.version}` : "未选择";
  if (!item || !asset) {
    el("property-form").innerHTML = `<div class="empty-block full">选择队列中的图层</div>`;
    return;
  }
  const slots = ["皮肤","帽子","头发","脸部","胸部","上衣","腰带","裤子","鞋子","武器","未分类"];
  const disabled = item.locked ? "disabled" : "";
  el("property-form").innerHTML = `
    <label class="full">资源<input value="${escapeHtml(asset.displayName)}" readonly></label>
    ${item.locked ? `<div class="callout full">此图层已锁定。请先在队列中解锁，再修改属性、染色、排序或移除。</div>` : ""}
    <label>时装部位<select id="property-slot" ${disabled}>${slots.map((slot) => `<option ${item.slot === slot ? "selected" : ""}>${slot}</option>`).join("")}</select></label>
    <label>帧不足策略<select id="property-frame-policy" ${disabled}>
      <option value="transparentAfterEnd" ${item.framePolicy === "transparentAfterEnd" ? "selected" : ""}>超出后透明</option>
      <option value="holdLast" ${item.framePolicy === "holdLast" ? "selected" : ""}>保持最后一帧</option>
      <option value="loop" ${item.framePolicy === "loop" ? "selected" : ""}>循环</option>
    </select></label>
    <label>X 修正<input id="property-x" type="number" value="${item.offsetX}" ${disabled}></label>
    <label>Y 修正<input id="property-y" type="number" value="${item.offsetY}" ${disabled}></label>
    <div class="actions"><button id="property-dye" class="purple" ${disabled}>进入染色</button><button id="property-remove" class="danger" ${disabled}>从队列移除</button></div>`;
  el<HTMLSelectElement>("property-slot").addEventListener("change", (event) => updateSelected({ slot: (event.target as HTMLSelectElement).value }));
  el<HTMLSelectElement>("property-frame-policy").addEventListener("change", (event) =>
    updateSelected({ framePolicy: (event.target as HTMLSelectElement).value as QueueItem["framePolicy"] }));
  el<HTMLInputElement>("property-x").addEventListener("change", (event) => updateSelected({ offsetX: Number((event.target as HTMLInputElement).value) || 0 }));
  el<HTMLInputElement>("property-y").addEventListener("change", (event) => updateSelected({ offsetY: Number((event.target as HTMLInputElement).value) || 0 }));
  el("property-remove").addEventListener("click", () => removeSelectedQueueItem());
  el("property-dye").addEventListener("click", () => {
    selectedDyeInstance = selectedQueueId;
    switchPage("dye");
  });
}

function updateSelected(update: Partial<QueueItem>): void {
  if (!selectedQueueId) return;
  project = updateQueueItem(project, selectedQueueId, update);
  setDirty();
  renderAll();
}

function removeSelectedQueueItem(): void {
  if (!selectedQueueId) return;
  const next = removeQueueItem(project, selectedQueueId);
  if (next === project) {
    toast("图层已锁定，请先解锁。");
    return;
  }
  project = next;
  selectedQueueId = project.queue[0]?.instanceId ?? "";
  setDirty();
  renderAll();
}

function renderSummary(): void {
  const frameCount = visibleFrameCount(project);
  currentFrame = Math.min(currentFrame, Math.max(0, frameCount - 1));
  const slider = el<HTMLInputElement>("frame-slider");
  slider.max = String(Math.max(0, frameCount - 1));
  slider.value = String(currentFrame);
  el("frame-readout").textContent = frameRangeLabel(currentFrame, frameCount);
  el("canvas-summary").textContent = project.canvas ? `${project.canvas.width} × ${project.canvas.height}` : "未确定";
  el("layer-summary").textContent = String(project.queue.filter((item) => item.visible).length);
  const blocked = blockingCanvasItems(project);
  const compatibility = el("compatibility");
  if (blocked.length) {
    compatibility.className = "status-pill bad";
    compatibility.textContent = `${blocked.length} 个画布阻断项`;
  } else if (project.queue.length) {
    compatibility.className = "status-pill ok";
    compatibility.textContent = "✓ 可导出一个 IMG";
  } else {
    compatibility.className = "status-pill";
    compatibility.textContent = "空工作台";
  }
}

function schedulePreview(target: "main" | "dye" = "main"): void {
  window.clearTimeout(previewTimer);
  const generation = ++previewGeneration;
  previewTimer = window.setTimeout(() => void refreshPreview(target, generation), 90);
}

async function refreshPreview(target: "main" | "dye", generation: number): Promise<void> {
  if (target === "dye") {
    await refreshDyeComparison(generation);
    return;
  }
  const image = el<HTMLImageElement>("preview-image");
  const empty = el("preview-empty");
  if (!project.queue.some((item) => item.visible) || blockingCanvasItems(project).length) {
    image.classList.remove("visible");
    empty.classList.remove("hidden");
    return;
  }
  try {
    const preview = await invoke<PreviewPayload>("preview_project_frame", {
      project,
      frameIndex: currentFrame,
    });
    if (generation !== previewGeneration) return;
    image.src = preview.dataUrl;
    image.classList.add("visible");
    empty.classList.add("hidden");
    el("preview-subtitle").textContent = `${preview.width}×${preview.height} · 第 ${preview.frameIndex} 帧`;
  } catch (error) {
    if (generation !== previewGeneration) return;
    image.classList.remove("visible");
    empty.classList.remove("hidden");
    setStatus(String(error), "error");
  }
}

async function refreshDyeComparison(generation: number): Promise<void> {
  const originalImage = el<HTMLImageElement>("dye-original-image");
  const resultImage = el<HTMLImageElement>("dye-result-image");
  const empty = el("dye-preview-empty");
  const frameCount = visibleFrameCount(project);
  if (
    frameCount <= 0 ||
    !project.queue.some((item) => item.visible) ||
    blockingCanvasItems(project).length
  ) {
    originalImage.classList.remove("visible");
    resultImage.classList.remove("visible");
    empty.classList.remove("hidden");
    return;
  }
  try {
    const [original, result] = await Promise.all([
      invoke<PreviewPayload>("preview_project_frame", {
        project: projectWithOriginalDyeScope(),
        frameIndex: currentFrame,
      }),
      invoke<PreviewPayload>("preview_project_frame", {
        project: projectWithDyeDraft(),
        frameIndex: currentFrame,
      }),
    ]);
    if (generation !== previewGeneration) return;
    originalImage.src = original.dataUrl;
    resultImage.src = result.dataUrl;
    originalImage.classList.add("visible");
    resultImage.classList.add("visible");
    empty.classList.add("hidden");
  } catch (error) {
    if (generation !== previewGeneration) return;
    originalImage.classList.remove("visible");
    resultImage.classList.remove("visible");
    empty.classList.remove("hidden");
    setStatus(String(error), "error");
  }
}

async function advancePlaybackFrame(): Promise<void> {
  const count = visibleFrameCount(project);
  if (!count) return;
  currentFrame = (currentFrame + 1) % count;
  renderSummary();
  if (currentPage === "dye") renderDyeFrameControls();
  window.clearTimeout(previewTimer);
  previewTimer = 0;
  const generation = ++previewGeneration;
  await refreshPreview(currentPage === "dye" ? "dye" : "main", generation);
}

const previewPlayback = createSerialPlaybackLoop<number>({
  intervalMs: () => playbackIntervalMs,
  step: advancePlaybackFrame,
  schedule: (callback, delayMs) => window.setTimeout(callback, delayMs),
  cancel: (handle) => window.clearTimeout(handle),
  onError: (error) => setStatus(String(error), "error"),
});

function selectedDyeItem(): QueueItem | undefined {
  return project.queue.find((item) => item.instanceId === selectedDyeInstance)
    ?? project.queue[0];
}

function affectedDyeItems(): QueueItem[] {
  if (dyeScope === "all") return project.queue.filter((item) => !item.locked);
  const selected = selectedDyeItem();
  return selected && !selected.locked ? [selected] : [];
}

function dyeContextSignature(): string {
  const target = dyeScope === "img" ? selectedDyeItem()?.instanceId ?? "" : "all";
  const recipes = affectedDyeItems()
    .map((item) => `${item.instanceId}:${JSON.stringify(item.dye)}`)
    .join("|");
  return `${dyeScope}:${target}:${recipes}`;
}

function syncDyeDraftContext(): void {
  const signature = dyeContextSignature();
  if (signature === dyeDraftContext) return;
  dyeDraftContext = signature;
  const affected = affectedDyeItems();
  const recipes = affected.map((item) => JSON.stringify(item.dye));
  dyeContextMixed = recipes.length > 1 && recipes.some((recipe) => recipe !== recipes[0]);
  dyeDraft = dyeContextMixed ? null : cloneDye(affected[0]?.dye ?? null);
  dyeDraftDirty = false;
}

function invalidateDyeDraftContext(): void {
  dyeDraftContext = "";
}

function resetDyeColorBlockCache(): void {
  dyeColorBlockRequest += 1;
  dyeColorBlocks = [];
  dyeColorBlocksAssetId = "";
  dyeColorBlocksLoading = false;
  dyeColorBlocksError = "";
  selectedDyeBlockKey = "";
}

function projectWithOriginalDyeScope(): Project {
  const affected = new Set(affectedDyeItems().map((item) => item.instanceId));
  return {
    ...project,
    queue: project.queue.map((item) =>
      affected.has(item.instanceId) ? { ...item, dye: null } : item),
  };
}

function projectWithDyeDraft(): Project {
  if (!dyeDraftDirty) return project;
  const affected = new Set(affectedDyeItems().map((item) => item.instanceId));
  return {
    ...project,
    queue: project.queue.map((item) =>
      affected.has(item.instanceId) ? { ...item, dye: cloneDye(dyeDraft) } : item),
  };
}

function updateDyeDraft(update: Partial<DyeRecipe>, activateColor = false): void {
  const recipe = cloneDye(dyeDraft) ?? {
    ...defaultDyeRecipe(),
    strength: activateColor ? 1 : 0,
  };
  dyeDraft = { ...recipe, ...update };
  dyeDraftDirty = true;
  renderDye();
}

function recipeHasEffect(recipe: DyeRecipe | null): boolean {
  return Boolean(recipe && (
    recipe.strength > 0 ||
    recipe.brightness !== 0 ||
    recipe.hue !== 0 ||
    recipe.saturation !== 0 ||
    recipe.lightness !== 0 ||
    recipe.contrast !== 0 ||
    recipe.linearDodge ||
    recipe.exactOverrides.length > 0
  ));
}

function selectedDyeAsset(): Asset | undefined {
  const item = selectedDyeItem();
  return item && project.assets.find((asset) => asset.id === item.assetId);
}

async function ensureDyeColorBlocks(): Promise<void> {
  if (dyeScope !== "img") return;
  const asset = selectedDyeAsset();
  if (!asset || asset.id === dyeColorBlocksAssetId) return;
  const request = ++dyeColorBlockRequest;
  dyeColorBlocksAssetId = asset.id;
  dyeColorBlocks = [];
  dyeColorBlocksLoading = true;
  dyeColorBlocksError = "";
  selectedDyeBlockKey = "";
  renderDyeColorBlocks();
  try {
    const blocks = await invoke<DyeColorBlock[]>("inspect_asset_color_blocks", { asset });
    if (request !== dyeColorBlockRequest || selectedDyeAsset()?.id !== asset.id) return;
    dyeColorBlocks = blocks;
    dyeColorBlocksLoading = false;
    selectedDyeBlockKey = blocks[0] ? rgbaKey(blocks[0].source) : "";
    renderDye();
  } catch (error) {
    if (request !== dyeColorBlockRequest) return;
    dyeColorBlocksLoading = false;
    dyeColorBlocksError = String(error);
    renderDye();
  }
}

function selectedDyeColorBlock(): DyeColorBlock | undefined {
  return dyeColorBlocks.find((block) => rgbaKey(block.source) === selectedDyeBlockKey);
}

function dyeTargetForBlock(block: DyeColorBlock): [number, number, number, number] {
  return dyeDraft?.exactOverrides.find((override) =>
    rgbaKey(override.source) === rgbaKey(block.source))?.target ?? block.source;
}

function renderDyeColorBlocks(): void {
  const section = el("dye-exact-section");
  const list = el("dye-color-block-list");
  const editor = el("dye-block-editor");
  section.classList.toggle("hidden", dyeScope !== "img");
  if (dyeScope !== "img") return;
  if (dyeColorBlocksLoading) {
    list.innerHTML = `<div class="empty-block">正在解析首个有效帧的色块…</div>`;
    editor.classList.add("hidden");
    return;
  }
  if (dyeColorBlocksError) {
    list.innerHTML = `<div class="empty-block">${escapeHtml(dyeColorBlocksError)}</div>`;
    editor.classList.add("hidden");
    return;
  }
  if (!dyeColorBlocks.length) {
    list.innerHTML = `<div class="empty-block">无可精确处理的非透明色块</div>`;
    editor.classList.add("hidden");
    return;
  }
  if (!selectedDyeColorBlock()) selectedDyeBlockKey = rgbaKey(dyeColorBlocks[0].source);
  list.innerHTML = dyeColorBlocks.map((block) => {
    const target = dyeTargetForBlock(block);
    const key = rgbaKey(block.source);
    return `<button
      class="dye-color-block ${key === selectedDyeBlockKey ? "active" : ""} ${target[3] === 0 ? "transparent-target" : ""}"
      data-dye-block="${key}"
      style="--block-color:${rgbaCss(target)}"
      title="RGBA ${key} · ${block.pixelCount} 像素"
    ></button>`;
  }).join("");
  const block = selectedDyeColorBlock();
  if (!block) {
    editor.classList.add("hidden");
    return;
  }
  const target = dyeTargetForBlock(block);
  editor.classList.remove("hidden");
  el("dye-block-source-swatch").style.setProperty("--block-source", rgbaCss(block.source));
  el("dye-block-source-value").textContent = block.source.join(", ");
  el<HTMLInputElement>("dye-block-color").value = rgbToHex([target[0], target[1], target[2]]);
  el<HTMLInputElement>("dye-block-alpha").value = String(target[3]);
  el("dye-block-alpha-value").textContent = String(target[3]);
}

function updateSelectedDyeBlockTarget(
  update: Partial<{ rgb: [number, number, number]; alpha: number }>,
): void {
  const block = selectedDyeColorBlock();
  if (!block) return;
  const current = dyeTargetForBlock(block);
  const rgb = update.rgb ?? [current[0], current[1], current[2]];
  const alpha = Math.max(0, Math.min(255, Math.round(update.alpha ?? current[3])));
  const recipe = cloneDye(dyeDraft) ?? { ...defaultDyeRecipe(), strength: 0 };
  dyeDraft = setDyeColorOverride(
    recipe,
    block.source,
    [rgb[0], rgb[1], rgb[2], alpha],
  );
  dyeDraftDirty = true;
  renderDye();
}

function restoreSelectedDyeBlock(): void {
  const block = selectedDyeColorBlock();
  if (!block || !dyeDraft) return;
  const recipe = clearDyeColorOverride(dyeDraft, block.source);
  dyeDraft = recipeHasEffect(recipe) ? recipe : null;
  dyeDraftDirty = true;
  renderDye();
}

function renderDyeFrameControls(): void {
  const frameCount = visibleFrameCount(project);
  currentFrame = Math.min(currentFrame, Math.max(0, frameCount - 1));
  const slider = el<HTMLInputElement>("dye-frame-slider");
  slider.max = String(Math.max(0, frameCount - 1));
  slider.value = String(currentFrame);
  el("dye-frame-readout").textContent = frameRangeLabel(currentFrame, frameCount);
}

function renderDye(): void {
  if (!project.queue.some((item) => item.instanceId === selectedDyeInstance)) {
    selectedDyeInstance = project.queue[0]?.instanceId ?? "";
  }
  syncDyeDraftContext();
  document.querySelectorAll<HTMLButtonElement>("[data-dye-scope]").forEach((button) =>
    button.classList.toggle("active", button.dataset.dyeScope === dyeScope));

  const assetMap = new Map(project.assets.map((asset) => [asset.id, asset]));
  el("dye-target-list").innerHTML = project.queue.length ? project.queue.map((item) => `
    <button
      class="dye-target ${item.instanceId === selectedDyeInstance ? "active" : ""}"
      data-dye-target="${item.instanceId}"
      ${item.locked ? "disabled" : ""}
    >
      <strong>${escapeHtml(assetMap.get(item.assetId)?.displayName ?? "资源缺失")}</strong><br>
      <small>${escapeHtml(item.slot)} · ${item.dye ? "已染色" : "原色"}${item.locked ? " · 已锁定" : ""}</small>
    </button>`).join("") : `<div class="empty-block">拼合队列为空</div>`;

  const recipe = cloneDye(dyeDraft) ?? defaultDyeRecipe();
  el<HTMLInputElement>("dye-color").value = rgbToHex(recipe.color);
  el<HTMLInputElement>("dye-strength").value = String(Math.round(recipe.strength * 100));
  el("dye-strength-value").textContent = `${Math.round(recipe.strength * 100)}%`;
  for (const [id, value, suffix] of [
    ["brightness", recipe.brightness, ""],
    ["hue", recipe.hue, "°"],
    ["saturation", recipe.saturation, ""],
    ["lightness", recipe.lightness, ""],
    ["contrast", recipe.contrast, ""],
  ] as const) {
    el<HTMLInputElement>(`dye-${id}`).value = String(value);
    el(`dye-${id}-value`).textContent = `${value}${suffix}`;
  }
  el<HTMLInputElement>("dye-preserve-luminance").checked = recipe.preserveLuminance;
  const linearDodgeButton = el<HTMLButtonElement>("dye-linear-dodge");
  linearDodgeButton.classList.toggle("active", recipe.linearDodge);
  linearDodgeButton.setAttribute("aria-pressed", String(recipe.linearDodge));

  document.querySelectorAll<HTMLButtonElement>("[data-dye-preset]").forEach((button) => {
    const rgb = button.dataset.rgb?.split(",").map(Number);
    const active = button.dataset.dyePreset === "original"
      ? !dyeDraft && !dyeContextMixed
      : Boolean(dyeDraft && recipe.strength > 0 && rgb?.length === 3 &&
        rgb.every((channel, index) => channel === recipe.color[index]));
    button.classList.toggle("active", active);
  });

  const affected = affectedDyeItems();
  const summary = !affected.length
    ? "当前没有可染色目标；锁定图层需要先解锁。"
    : dyeDraftDirty
      ? `正在预览未应用草稿；将影响 ${affected.length} 个 IMG。`
      : dyeContextMixed
        ? `当前 ${affected.length} 个 IMG 使用不同染色；修改任一参数后才会统一预览。`
        : dyeDraft
          ? `当前范围已有染色；右侧参数显示已应用值。`
          : `当前范围保持原色；进入本页不会自动染色。`;
  el("dye-effect-summary").textContent = summary;
  el<HTMLButtonElement>("apply-dye").disabled = !affected.length || !dyeDraftDirty;
  el<HTMLButtonElement>("reset-dye").disabled = !affected.length;
  renderDyeFrameControls();
  renderDyeColorBlocks();
  if (dyeScope === "img") void ensureDyeColorBlocks();
  if (currentPage === "dye") schedulePreview("dye");
}

async function loadWardrobe(): Promise<void> {
  if (wardrobeLoaded) return;
  setStatus("正在读取普通 JSON 橱窗…", "busy");
  try {
    wardrobeStore = await invoke<WardrobeStore>("wardrobe_list");
    wardrobeLoaded = true;
    selectedWardrobeId = wardrobeStore.cards[0]?.id ?? "";
    setStatus("时装橱窗已加载");
    renderWardrobe();
  } catch (error) {
    setStatus(String(error), "error");
  }
}

function renderWardrobe(): void {
  const groups = wardrobeGroupOptions(wardrobeStore.cards);
  if (
    wardrobeGroup !== "all" &&
    wardrobeGroup !== "favorite" &&
    !groups.includes(wardrobeGroup)
  ) {
    wardrobeGroup = "all";
  }
  el("wardrobe-group-list").innerHTML = `
    <button class="group-button ${wardrobeGroup === "all" ? "active" : ""}" data-group="all">全部方案</button>
    <button class="group-button ${wardrobeGroup === "favorite" ? "active" : ""}" data-group="favorite">收藏</button>
    ${groups.map((group) => `
      <button class="group-button ${wardrobeGroup === group ? "active" : ""}" data-group="${escapeHtml(group)}">${escapeHtml(group)}</button>
    `).join("")}`;
  const query = el<HTMLInputElement>("wardrobe-search").value.trim().toLowerCase();
  const cards = wardrobeStore.cards.filter((card) => {
    const groupMatches = wardrobeGroup === "all" || (wardrobeGroup === "favorite" ? card.favorite : card.group === wardrobeGroup);
    return groupMatches && (!query || `${card.name} ${card.group} ${card.note}`.toLowerCase().includes(query));
  });
  el("wardrobe-list").innerHTML = cards.length ? cards.map((card) => `
    <article class="wardrobe-card ${card.id === selectedWardrobeId ? "selected" : ""}" data-wardrobe-id="${card.id}">
      <div class="wardrobe-card-art">${card.favorite ? "★" : "◇"}</div>
      <div class="wardrobe-card-body">
        <strong>${escapeHtml(card.name)}</strong>
        <small>${escapeHtml(card.group)} · ${card.project.queue.length} 图层<br>输出 1 个 IMG</small>
      </div>
    </article>`).join("") : `<div class="empty-block" style="grid-column:1/-1">没有橱窗方案</div>`;
  const card = wardrobeStore.cards.find((entry) => entry.id === selectedWardrobeId);
  el("wardrobe-health").textContent = card ? "普通 JSON · 源引用按需验证" : "未选择";
  el<HTMLButtonElement>("restore-wardrobe").disabled = !card;
  el<HTMLButtonElement>("favorite-wardrobe").disabled = !card;
  el<HTMLButtonElement>("rename-wardrobe").disabled = !card;
  el<HTMLButtonElement>("delete-wardrobe").disabled = !card;
  el("favorite-wardrobe").textContent = card?.favorite ? "取消收藏" : "收藏方案";
  el("wardrobe-detail").innerHTML = card ? `
    <div class="detail-row"><span>名称</span><b>${escapeHtml(card.name)}</b></div>
    <div class="detail-row"><span>分组</span><b>${escapeHtml(card.group)}</b></div>
    <div class="detail-row"><span>收藏</span><b>${card.favorite ? "是" : "否"}</b></div>
    <div class="detail-row"><span>图层</span><b>${card.project.queue.length}</b></div>
    <div class="detail-row"><span>画布</span><b>${card.project.canvas ? `${card.project.canvas.width}×${card.project.canvas.height}` : "未确定"}</b></div>
    <div class="detail-row"><span>输出</span><b>1 个多帧 IMG</b></div>
    <div class="callout" style="margin-top:12px">${escapeHtml(card.note || "无备注")}</div>` : `<div class="empty-block">选择一张橱窗卡片</div>`;
}

function renderAll(): void {
  renderAssets();
  renderAssetDetail();
  renderQueue();
  renderProperties();
  renderSummary();
  renderDye();
  setDirty(dirty);
  if (currentPage === "compose") schedulePreview("main");
  if (currentPage === "wardrobe" && wardrobeLoaded) renderWardrobe();
}

function importSelectionPaths(value: string | string[] | null): string[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function rememberInspection(inspected: AssetInspection, sourcePath: string): void {
  inspected.asset.slot = inferSlot(inspected.asset.logicalPath || sourcePath);
  if (inspected.asset.id === dyeColorBlocksAssetId) resetDyeColorBlockCache();
  project = addAssetToLibrary(project, inspected.asset);
  if (inspected.thumbnailDataUrl) thumbnails.set(inspected.asset.id, inspected.thumbnailDataUrl);
  else thumbnails.delete(inspected.asset.id);
}

function replaceNpkInspection(inspection: NpkInspection): void {
  const key = normalizeNpkSourcePath(inspection.npkPath);
  npkSources = [
    ...npkSources.filter((source) => normalizeNpkSourcePath(source.npkPath) !== key),
    inspection,
  ];
}

function clearNpkImportErrors(path: string): void {
  const prefix = `npk:${normalizeNpkSourcePath(path)}:`;
  for (const key of assetImportErrors.keys()) {
    if (key.startsWith(prefix)) assetImportErrors.delete(key);
  }
}

async function importPaths(paths: string[]): Promise<void> {
  const classified = classifyImportPaths(paths);
  const supportedCount = classified.npkPaths.length + classified.imgPaths.length;
  if (!supportedCount) {
    if (classified.unsupportedPaths.length) toast("仅支持导入 .npk 和 .img 文件。", true);
    return;
  }
  if (importBusy) {
    toast("已有导入任务正在进行，请等待完成。");
    return;
  }

  importBusy = true;
  let importedAssets = 0;
  let importedSources = 0;
  let failedAssets = 0;
  let changed = false;
  setStatus(`正在导入 ${supportedCount} 个文件…`, "busy");
  try {
    for (let index = 0; index < classified.npkPaths.length; index += 1) {
      const path = classified.npkPaths[index];
      activeNpkImportPath = path;
      setImportProgress(
        `解析 NPK ${index + 1} / ${classified.npkPaths.length}：${sourceFileName(path)}`,
      );
      try {
        const batch = await invoke<NpkAssetBatch>("inspect_npk_assets", { path });
        replaceNpkInspection(batch.inspection);
        clearNpkImportErrors(batch.inspection.npkPath);
        for (const inspected of batch.assets) {
          rememberInspection(inspected, inspected.asset.logicalPath);
        }
        for (const error of batch.errors) {
          assetImportErrors.set(
            browserKeyForNpkEntry(batch.inspection.npkPath, error.entryIndex),
            error.message,
          );
        }
        const firstAsset = batch.assets[0]?.asset;
        if (firstAsset) {
          const npk = kindNpkFields(firstAsset);
          selectedAssetId = firstAsset.id;
          if (npk) selectedBrowserKey = browserKeyForNpkEntry(npk.npkPath, npk.entryIndex);
        }
        importedAssets += batch.assets.length;
        failedAssets += batch.errors.length;
        importedSources += 1;
        changed = true;
        renderAll();
      } catch (error) {
        failedAssets += 1;
        toast(`${sourceFileName(path)}：${String(error)}`, true);
      }
    }

    for (let index = 0; index < classified.imgPaths.length; index += 1) {
      const path = classified.imgPaths[index];
      setImportProgress(
        `解析 IMG ${index + 1} / ${classified.imgPaths.length}：${sourceFileName(path)}`,
        index,
        classified.imgPaths.length,
      );
      try {
        const inspected = await invoke<AssetInspection>("inspect_standalone_img", { path });
        rememberInspection(inspected, path);
        selectedAssetId = inspected.asset.id;
        selectedBrowserKey = `img:${path.toLowerCase()}`;
        importedAssets += 1;
        importedSources += 1;
        changed = true;
      } catch (error) {
        failedAssets += 1;
        toast(`${sourceFileName(path)}：${String(error)}`, true);
      }
      setImportProgress(
        `解析 IMG ${index + 1} / ${classified.imgPaths.length}：${sourceFileName(path)}`,
        index + 1,
        classified.imgPaths.length,
      );
    }

    if (changed) setDirty();
    renderAll();
    const ignored = classified.unsupportedPaths.length;
    const summary = `已导入 ${importedSources} 个来源 · 解析 ${importedAssets} 个 IMG`
      + `${failedAssets ? ` · 失败 ${failedAssets}` : ""}`
      + `${ignored ? ` · 忽略 ${ignored}` : ""}`;
    setStatus(summary, failedAssets ? "error" : "ready");
    toast(summary, failedAssets > 0);
    if (ignored) toast("已忽略非 NPK/IMG 文件。");
  } finally {
    activeNpkImportPath = "";
    importBusy = false;
    hideImportProgress();
  }
}

async function importNpk(): Promise<void> {
  const paths = await open({
    multiple: true,
    filters: [{ name: "DNF NPK", extensions: ["npk", "NPK"] }],
  });
  await importPaths(importSelectionPaths(paths));
}

async function importImg(): Promise<void> {
  const paths = await open({
    multiple: true,
    filters: [{ name: "DNF IMG", extensions: ["img", "IMG"] }],
  });
  await importPaths(importSelectionPaths(paths));
}

async function attachDesktopImportEvents(): Promise<void> {
  await listen<NpkImportProgress>("npk-import-progress", ({ payload }) => {
    if (
      !importBusy ||
      normalizeNpkSourcePath(payload.path) !== normalizeNpkSourcePath(activeNpkImportPath)
    ) return;
    setImportProgress(
      `解析 ${sourceFileName(payload.path)} · IMG ${payload.completed} / ${payload.total}`,
      payload.completed,
      payload.total,
    );
  });

  await getCurrentWebview().onDragDropEvent(({ payload }) => {
    const overlay = el("file-drop-overlay");
    if (payload.type === "enter") {
      desktopFileDragActive = hasSupportedImportPaths(payload.paths);
      overlay.classList.toggle("hidden", !desktopFileDragActive);
      return;
    }
    if (payload.type === "over") {
      overlay.classList.toggle("hidden", !desktopFileDragActive);
      return;
    }
    desktopFileDragActive = false;
    overlay.classList.add("hidden");
    if (payload.type === "drop" && hasSupportedImportPaths(payload.paths)) {
      void importPaths(payload.paths);
    }
  });
}

async function openProject(): Promise<void> {
  if (dirty && !confirm("当前项目有未保存修改，仍要打开其他项目吗？")) return;
  const path = await open({ multiple: false, filters: [{ name: "DNF 时装拼合项目", extensions: ["dnfavatar"] }] });
  if (!path || Array.isArray(path)) return;
  try {
    project = recomputeProjectCanvas(await invoke<Project>("open_project", { path }));
    resetSourceSessionState();
    selectedQueueId = project.queue[0]?.instanceId ?? "";
    selectedDyeInstance = selectedQueueId;
    invalidateDyeDraftContext();
    resetDyeColorBlockCache();
    currentFrame = 0;
    setDirty(false);
    renderAll();
    setStatus(`已打开 ${path}`);
  } catch (error) {
    setStatus(String(error), "error");
  }
}

async function saveCurrentToWardrobe(): Promise<void> {
  const name = prompt("橱窗名称", project.projectName) ?? "";
  if (!name.trim()) return;
  const group = prompt("分组", "常用搭配") || "常用搭配";
  const savedProject = { ...project, projectName: name.trim() };
  const now = Date.now();
  const card: WardrobeCard = {
    id: makeId("wardrobe"),
    name: name.trim(),
    group,
    favorite: false,
    note: "",
    createdAtMs: now,
    updatedAtMs: now,
    project: structuredClone(savedProject),
  };
  try {
    wardrobeStore = await invoke<WardrobeStore>("wardrobe_save", { card });
    project = savedProject;
    selectedWardrobeId = card.id;
    wardrobeLoaded = true;
    renderWardrobe();
    setDirty(false);
    setStatus(`已保存到时装橱窗：${card.name}`);
    toast("当前拼合已保存到普通 JSON 橱窗。");
  } catch (error) {
    setStatus(String(error), "error");
    toast(String(error), true);
  }
}

function switchPage(page: string): void {
  currentPage = page;
  document.querySelectorAll<HTMLButtonElement>(".page-tab").forEach((button) =>
    button.classList.toggle("active", button.dataset.page === page));
  document.querySelectorAll<HTMLElement>("[data-page-panel]").forEach((panel) =>
    panel.classList.toggle("active", panel.dataset.pagePanel === page));
  if (page === "dye") renderDye();
  if (page === "wardrobe") void loadWardrobe();
  if (page === "compose") schedulePreview("main");
}

function updateExportDialog(): void {
  const target = document.querySelector<HTMLInputElement>('input[name="export-target"]:checked')?.value as ExportTarget ?? "img";
  el("entry-path-field").classList.toggle("hidden", target !== "npk");
  el("confirm-export").textContent = exportActionLabel(target);
  const frameCount = visibleFrameCount(project);
  const blocked = blockingCanvasItems(project).length;
  el("export-summary").innerHTML = `
    <span>输出类型</span><b>${target === "img" ? "独立 IMG" : "单 IMG NPK"}</b>
    <span>IMG 数量</span><b>1</b>
    <span>输出帧</span><b>${frameCount}</b>
    <span>画布</span><b>${project.canvas ? `${project.canvas.width} × ${project.canvas.height}` : "未确定"}</b>
    <span>可见图层</span><b>${project.queue.filter((item) => item.visible).length}</b>
    <span>校验</span><b>${blocked ? `${blocked} 个阻断项` : frameCount ? "可导出" : "队列为空"}</b>`;
  el<HTMLButtonElement>("confirm-export").disabled = blocked > 0 || frameCount === 0;
}

async function chooseExportPath(): Promise<void> {
  const target = document.querySelector<HTMLInputElement>('input[name="export-target"]:checked')?.value as ExportTarget ?? "img";
  const path = await save({
    defaultPath: target === "img" ? "avatar_composed.img" : "avatar_composed.npk",
    filters: [{ name: target === "img" ? "DNF IMG" : "DNF NPK", extensions: [target] }],
  });
  if (path) el<HTMLInputElement>("export-path").value = path;
}

async function confirmExport(): Promise<void> {
  const target = document.querySelector<HTMLInputElement>('input[name="export-target"]:checked')?.value as ExportTarget ?? "img";
  const outputPath = el<HTMLInputElement>("export-path").value;
  if (!outputPath) {
    toast("请选择输出文件。", true);
    return;
  }
  setStatus("正在拼合、写入并回读验证…", "busy");
  try {
    const result = target === "img"
      ? await invoke<ExportResult>("export_img", { project, outputPath })
      : await invoke<ExportResult>("export_npk", {
          project,
          outputPath,
          entryPath: el<HTMLInputElement>("entry-path").value,
        });
    el<HTMLDialogElement>("export-dialog").close();
    setStatus(`导出验证通过：${result.outputPath}`);
    toast(`已生成 ${result.imgCount} 个 IMG · ${result.frameCount} 帧 · ${(result.size / 1024).toFixed(1)} KiB`);
  } catch (error) {
    setStatus(String(error), "error");
    toast(String(error), true);
  }
}

function attachEvents(): void {
  el("show-codec-notices").addEventListener("click", async () => {
    try {
      el("codec-text").textContent = await invoke<string>("codec_notices");
      el<HTMLDialogElement>("codec-dialog").showModal();
    } catch (error) {
      toast(String(error), true);
    }
  });
  document.querySelectorAll<HTMLButtonElement>(".page-tab").forEach((button) =>
    button.addEventListener("click", () => switchPage(button.dataset.page ?? "compose")));
  document.querySelectorAll<HTMLButtonElement>('[data-import="npk"]').forEach((button) => button.addEventListener("click", () => void importNpk()));
  document.querySelectorAll<HTMLButtonElement>('[data-import="img"]').forEach((button) => button.addEventListener("click", () => void importImg()));
  el("new-project").addEventListener("click", () => {
    if (dirty && !confirm("当前项目有未保存修改，仍要新建吗？")) return;
    project = createEmptyProject();
    resetSourceSessionState();
    selectedQueueId = "";
    selectedDyeInstance = "";
    invalidateDyeDraftContext();
    resetDyeColorBlockCache();
    currentFrame = 0;
    setDirty(false);
    renderAll();
    setStatus("已创建空工作台；未加载任何历史数据");
  });
  el("open-project").addEventListener("click", () => void openProject());
  el("save-to-wardrobe").addEventListener("click", () => void saveCurrentToWardrobe());
  el("asset-search").addEventListener("input", renderAssets);
  el("slot-filter").addEventListener("change", renderAssets);
  el("asset-list").addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const toggle = target.closest<HTMLElement>("[data-source-toggle]");
    if (toggle) {
      const key = toggle.dataset.sourceToggle ?? "";
      if (expandedNpkSourceKeys.has(key)) expandedNpkSourceKeys.delete(key);
      else expandedNpkSourceKeys.add(key);
      renderAssets();
      return;
    }
    const card = target.closest<HTMLElement>("[data-browser-key]");
    if (!card) return;
    const key = card.dataset.browserKey ?? "";
    const click = registerRepeatedClick(lastAssetClick, key, performance.now());
    lastAssetClick = click.next;
    if (click.repeated) {
      void addBrowserAssetToQueue(key);
      return;
    }
    void selectBrowserItem(key);
  });
  el("queue-list").addEventListener("click", (event) => {
    if (suppressQueueClick) {
      suppressQueueClick = false;
      return;
    }
    const node = (event.target as HTMLElement).closest<HTMLElement>("[data-queue-id]");
    if (!node) return;
    const instanceId = node.dataset.queueId ?? "";
    selectedQueueId = instanceId;
    const action = (event.target as HTMLElement).closest<HTMLElement>("[data-queue-action]")?.dataset.queueAction;
    const item = project.queue.find((entry) => entry.instanceId === instanceId);
    const before = project;
    if (action === "toggle" && item) project = updateQueueItem(project, instanceId, { visible: !item.visible });
    else if (action === "lock" && item) project = updateQueueItem(project, instanceId, { locked: !item.locked });
    else if (action === "remove") project = removeQueueItem(project, instanceId);
    if (action && project !== before) setDirty();
    else if (action && item?.locked && action !== "toggle" && action !== "lock") toast("图层已锁定，请先解锁。");
    renderAll();
  });
  el("queue-list").addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    const target = event.target as HTMLElement;
    const node = target.closest<HTMLElement>("[data-queue-id]");
    const instanceId = node?.dataset.queueId ?? "";
    const item = project.queue.find((entry) => entry.instanceId === instanceId);
    if (!node || !item || item.locked || target.closest("button")) return;
    queuePointerDrag = {
      pointerId: event.pointerId,
      draggedId: instanceId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      targetId: "",
      placement: "before",
    };
    el("queue-list").setPointerCapture(event.pointerId);
  });
  el("queue-list").addEventListener("pointermove", (event) => {
    const drag = queuePointerDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.active) {
      if (!pointerDragExceeded(
        drag.startX,
        drag.startY,
        event.clientX,
        event.clientY,
      )) return;
      drag.active = true;
      suppressQueueClick = true;
      el("file-drop-overlay").classList.add("hidden");
    }
    event.preventDefault();
    updateQueuePointerFeedback(event.clientX, event.clientY);
  });
  el("queue-list").addEventListener("pointerup", (event) => {
    const drag = queuePointerDrag;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const list = el("queue-list");
    if (!drag.active) {
      releaseQueuePointerDrag(list);
      return;
    }
    event.preventDefault();
    updateQueuePointerFeedback(event.clientX, event.clientY);
    const targetId = drag.targetId;
    const placement = drag.placement;
    const before = project;
    if (targetId) {
      project = reorderQueueItem(project, drag.draggedId, targetId, placement);
    }
    releaseQueuePointerDrag(list);
    window.setTimeout(() => {
      suppressQueueClick = false;
    }, 0);
    if (targetId && project === before) {
      toast("锁定图层不能被拖动或跨越。");
      return;
    }
    if (project !== before) {
      setDirty();
      renderAll();
    }
  });
  el("queue-list").addEventListener("pointercancel", (event) => {
    if (queuePointerDrag?.pointerId !== event.pointerId) return;
    releaseQueuePointerDrag(el("queue-list"));
    suppressQueueClick = false;
  });
  el("queue-list").addEventListener("lostpointercapture", () => {
    if (!queuePointerDrag) return;
    queuePointerDrag = null;
    suppressQueueClick = false;
    clearQueueDragStyles();
  });
  el("auto-arrange-queue").addEventListener("click", openAutomaticFashionOrder);
  el("clear-queue").addEventListener("click", () => {
    const removable = project.queue.filter((item) => !item.locked);
    if (!removable.length) {
      if (project.queue.length) toast("队列中的图层均已锁定。");
      return;
    }
    if (!confirm(`移除 ${removable.length} 个未锁定图层？源资源库不会被删除。`)) return;
    project = recomputeProjectCanvas({
      ...project,
      queue: project.queue.filter((item) => item.locked),
    });
    selectedQueueId = project.queue[0]?.instanceId ?? "";
    setDirty();
    renderAll();
  });
  el<HTMLInputElement>("frame-slider").addEventListener("input", (event) => {
    currentFrame = Number((event.target as HTMLInputElement).value);
    renderSummary();
    schedulePreview("main");
    if (currentPage === "dye") schedulePreview("dye");
  });
  el("previous-frame").addEventListener("click", () => {
    currentFrame = Math.max(0, currentFrame - 1); renderSummary(); schedulePreview("main");
  });
  el("next-frame").addEventListener("click", () => {
    currentFrame = Math.min(Math.max(0, visibleFrameCount(project) - 1), currentFrame + 1); renderSummary(); schedulePreview("main");
  });
  el<HTMLInputElement>("playback-interval").addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    playbackIntervalMs = normalizePlaybackInterval(input.value);
    input.value = String(playbackIntervalMs);
    toast(`播放间隔已设为 ${playbackIntervalMs}ms。`);
  });
  el("toggle-play").addEventListener("click", () => {
    if (previewPlayback.isRunning()) {
      previewPlayback.stop();
      el("toggle-play").textContent = "▶";
      return;
    }
    el("toggle-play").textContent = "❚❚";
    previewPlayback.start();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-dye-scope]").forEach((button) =>
    button.addEventListener("click", () => {
      dyeScope = button.dataset.dyeScope as DyeScope;
      invalidateDyeDraftContext();
      renderDye();
    }));
  el("dye-target-list").addEventListener("click", (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-dye-target]");
    if (!target) return;
    selectedDyeInstance = target.dataset.dyeTarget ?? "";
    invalidateDyeDraftContext();
    renderDye();
  });
  el("dye-preset-grid").addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-dye-preset]");
    if (!button) return;
    if (button.dataset.dyePreset === "original") {
      dyeDraft = null;
      dyeDraftDirty = true;
      renderDye();
      return;
    }
    const channels = button.dataset.rgb?.split(",").map(Number);
    if (!channels || channels.length !== 3) return;
    updateDyeDraft({
      color: [channels[0], channels[1], channels[2]],
      strength: 1,
    }, true);
  });
  el<HTMLInputElement>("dye-color").addEventListener("input", (event) => {
    const rgb = hexToRgb((event.target as HTMLInputElement).value);
    if (rgb) updateDyeDraft({ color: rgb }, true);
  });
  const bindDyeNumber = (
    id: string,
    key: keyof Pick<DyeRecipe, "strength" | "brightness" | "hue" | "saturation" | "lightness" | "contrast">,
    divisor = 1,
    activateColor = false,
  ) => {
    el<HTMLInputElement>(id).addEventListener("input", (event) => {
      const value = Number((event.target as HTMLInputElement).value) / divisor;
      updateDyeDraft({ [key]: value } as Partial<DyeRecipe>, activateColor);
    });
  };
  bindDyeNumber("dye-strength", "strength", 100, true);
  bindDyeNumber("dye-brightness", "brightness");
  bindDyeNumber("dye-hue", "hue");
  bindDyeNumber("dye-saturation", "saturation");
  bindDyeNumber("dye-lightness", "lightness");
  bindDyeNumber("dye-contrast", "contrast");
  el<HTMLInputElement>("dye-preserve-luminance").addEventListener("change", (event) => {
    updateDyeDraft({ preserveLuminance: (event.target as HTMLInputElement).checked });
  });
  el("dye-linear-dodge").addEventListener("click", () => {
    const recipe = cloneDye(dyeDraft) ?? { ...defaultDyeRecipe(), strength: 0 };
    updateDyeDraft({ linearDodge: !recipe.linearDodge });
  });
  el("dye-color-block-list").addEventListener("click", (event) => {
    const block = (event.target as HTMLElement).closest<HTMLElement>("[data-dye-block]");
    if (!block) return;
    selectedDyeBlockKey = block.dataset.dyeBlock ?? "";
    renderDyeColorBlocks();
  });
  el<HTMLInputElement>("dye-block-color").addEventListener("input", (event) => {
    const rgb = hexToRgb((event.target as HTMLInputElement).value);
    if (rgb) updateSelectedDyeBlockTarget({ rgb });
  });
  el<HTMLInputElement>("dye-block-alpha").addEventListener("input", (event) => {
    updateSelectedDyeBlockTarget({ alpha: Number((event.target as HTMLInputElement).value) });
  });
  el("dye-block-transparent").addEventListener("click", () => {
    updateSelectedDyeBlockTarget({ alpha: 0 });
  });
  el("dye-block-restore").addEventListener("click", restoreSelectedDyeBlock);
  el<HTMLInputElement>("dye-frame-slider").addEventListener("input", (event) => {
    currentFrame = Number((event.target as HTMLInputElement).value);
    renderSummary();
    renderDyeFrameControls();
    schedulePreview("dye");
  });
  el("dye-previous-frame").addEventListener("click", () => {
    currentFrame = Math.max(0, currentFrame - 1);
    renderSummary();
    renderDyeFrameControls();
    schedulePreview("dye");
  });
  el("dye-next-frame").addEventListener("click", () => {
    currentFrame = Math.min(Math.max(0, visibleFrameCount(project) - 1), currentFrame + 1);
    renderSummary();
    renderDyeFrameControls();
    schedulePreview("dye");
  });
  el("apply-dye").addEventListener("click", () => {
    const affected = new Set(affectedDyeItems().map((item) => item.instanceId));
    if (!affected.size || !dyeDraftDirty) return;
    const dye = recipeHasEffect(dyeDraft) ? cloneDye(dyeDraft) : null;
    project = {
      ...project,
      queue: project.queue.map((item) =>
        affected.has(item.instanceId) ? { ...item, dye: cloneDye(dye) } : item),
    };
    invalidateDyeDraftContext();
    setDirty();
    renderAll();
    toast(`染色已应用到 ${affected.size} 个 IMG。`);
  });
  el("reset-dye").addEventListener("click", () => {
    if (!affectedDyeItems().length) return;
    dyeDraft = null;
    dyeDraftDirty = true;
    renderDye();
    toast("已在预览中恢复原色；点击“应用染色”后写入项目。");
  });
  el("wardrobe-search").addEventListener("input", renderWardrobe);
  el("wardrobe-group-list").addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-group]");
    if (!button) return;
    wardrobeGroup = button.dataset.group ?? "all";
    renderWardrobe();
  });
  el("wardrobe-list").addEventListener("click", (event) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>("[data-wardrobe-id]");
    if (!card) return;
    selectedWardrobeId = card.dataset.wardrobeId ?? "";
    renderWardrobe();
  });
  el("save-wardrobe").addEventListener("click", () => void saveCurrentToWardrobe());
  el("restore-wardrobe").addEventListener("click", () => {
    const card = wardrobeStore.cards.find((entry) => entry.id === selectedWardrobeId);
    if (!card) return;
    project = recomputeProjectCanvas(structuredClone(card.project));
    resetSourceSessionState();
    selectedQueueId = project.queue[0]?.instanceId ?? "";
    selectedDyeInstance = selectedQueueId;
    invalidateDyeDraftContext();
    resetDyeColorBlockCache();
    currentFrame = 0;
    setDirty();
    renderAll();
    switchPage("compose");
    toast(`已恢复“${card.name}”。`);
  });
  el("favorite-wardrobe").addEventListener("click", async () => {
    const card = wardrobeStore.cards.find((entry) => entry.id === selectedWardrobeId);
    if (!card) return;
    try {
      wardrobeStore = await invoke<WardrobeStore>("wardrobe_save", {
        card: { ...card, favorite: !card.favorite },
      });
      renderWardrobe();
      toast(card.favorite ? "已取消收藏。" : "已收藏方案。");
    } catch (error) {
      setStatus(String(error), "error");
    }
  });
  el("rename-wardrobe").addEventListener("click", async () => {
    const card = wardrobeStore.cards.find((entry) => entry.id === selectedWardrobeId);
    if (!card) return;
    const name = prompt("方案名称", card.name);
    if (name === null || !name.trim()) return;
    const group = prompt("分组", card.group);
    if (group === null) return;
    const note = prompt("备注", card.note);
    if (note === null) return;
    try {
      wardrobeStore = await invoke<WardrobeStore>("wardrobe_save", {
        card: {
          ...card,
          name: name.trim(),
          group: group.trim() || "未分组",
          note,
        },
      });
      renderWardrobe();
      toast("方案信息已更新。");
    } catch (error) {
      setStatus(String(error), "error");
    }
  });
  el("delete-wardrobe").addEventListener("click", async () => {
    const card = wardrobeStore.cards.find((entry) => entry.id === selectedWardrobeId);
    if (!card || !confirm(`删除橱窗卡片“${card.name}”？源文件不会被删除。`)) return;
    try {
      wardrobeStore = await invoke<WardrobeStore>("wardrobe_delete", { cardId: card.id });
      selectedWardrobeId = wardrobeStore.cards[0]?.id ?? "";
      renderWardrobe();
    } catch (error) { setStatus(String(error), "error"); }
  });
  document.querySelectorAll<HTMLButtonElement>("[data-open-export]").forEach((button) =>
    button.addEventListener("click", () => {
      updateExportDialog();
      el<HTMLDialogElement>("export-dialog").showModal();
    }));
  document.querySelectorAll<HTMLButtonElement>("[data-close-export]").forEach((button) =>
    button.addEventListener("click", () => el<HTMLDialogElement>("export-dialog").close()));
  document.querySelectorAll<HTMLButtonElement>("[data-close-auto-arrange]").forEach((button) =>
    button.addEventListener("click", () => {
      pendingFashionLayerChoices = [];
      el<HTMLDialogElement>("auto-arrange-dialog").close();
    }));
  el("confirm-auto-arrange").addEventListener("click", confirmAutomaticFashionOrder);
  document.querySelectorAll<HTMLInputElement>('input[name="export-target"]').forEach((radio) =>
    radio.addEventListener("change", updateExportDialog));
  el("pick-export-path").addEventListener("click", () => void chooseExportPath());
  el("confirm-export").addEventListener("click", () => void confirmExport());
}

attachEvents();
void attachDesktopImportEvents().catch((error) => {
  setStatus(`文件拖放监听初始化失败：${String(error)}`, "error");
});
renderAll();
setDirty(false);
setStatus("空工作台；不会自动加载历史数据");
