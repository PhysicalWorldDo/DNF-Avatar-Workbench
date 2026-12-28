export function renderAppShell(): string {
  return `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand">
          <span class="brand-mark">DNF</span>
          <div>
            <strong>DNF 时装拼合</strong>
            <small id="project-label">未命名拼合 · 空工作台</small>
          </div>
        </div>
        <nav class="page-tabs" aria-label="工作区">
          <button class="page-tab active" data-page="compose">拼合</button>
          <button class="page-tab" data-page="dye">染色</button>
          <button class="page-tab" data-page="wardrobe">时装橱窗</button>
        </nav>
        <div class="top-actions">
          <button id="theme-toggle" type="button" aria-label="切换到浅色模式" title="切换到浅色模式">
            <svg class="sun" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="4"/>
              <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>
            </svg>
            <svg class="moon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20.7 13A9 9 0 0 1 11 3.3 9 9 0 1 0 20.7 13Z"/>
            </svg>
            <span>浅色</span>
          </button>
          <button id="new-project">新建</button>
          <button id="open-project">打开</button>
          <button id="save-to-wardrobe">保存到橱窗</button>
          <button class="primary" data-open-export>导出一个 IMG</button>
        </div>
      </header>

      <main class="workspace">
        <section class="page active" data-page-panel="compose">
          <div class="compose-grid">
            <aside class="panel source-panel">
              <header class="panel-head">
                <div>
                  <strong>源资源库</strong>
                  <small><span id="asset-count">0 个 IMG</span> · NPK 默认收起</small>
                </div>
                <span id="source-count" class="badge">0 来源</span>
              </header>
              <div class="import-row">
                <button data-import="npk">＋ 导入 NPK</button>
                <button data-import="img">＋ 导入 IMG</button>
              </div>
              <div class="filter-row">
                <input id="asset-search" type="search" placeholder="搜索 IMG 名称或路径">
                <select id="slot-filter">
                  <option value="all">全部部位</option>
                  <option>皮肤</option><option>帽子</option><option>头发</option>
                  <option>脸部</option><option>胸部</option><option>上衣</option>
                  <option>腰带</option><option>裤子</option><option>鞋子</option>
                  <option>武器</option><option>未分类</option>
                </select>
              </div>
              <div id="asset-list" class="asset-list"></div>
              <div id="asset-detail" class="asset-detail">
                <div class="empty-block">导入并选择一个 IMG</div>
              </div>
            </aside>

            <section class="panel preview-panel">
              <header class="panel-head">
                <div><strong>拼合预览</strong><small id="preview-subtitle">一个多帧 IMG</small></div>
                <span id="compatibility" class="status-pill ok">空工作台</span>
              </header>
              <div id="backdrop-controls" class="backdrop-controls" role="group" aria-label="拼合预览底图">
                <span>底图</span>
                <div class="backdrop-options">
                  <input type="radio" name="backdrop" value="checker" class="checkerboard" aria-label="棋盘格" title="棋盘格" checked>
                  <input type="radio" name="backdrop" value="white" aria-label="纯白" title="纯白">
                  <input type="radio" name="backdrop" value="gray" aria-label="中灰" title="中灰">
                  <input type="radio" name="backdrop" value="black" aria-label="纯黑" title="纯黑">
                  <input type="radio" name="backdrop" value="sky" aria-label="晴空" title="晴空">
                  <input type="radio" name="backdrop" value="dusk" aria-label="暮山" title="暮山">
                  <input type="color" id="backdrop-color" value="#88c7b5" aria-label="自定义底色" title="自定义底色">
                </div>
                <button type="button" id="choose-backdrop" title="选择本地 PNG、JPG 或 WebP 图片">
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <rect x="2" y="3" width="16" height="14" rx="2"/>
                    <circle cx="7" cy="8" r="1.5"/>
                    <path d="M3 15l4-4 3 3 4-5 4 5"/>
                  </svg>
                  本地图片
                </button>
                <input type="file" id="backdrop-file" accept="image/png,image/jpeg,image/webp" hidden>
                <span class="backdrop-hint">仅预览，不导出</span>
              </div>
              <div class="preview-stage">
                <div class="preview-canvas checkerboard" id="preview-canvas">
                  <img id="preview-image" alt="拼合帧预览">
                  <div id="preview-empty" class="preview-empty">
                    <strong>还没有拼合图层</strong>
                    <span>从左侧选择 IMG 并加入拼合队列</span>
                  </div>
                </div>
              </div>
              <footer class="preview-controls">
                <button id="previous-frame">‹</button>
                <button id="toggle-play">▶</button>
                <input id="frame-slider" type="range" min="0" max="0" value="0">
                <output id="frame-readout">0 / 0</output>
                <button id="next-frame">›</button>
                <label class="playback-interval-control">
                  <span>间隔</span>
                  <input id="playback-interval" type="number" min="10" max="1000" step="10" value="50" aria-label="播放间隔（毫秒）">
                  <span>ms</span>
                </label>
                <div class="preview-summary">
                  <span>画布 <b id="canvas-summary">未确定</b></span>
                  <span>可见图层 <b id="layer-summary">0</b></span>
                  <span>输出 IMG <b>1</b></span>
                </div>
              </footer>
            </section>

            <aside class="panel queue-panel">
              <header class="panel-head">
                <div>
                  <strong>拼合队列</strong>
                  <small>上方更靠前，合成时最后绘制</small>
                </div>
                <div class="queue-head-actions">
                  <button id="auto-arrange-queue" class="primary">自动拼合</button>
                  <button id="clear-queue" class="ghost">清空</button>
                </div>
              </header>
              <div id="queue-list" class="queue-list"></div>
              <section class="properties">
                <header><strong>选中图层属性</strong><span id="selected-kind">未选择</span></header>
                <div id="property-form" class="property-form">
                  <div class="empty-block">选择队列中的图层</div>
                </div>
              </section>
            </aside>
          </div>
        </section>

        <section class="page" data-page-panel="dye">
          <div class="dye-grid">
            <aside class="panel dye-scope-panel">
              <header class="panel-head"><div><strong>染色范围</strong><small>全部 / IMG</small></div></header>
              <div class="scope-tabs">
                <button class="active" data-dye-scope="all">全部</button>
                <button data-dye-scope="img">IMG</button>
              </div>
              <div class="dye-scope-hint">“全部”统一处理可编辑图层；“IMG”可进一步精确处理色块。</div>
              <div id="dye-target-list" class="dye-target-list"></div>
            </aside>
            <section class="panel dye-preview-panel">
              <header class="panel-head"><div><strong>原图 / 染色后</strong><small>中间竖线分隔，同帧同步预览</small></div></header>
              <div class="dye-preview-stage">
                <div class="dye-preview-comparison">
                  <figure class="dye-preview-side">
                    <figcaption>原图</figcaption>
                    <div class="checkerboard dye-preview-canvas">
                      <img id="dye-original-image" alt="原图">
                    </div>
                  </figure>
                  <div id="dye-preview-divider" class="dye-preview-divider" aria-hidden="true"></div>
                  <figure class="dye-preview-side">
                    <figcaption>染色后</figcaption>
                    <div class="checkerboard dye-preview-canvas">
                      <img id="dye-result-image" alt="染色后">
                    </div>
                  </figure>
                  <div id="dye-preview-empty" class="preview-empty dye-preview-empty">
                    <strong>请选择可染色的 IMG</strong>
                    <span>修改参数只会更新预览，点击“应用染色”后才写入项目。</span>
                  </div>
                </div>
              </div>
              <footer class="dye-frame-controls">
                <button id="dye-previous-frame">‹</button>
                <input id="dye-frame-slider" type="range" min="0" max="0" value="0">
                <output id="dye-frame-readout">0 / 0</output>
                <button id="dye-next-frame">›</button>
              </footer>
            </section>
            <aside class="panel dye-controls">
              <header class="panel-head"><div><strong>染色方案</strong><small>预设染色 / 自定义染色</small></div></header>
              <div class="dye-control-scroll">
                <section class="dye-control-section">
                  <div class="dye-section-heading"><strong>预设染色方案</strong><span>快速套用</span></div>
                  <div id="dye-preset-grid" class="dye-preset-grid">
                    <button class="dye-preset original" data-dye-preset="original"><i></i><span>原色</span></button>
                    <button class="dye-preset" data-dye-preset="ember" data-rgb="220,55,45" style="--preset:#dc372d"><i></i><span>赤焰</span></button>
                    <button class="dye-preset" data-dye-preset="ocean" data-rgb="45,125,230" style="--preset:#2d7de6"><i></i><span>海蓝</span></button>
                    <button class="dye-preset" data-dye-preset="jade" data-rgb="35,190,125" style="--preset:#23be7d"><i></i><span>翡翠</span></button>
                    <button class="dye-preset" data-dye-preset="violet" data-rgb="145,90,225" style="--preset:#915ae1"><i></i><span>紫晶</span></button>
                    <button class="dye-preset" data-dye-preset="gold" data-rgb="225,165,45" style="--preset:#e1a52d"><i></i><span>鎏金</span></button>
                    <button class="dye-preset" data-dye-preset="obsidian" data-rgb="38,42,52" style="--preset:#262a34"><i></i><span>黑曜</span></button>
                    <button class="dye-preset" data-dye-preset="silver" data-rgb="205,215,225" style="--preset:#cdd7e1"><i></i><span>银白</span></button>
                  </div>
                </section>

                <section id="dye-custom-controls" class="dye-control-section dye-custom-controls">
                  <div class="dye-section-heading"><strong>自定义染色</strong><span>参考时装工作室参数</span></div>
                  <label>目标颜色<input id="dye-color" type="color" value="#2dd4bf"></label>
                  <label>染色强度
                    <input id="dye-strength" type="range" min="0" max="100" value="100">
                    <output id="dye-strength-value">100%</output>
                  </label>
                  <label>亮度
                    <input id="dye-brightness" type="range" min="-100" max="100" value="0">
                    <output id="dye-brightness-value">0</output>
                  </label>
                  <label>色相
                    <input id="dye-hue" type="range" min="-180" max="180" value="0">
                    <output id="dye-hue-value">0°</output>
                  </label>
                  <label>饱和度
                    <input id="dye-saturation" type="range" min="-100" max="100" value="0">
                    <output id="dye-saturation-value">0</output>
                  </label>
                  <label>明度
                    <input id="dye-lightness" type="range" min="-100" max="100" value="0">
                    <output id="dye-lightness-value">0</output>
                  </label>
                  <label>对比度
                    <input id="dye-contrast" type="range" min="-100" max="100" value="0">
                    <output id="dye-contrast-value">0</output>
                  </label>
                  <label class="dye-checkbox"><input id="dye-preserve-luminance" type="checkbox" checked> 保留原图明暗层次</label>
                  <button id="dye-linear-dodge" class="dye-effect-toggle" type="button" aria-pressed="false">
                    <strong>线性减淡</strong>
                    <span>去除黑底并以发光加法叠加</span>
                  </button>
                </section>

                <section id="dye-exact-section" class="dye-control-section hidden">
                  <div class="dye-section-heading"><strong>精确处理色块</strong><span>仅 IMG 模式</span></div>
                  <div id="dye-color-block-list" class="dye-color-block-list"></div>
                  <div id="dye-block-editor" class="dye-block-editor hidden">
                    <div class="dye-block-source">
                      <i id="dye-block-source-swatch"></i>
                      <div><span>原始 RGBA</span><code id="dye-block-source-value">-</code></div>
                    </div>
                    <label>替换颜色<input id="dye-block-color" type="color" value="#000000"></label>
                    <label>透明度 Alpha
                      <input id="dye-block-alpha" type="range" min="0" max="255" value="255">
                      <output id="dye-block-alpha-value">255</output>
                    </label>
                    <div class="dye-block-actions">
                      <button id="dye-block-transparent" class="danger">设为透明</button>
                      <button id="dye-block-restore">恢复此色块</button>
                    </div>
                    <small>色块不会从列表删除；Alpha 设为 0 即以透明方式处理。</small>
                  </div>
                </section>

                <div id="dye-effect-summary" class="callout">当前没有可染色目标</div>
                <div class="dye-apply-actions">
                  <button id="apply-dye" class="purple">应用染色</button>
                  <button id="reset-dye">恢复当前范围原色</button>
                </div>
              </div>
            </aside>
          </div>
        </section>

        <section class="page" data-page-panel="wardrobe">
          <div class="wardrobe-grid">
            <aside class="panel wardrobe-sidebar">
              <header class="panel-head"><div><strong>橱窗分组</strong><small>普通 JSON 本地存储</small></div></header>
              <div id="wardrobe-group-list" class="wardrobe-group-list">
                <button class="group-button active" data-group="all">全部方案</button>
                <button class="group-button" data-group="favorite">收藏</button>
              </div>
            </aside>
            <section class="panel wardrobe-main">
              <header class="wardrobe-toolbar">
                <input id="wardrobe-search" type="search" placeholder="搜索橱窗名称">
                <button id="save-wardrobe" class="primary">保存当前拼合</button>
              </header>
              <div id="wardrobe-list" class="wardrobe-list">
                <div class="empty-block">进入本页后才读取本工具的普通 JSON 橱窗</div>
              </div>
            </section>
            <aside class="panel wardrobe-detail">
              <header class="panel-head"><div><strong>方案详情</strong><small id="wardrobe-health">未选择</small></div></header>
              <div id="wardrobe-detail" class="detail-body"><div class="empty-block">选择一张橱窗卡片</div></div>
              <div class="detail-actions">
                <button id="restore-wardrobe" class="primary">恢复到当前项目</button>
                <button id="favorite-wardrobe">收藏方案</button>
                <button id="rename-wardrobe">重命名方案</button>
                <button id="delete-wardrobe" class="danger">删除卡片</button>
              </div>
            </aside>
          </div>
        </section>
      </main>

      <footer class="statusbar">
        <div id="import-progress" class="import-progress hidden" aria-live="polite">
          <div id="import-progress-fill" class="import-progress-fill"></div>
          <span id="import-progress-label">等待导入</span>
        </div>
        <span id="status-state" class="ready">● 就绪</span>
        <span id="status-message">空工作台；不会自动加载历史数据</span>
        <span class="status-spacer"></span>
        <span id="status-sources">来源 0</span>
        <span id="status-queue">队列 0</span>
        <button id="show-codec-notices" type="button">解码器许可</button>
        <span>本地模式 · 禁止上传</span>
      </footer>
    </div>

    <div id="file-drop-overlay" class="file-drop-overlay hidden">
      <div>
        <strong>拖入一个或多个 NPK / IMG</strong>
        <span>NPK 会在导入时解析 IMG 元数据与首个有效缩略图</span>
      </div>
    </div>

    <dialog id="auto-arrange-dialog">
      <header>
        <strong>选择多值图层顺序</strong>
        <button data-close-auto-arrange>×</button>
      </header>
      <div class="dialog-body">
        <div class="callout prominent">
          <strong>请选择这些时装 IMG 使用的图层值</strong>
          <span>默认选择最小值；基础 IMG 与它的遮罩 IMG 共用一个选择。</span>
        </div>
        <div id="auto-arrange-choices" class="auto-arrange-choices"></div>
      </div>
      <footer>
        <button data-close-auto-arrange>取消</button>
        <button id="confirm-auto-arrange" class="primary">确认并重排</button>
      </footer>
    </dialog>

    <dialog id="export-dialog">
      <header><strong>导出拼合结果</strong><button data-close-export>×</button></header>
      <div class="dialog-body">
        <div class="callout prominent">
          <strong>本次始终生成 1 个拼合 IMG</strong>
          <span>NPK 输出中也严格只有这一个 IMG 条目。</span>
        </div>
        <div class="export-options">
          <label><input type="radio" name="export-target" value="img" checked> 独立 IMG</label>
          <label><input type="radio" name="export-target" value="npk"> 单 IMG NPK</label>
        </div>
        <label>输出文件
          <div class="path-picker"><input id="export-path" readonly><button id="pick-export-path">选择</button></div>
        </label>
        <label id="entry-path-field" class="hidden">NPK 内 IMG 条目路径
          <input id="entry-path" value="sprite/character/workbench/avatar/composed.img">
        </label>
        <div id="export-summary" class="export-summary"></div>
      </div>
      <footer>
        <button data-close-export>取消</button>
        <button id="confirm-export" class="primary">导出一个 IMG</button>
      </footer>
    </dialog>

    <dialog id="codec-dialog" aria-labelledby="codec-title">
      <header>
        <strong id="codec-title">纹理解码器 · 第三方许可</strong>
        <form method="dialog"><button aria-label="关闭许可">×</button></form>
      </header>
      <pre id="codec-text"></pre>
    </dialog>

    <div id="toast-stack" class="toast-stack" aria-live="polite"></div>
  `;
}

export function hexToRgb(value: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const number = Number.parseInt(match[1], 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}
