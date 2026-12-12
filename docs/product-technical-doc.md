<aside>
🛠️

本文是 [Tauri Markdown 编辑器 — 产品开发文档（v1）](https://www.notion.so/Tauri-Markdown-v1-e2684abf21d84226a83b1a0155add0b3?pvs=21) 的**工程落地版**。产品文档定「做什么 / 为什么」，本文档定「怎么写代码」：仓库结构、IPC 契约、类型定义、模块边界、构建配置、任务拆解，**可直接开发**。

</aside>

> 版本：v1·草案 · 状态：待评审 · 维护：架构/选型变更需同步产品文档的 ADR 表。

---

## 0. 阅读顺序与适用人群

- **新人上手**：§1（版本锁定）→ §2（仓库结构）→ §3（构建）→ §12（Phase 1 任务）
- **前端**：§5（IPC）§6（类型）§7（CM6）§8（Worker）§9（缓存）§10（主题）
- **后端**：§4（进程模型）§5（IPC）§11（Rust 模块）
- **QA / DevOps**：§13（测试）§14（CI）§15（规范）

---

## 1. 技术栈与版本锁定

<aside>
📌

**决策**：UI 外壳正式锁定 **Svelte 5（runes）+ Vite**（对应产品文档 ADR-5，在 Solid / Svelte 中选定 Svelte）。Solid 作为备选仅在 Svelte 出现阻碍时重评。

</aside>

| 层               | 技术                             | 版本（下限） | 备注                     |
| ---------------- | -------------------------------- | ------------ | ------------------------ |
| 桌面框架         | Tauri                            | 2.x          | capabilities 权限模型    |
| 后端             | Rust                             | stable 1.78+ | edition 2021             |
| 前端语言         | TypeScript                       | 5.4+         | strict 模式              |
| UI 框架          | Svelte                           | 5.x          | runes（$state/$derived） |
| 构建             | Vite                             | 5.x          | • @tauri-apps/cli        |
| 包管理           | pnpm                             | 9.x          | workspace                |
| 编辑核心         | @codemirror/\* + @lezer/markdown | 6.x          | 见 §16 依赖清单          |
| 公式             | katex                            | 0.16+        | Worker renderToString    |
| 图表             | mermaid                          | 11.x         | 主线程隐藏 DOM           |
| 代码高亮         | @codemirror/lang-\*（50+ 语言）  | 6.x          | 动态 import 按需加载     |
| 净化             | dompurify                        | 3.x          | 所有渲染输出             |
| Markdown（Rust） | comrak                           | 0.2x         | 唯一语义/导出真相        |
| 文件监听         | notify（Rust）                   | 6.x          | 跨平台                   |
| 本地存储         | rusqlite（Rust）                 | 0.31+        | FTS5 + 缓存              |

<aside>
❗

版本锁定以 `pnpm-lock.yaml` 与 `Cargo.lock` 为准；本表是「下限 + 意图」，升级需走 §15 的依赖变更流程。

</aside>

---

## 2. 仓库结构（Monorepo）

```
nexus-note/
├─ package.json                # pnpm workspace 根
├─ pnpm-workspace.yaml
├─ turbo.json                  # （可选）任务编排
├─ src-tauri/                  # Rust 后端 + Tauri 壳
│  ├─ Cargo.toml
│  ├─ tauri.conf.json
│  ├─ capabilities/            # 权限集（最小权限）
│  └─ src/
│     ├─ main.rs               # 入口，builder + invoke_handler
│     ├─ commands/             # #[tauri::command] 编排层
│     │  ├─ mod.rs
│     │  ├─ fs.rs              # open/save/read_dir
│     │  ├─ watch.rs           # 文件监听
│     │  ├─ search.rs          # FTS5
│     │  ├─ export.rs          # HTML/PDF
│     │  ├─ render.rs          # comrak 渲染
│     │  └─ assets.rs          # 图片/附件
│     ├─ core/                 # 纯逻辑（无 Tauri 依赖，可单测）
│     │  ├─ atomic_write.rs    # temp + rename
│     │  ├─ markdown.rs        # comrak 封装
│     │  ├─ index.rs           # 搜索索引
│     │  └─ cache.rs           # SQLite 缓存
│     └─ error.rs              # 统一错误类型
│
├─ packages/
│  ├─ nexus-engine/             # Markdown 编辑核：Milkdown Crepe + EditorHandle
│  ├─ nexus-utils/              # Frontmatter / autosave / 导出预处理（无 CM6）
│  ├─ cm-ghost/              # 纯文本/代码 Tab 的 CM6 ghost 与 inline diff
│  ├─ handlers/              # 文档路由 + MarkdownViewer / TextViewer 等
│  ├─ document-core/         # TabState / 文档模型类型
│  ├─ mermaid-host/           # 主线程隐藏 DOM 调度器
│  ├─ mermaid-worker/         # Worker 渲染（回退/加速通道）
│  ├─ ipc/                    # 前后端 IPC 契约（TS 类型 + invoke 封装）
│  ├─ cache/                  # 前端渲染缓存（LRU + 持久化）
│  └─ theme/                  # 主题 token + CSS（含打印样式）
│
├─ apps/
│  └─ desktop/                # Svelte 应用外壳
│     └─ src/
│        ├─ main.ts
│        ├─ App.svelte
│        ├─ lib/stores/        # 状态管理
│        └─ lib/components/    # 侧边栏/标签/命令面板
│
└─ tests/
   ├─ golden/                  # round-trip 黄金集
   ├─ bench/                   # 性能基准
   └─ e2e/                     # WebDriver/tauri-driver
```

**依赖方向（单向，不允许环依赖）**：

```
apps/desktop → packages/{nexus-engine, handlers, ipc, cache, theme, mermaid-host, …}
packages/nexus-engine → packages/{nexus-utils, sanitize, logger} + @milkdown/*
packages/handlers → packages/{nexus-engine, document-core, mermaid-host, …}
packages/mermaid-host → packages/{mermaid-worker, cache, sanitize}
src-tauri/commands → src-tauri/core
src-tauri/core → （无 Tauri 依赖，纯逻辑，可单测）
```

---

## 3. 构建与工具链

### 3.1 关键配置文件

`tauri.conf.json`（要点）：

```json
{
  "build": {
    "frontendDist": "../apps/desktop/dist",
    "devUrl": "<http://localhost:1420>",
    "beforeDevCommand": "pnpm --filter desktop dev",
    "beforeBuildCommand": "pnpm --filter desktop build"
  },
  "app": {
    "security": {
      "csp": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' asset: data: blob:; font-src 'self' data:; connect-src 'self' ipc: <http://ipc.localhost>"
    }
  }
}
```

<aside>
🔐

CSP 中 **不允许** `script-src 'unsafe-inline'`；KaTeX/Mermaid 需的 `style-src 'unsafe-inline'` 仅限样式。所有输出先过 DOMPurify（§8.2）。

</aside>

### 3.2 常用命令

```bash
pnpm install              # 装所有 workspace 依赖
pnpm dev                  # = tauri dev（起前端 + Rust 热重载）
pnpm build                # = tauri build（产物打包）
pnpm test                 # vitest + cargo test
pnpm test:e2e:smoke       # 端到端冒烟（需 tauri-driver，可 SKIP_E2E_SMOKE=1 跳过）
```

---

## 4. 进程 / 线程模型与数据流

```mermaid
flowchart TD
  subgraph Rust["Rust 主进程"]
    FS["文件 IO / 原子写"]
    WATCH["notify 监听"]
    IDX["FTS5 索引"]
    COMRAK["comrak 渲染/导出"]
  end
  subgraph WV["WebView 主线程"]
    CM["CodeMirror 6"]
    DEC["Live Preview 装饰"]
    MER["Mermaid 隐藏 DOM 调度"]
    UI["Svelte UI 外壳"]
  end
  subgraph W["Render Worker"]
    KATEX["KaTeX"]
    // Code highlighting now via @codemirror/lang-* (Phase 4)
    LINT["lint"]
  end
  CM -- invoke --> FS
  WATCH -- event:file-changed --> UI
  CM -- postMessage --> W
  W -- render result --> DEC
  MER --> DEC
  UI -- invoke --> IDX
  UI -- invoke export --> COMRAK
```

**职责边界**：

- WebView 主线程：输入、光标、装饰调度、Mermaid 渲染（隐藏 DOM）。
- Render Worker：无 DOM 的重计算（KaTeX、语法检查）。代码高亮已迁移至主线程 CM6 @codemirror/lang-\*。
- Rust：所有磁盘/索引/导出/监听。

---

## 5. 前后端 IPC 契约

<aside>
📜

契约为**唯一跨进程边界**。类型定义位于 `packages/ipc`，前后端共享同一套名称/形状。所有 command 返回 `Result<T, AppError>`。

</aside>

### 5.1 Commands（前端 → Rust）

```tsx
// packages/ipc/src/commands.ts
export interface Commands {
  open_file: (a: { path: string }) => FilePayload;
  save_file: (a: { path: string; content: string; baseHash: string }) => SaveResult;
  read_dir: (a: { path: string }) => DirEntry[];
  watch_path: (a: { path: string }) => void;
  unwatch_path: (a: { path: string }) => void;
  build_index: (a: { root: string }) => void; // 异步，进度走 event
  search: (a: { query: string; limit: number }) => SearchHit[];
  render_html: (a: { content: string; opts: RenderOpts }) => string; // comrak
  export_file: (a: { content: string; target: ExportTarget; outPath: string }) => string;
  import_asset: (a: { docPath: string; bytes: number[]; ext: string }) => string; // 返回相对路径
}

export interface FilePayload {
  path: string;
  content: string;
  hash: string;
  mtime: number;
}
export interface SaveResult {
  ok: boolean;
  newHash: string;
  conflict?: ConflictInfo;
}
export interface ConflictInfo {
  externalHash: string;
  externalMtime: number;
}
export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
}
export interface SearchHit {
  path: string;
  line: number;
  snippet: string;
  score: number;
}
export interface RenderOpts {
  gfm: boolean;
  math: boolean;
  sanitize: boolean;
}
export type ExportTarget = 'html' | 'pdf' | 'docx' | 'latex';
```

### 5.2 并发保存与冲突检测

```
save_file(path, content, baseHash):
  current = hash(read(path))            // 磁盘当前
  if current != baseHash:
     return { ok:false, conflict:{ externalHash: current, ... } }   // 交 UI 决策
  atomic_write(path, content)           // temp + fsync + rename
  return { ok:true, newHash: hash(content) }
```

### 5.3 Events（Rust → 前端）

```tsx
// packages/ipc/src/events.ts
export interface Events {
  'file-changed': { path: string; externalHash: string };
  'autosave-status': { state: 'idle' | 'saving' | 'saved' | 'error'; at: number };
  'index-progress': { done: number; total: number };
}
```

---

## 6. 核心数据结构

### 6.1 文档与 Block Index（前端）

```tsx
// Markdown 源文本为唯一真相；BlockIndex 从 Lezer 语法树派生，不独立持久化
export interface DocModel {
  path: string | null;
  text: string; // 唯一真相
  baseHash: string; // 最近一次与磁盘同步的 hash
  dirty: boolean;
}

export interface BlockNode {
  id: string; // 稳定 id = hash(type + from..to 范围归一化)
  type: 'heading' | 'paragraph' | 'list' | 'code' | 'math' | 'table' | 'quote' | 'image';
  from: number;
  to: number; // 源文本偏移
  level?: number; // heading 级别
  lang?: string; // code 语言
  contentHash: string; // 缓存 key 的一部分
}
```

### 6.2 Rust 错误类型

```rust
#[derive(thiserror::Error, Debug, serde::Serialize)]
pub enum AppError {
  #[error("io: {0}")]      Io(String),
  #[error("conflict")]     Conflict,
  #[error("parse: {0}")]   Parse(String),
  #[error("export: {0}")]  Export(String),
}
pub type AppResult<T> = Result<T, AppError>;
```

---

## 7. CodeMirror 6 扩展架构（核心）

> **状态（Milkdown swap 后）：本节描述的是已移除的 `@nexus-note/editor`
> Live Preview 实现（`packages/editor` 已删除）。Markdown WYSIWYG 现为
> Milkdown Crepe（`packages/nexus-engine`，ProseMirror + remark），对照上游
> Milkdown 规范。CM6 仅保留给纯文本/代码 Tab（`TextViewer` +
> `@nexus-note/cm-ghost`）。本节保留作历史记录，新开发以 `nexus-engine` 为准。

<aside>
🧠

Live Preview = **“语法树 → 装饰集 → 根据选区可见性隐藏/还原”** 的 ViewPlugin。参照 Obsidian Live Preview 架构。

</aside>

### 7.1 扩展装配顺序

```tsx
// packages/editor/src/index.ts（已删除 —— 历史存档，非现行架构）
export function createEditor(parent: HTMLElement, doc: string) {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        markdown({ extensions: extendedMarkdownExtensions() }), // 扩展 Lezer 解析器
        renderConfigField, // render-config.ts EditorRenderConfig StateField
        rendererCompartment, // renderers/registry.ts Compartment
        modeSwitcher, // registry.ts 配置切换事务扩展
        editorTheme, // §10 主题
        keymapAll, // 命令
      ],
    }),
  });
}
```

### 7.2 模块化 Renderer 装饰引擎（§2 Phase 1–3）

```tsx
// renderers/base.ts — 工厂函数，每个 renderer 使用 renderInlineWidgets / renderBlockWidgets
const renderHeadings = renderInlineWidgets(
  (node) => node.type.name.startsWith('Heading'),
  (state, node) => new HeaderWidget(state, node),
);

// renderers/registry.ts — Compartment 管理所有 renderer 的注册与切换
const rendererCompartment = new Compartment();
const modeSwitcher = EditorState.transactionExtender.of((tr) => {
  if (tr.effects.some(e => e.is(updateRenderConfig))) {
    return { effects: rendererCompartment.reconfigure(configureRenderers(tr.state.field(renderConfigField))) };
  }
  return null;
});
    // 仅遍历可视区间（视口渲染）
    for (const { from, to } of view.visibleRanges) {
      syntaxTree(view.state).iterate({ from, to, enter: (node) => {
        // 光标落在该节点范围内 → 不隐藏标记（还原源码）
        const active = sel.from <= node.to && sel.to >= node.from
        applyDecoForNode(b, node, active, view)
      }})
    }
    return b.finish()
  }
}, { decorations: v => v.decorations })
```

### 7.3 Widget 类型与异步填充

- `MathWidget` / `MermaidWidget` / `CodeBlockWidget` / `ImageWidget`。
- Widget `toDOM()` 先返回**占位元（骨架 + 缓存命中则直接填充）**，异步结果到达后替换。
- Widget `eq()` 以 `contentHash` 判重，避免重复重建 DOM。

```tsx
class MathWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly hash: string,
  ) {
    super();
  }
  eq(o: MathWidget) {
    return o.hash === this.hash;
  }
  toDOM() {
    const el = document.createElement('span');
    const cached = renderCache.get('math', this.hash);
    if (cached) {
      el.innerHTML = cached;
      return el;
    }
    el.className = 'math-pending';
    workerClient.render({ kind: 'math', src: this.src, hash: this.hash }).then((html) => {
      el.innerHTML = html;
      el.className = 'math';
    });
    return el;
  }
}
```

### 7.4 IME 专项（必须）

<aside>
⚠️

中文输入法 composition 期间，**禁止重建装饰**（监听 `compositionstart/compositionend`，期间暂停 `build`），否则候选词会闪烁/丢字。装饰隐藏/还原也须在 composition 结束后才重算。

</aside>

---

## 8. 公式 / 图表渲染（现行）

> **状态（Milkdown swap 后）**：旧 `packages/render-worker`（KaTeX Web Worker，
> 曾服务已移除的 `@nexus-note/editor` 数学 widget）已删除。现行方案：
>
> - **KaTeX**：Crepe Latex 在主线程内渲染（`katexOptions` 由设置传入）。
> - **Mermaid**：主通道为主线程隐藏 DOM 调度器（`packages/mermaid-host`，去抖 +
>   缓存 + idle 调度），`packages/mermaid-worker` 为回退/加速通道。
> - **代码高亮**：Crepe CodeMirror（`@codemirror/language-data` 懒加载），主线程。

### 8.1 Mermaid 主线程隐藏 DOM 调度器

```tsx
// packages/mermaid-host — Mermaid 强依赖 DOM 测量，不能进 Worker
const host = document.createElement('div');
host.style.cssText = 'position:absolute;left:-99999px;width:1200px;';
document.body.appendChild(host);

const queue: MermaidJob[] = [];
function schedule() {
  requestIdleCallback(async (deadline) => {
    while (queue.length && deadline.timeRemaining() > 4) {
      const job = queue.shift()!;
      const hit = renderCache.get('mermaid', job.hash);
      if (hit) {
        job.resolve(hit);
        continue;
      }
      const { svg } = await mermaid.render(`m_${job.hash}`, job.src, host);
      const safe = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true } });
      renderCache.set('mermaid', job.hash, safe);
      job.resolve(safe);
    }
    if (queue.length) schedule();
  });
}
// 入队前做去抖（同一代码块连续输入合并）
```

---

## 9. 渲染缓存设计

```tsx
// packages/cache（领域无关的 LRU；现行仅 mermaid 域有运行时调用）
type Domain = 'math' | 'mermaid' | 'code' | 'blockHeight';
key = `${domain}:${hash}`; // hash = xxhash(src + 影响因子如 theme/display)
```

- **一级**：内存 LRU（上限按条数 + 估算字节）。
- **二级**：Rust 侧 SQLite 表 `render_cache(domain, hash, html, updated_at)`，跨会话持久化。
- **失效**：内容变→hash 变→自然 miss；theme 切换时相关域整体失效（因 theme 进入 hash）。
- 旧虚拟滚动的块高度缓存已随 `@nexus-note/editor` 删除；大文件改走 TextViewer 降级。

---

## 10. 主题与中文排版系统

### 10.1 Token 架构

```tsx
export interface ThemeTokens {
  font: { cjk: string; latin: string; mono: string };
  scale: { h1: number; h2: number; h3: number; body: number; lineHeight: number };
  layout: { maxWidth: string; paragraphSpacing: string };
  color: { bg: string; fg: string; accent: string; codeBg: string; selection: string };
  cjk: { punctuationKerning: boolean; latinSpacing: boolean }; // 中英混排
}
```

- 主题输出为 **CSS 变量**（`:root{--font-cjk:...}`），运行时可切。
- 内置 10 套主题（见产品文档 §6.7），均为一份 `ThemeTokens` JSON + 可选 `custom.css`。
- 中英混排：通过 `text-spacing-trim` / 手动标点振足类实现，不依赖 Tailwind Typography。

---

## 11. Rust 后端模块设计

### 11.1 原子写

```rust
pub fn atomic_write(path: &Path, content: &str) -> AppResult<()> {
  let dir = path.parent().ok_or(AppError::Io("no parent".into()))?;
  let mut tmp = NamedTempFile::new_in(dir).map_err(io)?;
  tmp.write_all(content.as_bytes()).map_err(io)?;
  tmp.as_file().sync_all().map_err(io)?;       // fsync
  tmp.persist(path).map_err(|e| AppError::Io(e.to_string()))?; // 原子 rename
  Ok(())
}
```

### 11.2 搜索索引（FTS5）

```sql
CREATE VIRTUAL TABLE docs USING fts5(path UNINDEXED, body, tokenize='unicode61');
```

- 中文分词：MVP 用 `unicode61`（按字）+ 前缀匹配；后期可接入结巴/jieba sidecar 或迁移 Tantivy。
- `build_index` 增量扫描，进度走 `index-progress` event。

### 11.3 导出管线

- **HTML**：comrak → 注入主题 CSS（与编辑器同源）→ DOMPurify。
- **PDF**：Tauri WebView “打印到 PDF” 或隐藏窗口打印。
- **DOCX/LaTeX**：Pandoc sidecar（随应用分发二进制），**Phase 4**。

---

## 12. Phase 1 任务拆解（可直接开工）

<aside>
✅

以下为 Phase 1（基础编辑器）的文件级任务。完成即可进入 Phase 2。

</aside>

### 12.1 脚手架与壳

- [ ] `pnpm` workspace + Tauri v2 初始化（`src-tauri/`, `apps/desktop/`）
- [ ] `tauri.conf.json` CSP + capabilities 最小权限
- [ ] CI 骨架（§14）

### 12.2 后端文件 IO

- [ ] `core/atomic_write.rs` + 单测
- [ ] `commands/fs.rs`：`open_file` / `save_file`（含 baseHash 冲突检测）/ `read_dir`
- [ ] `commands/watch.rs`：notify → `file-changed` event

### 12.3 编辑器内核（历史里程碑，已被 Milkdown swap 取代）

> 本节是旧自研编辑器时代的立项清单，仅作历史记录：`packages/editor` 已删除；
> Markdown 编辑核现为 Milkdown Crepe（`packages/nexus-engine`），大纲/查找替换/
> IME 防护等能力已在新核上重做（ghost 为 PM decoration，查找替换走
> `EditorHandle`），源码/沉浸双模式不再提供。

- [ ] `packages/editor`：CM6 + `@lezer/markdown` 高亮
- [ ] 大纲 `outline.ts`、折叠、查找替换、多光标
- [ ] **`imeCompositionGuard()` IME 专项 + 用例**
- [ ] 源码/沉浸模式切换开关（装饰引擎可关）

### 12.4 状态与保存

- [ ] `lib/stores`：DocModel、dirty 跟踪
- [ ] 自动保存（去抖 + `autosave-status` event）
- [ ] 冲突解决 UI（保留本地 / 采用外部 / 对比）

### 12.5 搜索与安全基线

- [ ] `commands/search.rs` FTS5 + `build_index`
- [ ] **DOMPurify 封装 + CSP 验证（恶意 `.md` 用例）**

### 12.6 Phase 1 验收

- [ ] 1MB 文档秒开、输入无感延迟（基准脚本）
- [ ] 断电/崩溃不丢文（原子写测试）
- [ ] IME 输入无闪烁/丢字

---

## 13. 测试架构

| 类型      | 工具                       | 范围                            |
| --------- | -------------------------- | ------------------------------- |
| 前端单测  | Vitest                     | 编辑核、缓存、IPC 封装          |
| Rust 单测 | cargo test                 | atomic_write、comrak 封装、索引 |
| E2E       | tauri-driver + WebdriverIO | 开关文件、冲突解决              |

> 旧 Live Preview 时代的 `tests/golden/`（round-trip 黄金集）与 `tests/bench/`
>（性能基准）已随旧核删除；导出语义黄金保留在 Rust 侧测试。

---

## 14. CI / CD

```mermaid
flowchart LR
  PR["PR"] --> LINT["lint + typecheck"]
  LINT --> UT["单测 + E2E smoke"]
  UT --> BUILD["三平台 build\\n(win/mac/linux)"]
  BUILD --> ART["产物 + 报告"]
```

- 矩阵：`windows-latest` / `macos-latest` / `ubuntu-latest`。
- 门禁：lint/typecheck/单测/黄金集必过；基准回退超阈值告警（Linux 不阻塞但记录）。

---

## 15. 编码规范与协作

- **分支**：trunk-based，`main` 可发布；特性分支短生命。
- **提交**：Conventional Commits（`feat:` / `fix:` / `perf:` / `refactor:`）。
- **代码风格**：TS 走 ESLint + Prettier（strict）；Rust 走 `cargo fmt` + `clippy -D warnings`。
- **依赖变更**：锁文件 + PR 说明；跨大版升级需更新产品文档 ADR 表。
- **错误处理**：Rust 统一 `AppError`；前端 IPC 封装统一 try/catch 转 `Result`。

---

## 16. 关键依赖清单

| 前端（npm）                                                                                                                            | 后端（crate）                            |
| -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| @codemirror/state, @codemirror/view, @codemirror/commands, @codemirror/search, @codemirror/language, @lezer/markdown, @lezer/highlight | tauri, serde, serde_json, thiserror      |
| katex, mermaid, @codemirror/lang-\*, dompurify                                                                                         | comrak, notify, rusqlite (bundled, fts5) |
| svelte, vite, @tauri-apps/api                                                                                                          | tempfile, xxhash-rust, walkdir           |

---

## 17. 与产品文档的映射

| 产品文档章节      | 本文档落地章节                            |
| ----------------- | ----------------------------------------- |
| §3 总体架构 / ADR | §2 仓库结构 · §4 进程模型 · §11 后端      |
| §4 技术选型       | §1 版本锁定 · §16 依赖清单                |
| §5.2 双解析器契约 | §11.3 导出 · §13 黄金集                   |
| §6 功能模块       | §7 CM6 · §8 Worker · §10 主题             |
| §8 安全 · §9 性能 | §3.1 CSP · §8.3 调度 · §9 缓存 · §13 基准 |
| §12 路线          | §12 Phase 1 任务拆解                      |
