import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as viewModelModule from "./viewModel.ts";
import {
  addAssetToLibrary,
  addAssetToQueue,
  classifyImportPaths,
  createEmptyProject,
  defaultDyeRecipe,
  exportActionLabel,
  frameRangeLabel,
  groupBrowserItemsByNpk,
  moveQueueItem,
  recomputeProjectCanvas,
  removeQueueItem,
  reorderQueueItem,
  setDyeColorOverride,
  updateQueueItem,
  wardrobeGroupOptions,
  type Asset,
  type Project,
  type QueueItem,
} from "./viewModel.ts";

type ClickState = { key: string; at: number } | null;
type ClickResult = { repeated: boolean; next: ClickState };
type RegisterRepeatedClick = (
  previous: ClickState,
  key: string,
  at: number,
  threshold?: number,
) => ClickResult;
type PointerDragExceeded = (
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  threshold?: number,
) => boolean;
type QueueDropPlacement = (
  pointerY: number,
  targetTop: number,
  targetHeight: number,
) => "before" | "after";
type HasSupportedImportPaths = (paths: string[]) => boolean;
type FashionLayerMatch = {
  tag: string;
  values: readonly number[];
  defaultOrder: number;
  maskNumber: number | null;
  familyPath: string;
};
type ResolveFashionLayer = (path: string) => FashionLayerMatch | null;
type FashionLayerChoice = {
  key: string;
  tag: string;
  values: readonly number[];
  defaultValue: number;
  displayName: string;
};
type FashionLayerChoicesForQueue = (project: Project) => FashionLayerChoice[];
type AutoArrangeFashionQueue = (
  project: Project,
  selectedOrders?: Readonly<Record<string, number>>,
) => {
  project: Project;
  recognizedCount: number;
  unrecognizedCount: number;
  lockedCount: number;
  changed: boolean;
};

const canvas = { width: 500, height: 500 };
const coat: Asset = {
  id: "coat",
  displayName: "coat.img",
  logicalPath: "sprite/avatar/coat.img",
  slot: "上衣",
  kind: { type: "standaloneImg", path: "C:\\coat.img" },
  frameCount: 180,
  canvas,
  version: 2,
};

{
  const project = createEmptyProject();
  assert.equal(project.projectName, "未命名拼合");
  assert.deepEqual(project.assets, []);
  assert.deepEqual(project.queue, []);
  assert.equal(project.canvas, null);
}

{
  const project = addAssetToLibrary(createEmptyProject(), coat);
  assert.equal(project.canvas, null);
  const queued = addAssetToQueue(project, "coat");
  assert.deepEqual(queued.canvas, canvas);
  assert.equal(queued.queue[0].assetId, "coat");
  assert.equal(queued.queue[0].slot, "上衣");
  assert.equal(addAssetToQueue(queued, "coat").queue.length, 1);
}

{
  let project = addAssetToLibrary(createEmptyProject(), {
    ...coat,
    id: "wide",
    canvas: { width: 629, height: 258 },
  });
  project = addAssetToLibrary(project, {
    ...coat,
    id: "tall",
    canvas: { width: 451, height: 451 },
  });
  project = addAssetToQueue(project, "wide");
  project = addAssetToQueue(project, "tall");
  assert.deepEqual(project.canvas, { width: 629, height: 451 });

  project = removeQueueItem(project, project.queue.find((item) => item.assetId === "wide")!.instanceId);
  assert.deepEqual(project.canvas, { width: 451, height: 451 });
  assert.deepEqual(recomputeProjectCanvas({ ...project, queue: [] }).canvas, null);
}

{
  let project = addAssetToLibrary(createEmptyProject(), coat);
  project = addAssetToLibrary(project, { ...coat, id: "hair", displayName: "hair.img", slot: "头发" });
  project = addAssetToQueue(project, "coat");
  project = addAssetToQueue(project, "hair");
  assert.deepEqual(project.queue.map((item) => item.assetId), ["hair", "coat"]);
  project = moveQueueItem(project, project.queue[1].instanceId, "up");
  assert.deepEqual(project.queue.map((item) => item.assetId), ["coat", "hair"]);
}

{
  let project = addAssetToLibrary(createEmptyProject(), coat);
  project = addAssetToLibrary(project, { ...coat, id: "hair", displayName: "hair.img" });
  project = addAssetToLibrary(project, { ...coat, id: "cap", displayName: "cap.img" });
  project = addAssetToQueue(project, "coat");
  project = addAssetToQueue(project, "hair");
  project = addAssetToQueue(project, "cap");
  const byAsset = new Map(project.queue.map((item) => [item.assetId, item.instanceId]));

  project = reorderQueueItem(project, byAsset.get("coat")!, byAsset.get("cap")!, "before");
  assert.deepEqual(project.queue.map((item) => item.assetId), ["coat", "cap", "hair"]);

  project = reorderQueueItem(project, byAsset.get("coat")!, byAsset.get("hair")!, "after");
  assert.deepEqual(project.queue.map((item) => item.assetId), ["cap", "hair", "coat"]);
}

