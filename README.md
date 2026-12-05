# zotero-harness-integration

在 Zotero 的 PDF 阅读器顶栏点击 **在 Agent 中打开**，将论文交给电脑上的 Agent 客户端讨论。支持 Codex Desktop、Codex CLI、DeepSeek Harness Desktop、OpenCode Desktop 和 OpenCode CLI。

## 安装和使用

1. 从 Release 下载 `.xpi`，在 Zotero「工具 → 插件 → 从文件安装插件」中安装。支持 Zotero 7 及更新版本，版本范围以 manifest 为准。
2. 安装要使用的客户端，完成客户端自身的登录和模型设置。插件直接通过 Zotero 的文件、进程和系统链接 API 与客户端交互。
3. 打开 PDF，点击顶栏「在 Agent 中打开」，选择客户端，再点击「新建并打开」。后续同一篇论文、同一客户端会显示「打开已有对话」；「新建对话」会保留旧工作目录并创建新的会话。
4. 客户端程序没有被自动找到时，在插件设置中填写其完整路径。Windows 使用原生 `.exe`，包括 Codex 自带的后端程序；macOS 可以选择 App 自带后端。

## 协议

[AGPL-3.0](LICENSE)。部分桥接实现和发布脚本由此前 Paper Translator 的集成工作迁移；客户端各自的商标和许可证归其作者所有。
