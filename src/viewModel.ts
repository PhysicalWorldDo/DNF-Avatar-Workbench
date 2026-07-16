export type CanvasSize = { width: number; height: number };

export type SourceKind =
  | { type: "standaloneImg"; path: string }
  | { type: "npkEntry"; npkPath: string; entryIndex: number; logicalPath: string };

export type Asset = {
  id: string;
  displayName: string;
  logicalPath: string;
  slot: string;
  kind: SourceKind;
  frameCount: number;
  canvas: CanvasSize;
  version: number;
};

export type DyeColorOverride = {
  source: [number, number, number, number];
  target: [number, number, number, number];
};

export type DyeRecipe = {
  color: [number, number, number];
  strength: number;
  brightness: number;
  hue: number;
  saturation: number;
  lightness: number;
  contrast: number;
  preserveLuminance: boolean;
  exactOverrides: DyeColorOverride[];
};

export type QueueItem = {
  instanceId: string;
  assetId: string;
  visible: boolean;
  locked: boolean;
  slot: string;
  offsetX: number;
  offsetY: number;
  framePolicy: "transparentAfterEnd" | "holdLast" | "loop";
  dye: DyeRecipe | null;
};

export type Project = {
  schemaVersion: number;
  projectId: string;
  projectName: string;
  assets: Asset[];
  queue: QueueItem[];
  canvas: CanvasSize | null;
};

export type ExportTarget = "img" | "npk";

export type BrowserSourceItem = {
  sourceType: "NPK" | "IMG";
  npkPath?: string;
};

export type NpkBrowserGroup<T> = {
  key: string;
  npkPath: string;
  items: T[];
};

export type ClassifiedImportPaths = {
  npkPaths: string[];
  imgPaths: string[];
  unsupportedPaths: string[];
};

export type RepeatedClickState = { key: string; at: number } | null;

export function normalizeNpkSourcePath(path: string): string {
  return path.trim().replaceAll("\\", "/").toLowerCase();
}

export function groupBrowserItemsByNpk<T extends BrowserSourceItem>(
  items: T[],
): { standaloneItems: T[]; npkGroups: Array<NpkBrowserGroup<T>> } {
  const standaloneItems: T[] = [];
  const groups = new Map<string, NpkBrowserGroup<T>>();

  for (const item of items) {
    if (item.sourceType !== "NPK" || !item.npkPath) {
      standaloneItems.push(item);
      continue;
    }
    const key = normalizeNpkSourcePath(item.npkPath);
    const existing = groups.get(key);
    if (existing) {
      existing.items.push(item);
    } else {
      groups.set(key, {
        key,
        npkPath: item.npkPath,
        items: [item],
      });
    }
  }

  return {
    standaloneItems,
    npkGroups: [...groups.values()],
  };
}

export function classifyImportPaths(paths: string[]): ClassifiedImportPaths {
  const result: ClassifiedImportPaths = {
    npkPaths: [],
    imgPaths: [],
    unsupportedPaths: [],
  };
  const seen = new Set<string>();
  for (const path of paths) {
    const normalized = path.trim().replaceAll("\\", "/").toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    if (normalized.endsWith(".npk")) result.npkPaths.push(path);
    else if (normalized.endsWith(".img")) result.imgPaths.push(path);
    else result.unsupportedPaths.push(path);
  }
  return result;
}

export function hasSupportedImportPaths(paths: string[]): boolean {
  const classified = classifyImportPaths(paths);
  return classified.npkPaths.length > 0 || classified.imgPaths.length > 0;
}

export function registerRepeatedClick(
  previous: RepeatedClickState,
  key: string,
  at: number,
  threshold = 500,
): { repeated: boolean; next: RepeatedClickState } {
  const elapsed = previous?.key === key ? at - previous.at : Number.POSITIVE_INFINITY;
  const repeated = elapsed >= 0 && elapsed <= Math.max(0, threshold);
  return {
    repeated,
    next: repeated ? null : { key, at },
  };
}

export function pointerDragExceeded(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  threshold = 4,
): boolean {
  const minimum = Math.max(0, threshold);
  const deltaX = currentX - startX;
  const deltaY = currentY - startY;
  return deltaX * deltaX + deltaY * deltaY >= minimum * minimum;
}

export function queueDropPlacement(
  pointerY: number,
  targetTop: number,
  targetHeight: number,
): "before" | "after" {
  return pointerY < targetTop + Math.max(0, targetHeight) / 2 ? "before" : "after";
}

export function createEmptyProject(): Project {
  return {
    schemaVersion: 1,
    projectId: makeId("project"),
    projectName: "未命名拼合",
    assets: [],
    queue: [],
    canvas: null,
  };
}

export function defaultDyeRecipe(): DyeRecipe {
  return {
    color: [45, 212, 191],
    strength: 1,
    brightness: 0,
    hue: 0,
    saturation: 0,
    lightness: 0,
    contrast: 0,
    preserveLuminance: true,
    exactOverrides: [],
  };
}

export function setDyeColorOverride(
  recipe: DyeRecipe,
  source: [number, number, number, number],
  target: [number, number, number, number],
): DyeRecipe {
  const sameSource = (override: DyeColorOverride) =>
    override.source.every((channel, index) => channel === source[index]);
  const existing = recipe.exactOverrides.findIndex(sameSource);
  const exactOverrides = recipe.exactOverrides.map((override) => ({
    source: [...override.source] as DyeColorOverride["source"],
    target: [...override.target] as DyeColorOverride["target"],
  }));
  const next = {
    source: [...source] as DyeColorOverride["source"],
    target: [...target] as DyeColorOverride["target"],
  };
  if (existing >= 0) exactOverrides[existing] = next;
  else exactOverrides.push(next);
  return { ...recipe, exactOverrides };
}