{
  let project = addAssetToLibrary(createEmptyProject(), coat);
  project = addAssetToLibrary(project, { ...coat, id: "hair", displayName: "hair.img" });
  project = addAssetToLibrary(project, { ...coat, id: "cap", displayName: "cap.img" });
  project = addAssetToQueue(project, "coat");
  project = addAssetToQueue(project, "hair");
  project = addAssetToQueue(project, "cap");
  const lockedId = project.queue[1].instanceId;
  project = updateQueueItem(project, lockedId, { locked: true });

  assert.equal(
    reorderQueueItem(
      project,
      project.queue[2].instanceId,
      project.queue[0].instanceId,
      "before",
    ),
    project,
  );
}

{
  let project = addAssetToLibrary(createEmptyProject(), coat);
  project = addAssetToQueue(project, "coat");
  const instanceId = project.queue[0].instanceId;
  project = updateQueueItem(project, instanceId, { locked: true });

  assert.equal(updateQueueItem(project, instanceId, { offsetX: 12 }), project);
  assert.equal(removeQueueItem(project, instanceId), project);

  project = updateQueueItem(project, instanceId, { locked: false });
  assert.equal(project.queue[0].locked, false);
  assert.equal(removeQueueItem(project, instanceId).queue.length, 0);
}

assert.equal(exportActionLabel("img"), "导出一个 IMG");
assert.equal(exportActionLabel("npk"), "导出单 IMG NPK");
assert.equal(frameRangeLabel(0, 16), "0 / 15");
assert.equal(frameRangeLabel(15, 16), "15 / 15");
assert.equal(frameRangeLabel(0, 0), "0 / 0");
assert.deepEqual(
  wardrobeGroupOptions([
    { group: "测试方案" },
    { group: "常用搭配" },
    { group: "测试方案" },
    { group: "  " },
  ]),
  ["常用搭配", "测试方案"],
);

{
  const grouped = groupBrowserItemsByNpk([
    {
      key: "first-a",
      sourceType: "NPK" as const,
      npkPath: "E:\\NPK\\first.npk",
    },
    {
      key: "second-a",
      sourceType: "NPK" as const,
      npkPath: "E:\\NPK\\second.npk",
    },
    {
      key: "first-b",
      sourceType: "NPK" as const,
      npkPath: "e:/npk/FIRST.npk",
    },
    {
      key: "standalone",
      sourceType: "IMG" as const,
    },
  ]);

  assert.deepEqual(grouped.standaloneItems.map((item) => item.key), ["standalone"]);
  assert.equal(grouped.npkGroups.length, 2);
  assert.deepEqual(grouped.npkGroups[0].items.map((item) => item.key), [
    "first-a",
    "first-b",
  ]);
  assert.deepEqual(grouped.npkGroups[1].items.map((item) => item.key), ["second-a"]);
}

assert.deepEqual(
  classifyImportPaths([
    "E:\\packs\\one.npk",
    "E:/packs/TWO.NPK",
    "E:\\imgs\\coat.img",
    "e:/imgs/COAT.img",
    "E:\\notes.txt",
  ]),
  {
    npkPaths: ["E:\\packs\\one.npk", "E:/packs/TWO.NPK"],
    imgPaths: ["E:\\imgs\\coat.img"],
    unsupportedPaths: ["E:\\notes.txt"],
  },
);

{
  const registerRepeatedClick = Reflect.get(
    viewModelModule,
    "registerRepeatedClick",
  ) as RegisterRepeatedClick | undefined;
  assert.equal(
    typeof registerRepeatedClick,
    "function",
    "repeated asset clicks must survive resource-card DOM replacement",
  );
  if (registerRepeatedClick) {
    const first = registerRepeatedClick(null, "asset:coat", 1_000);
    assert.equal(first.repeated, false);
    const second = registerRepeatedClick(first.next, "asset:coat", 1_350);
    assert.equal(second.repeated, true);
    assert.equal(second.next, null);
    assert.equal(
      registerRepeatedClick(first.next, "asset:hair", 1_350).repeated,
      false,
    );
    assert.equal(
      registerRepeatedClick(first.next, "asset:coat", 1_700).repeated,
      false,
    );
  }
}

