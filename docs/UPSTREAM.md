# 方案来源与上游记录（UPSTREAM）

## 当前方案（v0.1，2026-12-21）

目标：**QQ 官方 Bot API + 自备 OpenCode API + 大肥鱼人设**，一个可独立运行的 Node.js 机器人。

选型对比（简）：

| 候选 | 结论 |
|---|---|
| `aureth-labs/dsh-aurabot` / `dsh-aurabot-qq`（大肥鱼 AuraBot） | 功能全，但运行依赖 DeepSeek Harness 宿主与 DSH 模型/provider 配置；与“独立项目 + 直连 OpenCode API”的目标不符，未采用 |
| `tencent-connect/dsh-qqbot` | 官方 DSH 插件，MIT；协议细节与被动回复限额/分片实现很成熟，**参考并改编了其中部分逻辑**（见 CREDITS）；整体仍依赖 DSH，未直接作为运行时 |
| `whyever77/dafeiyu-astrbot`（旧方案） | 依赖 AstrBot + NapCat 个人号协议端；其大肥鱼人格为 MIT，**改编人设文本**继续使用；旧方案快照已从当前版本移除 |
| `tencent-connect/qqbot-nodejs`（官方 SDK） | MIT，npm 包 `@tencent-connect/qqbot-nodejs@1.1.0`，直接提供 QQ 官方 WebSocket/Webhook/鉴权/消息/去重等协议层；**采用为协议依赖** |
| 自研轻量核心 | 负责 Brain（触发/记忆/摘要/指令/人设）、OpenCode 客户端、会话存储、CLI 与诊断；约 1000 行 JS，零额外中间件 |

最终运行时结构：
- 协议层：`@tencent-connect/qqbot-nodejs`（npm，`^1.1.0`）
- 业务层：本仓库 `src/brain.js` 等自有代码
- 关键适配代码改编（MIT，保留声明）：
  - `tencent-connect/dsh-qqbot` → `src/platform/reply-limiter.js`、`src/util/text.js` 的 `chunkMarkdownText`
  - `whyever77/dafeiyu-astrbot` → `bot/persona/dafeiyu.md`（大肥鱼人设 v2.1 文本改编）

## 版本与校验

- `package.json` 依赖：`@tencent-connect/qqbot-nodejs: ^1.1.0`（lockfile 固定实际版本）
- 许可原文：`third_party/licenses/`
  - `tencent-connect-qqbot-nodejs-LICENSE.txt`（MIT, Copyright (c) 2026 Tencent Connect）
  - `tencent-connect-dsh-qqbot-LICENSE.txt`（MIT, Copyright (c) 2026 Tencent Connect）
  - `whyever77-dafeiyu-astrbot-LICENSE.txt`（MIT, Copyright (c) 2026 dafeiyu-astrbot contributors）
- 人设来源快照：`whyever77/dafeiyu-astrbot` commit `64274354c4331591620a925b3df498725df4564f` 的 `persona/大肥鱼-人格.md`（v2.1）
- SDK 参考页面：
  - <https://github.com/tencent-connect/qqbot-nodejs>
  - <https://www.npmjs.com/package/@tencent-connect/qqbot-nodejs>

## 旧方案（已弃用）

本仓库在 2026-12-20 曾引入 `whyever77/dafeiyu-astrbot` 完整快照（提交 `8cf6222`，`third_party/dafeiyu-astrbot/`）并规划 AstrBot + NapCat 部署。
由于个人号协议端（NapCat/SnowLuma 上游）已停更且存在账号与合规风险，2026-12-21 已切换到当前官方 API 方案：

- 旧快照已从工作树移除（仍可在 Git 历史 `8cf6222` 查看，遵循其原许可）；
- 仅保留并改编了其中 MIT 许可的大肥鱼人设文本；
- 不再需要 Python、AstrBot、NapCat、NapCat WebUI 或任何第三方 QQ 登录协议端。

## 后续更新

- 更新 SDK：`npm update @tencent-connect/qqbot-nodejs`，然后 `npm test`、`npm run doctor -- --online`、真实 QQ 冒烟。
- 更新人设：直接编辑 `bot/persona/dafeiyu.md`（保留顶部 frontmatter）；文件修改后自动重载。
- 如果将来官方 API 增加图片/语音/空间等能力，在 `src/platform/` 与 `src/brain.js` 中按实际文档扩展，并同步更新人设能力声明与测试。