export function clearDyeColorOverride(
  recipe: DyeRecipe,
  source: [number, number, number, number],
): DyeRecipe {
  return {
    ...recipe,
    exactOverrides: recipe.exactOverrides.filter((override) =>
      !override.source.every((channel, index) => channel === source[index])),
  };
}

export function addAssetToLibrary(project: Project, asset: Asset): Project {
  const existing = project.assets.findIndex((entry) => entry.id === asset.id);
  const assets = [...project.assets];
  if (existing >= 0) assets[existing] = asset;
  else assets.push(asset);
  return recomputeProjectCanvas({ ...project, assets });
}

export function addAssetToQueue(project: Project, assetId: string): Project {
  if (project.queue.some((item) => item.assetId === assetId)) return project;
  const asset = project.assets.find((entry) => entry.id === assetId);
  if (!asset) return project;
  const item: QueueItem = {
    instanceId: makeId("layer"),
    assetId,
    visible: true,
    locked: false,
    slot: asset.slot,
    offsetX: 0,
    offsetY: 0,
    framePolicy: "transparentAfterEnd",
    dye: null,
  };
  return recomputeProjectCanvas({ ...project, queue: [item, ...project.queue] });
}

export function moveQueueItem(
  project: Project,
  instanceId: string,
  direction: "up" | "down",
): Project {
  const index = project.queue.findIndex((item) => item.instanceId === instanceId);
  if (index < 0) return project;
  if (project.queue[index].locked) return project;
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= project.queue.length) return project;
  if (project.queue[target].locked) return project;
  const queue = [...project.queue];
  [queue[index], queue[target]] = [queue[target], queue[index]];
  return { ...project, queue };
}

export function reorderQueueItem(
  project: Project,
  draggedId: string,
  targetId: string,
  placement: "before" | "after",
): Project {
  const sourceIndex = project.queue.findIndex((item) => item.instanceId === draggedId);
  const targetIndex = project.queue.findIndex((item) => item.instanceId === targetId);
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return project;

  const first = Math.min(sourceIndex, targetIndex);
  const last = Math.max(sourceIndex, targetIndex);
  if (project.queue.slice(first, last + 1).some((item) => item.locked)) return project;

  const queue = [...project.queue];
  const [dragged] = queue.splice(sourceIndex, 1);
  const remainingTargetIndex = queue.findIndex((item) => item.instanceId === targetId);
  const insertIndex = remainingTargetIndex + (placement === "after" ? 1 : 0);
  queue.splice(insertIndex, 0, dragged);
  if (queue.every((item, index) => item === project.queue[index])) return project;
  return { ...project, queue };
}

export function removeQueueItem(project: Project, instanceId: string): Project {
  const item = project.queue.find((entry) => entry.instanceId === instanceId);
  if (!item || item.locked) return project;
  return recomputeProjectCanvas({
    ...project,
    queue: project.queue.filter((item) => item.instanceId !== instanceId),
  });
}

export function updateQueueItem(
  project: Project,
  instanceId: string,
  update: Partial<QueueItem>,
): Project {
  const current = project.queue.find((item) => item.instanceId === instanceId);
  if (!current) return project;
  const safeLockedUpdate = Object.keys(update).every(
    (key) => key === "locked" || key === "visible",
  );
  if (current.locked && !safeLockedUpdate) return project;
  return recomputeProjectCanvas({
    ...project,
    queue: project.queue.map((item) =>
      item.instanceId === instanceId ? { ...item, ...update, instanceId: item.instanceId } : item,
    ),
  });
}

export function recomputeProjectCanvas(project: Project): Project {
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]));
  let width = 0;
  let height = 0;
  for (const item of project.queue) {
    const asset = assets.get(item.assetId);
    if (!asset) continue;
    width = Math.max(width, asset.canvas.width);
    height = Math.max(height, asset.canvas.height);
  }
  return {
    ...project,
    canvas: width > 0 && height > 0 ? { width, height } : null,
  };
}

export function exportActionLabel(target: ExportTarget): string {
  return target === "img" ? "导出一个 IMG" : "导出单 IMG NPK";
}

export function visibleFrameCount(project: Project): number {
  const assetMap = new Map(project.assets.map((asset) => [asset.id, asset]));
  return project.queue
    .filter((item) => item.visible)
    .reduce((maximum, item) => Math.max(maximum, assetMap.get(item.assetId)?.frameCount ?? 0), 0);
}

export function blockingCanvasItems(project: Project): QueueItem[] {
  const canvas = project.canvas;
  if (!canvas) return [];
  const assetMap = new Map(project.assets.map((asset) => [asset.id, asset]));
  return project.queue.filter((item) => {
    if (!item.visible) return false;
    const asset = assetMap.get(item.assetId);
    return (
      !asset ||
      asset.canvas.width > canvas.width ||
      asset.canvas.height > canvas.height
    );
  });
}

export function frameRangeLabel(currentFrame: number, frameCount: number): string {
  if (frameCount <= 0) return "0 / 0";
  const maximum = Math.max(0, frameCount - 1);
  return `${Math.max(0, Math.min(currentFrame, maximum))} / ${maximum}`;
}

export function wardrobeGroupOptions(cards: Array<{ group: string }>): string[] {
  return [...new Set(cards.map((card) => card.group.trim()).filter(Boolean))]
    .sort();
}

function makeId(prefix: string): string {
  const random =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}
