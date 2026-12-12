# Zettlr Reference Policy — GPL-3.0 Compliance

## Purpose

NexusNote's Live Preview renderer redesign targets behavior parity with Zettlr's academic Markdown editing experience. Zettlr is GPL-3.0 licensed. This document defines the strict compliance boundary all contributors must follow.

## Reference Source

- **Location**: Separate external reference checkout outside the NexusNote build tree (not committed to this repository)
- **License**: GPL-3.0
- **Build status**: NOT part of NexusNote build — excluded via `.gitignore` reference-only marker

## Permitted Actions

| Action                                        | Rule                                                                          |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| Read Zettlr source code                       | ✅ Allowed — understanding architecture and behavior                          |
| Study Zettlr's module organization            | ✅ Allowed — "what file does what"                                            |
| Observe Zettlr's UI behavior                  | ✅ Allowed — side-by-side comparison                                          |
| Document Zettlr's renderer behavior in a spec | ✅ Allowed — write behavioral descriptions, not code translations             |
| Use same MIT/Apache dependencies              | ✅ Allowed — CM6, KaTeX, Mermaid, DOMPurify, etc.                             |
| Implement equivalent behavior from scratch    | ✅ Allowed — clean-room implementation based on public docs + behavioral spec |

## Prohibited Actions

| Action                             | Rule                                                            |
| ---------------------------------- | --------------------------------------------------------------- |
| Copy Zettlr source files           | ❌ Forbidden — any Zettlr upstream source file                  |
| Rewrite/translate Zettlr code      | ❌ Forbidden — line-by-line translation is still copying        |
| Link Zettlr code into Tauri build  | ❌ Forbidden — no Zettlr upstream sources in build graph        |
| Distribute Zettlr-derived code     | ❌ Forbidden — would GPL NexusNote                              |
| Use Zettlr function/variable names | ❌ Forbidden — avoids translation risk, proves originality      |

## Clean-Room Implementation Protocol

1. **Spec first**: Write behavioral specification in `preview-behavior-spec.md` based on Zettlr UI observation and public documentation (CommonMark, GFM, Pandoc manual).
2. **Gap analysis**: Map Zettlr's visible features to an implementation plan using only public domain knowledge.
3. **Original implementation**: Write all code in `packages/` from scratch. Reference Zettlr only to confirm "does our behavior match?" — never "how did they implement this?"
4. **Audit trail**: Every implementation file includes a comment referencing which section of `preview-behavior-spec.md` it fulfills, never which Zettlr file it corresponds to.

## Citation/Citeproc AGPL Note

Zettlr uses `citeproc` (AGPL-3.0) for citation rendering. If NexusNote integrates citation preview:

- **Option A**: Accept AGPL obligations (entire application becomes AGPL)
- **Option B**: Use MIT-compatible alternative (e.g., `@citation-js/core` MIT, or preview-only `@key` placeholders)
- **Option C**: Defer citation rendering to export pipeline only (Pandoc/citeproc sidecar)

**Decision** (2026-06-10): **Option B selected** — AGPL-safe placeholder preview only.

- The Lezer `citation.ts` parser detects `@key` and `[@key]` syntax
- `render-citations.ts` renders `CitationWidget` as a styled inline placeholder (shows `@key` in accent color with dashed underline)
- **No citeproc library is imported or bundled** — zero AGPL dependency
- Export pipeline: citations pass through as raw text; full citeproc rendering deferred to Pandoc/citeproc sidecar (user responsibility)
- If future legal review permits AGPL, Option A can be adopted as an opt-in plugin

## CI Enforcement

- `eslint` / GPL boundary guard (`scripts/check-gpl-boundary.ts`): No `packages/` or `apps/` file may import external GPL reference sources or vendored `third-party` trees
- Reference directories remain excluded from `tsconfig.json` `include` paths
- Build scripts verify no Zettlr code in output bundles

## Contributor Notice

All contributors to `packages/editor/src/parser/` and `packages/editor/src/renderers/` must:

1. Read this policy before contributing
2. Not reference Zettlr source files while writing code
3. Reference only `preview-behavior-spec.md` and public documentation
4. Flag any accidental exposure to Zettlr implementation details

Last updated: 2026-06-10
