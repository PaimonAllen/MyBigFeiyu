# 方案来源与上游记录（UPSTREAM）

## 当前方案（v0.1，2026-12-21）

目标：**QQ 官方 Bot API + 自备 OpenCode API + 大肥鱼人设**，一个可独立运行的 Node.js 机器人。

选型对比（简）：

| 候选 | 结论 |
|---|---|
| `aureth-labs/dsh-aurabot` / `dsh-aurabot-qq`（大肥鱼 AuraBot） | 功能全，但运行依赖 DeepSeek Harness 宿主与 DSH 模型/provider 配置；与“独立项目 + 直连 OpenCode API”的目标不符，未采用 |
| `tencent-connect/dsh-qqbot` | 官方 DSH 插件，MIT；协议细节与被动回复限额/分片实现很成熟，**参考并改编了其中部分逻辑**（见 CREDITS）；整体仍依赖 DSH，未直接作为运行时 |
| `whyever77/dafeiyu-astrbot`（旧方案 / v0.1 人设来源） | 依赖 AstrBot + NapCat 个人号协议端；旧快照已从当前版本移除。v0.1 人设曾改编自其 MIT 大肥鱼人格，**当前人设已切换为 Bai-Cute 蓝色大肥鱼** |
| `Bai-Cute/big-blue-fish-desktop-pet`（角色与当前人设） | **已搬运并改编**：完整蓝色大肥鱼人设、常服/冬装立绘、图标、预览图、动作清单与许可；完整 440 段 WebM（约 943MB）用脚本按需下载。许可 MITNC-1.0（含 NO CLAUDE 第 2 节），动画源为 PC2005-cloud/dsh-pet（MIT） |
| `AconHol/little-whale-3d`（现成 3D 模型） | **已采用** Release v39 的 `LittleWhale_V39.blend`（Blender 5.2 LTS，约 79.4MB）：社区现成大肥鱼/小鲸鱼 3D 模型，含女仆装+冬装、16 条动作、159 根骨骼；**CC BY-NC-SA 4.0 仅限非商业**；`.blend` 不随 Git 分发，用 `scripts/fetch-little-whale-3d.mjs` 按 SHA-256 下载，许可/预览/说明在 `bot/assets/big-blue-fish/3d/` |
| `tencent-connect/qqbot-nodejs`（官方 SDK） | MIT，npm 包 `@tencent-connect/qqbot-nodejs@1.1.0`，直接提供 QQ 官方 WebSocket/Webhook/鉴权/消息/去重等协议层；**采用为协议依赖** |
| 自研轻量核心 | 负责 Brain（触发/记忆/摘要/指令/人设）、OpenCode 客户端、会话存储、CLI 与诊断；约 1000 行 JS，零额外中间件 |

最终运行时结构：
- 协议层：`@tencent-connect/qqbot-nodejs`（npm，`^1.1.0`）
- 业务层：本仓库 `src/brain.js` 等自有代码
- 关键适配/导入内容：
  - `tencent-connect/dsh-qqbot` → `src/platform/reply-limiter.js`、`src/util/text.js` 的 `chunkMarkdownText`（MIT）
  - `Bai-Cute/big-blue-fish-desktop-pet` → `bot/persona/dafeiyu.md`（完整人设改编）、`bot/assets/avatar.png`（由 `regular.png` 去底合成）、`bot/assets/big-blue-fish/*`（立绘 `regular.png` / `winter.png`、`icon.ico`、`animations.json`、展示图、人设原文、许可与 `animations-manifest.txt`；不含 `3d/`）。原始文件未改动，许可 MITNC-1.0（含 NO CLAUDE 第 2 节）；动画源 PC2005-cloud/dsh-pet（MIT）
  - `AconHol/little-whale-3d` → `bot/assets/big-blue-fish/3d/`（Release v39 的 `LittleWhale_V39.blend` + 作者预览图 + `LICENSE`/`THIRD_PARTY_NOTICES.md` 等）。**CC BY-NC-SA 4.0 仅限非商业**；`.blend` 约 79.4MB 不随 Git 分发，用 `scripts/fetch-little-whale-3d.mjs` 按 SHA-256 下载

## 版本与校验

