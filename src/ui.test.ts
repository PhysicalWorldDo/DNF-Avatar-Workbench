import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { hexToRgb, renderAppShell } from "./ui.ts";

const html = renderAppShell();
const mainSource = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
const stylesSource = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
for (const text of [
  "DNF 时装拼合",
  "导入 NPK",
  "导入 IMG",
  "NPK 默认收起",
  "拼合队列",
  "上方更靠前",
  "染色",
  "时装橱窗",
  "收藏方案",
  "重命名方案",
  "导出一个 IMG",
  "单 IMG NPK",
]) {
  assert.ok(html.includes(text), `missing UI contract text: ${text}`);
}

assert.equal((html.match(/data-import="npk"/g) ?? []).length, 1);
assert.equal((html.match(/data-import="img"/g) ?? []).length, 1);
assert.ok(html.includes('id="theme-toggle"'));
assert.ok(stylesSource.includes(':root[data-theme="light"]'));
const backdropNames = [...html.matchAll(/name="backdrop" value="([a-z]+)"/g)].map((match) => match[1]);
assert.deepEqual(backdropNames, ["checker", "white", "gray", "black", "sky", "dusk"]);
assert.equal((html.match(/name="backdrop"[^>]+ checked/g) ?? []).length, 1);
assert.ok(html.includes('id="backdrop-color"'));
assert.ok(html.includes('id="backdrop-file"'));
assert.ok(html.includes("仅预览，不导出"));
assert.ok(html.includes('<button id="save-to-wardrobe">保存到橱窗</button>'));
assert.ok(!html.includes('id="save-project"'));
assert.ok(mainSource.includes("async function saveCurrentToWardrobe"));
assert.ok(!mainSource.includes("async function saveProject"));
assert.ok(!mainSource.includes('invoke("save_project"'));
for (const binding of [
  'el("save-to-wardrobe").addEventListener',
  'el("save-wardrobe").addEventListener',
]) {
  const bindingIndex = mainSource.indexOf(binding);
  assert.notEqual(bindingIndex, -1, `missing wardrobe save binding: ${binding}`);
  assert.ok(
    mainSource
      .slice(bindingIndex, bindingIndex + 180)
      .includes("saveCurrentToWardrobe"),
    `${binding} must use the shared wardrobe save flow`,
  );
}
assert.match(
  html,
  /id="playback-interval"[^>]*min="10"[^>]*max="1000"[^>]*value="50"/,
  "playback must expose a custom interval with a 50ms default",
);
assert.ok(html.includes("播放间隔（毫秒）"));
assert.ok(mainSource.includes("intervalMs: () => playbackIntervalMs"));
assert.ok(mainSource.includes('el<HTMLInputElement>("playback-interval")'));
assert.ok(html.includes('id="auto-arrange-queue"'));
assert.ok(html.includes("\u81ea\u52a8\u62fc\u5408"));
assert.ok(html.includes('id="auto-arrange-dialog"'));
assert.ok(html.includes('id="auto-arrange-choices"'));
assert.ok(html.includes('id="confirm-auto-arrange"'));
assert.ok(html.includes("\u9ed8\u8ba4\u9009\u62e9\u6700\u5c0f\u503c"));
assert.ok(html.includes('id="import-progress"'));
assert.ok(html.includes('id="file-drop-overlay"'));
assert.ok(html.includes("拖入一个或多个 NPK / IMG"));
assert.ok(!mainSource.includes('addEventListener("dblclick"'));
assert.ok(mainSource.includes("registerRepeatedClick"));
assert.ok(!mainSource.includes('draggable="${!item.locked}"'));
assert.ok(!mainSource.includes('el("queue-list").addEventListener("dragstart"'));
assert.ok(mainSource.includes('el("queue-list").addEventListener("pointerdown"'));
assert.ok(mainSource.includes('el("queue-list").addEventListener("pointermove"'));
assert.ok(mainSource.includes('el("queue-list").addEventListener("pointerup"'));
assert.ok(mainSource.includes('el("queue-list").addEventListener("pointercancel"'));
const lostPointerCaptureIndex = mainSource.indexOf(
  'el("queue-list").addEventListener("lostpointercapture"',
);
assert.notEqual(lostPointerCaptureIndex, -1);
assert.ok(
  mainSource
    .slice(lostPointerCaptureIndex, lostPointerCaptureIndex + 300)
    .includes("suppressQueueClick = false"),
  "losing pointer capture must not swallow the next ordinary queue click",
);
assert.ok(mainSource.includes("hasSupportedImportPaths(payload.paths)"));
assert.ok(!mainSource.includes('data-queue-action="up"'));
assert.ok(!mainSource.includes('data-queue-action="down"'));
assert.ok(mainSource.includes("thumbnails.clear();"));
assert.ok(mainSource.includes("assetImportErrors.clear();"));
assert.ok(
  (mainSource.match(/resetSourceSessionState\(\);/g) ?? []).length >= 3,
  "new/open/wardrobe restore must discard source-session caches",
);
assert.ok(
  stylesSource.includes("grid-template-columns: 240px minmax(500px,1fr) 330px"),
  "dye workspace must fit the supported 1120px minimum window width",
);
assert.equal((html.match(/data-dye-scope=/g) ?? []).length, 2);
assert.ok(!html.includes('data-dye-scope="slot"'));
for (const contract of [
  'id="dye-original-image"',
  'id="dye-result-image"',
  'id="dye-preview-divider"',
  'id="dye-preset-grid"',
  'id="dye-custom-controls"',
  'id="dye-exact-section"',
  'id="dye-color-block-list"',
  'id="dye-block-alpha"',
  'id="dye-linear-dodge"',
  "原图",
  "染色后",
  "线性减淡",
  "设为透明",
]) {
  assert.ok(html.includes(contract), `missing dye UI contract: ${contract}`);
}
assert.ok(
  mainSource.includes('el("dye-linear-dodge").addEventListener("click"'),
  "linear dodge button must update the dye draft",
);

assert.deepEqual(hexToRgb("#8b67e8"), [139, 103, 232]);
assert.equal(hexToRgb("bad"), null);

console.log("ui contract tests passed");
