# VS Code Markdown Preview Style Specification

> **状态（Milkdown swap 后）：本文档针对已移除的自研渲染器，仅作历史记录。**
> 现行 Markdown 渲染以 Milkdown Crepe 上游样式为准（`crepe-host.css`），
> 导出语义以 comrak 为准。

> Version: 1.0 · Reference: VS Code `markdown-language-features/media/markdown.css` + GitHub Flavored Markdown
> This document is the single source of truth for NexusNote markdown rendering acceptance.

## Scope

Applies to all three rendering surfaces:

| Surface         | Pipeline                 | CSS scope                      |
| --------------- | ------------------------ | ------------------------------ |
| Live Preview    | CM6 Decorators + Widgets | `.cm-editor`, `.md-*`          |
| AI Chat         | marked → sanitized HTML  | `.cursor-md`                   |
| Export HTML/PDF | comrak → HTML            | `.export-body`, `@media print` |

## CSS Custom Properties (`--md-*`)

### Light theme

| Token                        | Value                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------- |
| `--md-font-family`           | `var(--font-cjk)` — prose (headings, body, lists, tables)                     |
| `--md-font-family-mono`      | `var(--font-mono)` — code blocks, inline code, frontmatter                    |
| `--md-font-size`             | `14px` — body baseline                                                        |
| `--md-font-size-code`        | `calc(--md-font-size * 0.85)` — fenced code, frontmatter body                 |
| `--md-font-size-small`       | `calc(--md-font-size * 0.875)` — captions, footnotes, errors                  |
| `--md-font-size-ui`          | `calc(--md-font-size * 11/14)` — widget headers, copy buttons                 |
| `--md-font-size-compact`     | `calc(--md-font-size * 12/14)` — context menus                                |
| `--md-font-size-micro`       | `calc(--md-font-size * 10/14)` — badges, toggles                              |
| `--md-font-size-badge`       | `calc(--md-font-size * 9/14)` — table align badges                            |
| `--md-line-height`           | `22px` (14px font → VS Code preview)                                          |
| `--md-max-width`             | `980px` (preview caps content width; VS Code uses panel width − 52px padding) |
| `--md-foreground`            | `#24292f`                                                                     |
| `--md-link`                  | `#0969da`                                                                     |
| `--md-link-hover`            | `#0969da`                                                                     |
| `--md-code-bg`               | `rgba(175, 184, 193, 0.2)`                                                    |
| `--md-code-fg`               | `#24292f`                                                                     |
| `--md-border`                | `#d0d7de`                                                                     |
| `--md-table-header-bg`       | `#f6f8fa`                                                                     |
| `--md-blockquote-border`     | `#d0d7de`                                                                     |
| `--md-heading-border`        | `#d0d7de`                                                                     |
| `--md-block-margin`          | `16px`                                                                        |
| `--md-heading-margin-top`    | `24px`                                                                        |
| `--md-heading-margin-bottom` | `16px`                                                                        |
| `--md-code-block-bg`         | `#f6f8fa`                                                                     |

### Dark theme

| Token                    | Value                      |
| ------------------------ | -------------------------- |
| `--md-foreground`        | `#e6edf3`                  |
| `--md-link`              | `#4493f8`                  |
| `--md-link-hover`        | `#4493f8`                  |
| `--md-code-bg`           | `rgba(110, 118, 129, 0.4)` |
| `--md-code-fg`           | `#e6edf3`                  |
| `--md-border`            | `#30363d`                  |
| `--md-table-header-bg`   | `#161b22`                  |
| `--md-blockquote-border` | `#30363d`                  |
| `--md-heading-border`    | `#30363d`                  |
| `--md-code-block-bg`     | `#161b22`                  |

## Element Specifications

### Typography (all surfaces)

Two font families only:

- **Prose** (`--md-font-family` → `--font-cjk`): headings, paragraphs, lists, tables, blockquotes, links, widget chrome labels
- **Mono** (`--md-font-family-mono` → `--font-mono`): inline code, fenced code, frontmatter values, HTML blocks

Size tiers (derived from `--md-font-size`):

| Tier        | Token                                           | Use                                 |
| ----------- | ----------------------------------------------- | ----------------------------------- |
| Body        | `--md-font-size`                                | default text, table cells           |
| Heading     | `calc(--md-font-size * --md-hN-scale)`          | H1–H6                               |
| Inline code | `0.85em`                                        | scales with heading/body context    |
| Code block  | `--md-font-size-code`                           | fixed from body baseline            |
| Secondary   | `--md-font-size-small`                          | footnotes, captions, error messages |
| UI chrome   | `--md-font-size-ui` / `--md-font-size-compact`  | headers, menus, copy buttons        |
| Micro       | `--md-font-size-micro` / `--md-font-size-badge` | toggles, alignment badges           |

Preview mode must not override scroller typography with source-mode user font settings.

### Headings

