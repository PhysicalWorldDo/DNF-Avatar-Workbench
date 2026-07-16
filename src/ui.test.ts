import assert from "node:assert/strict";

import { hexToRgb, renderAppShell } from "./ui.ts";

const html = renderAppShell();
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

assert.deepEqual(hexToRgb("#8b67e8"), [139, 103, 232]);
assert.equal(hexToRgb("bad"), null);

console.log("ui contract tests passed");
