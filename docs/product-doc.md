<aside>
🎯

**一句话目标**：基于 Tauri v2 打造一款本地优先的**全面文档中心**——在统一 Tab/Shell 中平等支持 Markdown、PDF、图片与纯文本/代码；Markdown 保留 Live‑Preview 与源文本保真，二进制格式由 Rust Document Engine 按页/缩略图懒加载，兼顾 _轻、快、大文件_。

**主动回避**：不在 Typora 最强的「无缝 WYSIWYG 顺滑度」上正面硬拼；MVP 不做 Word/Excel/PPT 等私有办公格式。

</aside>

> 本文档为后续全面开发的**唯一基线（Single Source of Truth）**。任何架构/选型变更需更新本文档并标注版本。

---

## 1. 产品概述

### 1.1 定位与目标用户

面向 **技术文档作者 / 学术写作者 / 中文长文创作者** 的桌面文档中心（Markdown Live‑Preview 为核心，PDF/图片/文本同等接入）。

核心价值主张：

- **多格式统一**：Markdown、PDF、图片、纯文本/代码共用 Tab、搜索与 Shell
- 长文不卡顿（10万行级别仍流畅；大 PDF 按页渲染不进 JS 堆）
- 保存不变形（`.md` 即最终数据源，跨 Obsidian / VS Code / GitHub / Typora 兼容）
- 公式 / 图表 / 代码块显示更强
- 中文排版更美
- 插件与主题可扩展
- 本地文件体验优秀，不锁定用户数据

### 1.2 与竞品的差异化（超越点）

| 对比对象        | 我们的超越点                                            | 我们不硬拼的点                        |
| --------------- | ------------------------------------------------------- | ------------------------------------- |
| Typora          | 超长文档性能、图表生态、中文排版、开源/可扩展、不锁数据 | 无缝 WYSIWYG 顺滑度（表格内联编辑等） |
| Obsidian        | 更强的公式/图表/代码渲染与导出、更优中文排版            | 成熟插件生态（短期）                  |
| Electron 类应用 | 更轻量、内存占用更低（Tauri）                           | —                                     |

<aside>
⚠️

**关键定位约束**：本产品是 **WYSIWYG Markdown 编辑器**（Milkdown Crepe：ProseMirror + remark）。编辑即所见；不提供源码模式切换。保存允许 remark 语义归一化，不保证字节级 round-trip。

</aside>

---

## 2. 范围（Scope）

### 2.1 In Scope（v1 路线内）

- 本地 `.md` 文件的打开 / 编辑 / 保存 / 自动保存
- Milkdown Crepe WYSIWYG 编辑核（ProseMirror + remark）
- KaTeX 公式、Mermaid 图表、代码块（Crepe CodeMirror）、表格
- 中文排版与主题系统
- 大纲、命令面板、全文搜索、文件树、多标签
- 导出：HTML / PDF（→ 后期 DOCX / LaTeX）
- 安全：HTML/SVG 净化 + 严格 CSP

### 2.2 Out of Scope（v1 明确不做）

- 源码模式 / 沉浸双模式；旧 Live Preview renderer 开关
- 实时多人协作 / 云同步
- 移动端
- 私有文档二进制格式

---

## 3. 总体架构

<aside>
🧩

核心原则：**磁盘上的 `.md` 仍是存储格式**；运行时文档是 ProseMirror 树；进出用 Crepe `getMarkdown()` / `replaceAll()`。保存允许 remark 语义归一化。comrak 仍是导出语义解析器。

</aside>

```
Tauri v2 桌面应用
├─ Rust 后端
│  ├─ 文件读写（autosave：temp + 原子 rename）
│  ├─ 文件监听 + 外部变更冲突解决
│  ├─ comrak：唯一「语义/导出」解析器（CommonMark + GFM）
│  ├─ 导出管线：HTML / PDF（无头打印）/ DOCX·LaTeX（Pandoc sidecar，后期）
│  ├─ 搜索：MVP = SQLite FTS5 → 规模化后 Tantivy
│  └─ 图片 / 附件管理
│
├─ WebView 前端（UI 外壳：Solid 或 Svelte）
│  ├─ Milkdown Crepe 编辑核（ProseMirror + remark；所见即所得）
│  ├─ EditorHandle（菜单 / AI / 大纲唯一接缝）
│  ├─ 安全层：DOMPurify + 严格 CSP（净化 HTML/SVG）
│  ├─ 主题与中文排版系统
│  └─ 大纲 / 命令面板 / 搜索 UI
│
├─ Worker 后台层（仅放「无 DOM 依赖」任务）
│  ├─ KaTeX renderToString（可 Worker）
│  ├─ CM6 代码语法高亮（@codemirror/lang-* 50+ 语言）
│  └─ 链接 / 语法检查
│
├─ 主线程隐藏 DOM 渲染（DOM 依赖任务）
│  └─ Mermaid（去抖 + 懒加载 + idle 调度 + SVG 缓存）
│
└─ 缓存层（内容哈希为 key）
   ├─ 公式 / 图表 SVG / 代码高亮 / 块高度缓存
   └─ 跨会话持久化缓存（SQLite / 磁盘）
```

