import assert from "node:assert/strict";

import {
  addAssetToLibrary,
  addAssetToQueue,
  createEmptyProject,
  exportActionLabel,
  groupBrowserItemsByNpk,
  moveQueueItem,
  removeQueueItem,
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
  assert.deepEqual(project.canvas, canvas);
  const queued = addAssetToQueue(project, "coat");
  assert.equal(queued.queue[0].assetId, "coat");
  assert.equal(queued.queue[0].slot, "上衣");
  assert.equal(addAssetToQueue(queued, "coat").queue.length, 1);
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

console.log("viewModel tests passed");
