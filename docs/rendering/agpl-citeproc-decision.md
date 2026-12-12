# AGPL Citeproc 合规决策

> 版本：v1.0 · 日期：2026-06-11 · 状态：**最终**

## 背景

Zettlr 使用 [`citeproc`](https://www.npmjs.com/package/citeproc)（AGPL-3.0 许可证）进行引文渲染。NexusNote 在 Phase 3 中需要引文预览功能，必须决定是否引入 citeproc AGPL 依赖。

## 选项评估

| 选项              | 方案                                    | 许可证影响        | 功能完整度                   | 实施复杂度 |
| ----------------- | --------------------------------------- | ----------------- | ---------------------------- | ---------- |
| **A**             | 直接集成 citeproc                       | 整个应用变为 AGPL | 完整（样式预览、排序、格式） | 低         |
| **B** ✅ **已选** | AGPL-safe 占位符预览（citeproc 零依赖） | 无影响（MIT）     | 预览占位符 + 导出侧车        | 低         |
| **C**             | 仅导出时渲染（Pandoc/citeproc 侧车）    | 无影响            | 编辑时无预览，导出完整       | 中         |

## 决策：选项 B — AGPL-safe 占位符预览

**采用理由**：

1. 保持 NexusNote MIT 许可证干净，不引入 GPL 传染性约束
2. 功能需求：编辑时识别 `@key` / `[@key]` 语法并以可视化占位符展示，满足大多数使用场景
3. 导出完整性：通过 Pandoc/citeproc 侧车（用户自行安装）实现完整引文格式化
4. 社区预期：引文预览是辅助功能，非核心编辑必需

### 实施验证

- ✅ `packages/editor/src/parser/citation.ts` — Lezer 解析器识别 `@key` / `[@key]` 语法节点（MIT）
- ✅ `packages/editor/src/renderers/render-citations.ts` — `CitationWidget` 渲染着色占位符（MIT），**不含 citeproc 导入**
- ✅ `apps/desktop/src/lib/components/PreferencesModal.svelte` — 引文预览可独立开关（MIT）
- ✅ `src-tauri/src/core/markdown.rs` — comrak 导出时引文作为纯文本透传（MIT）
- ✅ `docs/parser-divergence-registry.md` — 引文标记为 `lezerOnly`

### 禁止行为

- ❌ 禁止在 `packages/` 中引入 `citeproc` npm 包
- ❌ 禁止将 `citeproc` 作为 Tauri 构建依赖
- ❌ 禁止在 `packages/render-worker` 中添加引文渲染逻辑

## 未来变更路径

如果后续法律评审确认 AGPL 可接受，或社区需求强烈要求完整的引文预览：

1. 创建一个独立的 `packages/citation/` 包（MIT → AGPL，需与主包许可证隔离）
2. 通过插件系统（`PluginRegistry`）按需加载
3. 或采用 MIT 兼容替代方案（如 `@citation-js/core` MIT 许可证）

## 参考

- [Zettlr Reference Policy](zettlr-reference-policy.md) §Citation/Citeproc AGPL Note
- [Parser Divergence Registry](../parser-divergence-registry.md) §21 Citation
- [Zettlr 级渲染替换方案](../../zettlr级渲染替换_288bda3c.plan.md) §Phase 0