### 3.1 关键架构决策记录（ADR 摘要）

| 编号  | 决策                                           | 理由                                                     |
| ----- | ---------------------------------------------- | -------------------------------------------------------- |
| ADR-1 | 编辑核心用 Milkdown Crepe（ProseMirror + remark） | WYSIWYG 体验；CM6 仅用于纯文本/代码等非 Markdown 视图 |
| ADR-2 | Markdown 以 `.md` 为存储格式；保存允许 remark 语义归一化 | 不锁数据、Git 友好；不保证字节级 round-trip              |
| ADR-3 | comrak 为唯一语义/导出解析器；Lezer 仅高亮结构 | 避免双解析器语义分裂；与 Rust 后端同语言                 |
| ADR-4 | Mermaid 在主线程隐藏 DOM 渲染，不进 Worker     | Mermaid 强依赖 DOM 测量，Worker 内无 document            |
| ADR-5 | UI 外壳用 Solid 或 Svelte（尽早定）            | 冷启动 / 包体 / 渲染开销优于 React；CM6 框架无关         |
| ADR-6 | 搜索 MVP 用 SQLite FTS5，Tantivy 后置          | 降低早期复杂度                                           |

---

## 4. 技术选型

| 模块           | 最终选择                                                 | 备注                                    |
| -------------- | -------------------------------------------------------- | --------------------------------------- |
| 桌面框架       | Tauri v2                                                 | 系统 WebView，注意 Linux WebKitGTK 风险 |
| 后端语言       | Rust                                                     | 文件/搜索/导出/监听                     |
| 编辑核心       | Milkdown Crepe（ProseMirror + remark）                   | Markdown WYSIWYG；CM6 仅纯文本/代码     |
| 编辑器结构解析 | Lezer Markdown                                           | 仅高亮/结构/折叠                        |
| 语义/导出解析  | comrak（Rust，唯一真相源）                               | CommonMark + GFM                        |
| 公式           | KaTeX（Worker）+ MathJax 兼容模式                        | renderToString，异步 + 缓存             |
| 图表           | Mermaid（主线程隐藏 DOM）+ Vega‑Lite/ECharts 可选        | 去抖 + 懒加载 + SVG 缓存                |
| 代码高亮       | CM6 @codemirror/lang-\*（50+ 语言，编辑/预览统一）       | 动态 import 按需加载                    |
| UI 外壳        | Solid 或 Svelte                                          | 需尽早定一个                            |
| 样式系统       | Tailwind CSS + 自研设计 token                            | 中文排版需超出 Typography 插件          |
| 搜索           | MVP：SQLite FTS5 → 后期 Tantivy                          | 渐进升级                                |
| 安全           | DOMPurify + 严格 CSP                                     | 不可省                                  |
| 导出           | HTML/PDF（无头打印）；DOCX/LaTeX（Pandoc sidecar，后期） | 分阶段                                  |

---

## 5. 核心设计原则

### 5.1 Markdown 文件为存储真相

- 用户的 `.md` 文件是磁盘上的数据源。
- 运行时文档是 ProseMirror 树；序列化可能规范化空白和标记（语义保真，非字节级 round-trip）。

### 5.2 编辑核与导出解析器

- **Milkdown Crepe** 负责所见即所得编辑。
- **comrak** 仍是导出 HTML/PDF 的语义解析器。
- 两者允许分歧；导出黄金测试覆盖 comrak 路径。

### 5.3 不盲目弃用 DOM

- 减少 DOM 数量、只渲染可视区、重计算放 Worker、对公式/图表/代码块做缓存、避免主线程阻塞。

### 5.4 性能优先于功能完备

- 大文件先首屏可编辑，后台继续解析全文 / 大纲 / 搜索索引。

---

## 6. 功能模块规格

### 6.1 编辑器核心

- Markdown 语法高亮、标题/列表/引用/代码块实时识别
- 大纲生成、标题/代码块折叠、多光标、快捷键、查找替换、自动补全
- WYSIWYG 编辑（Milkdown Crepe）；无源码模式切换

