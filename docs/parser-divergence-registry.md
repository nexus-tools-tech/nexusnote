# Parser Divergence Registry

> **状态（Milkdown swap 后）：Markdown 编辑视图解析器已由 Lezer 换为
> ProseMirror + remark（Milkdown Crepe，见 `packages/nexus-engine`，对照上游
> Milkdown 行为）。下表 “Lezer / Live Preview” 列描述的是已移除
> 的旧 `@nexus-note/editor` 行为，仅作历史记录；现行对照为 **remark（视图）
> vs comrak（导出语义源）**。Lezer（`@lezer/markdown`）现仅用于纯文本/代码
> Tab 的语法高亮（`TextViewer`），不再参与 Markdown 渲染。

This document records known (acceptable) semantic differences between the two parsers used in NexusNote:

- **Lezer** (`@lezer/markdown` + GFM extension): Used for editor syntax highlighting and Live Preview decoration. Incremental, stream-oriented, optimized for editing.
- **comrak** (Rust): Used for semantic HTML rendering and export. Full GFM spec compliance, single-pass AST to HTML.

## Principle

> Lezer is the editor's **view** parser; comrak is the **source of truth** for rendering and export.
> Live Preview decorations reflect Lezer's parse tree, while export uses comrak's output.
> Known divergences are documented here and must not introduce semantic inconsistencies for users.

## Registry

| #   | Feature                         | Lezer Support      | Comrak Support           | Live Preview Behavior                                   | Export Behavior                                                                   | Status         |
| --- | ------------------------------- | ------------------ | ------------------------ | ------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------- |
| 1   | ATX Headings `#`                | ✅ Native node     | ✅ Native                | Hide `#` markers, style content                         | `<h1>`–`<h6>`                                                                     | `mustMatch`    |
| 2   | Setext Headings `===`           | ✅ Native node     | ✅ Native                | Style content, hide underline                           | `<h1>`–`<h2>`                                                                     | `mustMatch`    |
| 3   | Emphasis `*italic*`             | ✅ Native node     | ✅ Native                | Hide `*` delimiters, style content                      | `<em>`                                                                            | `mustMatch`    |
| 4   | Strong `**bold**`               | ✅ Native node     | ✅ Native                | Hide `**`, style content                                | `<strong>`                                                                        | `mustMatch`    |
| 5   | Strikethrough `~~text~~`        | ✅ Native node     | ✅ Native                | Hide `~~`, style content                                | `<del>`                                                                           | `mustMatch`    |
| 6   | Inline Code `` `code` ``        | ✅ Native node     | ✅ Native                | Hide backticks, style content                           | `<code>`                                                                          | `mustMatch`    |
| 7   | Fenced Code ` ` ```             | ✅ Native node     | ✅ Native                | Replace with CodeBlockWidget                            | `<pre><code>`                                                                     | `mustMatch`    |
| 8   | Link `[text](url)`              | ✅ Native node     | ✅ Native                | Hide `[]` and `(url)`, style content                    | `<a href>`                                                                        | `mustMatch`    |
| 9   | Image `![alt](src)`             | ✅ Native node     | ✅ Native                | Replace with ImageWidget                                | `<img>`                                                                           | `mustMatch`    |
| 10  | Horizontal Rule `---`           | ✅ Native node     | ✅ Native                | Replace with DividerWidget                              | `<hr>`                                                                            | `mustMatch`    |
| 11  | Blockquote `>`                  | ✅ Native node     | ✅ Native                | Apply CSS decoration                                    | `<blockquote>`                                                                    | `mustMatch`    |
| 12  | List Items                      | ✅ Native node     | ✅ Native                | Style list markers                                      | `<ul><li>` / `<ol><li>`                                                           | `mustMatch`    |
| 13  | Task List `- [ ]`               | ✅ Native node     | ✅ Native                | Replace with TaskCheckboxWidget                         | `<input type="checkbox">`                                                         | `mustMatch`    |
| 14  | HTML Block                      | ✅ Native node     | ✅ Native                | Sanitized HTML preview via HtmlBlockWidget              | Raw HTML when `allow_safe_html` / sanitize off; otherwise escaped                 | `mustMatch`    |
| 15  | Inline HTML                     | ⚠️ Partial         | ✅ Full                  | Basic tag detection                                     | Full inline HTML                                                                  | `lezerLimited` |
| 16  | Tables (GFM)                    | ✅ GFM extension   | ✅ Full                  | Replace with TableWidget                                | `<table>`                                                                         | `mustMatch`    |
| 17  | Footnote `[^1]`                 | ✅ Lezer extension | ✅ Full (GFM)            | Lezer parser + FootnoteRefWidget/FootnoteDefWidget      | `<section class="footnotes">`                                                     | `mustMatch`    |
| 18  | Strikethrough `~single~`        | ✅ Lezer extension | ✅ Full                  | Hide `~`, style content (TildeStrikethrough node)       | `<del>`                                                                           | `mustMatch`    |
| 19  | Autolink `<url>`                | ⚠️ Partial         | ✅ Full                  | Basic detection                                         | `<a href>`                                                                        | `lezerLimited` |
| 20  | Math `$...$` / `$$...$$`        | ✅ Lezer extension | ✅ math_dollars          | Lezer parser + MathWidget (KaTeX Worker)                | KaTeX CSS classes                                                                 | `mustMatch`    |
| 21  | Citation `@key` / `[@key]`      | ✅ Lezer extension | ❌ Not supported         | Lezer parser + CitationWidget (AGPL-safe, preview-only) | Pandoc/citeproc sidecar (user responsibility). comrak passes through as raw text. | `lezerOnly`    |
| 22  | Pandoc Div `:::` / Span `[...]` | ✅ Lezer extension | ❌ Not supported         | Lezer parser + styled container Widget                  | Raw text passthrough                                                              | `lezerOnly`    |
| 23  | Pandoc Grid Table               | ✅ Lezer extension | ❌ Not supported         | Lezer parser + EditableTableWidget                      | Raw text passthrough                                                              | `lezerOnly`    |
| 24  | YAML Frontmatter                | ✅ Lezer extension | ❌ Not supported         | Lezer parser + foldable block Widget                    | Stripped from output                                                              | `lezerOnly`    |
| 25  | Wiki Link `[[target]]`          | ❌ Not native      | ❌ Not supported         | Regex detection in live-preview                         | N/A                                                                               | `plugin`       |
| 26  | Mermaid ` `mermaid ```          | ❌ Not native      | ❌ Not supported         | FencedCode detection + MermaidWidget                    | N/A (custom)                                                                      | `plugin`       |
| 27  | Definition List                 | ⚠️ HTMLBlock only  | ⚠️ Partial (not default) | Basic `<dl>` preview via DefinitionListWidget           | Raw HTML in block when sanitize off                                                 | `lezerLimited` |
| 28  | Table of Contents `[TOC]`       | ❌ Not supported   | ✅ preprocess            | Not rendered in Live Preview                            | Expanded to `<nav class="table-of-contents">` in export preprocess                | `comrakOnly`   |