{
  const pointerDragExceeded = Reflect.get(
    viewModelModule,
    "pointerDragExceeded",
  ) as PointerDragExceeded | undefined;
  const queueDropPlacement = Reflect.get(
    viewModelModule,
    "queueDropPlacement",
  ) as QueueDropPlacement | undefined;
  assert.equal(
    typeof pointerDragExceeded,
    "function",
    "queue sorting must use pointer movement instead of HTML5 draggable",
  );
  assert.equal(typeof queueDropPlacement, "function");
  if (pointerDragExceeded && queueDropPlacement) {
    assert.equal(pointerDragExceeded(0, 0, 2, 2), false);
    assert.equal(pointerDragExceeded(0, 0, 3, 4), true);
    assert.equal(queueDropPlacement(119, 100, 40), "before");
    assert.equal(queueDropPlacement(120, 100, 40), "after");
  }
}

{
  const hasSupportedImportPaths = Reflect.get(
    viewModelModule,
    "hasSupportedImportPaths",
  ) as HasSupportedImportPaths | undefined;
  assert.equal(typeof hasSupportedImportPaths, "function");
  if (hasSupportedImportPaths) {
    assert.equal(hasSupportedImportPaths(["E:\\packs\\avatar.npk"]), true);
    assert.equal(hasSupportedImportPaths(["E:\\imgs\\coat.IMG"]), true);
    assert.equal(hasSupportedImportPaths(["E:\\notes.txt"]), false);
    assert.equal(hasSupportedImportPaths([]), false);
  }
}

{
  const recipe = defaultDyeRecipe();
  assert.equal(recipe.preserveLuminance, true);
  assert.equal(recipe.linearDodge, false);
  assert.deepEqual(recipe.exactOverrides, []);

  const transparent = setDyeColorOverride(
    recipe,
    [10, 20, 30, 255],
    [80, 70, 60, 0],
  );
  assert.deepEqual(transparent.exactOverrides, [{
    source: [10, 20, 30, 255],
    target: [80, 70, 60, 0],
  }]);
}

{
  const fashionLayerOrder = Reflect.get(
    viewModelModule,
    "FASHION_LAYER_ORDER",
  ) as Readonly<Record<string, readonly number[]>> | undefined;
  const resolveFashionLayer = Reflect.get(
    viewModelModule,
    "resolveFashionLayer",
  ) as ResolveFashionLayer | undefined;
  assert.ok(fashionLayerOrder, "the confirmed TXT layer table must be bundled");
  assert.equal(typeof resolveFashionLayer, "function");

  if (fashionLayerOrder && resolveFashionLayer) {
    const source = readFileSync(
      new URL("../docs/dnf_avatar_fashion_layer_order_2026-07-09.txt", import.meta.url),
      "utf8",
    );
    const expected = Object.fromEntries(
      [...source.matchAll(/^\[([^\]]+)\] = ([^\r\n]+)$/gm)].map((match) => [
        match[1],
        match[2].split(",").map((value) => Number(value.trim())),
      ]),
    );
    assert.deepEqual(fashionLayerOrder, expected);
    assert.equal(Object.keys(fashionLayerOrder).length, 127);
    assert.ok(!Object.keys(fashionLayerOrder).some((tag) =>
      tag.startsWith("cinematic_character_layer_")));

    assert.deepEqual(
      resolveFashionLayer("Character/swordman/Equipment/Avatar/coat/sm_coat5300a_mask2.img"),
      {
        tag: "coat_a",
        values: [1800, 1899],
        defaultOrder: 1800,
        maskNumber: 2,
        familyPath: "character/swordman/equipment/avatar/coat/sm_coat5300a.img",
      },
    );
    assert.equal(
      resolveFashionLayer("Character/swordman/Equipment/Avatar/belt/sm_belt0400c1.img")?.tag,
      "belt_c1",
    );
    assert.equal(
      resolveFashionLayer("Character/gunner/Equipment/Avatar/hair/gn_hair3300d.img")
        ?.defaultOrder,
      400,
    );
    assert.equal(
      resolveFashionLayer("Character/swordman/Equipment/Weapon/katana/sm_katana0000b.img")?.tag,
      "katanab",
    );
    assert.equal(resolveFashionLayer("sprite/effect/not-an-avatar.img"), null);
  }
}

