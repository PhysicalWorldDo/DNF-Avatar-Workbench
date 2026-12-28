# DNF 时装拼合

项目目录：`dnf_avatar_workbench`

当前版本：`0.5.0`

## v0.5.0 更新

- 独立 IMG 和 NPK 条目支持 BC7、BC7Prep、Oodle 压缩的纹理及调色板帧，兼容 V5 原始像素图集和 LINK 引用。非零旋转标记的 BC7 图集暂不支持。
- 同一个 IMG 内的帧可以声明不同画布尺寸。工作台分别取最大宽、高，并保留各帧偏移。
- 顶栏提供浅色和深色切换，首次使用默认深色。
- 拼合预览上方可选棋盘格、纯白、中灰、纯黑、晴空、暮山、自定义颜色或本地 PNG / JPG / WebP 图片。底图仅供预览，不参与染色、保存或导出。主题和预设底图或底色保存在本机，本地图片仅用于当前窗口。
- 解码器随 EXE 编译，许可可在底部状态栏查看。输出仍为 ARGB8888 + zlib 多帧 IMG，支持放入新建的单条目 NPK。

## v0.4.0 更新

- 染色页新增可独立启用的“线性减淡”按钮，默认关闭并兼容旧项目。
- 预览、逐帧拼合、IMG/NPK 导出统一使用相同的线性减淡结果。

## v0.3.1 修复

- Windows 免安装包补充 Tauri GUI 启动必需的 `WebView2Loader.dll`。
- 新增固定打包与校验脚本，要求 ZIP 中的 EXE、运行时 DLL 与 staged 文件逐项一致。

## v0.3.0 更新

- 拼合队列新增“自动拼合”，只重排当前队列，不自动添加或删除 IMG。
- 自动排序只使用 `docs/dnf_avatar_fashion_layer_order_2026-07-09.txt` 中已确认的时装图层标签和值；队列上方仍表示更靠前的图层。
- 单值标签直接参与排序；多值标签先弹窗让用户选择具体图层值，默认选择最小值，取消弹窗不会改动队列。
- 同一基础 IMG 与它的 `maskN` IMG 作为一个图层组选择一次，并按 `maskN ... mask1、基础 IMG` 的顺序保持相邻。
- 未识别 IMG 保持彼此原有顺序并排在已识别时装之后；队列存在锁定图层时要求先解锁，避免自动排序破坏锁定语义。
- 顶部“保存到橱窗”和橱窗页“保存当前拼合”统一保存到 `data/wardrobe.json`；不再从界面新建或覆盖 `.dnfavatar` 文件。
- 播放预览默认使用 `50ms` 帧间隔，并可在预览控制区自定义 `10–1000ms`；慢帧继续串行生成，不会互相淘汰。

## v0.2.1 修复

- 队列排序改用独立的 Pointer 拖动，不再与 Tauri 的 Windows 原生 NPK/IMG 文件拖入通道冲突；拖动队列项时不会再出现全屏文件导入遮罩。
- 外部文件拖入遮罩只在拖入路径中确实包含 `.npk` 或 `.img` 时显示。
- 资源卡双击改为父列表上的同资源连续点击识别，即使第一次点击后资源列表重绘，第二次点击仍能把 IMG 加入拼合队列。
- 补充 Pointer Capture 丢失时的状态清理，避免异常取消拖动后吞掉下一次普通点击。

## v0.2.0 更新

- 拼合画布按队列内 IMG 的最大 `mw` 和最大 `mh` 自动计算；较小 IMG 可以直接进入同一画布，不再因尺寸不同而被误判为不兼容。
- NPK/IMG 均支持多选导入和多文件拖入；NPK 按来源分组并默认收起，导入期间在窗口底部显示解析进度。
- NPK 导入时立即解析 IMG 元数据和缩略图。缩略图使用第一个包含可见像素的帧，并以最近邻方式限制到最大 96px；全部帧透明或无有效像素时显示“无”。
- 双击资源卡即可加入队列；队列项使用直接拖放调整层级，锁定项不能拖动或被跨越。
- 所有帧编号从 `0` 开始显示。
- 染色页使用“原图 / 染色后”双预览；进入页面不会自动染色，预设或自定义调整只形成草稿，点击“应用”后才写入项目。
- 染色作用域只保留“全部”和“IMG”。IMG 作用域提供精确 RGBA 色块替换，Alpha 可设为 `0` 来实现透明效果，同时保留色块规则本身。
- 继续兼容画布元数据为 `0×0` 的合法旧 IMG，并按帧尺寸与坐标安全推导画布，避免 `image dimensions or buffer size overflow`。
- 项目直接编译 `E:\DNFAutoPlay\DNFlibrary\dnflib` 的最新 C 源码，可通过 `DNFLIB_SOURCE_DIR` 覆盖源码目录。

## 功能

