<div align="center">

# NexusNote

**基于 Tauri v2、Rust 与 Svelte 5 构建的本地优先、AI 原生 Markdown 与 PDF 文档工作台。**

隶属 **[NexusTools](https://nexustools.tech/?utm_source=github&utm_medium=readme_zh&utm_campaign=nexusnote)** 开源开发者工具生态 · **[GitHub Organization](https://github.com/nexus-tools-tech)** · [English README](README.md)

[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)
[![GitHub Release](https://img.shields.io/github/v/release/nexus-tools-tech/nexusnote)](https://github.com/nexus-tools-tech/nexusnote/releases)
[![Downloads](https://img.shields.io/github/downloads/nexus-tools-tech/nexusnote/total)](https://github.com/nexus-tools-tech/nexusnote/releases)
[![Installers](https://img.shields.io/badge/Download-Signed%20Installers-emerald)](https://nexustools.tech/apps/nexusnote/?utm_source=github&utm_medium=readme_badge_zh&utm_campaign=nexusnote)

</div>

---

<!-- Visual Showcase -->
![NexusNote Live Demo](docs/assets/nexusnote-demo.gif)

<details>
<summary>高清中文界面截图</summary>

![NexusNote Workbench](docs/assets/nexusnote-editor-zh.png)

</details>

> **实时预览**：双向 `[[wiki-links]]`、所见即所得（WYSIWYG）+ CodeMirror 6 源码编辑、Mermaid 与 KaTeX 渲染、PDF 分栏查阅以及 AI 行内/Agent 改写——全部本地离线流畅运行。

---

## 核心特性 (100% 开源与本地优先)

- **全格式本地文档工作台**：Milkdown 所见即所得与 CodeMirror 6 源码双模无缝切换，双向双链 `[[wiki-links]]`、Mermaid 图表、KaTeX 数学公式、Rust 原生 PDF 引擎（`pdfium-render`）及图片查看器。
- **完整自带密钥 (BYOK) 与本地模型 AI**：
  - 多服务商 AI 对话、工作区 Agent 工具调用、Tab 行内续写与智能改写
  - 支持配置 **DeepSeek、OpenAI、Anthropic、Google Gemini、Groq、OpenRouter、xAI、Cerebras** 等个人 API Key，或连接完全离线的 **Ollama / LM Studio / OpenAI 兼容服务**
  - API Key 通过 Rust 严格保存在系统钥匙串（Windows 凭据管理器 / macOS Keychain / Linux Secret Service）中
- **全本地生产力能力零门槛开放**：HTML 与 PDF 导出、版本快照、工作区全文搜索、10 种内建界面语言与主题系统——开源构建版与官方签名版 **100% 免费解锁**。

## 开源自编译版 vs 官方签名版对比

| 能力 | 开源构建版 (本仓库) | 官方签名发行版 ([nexustools.tech](https://nexustools.tech/apps/nexusnote/?utm_source=github&utm_medium=readme_zh&utm_campaign=nexusnote)) |
|---|---|---|
| 核心编辑器、PDF 查看器、Mermaid/KaTeX、版本快照 | 包含 (100% 解锁) | 包含 (100% 解锁) |
| 本地 HTML 与 PDF 高级导出 | 包含 (100% 解锁) | 包含 (100% 解锁) |
| 本地 Ollama / LM Studio 与 BYOK 个人密钥 | 包含 | 包含 |
| 免配置 NexusTools 云端 AI Credits 与单点登录 | — | 可选托管云服务 ([每日免费额度](https://nexustools.tech/free-deepseek-tokens?utm_source=github&utm_medium=readme_zh&utm_campaign=nexusnote)) |
| 代码签名安装包、Microsoft Store MSIX 与自动更新 | 社区自行构建 | 官方签名发布 |

### 路线 A：安装官方签名版（推荐）

需要开箱即用的签名安装包、自动更新与可选 NexusTools 云端 AI？一行命令即可安装，或前往 **[nexustools.tech/apps/nexusnote](https://nexustools.tech/apps/nexusnote/?utm_source=github&utm_medium=readme_cta_zh&utm_campaign=nexusnote)** 下载：

```powershell
# Route A: 官方签名 Windows 安装包（支持自动更新与可选 NexusTools 云端 AI）
winget install NexusTools.NexusNote
```

---

## 路线 B：从源码构建 (100% 开源与本地运行)

### 环境要求

- Node.js `>= 20` 与 `pnpm >= 9`
- Rust 工具链与 MSVC（Windows）/ Xcode CLI（macOS）/ WebKitGTK（Linux）

### 快速开始

```powershell
pnpm install
pnpm prepare:pdfium
pnpm typecheck
pnpm test
pnpm build
```

配置自有 API Key：打开 **设置 → AI** 填入 DeepSeek / OpenAI / Anthropic / Gemini 等密钥，或启动本地 Ollama（`http://localhost:11434`）。

---

## 更多 NexusTools 开源工具

| 工具 | 简介 | 技术栈 | 开源仓库 |
|---|---|---|---|
| **Photonix** | 超高速 250MB+ 大文件 AI 文本、Markdown 与代码编辑器 | Rust + GPUI | [nexus-tools-tech/photonix](https://github.com/nexus-tools-tech/photonix) |
| **NexusNote** | 本地优先、AI 原生 Markdown 与 PDF 文档工作台 | Tauri v2 + Rust + Svelte 5 | [nexus-tools-tech/nexusnote](https://github.com/nexus-tools-tech/nexusnote) |

前往 **[nexustools.tech](https://nexustools.tech/?utm_source=github&utm_medium=readme_zh&utm_campaign=nexusnote)** 探索全套工具与签名安装包。

---

## 架构说明

- `apps/desktop` — Svelte 5 + Milkdown + CodeMirror 6 桌面工作台
- `packages/ai` — AI 服务商配置、BYOK 流式对话、Agent 工具运行时与行内续写
- `packages/host-contract` — Open-Core 宿主契约接口（默认 `oss-host.ts` 完整解锁所有本地与 BYOK 能力）
- `src-tauri` — Rust 后端核心（SQLite 渲染缓存、快照历史、工作区全文检索、系统钥匙串密钥存储、本地 PDF/HTML 导出）

## 参考文档

- [产品需求文档](docs/product-doc.md)
- [技术实现文档](docs/product-technical-doc.md)
- [本地开发操作手册](docs/operations.md)

## 参与贡献与安全反馈

- 贡献指南：[CONTRIBUTING.md](CONTRIBUTING.md)
- 安全漏洞上报：[SECURITY.md](SECURITY.md)

## 许可证与商标保护

- 本项目源码采用 **[Apache License 2.0](LICENSE)** 开源协议。
- **NexusNote** 与 **NexusTools** 名称及标识受 **[TRADEMARKS.md](TRADEMARKS.md)** 商标政策保护。
