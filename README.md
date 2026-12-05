# zotero-harness-integration

作者：**LeoDreamer** · [项目仓库](https://github.com/LeoDreamer2004/zotero-harness-integration)

在 Zotero 的 PDF 阅读器顶栏点击 **在 Agent 中打开**，将论文交给电脑上的 Agent 客户端讨论。插件使用 Zotero 自带的 JavaScript API，独立运行，无需额外安装 Python、Node.js、翻译插件或模型环境。

支持 Codex Desktop、Codex CLI、DeepSeek Harness Desktop、OpenCode Desktop 和 OpenCode CLI。

## 安装和使用

1. 从 Release 下载 `.xpi`，在 Zotero「工具 → 插件 → 从文件安装插件」中安装。支持 Zotero 7 及更新版本，版本范围以 manifest 为准。
2. 安装要使用的客户端，完成客户端自身的登录和模型设置。插件直接通过 Zotero 的文件、进程和系统链接 API 与客户端交互。
3. 打开 PDF，点击顶栏「在 Agent 中打开」，选择客户端，再点击「新建并打开」。后续同一篇论文、同一客户端会显示「打开已有对话」；「新建对话」会保留旧工作目录并创建新的会话。
4. 客户端程序没有被自动找到时，在插件设置中填写其完整路径。Windows 使用原生 `.exe`，包括 Codex 自带的后端程序；macOS 可以选择 App 自带后端。

文库中单篇论文或 PDF 附件的右键菜单也提供同一个入口。

准备对话不会调用模型生成答案。插件复制 PDF、保存书目信息，并在有 Zotero 网页快照时附上 HTML 文件；没有快照时保留原网页 URL。它把这些**本地文件的路径**放入上下文，由客户端在你提问后读取，不提取 PDF 文字。工作目录中的 `AGENTS.md` 也列出来源文件。

会话 ID 按「文库 / 论文 / 客户端」保存在 `<Zotero 数据目录>/harness-integration/conversations/<工作目录>/conversation.json`。重启 Zotero 后从这些记录恢复。新插件的数据目录、偏好键、UI 和生命周期均与翻译插件分离。

## 协议

[AGPL-3.0](LICENSE)。部分桥接实现和发布脚本由此前 Paper Translator 的集成工作迁移；客户端各自的商标和许可证归其作者所有。