WYSIWYG 行为：

- 标题、列表、引用、代码块等块级结构直接可视化编辑
- 公式（KaTeX）、图表（Mermaid）在编辑器内渲染；可通过偏好设置开关
- 保存时由 remark 序列化为 Markdown，允许语义等价的格式归一化

### 6.2 渲染性能

1. 视口渲染：只渲染屏幕附近内容
2. 增量解析：仅重解析编辑区域
3. 异步渲染：公式/图表/高亮放后台
4. 缓存机制：相同公式/图/代码块/块高不重复计算（内容哈希为 key）
5. 大文档首屏优先可编辑

### 6.3 公式系统（KaTeX）

- 默认 KaTeX + MathJax 兼容模式
- 行内 `$...$`、块级 `$$...$$`、宏定义、错误提示、复制源码、光标进入切回源码
- **必须异步渲染（Worker renderToString）+ 缓存**

### 6.4 图表系统（Mermaid 等）

- 基础：Mermaid（Flowchart / Sequence / Gantt / Class / State）
- 增强可选：Vega‑Lite / ECharts / Graphviz / PlantUML / CSV·JSON 生成图表
- 能力：懒加载、SVG 缓存、主题联动、错误定位、导出 SVG/PNG、点击返回源码
- **实现约束：Mermaid 在主线程隐藏 DOM/离屏 iframe 渲染，配合强去抖 + idle 调度**

### 6.5 代码块系统

- CM6 @codemirror/lang-\* 统一高亮（50+ 语言，动态 import 按需加载）
- VS Code 风格主题、复制、行号、指定行高亮、diff 代码块、大代码块懒渲染
- 利用 CM6 增量解析特性，仅高亮可见代码块

### 6.6 表格网格编辑器（专项）

<aside>
🧮

CM6 行级装饰模型在表格上最薄弱。需单独实现「网格编辑」覆盖层（增删行列、Tab 跳格、对齐控制），并在保存时序列化回标准 GFM 表格。这是缩小与 Typora 体验差距的关键投入。

</aside>

### 6.7 中文排版与美观系统

需重点设计：中文/英文/代码字体、标题比例、段落行高、行宽控制、暗色/护眼模式、打印样式、公式/图表/代码块视觉风格、中英混排、中文标点、选区样式、打字机模式、专注模式。

内置主题（10 套）：极简白、暗色写作、学术论文、技术文档、中文长文、类 Typora、类 Notion、护眼暖色、打印友好、自定义 CSS。

### 6.8 块级架构（Block Index）

- Markdown 源文本 + Block Index（标题/段落/列表/代码/公式块）
- Block 用于渲染/缓存/拖拽/折叠/定位，但最终保存仍是标准 Markdown
- Block Index 优先从 Lezer 语法树派生，避免重复维护

---

## 7. 数据与文件处理

- **自动保存原子性**：写临时文件 + 原子 `rename`，避免半写损坏
- **文件监听冲突**：检测外部修改 → 提供冲突解决 UI（保留本地 / 采用外部 / 对比）
- **附件/图片管理**：相对路径策略、粘贴/拖拽入库、孤儿附件清理
- **缓存持久化**：SQLite / 磁盘，按内容哈希失效

---

## 8. 安全设计

<aside>
🛡️

Markdown 允许内联原始 HTML，公式/Mermaid 输出 SVG。**必须** 用 DOMPurify 净化所有渲染输出，并配置严格 CSP，否则恶意 `.md` 可在 WebView 内执行脚本（XSS）。

</aside>

- 渲染输出统一过 DOMPurify（白名单标签/属性）
- 严格 CSP，禁止内联脚本与远程脚本加载
- 插件系统（后期）：能力白名单 + 沙箱，第三方 JS 默认不可直接触达文件系统
- Tauri allowlist 最小权限

---

## 9. 性能预算（验收基线）

| 场景              | 目标               |
| ----------------- | ------------------ |
| 1 MB Markdown     | 秒开，输入无感延迟 |
| 10 MB Markdown    | 首屏快速可编辑     |
| 10 万行文档       | 滚动保持流畅       |
| 1000 个公式       | 不阻塞输入         |
| 100 个 Mermaid 图 | 懒加载渲染         |
| 输入延迟          | p95 < 16–32ms      |
| 首屏可编辑        | < 500ms–1s         |

<aside>
📐

以上指标须做成 **自动化基准测试**，并 **在 Windows / macOS / Linux 三平台分别跑**（Linux 单列对待，WebKitGTK 风险最高）。

