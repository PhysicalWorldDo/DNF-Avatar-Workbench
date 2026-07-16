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
          <button id="new-project">新建</button>
          <button id="open-project">打开</button>
          <button id="save-project">保存</button>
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
              <div class="preview-stage">
                <div class="checkerboard preview-canvas">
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
                <button id="clear-queue" class="ghost">清空</button>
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
            <aside class="panel">
              <header class="panel-head"><div><strong>染色目标</strong><small>全部 / 部位 / IMG</small></div></header>
              <div class="scope-tabs">
                <button class="active" data-dye-scope="all">全部</button>
                <button data-dye-scope="slot">部位</button>
                <button data-dye-scope="img">IMG</button>
              </div>
              <div id="dye-target-list" class="dye-target-list"></div>
            </aside>
            <section class="panel dye-preview-panel">
              <header class="panel-head"><div><strong>染色结果预览</strong><small>颜色在拼合前应用并烘焙</small></div></header>
              <div class="preview-stage">
                <div class="checkerboard preview-canvas">
                  <img id="dye-preview-image" alt="染色结果">
                  <div id="dye-preview-empty" class="preview-empty"><strong>请选择染色目标</strong></div>
                </div>
              </div>
            </section>
            <aside class="panel dye-controls">
              <header class="panel-head"><div><strong>颜色与强度</strong><small>Alpha 始终锁定</small></div></header>
              <div class="control-stack">
                <label>目标颜色<input id="dye-color" type="color" value="#8b67e8"></label>
                <label>强度<input id="dye-strength" type="range" min="0" max="100" value="72"><output id="dye-strength-value">72%</output></label>
                <div id="dye-effect-summary" class="callout">当前没有可染色目标</div>
                <button id="apply-dye" class="purple">应用到当前范围</button>
                <button id="reset-dye">恢复当前范围原色</button>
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
        <span>本地模式 · 禁止上传</span>
      </footer>
    </div>

    <div id="file-drop-overlay" class="file-drop-overlay hidden">
      <div>
        <strong>拖入一个或多个 NPK / IMG</strong>
        <span>NPK 会在导入时解析 IMG 元数据与首个有效缩略图</span>
      </div>
    </div>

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

    <div id="toast-stack" class="toast-stack" aria-live="polite"></div>
  `;
}

export function hexToRgb(value: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const number = Number.parseInt(match[1], 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}
