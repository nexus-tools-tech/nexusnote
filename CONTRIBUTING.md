# Contributing to NexusNote

Thank you for your interest in contributing to **NexusNote**, part of the **NexusTools** open developer toolkit!

## Architecture Overview (Open-Core)

NexusNote uses a clean Open-Core architecture under the **Apache License 2.0**:

- **`apps/desktop` & `packages/*`** — Svelte 5 + Milkdown + CodeMirror 6 desktop workbench, pure-local PDF/HTML export, FTS5 search, multi-provider BYOK AI (`DeepSeek`, `OpenAI`, `Anthropic`, `Google Gemini`, `Groq`, `OpenRouter`, `xAI`, `Cerebras`), and offline `Ollama` / `LM Studio` support.
- **`packages/host-contract`** — Defines `ToolHostExtension` (`apps/desktop/src/lib/host/oss-host.ts` is the default open-source implementation with 100% pure local & BYOK capabilities unlocked and zero telemetry/cloud dependencies).
- **`src-tauri`** — Rust Tauri v2 backend (SQLite render cache, document history snapshots, OS Keychain credential storage, native full-text search, local PDFium rendering).

Pull requests in this repository must keep `packages/host-contract` & `oss-host.ts` free of proprietary cloud credentials, closed SDKs, or telemetry endpoints.

## Prerequisites

- **Node.js** `>= 20` and **pnpm** `>= 9`
- **Rust** stable toolchain (`cargo`, `rustc`, `clippy`)
- **Platform native dependencies**:
  - Windows: Visual Studio 2022 C++ Build Tools (MSVC) & WebView2
  - macOS: Xcode Command Line Tools
  - Linux: Tauri v2 WebKitGTK / GTK3 development packages

## Local Development Setup

```powershell
# 1. Install dependencies & git hooks
pnpm install

# 2. Fetch PDFium runtime library for local PDF rendering
pnpm prepare:pdfium

# 3. Start local desktop development build (matches production CSP + Vite build)
pnpm dev
```

## Verification Checks Before Opening a PR

Run the full local verification suite and ensure every check passes:

```powershell
pnpm lint
pnpm typecheck
pnpm i18n:check
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
```

Please keep UI strings localized across all 10 language files under `packages/i18n/src/locales/` (`pnpm i18n:check` enforces 100% key and placeholder parity).

## Security & Secret Hygiene

Never commit `.env`, signing keys (`signing/*.key`), `src-tauri/binaries/*` downloaded binaries, or API tokens. Pre-commit hooks (`pnpm hooks:check` / `pnpm hooks:scan`) automatically guard against accidental leaks.

## License & Trademarks

- By contributing code to this repository, you agree that your contributions will be licensed under the **[Apache License 2.0](LICENSE)**.
- The **NexusNote** and **NexusTools** names, logos, and official brand marks are governed by **[TRADEMARKS.md](TRADEMARKS.md)**.
