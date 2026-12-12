# NexusNote 本地开发与贡献操作手册

本文档说明 **NexusNote 开源版**的日常开发、质量检查与源码构建命令。

---

## 日常开发

```powershell
cd Tools/NexusNote
pnpm install          # 安装依赖并配置 .githooks Git 安全钩子
pnpm prepare:pdfium   # 拉取本地 PDF 渲染所需的 PDFium 动态库
pnpm dev              # 启动本地开发环境（vite build + asset:// + 生产 CSP）
```

---

## 本地质量检查

```powershell
pnpm lint             # ESLint 检查
pnpm typecheck        # TypeScript + Svelte 类型检查
pnpm i18n:check       # 10 语言 i18n 键名与占位符一致性检查
pnpm test             # Vitest 单元测试
pnpm ci:local         # 一键执行全部开源 CI 门禁（含 Cargo 测试）
```

---

## 从源码构建桌面安装包

```powershell
pnpm prepare:pdfium
pnpm build
```

> 注：官方签名安装包、MSIX 商店包、自动更新与 NexusTools 云端集成均在下游私有发行管线中构建与发布。

---

## Git 安全钩子

| Hook | 触发时机 | 行为 |
|---|---|---|
| `pre-commit` | `git commit` | 扫描暂存区敏感凭据与私钥 |
| `pre-push` | `git push` | 执行开源洁净度与密钥防泄露扫描 |
