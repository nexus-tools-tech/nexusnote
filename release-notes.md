## Release v0.1.9

- 完善 AI 平台路由调度与模型消息解析机制。
- 增强本地管理员与应用设置稳定性。
- 优化发布流水线与 CloudFront CDN 缓存自动刷新。
- 完善分发构建与渠道打包规范。

## Release v0.1.8

- 新增 Microsoft Store MSIX 打包分发管道，支持商店自动化打包与应用商店更新托管。
- 新增崩溃与异常监测机制，增强桌面客户端运行稳定性与异常追踪能力。
- 完善分发渠道与更新状态提示，自适应切换商店更新托管与直接分发两种模式。
- 优化 CI/CD 流水线与发布配置，增强 Winget 自动化发布容错性。

## Release v0.1.7

- Release v0.1.7 updates.

## Release v0.1.6

- 完善 AI 交互体验：新增 AI Composer 上下文添加弹窗，优化模型输入与消息渲染显示。
- 新增标签页右键菜单：支持便捷的标签页关闭、复制路径与上下文管理。
- 增强 Agent 执行与任务调度：优化上下文压缩算法与沙箱安全验证，提升任务执行稳定性。
- 完善异常状态与配额错误映射，补齐多语言国际化文案与导出体验。

## Release v0.1.5

- 支持免登录使用：未登录用户可直接使用每日免费额度与 AI 辅助能力。
- 完善设备匿名激活与额度管理，优化免费体验与配额状态提示。
- 同步最新上游桌面 SDK 依赖。

## Release v0.1.4

- 全面完善自动升级系统：实现新版本后台静默下载，仅在下载完成并校验通过后在标题栏提醒用户安装。
- 强化下载可靠性：支持下载超时透传、断流指数退避自动重试以及 S3 代理自动回退机制。
- 优化升级安装流程：重启升级时自动放行窗口退出拦截，支持连续版本更新平滑覆盖。
- 统一打包构建配置：保持开发与发布模式下 CSP 安全策略与 updater 产物配置一致性。

## Release v0.1.3

- 完善编辑器与文件管理器右键上下文菜单功能与交互体验。
- 强化 NSIS 安装流程并去除签名私钥 UTF-8 BOM，增强发布包签名稳定性。
- 修复 nexus_auth 消息来源 origin 格式检查与通信安全约束。
- 同步最新上游桌面 SDK 依赖。

## Release v0.1.2

- Comprehensive updater and signing pipeline improvements.
- Support automatic update detection and seamless installation.
- Enhanced workspace chat history support and deep link registration.
- Performance optimizations for markdown document switching.