- 启动时创建空工作台，不扫描目录、不恢复历史项目、不预加载时装数据。
- 只读、多选或拖入独立 `.img` 文件。
- 只读、多选或拖入 `.npk` 文件，立即解析其 IMG 元数据和可见帧缩略图，并按 NPK 折叠分组显示。
- 双击资源卡或使用详情操作把 IMG 加入拼合队列。
- 直接拖动队列项调整前后层级，并支持显示、锁定、时装部位、X/Y 偏移和短帧策略。
- 使用“自动拼合”按时装图层表重排当前队列，并在多值标签出现时由用户选择具体优先级。
- 逐帧预览多图层拼合结果；队列最上方是最前层、最后绘制，播放间隔默认 `50ms` 且可自定义。
- 项目画布自动采用队列资源中的最大 `mw × mh`。
- 按全部图层或单个 IMG 使用预设、自定义参数和可选精确 RGBA 色块进行染色。
- 顶部保存和橱窗页保存均写入普通未加密 JSON 时装橱窗，支持搜索、分组、收藏、重命名、恢复和删除。
- 保留打开既有 `.dnfavatar` 普通 JSON 项目的兼容入口，但界面不再把它作为保存目标。
- 导出一个扁平化多帧 IMG。
- 导出只包含一个拼合 IMG 条目的新 NPK。
- 导出后使用同一格式库回读并校验帧数、画布、偏移和像素。

## 关键边界

- 输入 NPK/IMG 始终按只读资源处理。
- 不修改、覆盖或重新打包源 NPK/IMG。
- 输出文件已存在时拒绝覆盖。
- 拼合结果始终只有一个 IMG；NPK 输出也严格只有一个 IMG 条目。
- 本地项目、橱窗和备份均不加密。
- 不使用 `localStorage` 自动恢复会话。
- 不包含上传、云同步、账号或远程素材库功能。

## 工程结构

```text
crates/avatar-workbench-core/  纯 Rust 领域模型、解析、拼合、染色、存储与导出
src-tauri/                     Tauri 2 桌面命令层和 Windows 应用入口
src/                           TypeScript UI、视图模型和交互
docs/ui-prototype.html         设计阶段 HTML 原型
DESIGN.md                      详细产品与技术设计
```

NPK 索引能力复用相邻项目的
`../dnf_img_compositor/crates/dnf-assets`。本项目的 Rust FFI 包装位于
`crates/dnflib`，构建时直接编译最新的
`E:\DNFAutoPlay\DNFlibrary\dnflib` 中的 C、C++ 和 Rust 源码。可用
`DNFLIB_SOURCE_DIR` 指定其他完整的 dnflib 目录，需包含
`src/bc7.cpp`、`codec/oozextract/src` 和 `codec/CODEC_THIRD_PARTY_NOTICES.txt`。

## 本地开发

要求：

- Rust stable，Windows GNU 工具链及 MinGW g++（含静态 libstdc++）
- Node.js 22 或兼容版本
- npm
- WebView2 Runtime

安装前端依赖：

```powershell
npm install
```

运行开发版：

```powershell
npm run tauri:dev
```

## 测试

```powershell
npm test
npm run build
cargo fmt --all -- --check
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

可选的实包测试使用 `DNF_TEST_BC7_NPK` 指向韩服 `sprite_interface2_profile.NPK`，
`DNF_TEST_PRIEST_SKIN_NPK` 指向国服 `sprite_character_priest_equipment_avatar_skin.NPK`。
设置 `DNF_TEST_NPK` 可以额外检查指定包中的所有 IMG 和帧。运行
`cargo test -p avatar-workbench-core --test real_npk` 时请将 `TEMP` 和 `TMP` 指向项目内独立的临时目录。

桌面烟雾测试：

```powershell
cargo build -p dnf-avatar-workbench-app
.\target\debug\DnfAvatarWorkbench.exe --smoke-test
```

## 构建 EXE

```powershell
npm run tauri:build
```

未启用安装包打包；Release 可执行文件输出到：

```text
target\release\DnfAvatarWorkbench.exe
```

## 工具箱安装包

工具箱安装元数据位于：

```text
packaging\tool.json
packaging\run.cmd
```

标准 Release 包名：

```text
dnf_avatar_workbench-0.5.0-win-x64.zip
```

ZIP 根目录固定包含 `tool.json` 与 `bin/run.cmd`，Release EXE 位于
`bin/app/DnfAvatarWorkbench.exe`，Tauri 的运行时加载器位于
`bin/app/WebView2Loader.dll`。安装和更新时，工具箱会保留用户已有的
`config/` 与 `data/`；源码仓库和 Release 包都不包含用户橱窗、配置、缓存或
源 NPK/IMG。

完成 `npm run tauri:build` 后，使用固定脚本生成并校验安装包：

```powershell
.\scripts\build-release-package.ps1 -Version 0.5.0
```

运行时橱窗文件位于 EXE 同级的：

```text
data\wardrobe.json
```

既有 `.dnfavatar` 项目仍可由用户主动打开；新的界面保存操作统一写入上述时装橱窗文件。

## Git 与发布

- 源码仓库：`https://github.com/PhysicalWorldDo/DNF-Avatar-Workbench`
- 安装包仅通过该仓库的 GitHub Releases 发布，不提交进源码 Git。
- 本项目只跟踪 `dnf_avatar_workbench` 自身源码和必要静态资源；外部格式库、
  构建产物、用户数据、配置、缓存、日志和其他工具文件均不上传。