{
  const fashionLayerChoicesForQueue = Reflect.get(
    viewModelModule,
    "fashionLayerChoicesForQueue",
  ) as FashionLayerChoicesForQueue | undefined;
  const autoArrangeFashionQueue = Reflect.get(
    viewModelModule,
    "autoArrangeFashionQueue",
  ) as AutoArrangeFashionQueue | undefined;
  assert.equal(
    typeof fashionLayerChoicesForQueue,
    "function",
    "multi-value fashion layers must be presented for user selection",
  );
  assert.equal(
    typeof autoArrangeFashionQueue,
    "function",
    "automatic compose must reorder the current queue only",
  );
  if (fashionLayerChoicesForQueue && autoArrangeFashionQueue) {
    const makeAsset = (id: string, path: string): Asset => ({
      ...coat,
      id,
      displayName: path.split("/").pop() ?? path,
      logicalPath: path,
      kind: { type: "standaloneImg", path: `E:\\avatar\\${path.split("/").pop()}` },
    });
    const assets = [
      makeAsset("unknown", "sprite/effect/not-an-avatar.img"),
      makeAsset("coat-base", "Character/swordman/Equipment/Avatar/coat/sm_coat5300a.img"),
      makeAsset("cap", "Character/swordman/Equipment/Avatar/cap/sm_cap1000a.img"),
      makeAsset("coat-mask1", "Character/swordman/Equipment/Avatar/coat/sm_coat5300a_mask1.img"),
      makeAsset("shoes", "Character/swordman/Equipment/Avatar/shoes/sm_shoes1000b.img"),
      makeAsset("coat-mask2", "Character/swordman/Equipment/Avatar/coat/sm_coat5300a_mask2.img"),
      makeAsset("hair", "Character/swordman/Equipment/Avatar/hair/sm_hair1000a.img"),
    ];
    const makeQueueItem = (assetId: string): QueueItem => ({
      instanceId: `queue-${assetId}`,
      assetId,
      visible: true,
      locked: false,
      slot: "test",
      offsetX: assetId === "hair" ? 7 : 0,
      offsetY: 0,
      framePolicy: "transparentAfterEnd",
      dye: assetId === "hair" ? defaultDyeRecipe() : null,
    });
    const queue = [
      "unknown",
      "coat-base",
      "cap",
      "coat-mask1",
      "shoes",
      "coat-mask2",
      "hair",
    ].map(makeQueueItem);
    const project: Project = {
      ...createEmptyProject(),
      assets,
      queue,
      canvas,
    };

    const choices = fashionLayerChoicesForQueue(project);
    assert.equal(choices.length, 2);
    const capChoice = choices.find((choice) => choice.tag === "cap_a");
    const coatChoice = choices.find((choice) => choice.tag === "coat_a");
    assert.deepEqual(capChoice?.values, [300, 700, 2100, 2500]);
    assert.equal(capChoice?.defaultValue, 300);
    assert.equal(coatChoice?.defaultValue, 1800);
    assert.equal(
      choices.filter((choice) => choice.tag === "coat_a").length,
      1,
      "base IMG and mask IMGs must share one layer choice",
    );

    const defaultResult = autoArrangeFashionQueue(project);
    assert.deepEqual(
      defaultResult.project.queue.map((item) => item.assetId),
      ["hair", "coat-mask2", "coat-mask1", "coat-base", "shoes", "cap", "unknown"],
    );

    assert.ok(capChoice);
    assert.ok(coatChoice);
    const result = autoArrangeFashionQueue(project, {
      [capChoice!.key]: 2500,
      [coatChoice!.key]: 1899,
    });
    assert.deepEqual(
      result.project.queue.map((item) => item.assetId),
      ["cap", "hair", "coat-mask2", "coat-mask1", "coat-base", "shoes", "unknown"],
    );
    assert.equal(result.recognizedCount, 6);
    assert.equal(result.unrecognizedCount, 1);
    assert.equal(result.lockedCount, 0);
    assert.equal(result.changed, true);
    assert.strictEqual(
      result.project.queue.find((item) => item.assetId === "hair"),
      queue.find((item) => item.assetId === "hair"),
      "reordering must preserve dye, offsets, visibility, lock state, and frame policy",
    );

    const alreadySorted = autoArrangeFashionQueue(result.project, {
      [capChoice!.key]: 2500,
      [coatChoice!.key]: 1899,
    });
    assert.equal(alreadySorted.changed, false);
    assert.strictEqual(alreadySorted.project, result.project);

    const lockedProject: Project = {
      ...project,
      queue: project.queue.map((item) =>
        item.assetId === "coat-base" ? { ...item, locked: true } : item),
    };
    const locked = autoArrangeFashionQueue(lockedProject);
    assert.equal(locked.lockedCount, 1);
    assert.equal(locked.changed, false);
    assert.strictEqual(locked.project, lockedProject);
  }
}

console.log("viewModel tests passed");
