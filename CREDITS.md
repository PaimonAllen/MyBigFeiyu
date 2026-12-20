# 引用、致谢与第三方许可

MyBigFeiyu 站在开源社区和官方 SDK 的肩膀上。这里列出实际使用的项目、改编关系与许可。

## 1. QQ 协议层：@tencent-connect/qqbot-nodejs

- **项目**：Tencent QQ Open Platform Node.js SDK
- **作者 / 维护者**：Tencent Connect（腾讯）
- **仓库**：<https://github.com/tencent-connect/qqbot-nodejs>
- **npm**：`@tencent-connect/qqbot-nodejs@^1.1.0`
- **许可**：MIT（Copyright (c) 2026 Tencent Connect）
- **许可原文**：[`third_party/licenses/tencent-connect-qqbot-nodejs-LICENSE.txt`](third_party/licenses/tencent-connect-qqbot-nodejs-LICENSE.txt)
- **用途**：access_token 获取与刷新、WebSocket Gateway（心跳/重连/RESUME）、Webhook、消息发送、中间件（去重/回声过滤）、错误类型等协议层能力。
- **说明**：该 SDK 以 npm 依赖方式安装，未复制其源码进仓库。

## 2. 被动回复限额与长文本分片：tencent-connect/dsh-qqbot

- **项目**：QQ Bot 接入 DeepSeek Harness 的官方插件
- **作者 / 维护者**：Tencent Connect（腾讯）
- **仓库**：<https://github.com/tencent-connect/dsh-qqbot>
- **许可**：MIT（Copyright (c) 2026 Tencent Connect）
- **许可原文**：[`third_party/licenses/tencent-connect-dsh-qqbot-LICENSE.txt`](third_party/licenses/tencent-connect-dsh-qqbot-LICENSE.txt)
- **引入方式**：参考其协议细节与设计，并**改写**了以下部分（不依赖 DSH，不使用其源码目录）：
  - `src/platform/reply-limiter.js` ← 改编自 `src/transport/reply-limiter.ts`，并补充 QQ 业务错误码判断（`isPassiveFallbackError`）
  - `src/util/text.js` 的 `chunkMarkdownText` ← 改编自 `src/transport/chunker.ts`，补充超长单行硬切分
  - 被动回复失败降级主动消息、分片发送的整体思路 ← 参考 `src/transport/outbound-buffer.ts`、`src/gateway/bootstrap.ts`

**衷心感谢 Tencent Connect 把 QQ 官方协议接入与生产细节开源出来。**

## 3. 大肥鱼人设：whyever77/dafeiyu-astrbot

- **项目**：🐋 大肥鱼 · AstrBot QQ 机器人全家桶
- **作者 / 维护者**：whyever77 及贡献者
- **仓库**：<https://github.com/whyever77/dafeiyu-astrbot>
- **许可**：MIT（Copyright (c) 2026 dafeiyu-astrbot contributors）
- **许可原文**：[`third_party/licenses/whyever77-dafeiyu-astrbot-LICENSE.txt`](third_party/licenses/whyever77-dafeiyu-astrbot-LICENSE.txt)
- **引用来源**：`persona/大肥鱼-人格.md`（v2.1，快照 commit `64274354c4331591620a925b3df498725df4564f`）
- **改编说明**：本仓库 [`bot/persona/dafeiyu.md`](bot/persona/dafeiyu.md) 保留了原人设的语气、节奏、情绪与隐私边界；删除了依赖 AstrBot 插件/工具（B 站、语音、QQ 空间、手机控制、定时任务等）的段落，改写为纯文本 QQ 官方机器人可兑现的能力描述，并增加 `[NO_REPLY]` / 自动接话说明。详见 [`bot/persona/NOTICE.md`](bot/persona/NOTICE.md)。
- **未引入**：上游的 AstrBot 插件代码、部署脚本、图片素材等。仓库 Git 历史中保留过上游快照（提交 `8cf6222`），当前版本已移除；如需上游完整功能请直接访问其仓库并遵循其许可。

**衷心感谢 whyever77 与所有贡献者**把整套大肥鱼实践开源（MIT 许可，人格文本可自由使用，转载注明出处即可）。

### 大肥鱼形象与素材署名

- 「大肥鱼」是 DeepSeek 蓝鲸 Logo 的社区二创形象（“你这只吃白饭的蓝色大肥鱼”梗），**非官方角色**；与腾讯、深度求索（DeepSeek）无关。
- 上游角色设定参考：**作者 YunYueSama**，仓库 <https://github.com/YunYueSama/codex-deepseek-pet>（相关素材采用「大肥鱼项目署名许可 1.0」，需保留署名）。
- 本仓库只包含**改编后的文字人设**，没有复制上游的立绘、头像、表情包、参考图等图片资产。

## 4. 选型调研时参考过的项目（未复制代码）

以下项目在方案调研阶段参考过其接入思路或功能设计（均 MIT，在此致谢，无代码引入时也一并列出方便读者）：

- [aureth-labs/dsh-aurabot](https://github.com/aureth-labs/dsh-aurabot) / [aureth-labs/dsh-aurabot-qq](https://github.com/aureth-labs/dsh-aurabot-qq) — 运行在 DeepSeek Harness 上的大肥鱼机器人，支持 QQ 官方开放平台接入；本项目最终没有采用 DSH 宿主方案，而是做成独立 Node 程序。
- [zou-hong-run/dafeiyu-qqbot](https://github.com/zou-hong-run/dafeiyu-qqbot) — 基于 QQ 官方 API 的大肥鱼机器人，功能非常丰富；本项目的官方 API 限制与触发/记忆思路受其启发。
- [AstrBotDevs/AstrBot](https://github.com/AstrBotDevs/AstrBot) — 原旧方案（AstrBot + NapCat）使用的聊天框架，也是 QQ 官方适配器生态的重要项目；本仓库当前版本已不再依赖。

## 5. 许可汇总

| 范围 | 许可 | 说明 |
|---|---|---|
| 本仓库自有代码、脚本、文档 | MIT | 见根目录 [`LICENSE`](LICENSE)（包含上游版权声明） |
| `src/platform/reply-limiter.js` 的改编部分、`src/util/text.js` 的 `chunkMarkdownText` | MIT，© 2026 Tencent Connect | 改自 `tencent-connect/dsh-qqbot` |
| `bot/persona/dafeiyu.md` 的改编文本 | MIT，© 2026 dafeiyu-astrbot contributors | 改编自 `whyever77/dafeiyu-astrbot` |
| `@tencent-connect/qqbot-nodejs`（npm 依赖） | MIT，© 2026 Tencent Connect | 通过 npm 安装，不随仓库分发 |
| 外部服务（QQ 开放平台、OpenCode API 等） | 各自服务条款 | 不在本仓库中，需自行申请与配置 |

## 6. 修改声明

- 本项目对上述 MIT 项目的引用均保留了版权与许可声明（本文件 + `third_party/licenses/` + 源码头部注释）。
- 我们自己的修改：独立 Node.js 架构、OpenCode 客户端、会话记忆与摘要、群聊触发与自动接话策略、人设能力边界改写、诊断与 CLI 工具等，详见仓库 Git 历史。
