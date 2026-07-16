import assert from "node:assert/strict";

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
} from "./viewModel.ts";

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
  const recipe = defaultDyeRecipe();
  assert.equal(recipe.preserveLuminance, true);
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

console.log("viewModel tests passed");