## Legend

- `mustMatch`: Both parsers must produce equivalent structure. CI enforces.
- `lezerOnly`: Lezer has full support via custom extension; comrak does not support this feature. Live Preview is authoritative.
- `comrakOnly`: Only supported by comrak. Export is authoritative; editor may have reduced preview.
- `lezerLimited`: Lezer has basic/incomplete support. Live Preview falls back to regex/text-based detection.
- `plugin`: Neither parser natively supports this. Custom plugin/regex handles it in the editor.
- `unused`: Feature exists in one parser but not enabled/used in NexusNote.

## Acceptance Criteria

For each `mustMatch` feature:

1. Lezer syntax tree node is correctly emitted
2. comrak HTML output includes the correct semantic element
3. Live Preview decoration correctly transforms/hides/replaces the source syntax
4. Export output correctly renders the feature

## Related Documents

- [AGPL Citeproc Decision](rendering/agpl-citeproc-decision.md) — formal decision to use AGPL-safe citation preview
- [Zettlr Reference Policy](rendering/zettlr-reference-policy.md) — GPL compliance boundary
- [Preview Behavior Spec](rendering/preview-behavior-spec.md) — behavioral specification

## CI Enforcement

- Golden tests run on both Lezer-based Live Preview snapshots and comrak-based HTML export snapshots
- `tests/golden/divergence-registry.json` is machine-readable and checked for consistency
- New fixtures must update both parser outputs
