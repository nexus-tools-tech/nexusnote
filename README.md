<div align="center">

# NexusNote

**Local-first, AI-native Markdown & PDF document workbench built with Tauri v2, Rust, and Svelte 5.**

Part of the **[NexusTools](https://nexustools.tech/?utm_source=github&utm_medium=readme&utm_campaign=nexusnote)** open developer toolkit · **[GitHub (@nexus-tools-tech)](https://github.com/nexus-tools-tech)**

[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![GitHub Release](https://img.shields.io/github/v/release/nexus-tools-tech/nexusnote)](https://github.com/nexus-tools-tech/nexusnote/releases)
[![Downloads](https://img.shields.io/github/downloads/nexus-tools-tech/nexusnote/total)](https://github.com/nexus-tools-tech/nexusnote/releases)
[![Installers](https://img.shields.io/badge/Download-Signed%20Installers-emerald)](https://nexustools.tech/apps/nexusnote/?utm_source=github&utm_medium=readme_badge&utm_campaign=nexusnote)

</div>

---

<!-- Visual Showcase -->
![NexusNote Live Demo](docs/assets/nexusnote-demo.gif)

<details>
<summary>High-Resolution Workbench Screenshot</summary>

![NexusNote Workbench](docs/assets/nexusnote-editor-en.png)

</details>

> **Live Preview**: Bidirectional `[[wiki-links]]`, live WYSIWYG + CodeMirror 6 editing, Mermaid & KaTeX rendering, side-by-side PDF inspection, and AI inline/agent edits — all running locally on your machine.

---

## Features (100% Open & Local-First)

- **Multi-format Local Workbench**: Instant Milkdown WYSIWYG + CodeMirror source editing, bidirectional `[[wiki-links]]`, Mermaid diagrams, KaTeX math, native PDF rendering (`pdfium-render`), and image viewers.
- **Full Bring Your Own Key (BYOK) & Local AI**:
  - Multi-provider AI Chat, Agent file-editing tools, and Inline Tab / Rewrite completion
  - Configure your own keys for **DeepSeek, OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, xAI, Cerebras**, or run 100% offline with **Ollama / LM Studio / OpenAI-compatible** local models
  - API keys are stored strictly in your OS credential manager (Windows Credential Manager / macOS Keychain / Linux Secret Service) via Rust
- **Full Local Productivity Suite (Zero Paywalls)**: HTML & PDF export, snapshot version history, workspace search, 10 built-in languages, and theme presets — 100% unlocked in both OSS builds and Official releases.

## Open Source vs Official NexusTools Edition

| Capability | Open Source Build (this repo) | Official Signed Build ([nexustools.tech](https://nexustools.tech/apps/nexusnote/?utm_source=github&utm_medium=readme&utm_campaign=nexusnote)) |
|---|---|---|
| Core editor, PDF viewer, Mermaid/KaTeX, Snapshots | Included (100% unlocked) | Included (100% unlocked) |
| HTML & PDF local export | Included (100% unlocked) | Included (100% unlocked) |
| Local Ollama / LM Studio & BYOK API keys | Included | Included |
| Zero-config NexusTools Cloud AI Credits & SSO | — | Optional Managed Cloud ([Free Daily Quota](https://nexustools.tech/free-deepseek-tokens/?utm_source=github&utm_medium=readme&utm_campaign=nexusnote)) |
| Code-signed installers, MSIX, and auto-updater | DIY / Community | Official Signed Releases |

### Route A: Official Signed Installer (Recommended)

Want ready-to-run signed installers with managed cloud AI? Install in one command on Windows or download from **[nexustools.tech/apps/nexusnote](https://nexustools.tech/apps/nexusnote/?utm_source=github&utm_medium=readme_cta&utm_campaign=nexusnote)**:

```powershell
# Route A: Official Signed Windows Installer (auto-updates + optional NexusTools Cloud AI)
winget install NexusTools.NexusNote
```

---

## Route B: Build from Source (100% Open & Local)

### Prerequisites

- Node.js `>= 20` and `pnpm >= 9`
- Rust toolchain + MSVC (Windows) / Xcode CLI (macOS) / WebKitGTK (Linux)

### Quick Start

```powershell
pnpm install
pnpm prepare:pdfium
pnpm typecheck
pnpm test
pnpm build
```

---

## More Open-Source Tools by NexusTools

| Tool | Description | Stack | Repository |
|---|---|---|---|
| **Photonix** | Ultra-fast 250MB large-file AI text, Markdown & code editor | Rust + GPUI | [nexus-tools-tech/photonix](https://github.com/nexus-tools-tech/photonix) |
| **NexusNote** | Local-first, AI-native Markdown & PDF workbench | Tauri v2 + Rust + Svelte 5 | [nexus-tools-tech/nexusnote](https://github.com/nexus-tools-tech/nexusnote) |

Explore all apps & prebuilt signed installers at **[nexustools.tech](https://nexustools.tech/?utm_source=github&utm_medium=readme&utm_campaign=nexusnote)**.

---

## Architecture

- `apps/desktop` — Svelte 5 + Milkdown + CodeMirror 6 workbench
- `packages/ai` — Provider config, BYOK Vercel AI SDK streaming, Agent runtime, Inline completion
- `packages/host-contract` — Clean `ToolHostExtension` interface (`oss-host.ts` unlocks all local/BYOK capabilities)
- `src-tauri` — Rust backend (SQLite render cache, snapshots, chat history, native search, OS keychain, local PDF/HTML export)

---

## License & Trademarks

- Licensed under the **[Apache License 2.0](LICENSE)**.
- The **NexusNote** and **NexusTools** names and logos are protected under **[TRADEMARKS.md](TRADEMARKS.md)**.
## Engineering evidence & deep links

- Performance benchmarks (12ms / 250MB methodology): https://nexustools.tech/benchmarks/
- Guide: opening a 250MB log on Windows without crashing: https://nexustools.tech/guides/open-250mb-log-windows/
- Browser log viewer (64KB chunked, zero upload): https://nexustools.tech/free-tools/log-viewer/
- Offline OCR in the browser (Ctrl+V, zero upload): https://nexustools.tech/free-tools/image-to-text-ocr/
- Official signed builds: https://nexustools.tech/apps/photonix/ · https://nexustools.tech/apps/nexusnote/
