# 块级样式编辑对齐 MarkText 方案（核心文档）

> 状态：实施中。目标：选中任意元素后可修改其全部可用格式，对齐 MarkText（参考上游 Muya `packages/muya` 为语义真源），且不破坏本项目现有正确功能。
> 内核决策：**不换内核、不移植 MarkText**。本项目内核为 Milkdown Crepe 7.22.1 / ProseMirror，
> MarkText 为自研 muya 块树；产品语义 1:1 对齐，实现走 Milkdown 上游 command。

## 一、现状诊断（为什么选中后改不了样式）

- `EditorHandle`（`packages/nexus-engine/src/types.ts`）仅透出 `toggleStrong / toggleEmphasis / toggleInlineCode`
  三个行内 toggle，无任何块级 API。
- 左侧 `+` 手柄与 `/` 菜单为上游 `BlockEdit groupBuilder` 原生行为（Text/H1-6/Quote/Divider/列表/Image/Code/Table/Math），
  无 `Duplicate / Delete / 表格行列 / 语言切换`。
- 自研右键菜单 `EditorSelectionContextMenu.svelte` 仅 `copy / addToChat / aiRewrite` 三项。
- `TopBar:false`，无顶栏格式化入口；`templates.ts` 只能插入不能转换。
- 结论：缺 command 透出 + 缺 UI 入口（双缺），schema 能力本身完备。

## 二、MarkText 能力矩阵（muya 真相源）

入口三套：左 gutter 手柄菜单（`paragraphFrontButton` + `paragraphFrontMenu`）、行内浮动条
（`inlineFormatToolbar`，10 项）、表格/代码/预览专属条（`tableRowColumMenu`、`tableColumnToolbar`、
`previewToolBar`、`codeBlockLanguageSelector`）。

候选全集 `MENU_CONFIG`（`paragraphQuickInsertMenu/config.ts:57`，5 组 22 项）；动态过滤唯一真相
`block/blockTransforms.ts:321 canTurnInto()`；通用动作 `paragraphFrontMenu/index.ts:_applyMetaAction`；
转换总控 `muya.ts:1213 updateParagraph` + `PARAGRAPH_LABEL_MAP:68`。