</aside>

---

## 10. 测试与质量保障

- **保真度护栏**：CommonMark / GFM 规范测试 + 自建 round‑trip 黄金集，纳入 CI 回归
- **性能护栏**：性能预算自动化基准，三平台分别跑
- **IME 专项测试**：中文输入法 composition × ProseMirror 装饰/ghost 隐藏/还原的交互用例
- **导出一致性**：HTML/PDF/DOCX 与编辑所见的差异断言
- **单元/集成/E2E**：编辑器命令、文件读写原子性、冲突解决、缓存失效

---

## 11. 风险登记表（Top 5）

| 风险                        | 影响 | 缓解措施                                   | 何时验证 |
| --------------------------- | ---- | ------------------------------------------ | -------- |
| Linux WebKitGTK 性能/兼容差 | 高   | 早做三平台基准；Linux 设定差异化预期       | Phase 3  |
| Milkdown 大文档性能天花板     | 高   | 超大文件降级 TextViewer；选区/大纲走 PM 宏而非全文序列化 | Phase 3  |
| IME × 装饰冲突              | 中高 | 设为 Phase 1 专项而非一行需求              | Phase 1  |
| 双解析器语义分歧            | 中   | comrak 唯一真相 + round‑trip 黄金测试      | Phase 3  |
| DOCX/LaTeX 导出成本         | 中   | Pandoc sidecar，后置实现                   | Phase 4  |

---

## 12. 开发路线（Milestones）

> **状态（Milkdown swap 后）**：Phase 1–2 是旧自研编辑器时代的立项清单，仅作历史
> 记录。Markdown 编辑核已切换为 Milkdown Crepe（所见即所得，无源码模式），
> 大纲/主题/FTS/自动保存/冲突解决均已在新核上落地。

### Phase 1 — 基础编辑器（稳定可用）✅ 已被 Milkdown 方案取代落地

- [x] Tauri 应用壳
- [x] 打开/保存 Markdown（temp + 原子 rename）
- [x] Milkdown Crepe 编辑核（ProseMirror + remark）+ Tab 池化常驻
- [x] 基础主题、大纲、SQLite FTS5 搜索、自动保存
- [x] **中文输入法 × 编辑专项（composition 期间隐藏 ghost/拒绝接受）**
- [x] **CSP / HTML 净化基线**

### Phase 2 — 所见即所得体验（已在 Crepe 上落地）✅

- [x] 标题/粗体/斜体/链接/任务列表/表格/图片/公式/代码块（含语言高亮与 Mermaid 预览）
- [x] 斜杠菜单、块拖拽把手、选中浮动工具条、链接悬浮卡
- [x] 光标邻近代码块源码切换（Crepe CodeMirror 预览/编辑切换）

### Phase 3 — 公式/图表/代码增强（超过 Typora 的技术文档体验）

- [x] KaTeX 主线程渲染 + 缓存 + Crepe CodeMirror 50+ 语言（`@codemirror/language-data` 懒加载）
- [x] **Mermaid 主线程隐藏 DOM 调度方案**（去抖 + 缓存 + idle 调度 + Worker 回退通道）
- [x] 公式/图表错误提示、图表导出
- [ ] **round‑trip 黄金测试集落地**（语义保真，允许 remark 归一化）
- [x] 大文档性能优化（512KB 降级 TextViewer；旧 Live Preview 基准随旧核删除）

### Phase 4 — 高级生产力（差异化）

- [ ] 命令面板、多标签页、工作区、文件树
- [ ] 双链、标签、全文搜索（→ Tantivy）、Git 集成、版本历史
- [ ] HTML/PDF 导出 → DOCX/LaTeX（Pandoc sidecar）
- [ ] 插件系统（沙箱）、主题市场

---

## 13. 验收标准（Definition of Done）

- 性能预算全部达标，且三平台基准通过
- round‑trip 黄金测试 0 回归
- 安全：净化 + CSP 通过渗透自测，恶意 `.md` 无法执行脚本
- 自动保存断电/崩溃恢复测试通过
- 文档与实现一致，本文档随版本更新

---

## 14. 一句话总结

> 以 **Markdown 源文本为核心、CodeMirror 6 为编辑内核、comrak 为语义真相、Worker + 缓存保障性能、KaTeX/Mermaid/CM6 代码高亮增强技术文档体验、中文排版与主题系统提升美观度** 的 Tauri Markdown 编辑器；把超越 Typora 的赌注押在性能、生态、中文排版与开源上。