| Level | font-size | font-weight | border-bottom | margin-top | margin-bottom |
| ----- | --------- | ----------- | ------------- | ---------- | ------------- |
| H1    | 2em       | 600         | none          | 24px       | 16px          |
| H2    | 1.5em     | 600         | none          | 24px       | 16px          |
| H3    | 1.25em    | 600         | none          | 24px       | 16px          |
| H4    | 1em       | 600         | none          | 24px       | 16px          |
| H5    | 0.875em   | 600         | none          | 24px       | 16px          |
| H6    | 0.85em    | 600         | none          | 24px       | 16px          |

- No h3/h4 gutter labels in preview mode
- Heading color: `--md-foreground` (not accent)

### Body / Paragraphs

- font-size: 14px, line-height: 22px (VS Code preview exact)
- paragraph spacing: blank source lines are not rendered (`display: none`); paragraph gaps apply `padding-bottom: 16px` on the preceding line only
- strong: font-weight 600, same color as body

### Links

- color: `--md-link`
- text-decoration: none (default)
- hover: underline, underline-offset 2px
- Document accent variants do NOT override link color

### Inline code

- background: `--md-code-bg`
- border: 1px solid `--md-border`
- border-radius: 3px
- padding: 0.2em 0.4em
- font-size: 0.85em (relative to current block)
- font-family: `--md-font-family-mono`

### Code blocks

- background: `--md-code-block-bg`
- border: 1px solid `--md-border` on widget root only (no nested duplicate borders)
- border-radius: 3px
- padding: `--md-code-block-padding` (16px) on `<pre>` — equal on all four sides
- font-family: `--md-font-family-mono`
- font-size: 85% (`calc(--md-font-size * 0.85)`) — set once on `.md-code-widget` / `.md-code-widget--plain` root; `<pre>` and highlight spans inherit
- Plain fences (no language): no header row
- Language fences: lowercase lang label + copy button on hover; header uses bottom divider only

### Tables

- border-collapse: collapse
- th, td: border 1px solid `--md-border`, padding 5px 10px
- thead background: `--md-table-header-bg`
- No zebra striping, no row hover highlight
- Preview mode: toolbar hidden by default, visible on hover

### Horizontal rule

- border-top: 1px solid `--md-border`
- height: 0, padding: 0, margin: 0 (spacing from adjacent heading/list margins)
- No thick borders or extra padding around the line

### Blockquote

- border-left: 4px solid `--md-blockquote-border`
- padding-left: 16px
- no background color
- no forced italic

### Lists

- padding-left: 2em per nesting level
- item spacing: 0 (no extra vertical padding between items)
- list tail: last item in a block gets padding-bottom 0.7em (VS Code ul/ol margin-bottom)
- marker column: 1.5em + 0.35em gap
- marker color: same as body text

### Task lists

- checkbox border: `--md-border`
- checked background: `--md-link`

### Mermaid

- engine: Mermaid 11, `theme: base` + VS Code–derived `themeVariables` (same strategy as Cursor built-in preview)
- look: `classic`
- light: grey node fill (`--wb-tab-strip-background` / `#f3f3f3`), white subgraph body, grey borders/edges
- dark: derived from dark workbench tokens (`#1e1e1e` canvas, `#2a2d2e` nodes)
- not the legacy Mermaid `default` yellow/lavender palette
- `htmlLabels: false`
- container padding: 16px 0, no extra border
- SVG sanitized via `sanitizeMermaidSvg()` so embedded `<style>` theme CSS is preserved
- re-render on theme change (cache invalidated)

### Extension elements

| Element      | Class              | Notes                        |
| ------------ | ------------------ | ---------------------------- |
| WikiLink     | `.md-wikilink`     | link color, dashed underline |
| Citation     | `.md-citation`     | subtle badge                 |
| Pandoc div   | `.md-pandoc-div`   | left border callout          |
| Pandoc span  | `.md-pandoc-span`  | inherit body                 |
| Frontmatter  | `.md-frontmatter`  | muted panel                  |
| Footnote ref | `.md-footnote-ref` | superscript link             |
| Footnote def | `.md-footnote-def` | muted small text             |
| Image        | `.md-image-figure` | max-width 100%               |

## Acceptance Checklist

### Live Preview (17 renderers)

- [x] headings — correct weights and spacing (no H1/H2 bottom border; matches Cursor/VS Code preview)
- [x] emphasis — inline code no border
- [x] links — #0969da, no default underline
- [x] blockquotes — left border only
- [x] horizontal-rule — 1px line
- [x] lists — 2em indent
- [x] tasks — checkbox styling
- [x] images — responsive
- [x] code — VS Code block styling, hover header
- [x] math — KaTeX centered
- [x] mermaid — VS Code `base` theme + chart-line connectors + 13px labels (mermaid-markdown-features parity)
- [x] footnotes — superscript refs
- [x] wikilinks — link styling
- [x] tables — full borders, no zebra
- [x] citations — badge styling
- [x] pandoc — callout containers
- [x] frontmatter — collapsible panel

### Cross-surface

- [x] AI chat `.cursor-md` uses `--md-*` tokens
- [x] Export HTML uses shared markdown CSS
- [x] Dark theme all tokens switch correctly
- [x] llm-update-plan.md renders links and tables correctly