| 选中块            | Turn Into                                                                                     | 三件套     | 专属操作                                                               |
| ----------------- | --------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------- |
| 空 paragraph      | 除 frontmatter 外全开 21 项                                                                   | 全有       | `/` 插入；` ```lang ` 语言选择；表格网格 picker                        |
| 非空 paragraph    | 仅 paragraph/atx1-6/quote/order/bullet/task（11 项），table/code/math/html/diagram 走下方新建 | 全有       | 同上                                                                   |
| atx-heading       | 仅 paragraph + atx1-6（当前级高亮，点自身 no-op）                                             | 全有       | upgrade/degrade 升降级                                                 |
| order/bullet/task | 仅三者互转；点当前类型解包为段落                                                              | 全有       | Tab 缩进、checkbox、loose 切换                                         |
| table             | 无子菜单                                                                                      | 全有       | 行上/下插删、列左/右插删、列对齐左中右、拖拽重排                       |
| code-block        | 无                                                                                            | 全有       | 语言模糊搜；切 math/图表语言即变体裁                                   |
| math/html-block   | 无                                                                                            | 全有       | Edit（跳源码）/ Delete（回 paragraph）                                 |
| diagram×5         | 无                                                                                            | 全有       | 进源码编辑；删后重建切换类型                                           |
| block-quote       | 无                                                                                            | 全有       | 内部叶子仍可转；resetToParagraph 解包保留子                            |
| hr                | 无                                                                                            | 全有       | 建后自动追加空段落并移光标                                             |
| frontmatter       | 无（且无 Duplicate）                                                                          | New/Delete | 仅首块，幂等前插，禁拖拽                                               |
| 行内选中          | 正交                                                                                          | —          | strong/em/u/del/mark/inline_code/inline_math/link/image/clear（10 项） |

WHOLE 块（table/code/html/math/diagram/frontmatter）永不原地转别型；点已激活类型即 toggle off。

## 三、差距对照

P0：Duplicate/New/Delete；按块过滤的 Turn Into；表格行列+对齐（上游按钮有、无 handle 封装）；
行内 strike 透出。P1：语言切换、标题升降级、列表互转解包、link/image/inline_math、clear。
不做：frontmatter 进 PM（维持 split/join + 侧栏）、plantuml/flowchart/sequence/vega（只留 mermaid）、
setext-heading/footnote 定义块（无对应节点）、Electron 原生右键、underline/mark（无对应 mark，
引入将污染 remark↔comrak 往返，二期先做导出映射验证）。

## 四、实施步骤

- M1 能力层：`types.ts` 加接口，`create-editor.ts` 用 `callCommand` + `withView` 实现，
  失败返回 false 绝不抛。映射：paragraph/h1-6→`setBlockTypeCommand`；
  quote/list→`wrapInBlockTypeCommand`；divider/image/table/code/math→`addBlockTypeCommand`（table 固定 3×3，
  math=`codeBlock{language:'LaTeX'}`）；表格行列→preset-gfm table command；strike→`toggleStrikethroughCommand`；
  解包→`liftListItem` 循环（list）/`replaceWith content`（quote）；duplicate→PM node.clone；
  delete→prev.last/next.first/新空段落三分支；hr 后自动补段。后附 `block-format-menu.test.ts`。
- M2 入口层：新建 `BlockActionMenu.svelte`（不改旧菜单），**`+` 按钮保持原生新建逻辑不动**；
  六点 grip 点按-拖拽判定只信按下时快照：原生 HTML5 拖拽会劫持/改写 pointerup
  的事件目标，按下微抖即触发 dragstart，此后抬起目标不可靠；移动超 6px 判拖拽
  （记日志），否则用按下时坐标与行矩探测开菜单。
  定位双通道：`posAtCoords` 优先，失败回退 DOM 行扫描（`nodeDOM` 矩形匹配，
  CodeMirror 围栏/图片/分割线/表格均可达）；表格与引用上游不显示手柄
  （`filterNodes` 写死），以右键为入口。动作失败菜单保持打开并记日志，
  杜绝静默无反应。目标重定向禁用一切程序化滚动/聚焦（菜单自身的捕获层
  scroll 关闭器会把打开瞬间的一次滚动当关闭手势——未完全在视口的块必死）；
  菜单滚动关闭器跳过菜单内部发起的滚动（Turn Into 飞出列表滚轮不再杀菜单）。
  全链路 UserJournal 面包屑（`handler.markdown.block_menu.press/probe/open/
  action*`，带构建号）：设置 → 高级 → 打开日志文件夹 → 当天
  `app.YYYY-MM-DD.log` 搜 `block_menu`，或导出诊断信息一并带出。
  菜单形式对齐 MarkText 前置菜单：Duplicate / Turn Into 飞出子菜单（含 Mermaid 图表，
  空段落 17 项、当前态高亮）/ New Paragraph / Delete，外加 Table 飞出子菜单
  （行列增删+对齐）、Language 飞出子菜单（代码语言选择器对等物）、math/html 的
  Edit/Remove 行（PreviewToolBar 对等物）。升降级/解包/链接/图片表单不出菜单，
  走 Turn Into 子菜单与快捷键/命令面板（与 MarkText 入口分布一致）。
  上半 Turn Into（按 `canTurnInto` 过滤、当前态高亮）、下半三件套；表格块换行列+对齐区；
  代码块加 Language 项；math/html 加 Edit/Delete。`settings.advancedBlockMenu` 开关保留上游回退。
- M3 特殊块：表格 9 项、语言切换、math Edit/Delete（M1 已备齐，此里程碑接 UI）。
- M4 行内/快捷键/i18n：strike/link/image/inline_math/clear；`keybindings.ts`
  新增 Ctrl+0..6、Alt+Ctrl+Q/C/M、Shift+Ctrl+T、⇧⌃P/N/D；`editor.blockMenu.*` 中英键。
- 门禁：`pnpm check:local` 日常；发布改动 `pnpm release:local` 通过再推 `v*`。

## 五、里程碑验收

M1（零 UI 回归）→ M2（截图 2/3 Turn Into 一致）→ M3（截图 4 行列一致）→ M4（旧右键三项仍在）。

## 六、实施记录（2026-09-28，全量落地）

- M1：`nexus-engine/src/block-format.ts`（纯规则：canTurnInto/turnIntoTargets/cycleHeadingLevel，
  MarkText `canTurnInto/_changeHeadingLevel` 1:1 翻译）+ `types.ts`（28 个新方法）
  - `create-editor.ts`（上游 command 映射实现）+ 坐标定位
    （`getBlockInfoAtCoords/selectBlockAtCoords`，NodeSelection 边界无歧义）。
    上游映射：paragraph/h1-6→`setBlockTypeCommand`；quote/list→`wrapInBlockTypeCommand`；
    divider/image/table/code/math→`addBlockTypeCommand`（table 3×3，math=`codeBlock{LaTeX}`）；
    表格行列→preset-gfm table command；解包→`liftListItem` 循环（list）/`replaceWith content`（quote）；
    duplicate→`node.copy(content)`（注意：无参 `copy()` 为空节点）；delete→三分支兜底。
- M2：新建 `handlers/markdown/src/BlockActionMenu.svelte`（Turn Into 飞出子菜单按
  `turnIntoTargets` 过滤、当前态高亮；表格 9 项；代码语言子菜单；math/html Edit/Delete；
  task 勾选；unwrap；标题升降级；link/image 内联表单；Duplicate/New/Delete）。
  `MarkdownViewer` 以 window 捕获层拦截手柄 `+` 的 pointerup（仅首个 operation-item，
  拖拽 grip 不动；解析失败自动回退上游菜单）与块上右键（有行内选中仍走旧菜单）。
- M3：表格行列/对齐、语言切换、fence Edit/Delete 均经 M1 方法 + M2 菜单接通。
- M4：`format.*` 35 个命令（Turn Into 走 `Ctrl+Q` 和弦避免碰撞；duplicate/new 用
  `Ctrl+Shift+P/N`；delete 用 `Ctrl+Q Ctrl+D`；strike 复用上游 `Mod-Alt-X` 不另设键；
  表格/fence/task 操作无快捷键只进菜单+palette，与 MarkText 一致）；
  `keybindings.ts` 白名单追加 `Ctrl+L/Ctrl+Shift+P/N/R`；`editor.blockMenu.*` +
  `format.*` 共 71 键 ×10 语言（en 实词，zh-CN 汉化，其余英文回退）。
- 验证：typecheck ✓；eslint 全量 exit 0；`i18n:check` 三项 ✓；
  单测 480/481（唯一失败 `packages/ai postprocess` 经 stash 证实为基线失败）；
  `lint:console` 与基线一致（3 文件零新增）；新文件 prettier 干净。
- 有意不做（架构性）：frontmatter 进 PM、plantuml/flowchart/sequence/vega、
  setext-heading/footnote 定义块、underline/mark（无对应 mark，动 schema 将污染
  remark↔comrak 往返，待导出映射验证后二期）。

## 七、百分百收尾轮（P0+P1，实证驱动）

- P0：`tests/e2e/specs/block-format.spec.ts`——grip 真链路（hover→点六点→Turn Into→H2）、
  `Ctrl+Q 3` 和弦、`Ctrl+Shift+P` 复制、右键表格插行，全经 `__nexusnoteE2E` 断言。
  本地需 Tauri+driver 运行，随 `pnpm test:e2e` 走。
- P1.2：`insertTable(rows, cols)`（1–12 钳制；空叶原地、非空下方）+ Turn Into 表格行
  改为网格选择器（8×6 hover 高亮，与 MarkText TableChessboard 对等）。
- P1.4：Link 飞出子菜单（URL + 可选 Title，直通 `insertLink(href, title)`，
  MarkText LinkTools 对等）；`format.loose`（松紧列表，`spread` 翻转）进命令面板。
- P1.6：跨块多选包列表（`wrapInList`，单段保持旧路径字节一致）。
- P1.7：`searchCodeLanguages`（143 语言名/别名前缀优先模糊搜）+ 语言飞出搜索框。
- 实证封存（做了即破坏，三条都有编译/测试证据）：
  - highlight：comrak 0.29 无该字段（E0609 编译失败为证），`==` 会原文泄漏。
  - underline：comrak 的 underline 即 `__`，开启会把 `__加粗__` 全改 `<u>`
    （all-features golden 当场失败为证）；`++`/`<u>` 在默认链路分别原文泄漏/被
    sanitize 剥离。`test_strong_double_underscore_stays_strong` 防退化。
  - 图片对齐：image-block schema 无 align，markdown 无标准映射，硬做保存即静默丢失。
- 验证：前端 491/492（唯一失败为基线 `postprocess` 旧账）；Rust markdown 14/15
  （唯一失败为基线 golden 软换行漂移）；typecheck/eslint/i18n+orphan 全绿。