- `package.json` 依赖：`@tencent-connect/qqbot-nodejs: ^1.1.0`（lockfile 固定实际版本）
- 许可原文：`third_party/licenses/`（另在 `bot/assets/big-blue-fish/licenses/` 保留一份）
  - `tencent-connect-qqbot-nodejs-LICENSE.txt`（MIT, Copyright (c) 2026 Tencent Connect）
  - `tencent-connect-dsh-qqbot-LICENSE.txt`（MIT, Copyright (c) 2026 Tencent Connect）
  - `whyever77-dafeiyu-astrbot-LICENSE.txt`（MIT, Copyright (c) 2026 dafeiyu-astrbot contributors；历史版本人设备查）
  - `big-blue-fish-desktop-pet-LICENSE.txt`（**MITNC-1.0**，Copyright (c) 2026 Bai-Cute；必须随导入素材/人设保留第 2 节 NO CLAUDE）
  - `PC2005-cloud-dsh-pet-LICENSE.txt`（MIT，Copyright (c) 2026 PC2005-cloud；角色动画源）
- 旧人设来源快照：`whyever77/dafeiyu-astrbot` commit `64274354c4331591620a925b3df498725df4564f` 的 `persona/大肥鱼-人格.md`（v2.1；仅历史提交 `e5fb4a4`/`0703eb1` 使用）
- 当前人设/素材来源：`Bai-Cute/big-blue-fish-desktop-pet` 1.1.7，main 快照（导入时 HEAD `0a28a9aed5f41c06b495794d702bdf16ce760d20`）
  - 人设原文 `docs/CHARACTER_CARD.txt`、`code/BigBlueFish.Agent/Skills/persona.md` → `bot/assets/big-blue-fish/source/` → 改编为 `bot/persona/dafeiyu.md`
  - 立绘/图标/动作清单 → `bot/assets/big-blue-fish/`
  - 完整 440 段 WebM 约 943.0 MB（root 380.3 / compat 53.8 / winter 427.5 / winter compat 80.9）：不提交 Git，`scripts/fetch-big-blue-fish-animations.ps1` 按需下载到 `bot/assets/big-blue-fish/animations/`（gitignored）
- 3D 模型来源：`AconHol/little-whale-3d` Release `v39`（2026-12-21，Blender 5.2 LTS）
  - 模型文件 `LittleWhale_V39.blend`（官方原始文件 83,300,541 字节，SHA-256 `a28b6900ddce67633c5da3a48ac4922895766d4f30fbc86c3fe1885faa5a4f44`）→ `bot/assets/big-blue-fish/3d/`（gitignored，`scripts/fetch-little-whale-3d.mjs` 下载官方原始版）
  - 本地展示预设：`scripts/apply-little-whale-3d-preset.py` 将 `LittleWhale_V39.blend` 默认动作设为 `R00 原画对照` 第 1 帧、相机 `04 斜前`、白底与采样设置（未改模型数据，官方原始文件另存 `LittleWhale_V39.original.blend`）；`scripts/open-little-whale-3d.py` 由打开脚本调用，自动把 Blender 视口切到 Rendered，避免 Solid 模式丢失眼睛渐变与高光
  - 许可 `LICENSE`（CC BY-NC-SA 4.0，Copyright (c) 2026 AconHol）、`THIRD_PARTY_NOTICES.md`、SHA-256 校验文件、4 张作者预览图 + 1 张本地预设实拍预览（`previews/07_ref_look_r00.jpg`）与说明 → `bot/assets/big-blue-fish/3d/`（随 Git 提交）
  - 角色形象与社区署名链见 `CREDITS.md` 与 `bot/assets/big-blue-fish/3d/README.md`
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
- 更新头像：改 `bot/assets/avatar.png` 后，到 QQ 开放平台机器人资料里重新上传（程序无法通过消息 API 改头像）。
- 更新角色素材/动作：重新参考上游；完整动画运行 `scripts/fetch-big-blue-fish-animations.ps1` 下载到 gitignored 目录。
- 如果将来官方 API 增加图片/语音/空间等能力，在 `src/platform/` 与 `src/brain.js` 中按实际文档扩展，并同步更新人设能力声明与测试。
