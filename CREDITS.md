# 引用、致谢与第三方许可

MyBigFeiyu 建立在开源社区的工作之上。这里列出本项目引用的三方项目、作者与许可。

## 1. 核心上游：whyever77/dafeiyu-astrbot

- **项目**：🐋 大肥鱼 · AstrBot QQ 机器人全家桶
- **作者 / 维护者**：whyever77 及贡献者（上游贡献者含 LXD-8、kibsmdadah-lgtm 等）
- **仓库**：<https://github.com/whyever77/dafeiyu-astrbot>
- **许可**：MIT License（Copyright (c) 2026 dafeiyu-astrbot contributors），完整文本见 [`third_party/dafeiyu-astrbot/LICENSE`](third_party/dafeiyu-astrbot/LICENSE)
- **引入方式**：完整三方库快照，位于 [`third_party/dafeiyu-astrbot/`](third_party/dafeiyu-astrbot/)
  - 快照 commit：`64274354c4331591620a925b3df498725df4564f`（`main`，快照日期 2026-12-20）
  - **除放置目录外，未对该快照内的上游文件做任何修改**；来源与校验值见 [docs/UPSTREAM.md](docs/UPSTREAM.md)
- 上游 README 说明其内容（插件、完整人格、部署套件与踩坑实录）以 MIT 发布，人格文本与插件代码可自由使用，转载注明出处即可。

**衷心感谢 whyever77 与所有贡献者**把整套大肥鱼实践完整开源，让本项目可以直接站在成熟的轮子上开始。

### 上游项目自己的致谢（一并保留）

- **大肥鱼**：DeepSeek 蓝鲸 Logo 的社区二创形象（“你这只吃白饭的蓝色大肥鱼”梗），**非官方角色**；与腾讯、深度求索（DeepSeek）无关，也不代表其认可或背书。
- **角色设定参考 / 参考素材**：YunYueSama / [codex-deepseek-pet](https://github.com/YunYueSama/codex-deepseek-pet)
  - 相关角色设定、参考图等素材采用「大肥鱼项目署名许可 1.0」（自定义许可，非标准 MIT），必须保留以下署名：
    - **作者：YunYueSama**
    - **仓库：<https://github.com/YunYueSama/codex-deepseek-pet>**
  - 上游已随附完整许可文本，本仓库原样保留：
    - [`third_party/dafeiyu-astrbot/assets/character/v1-20261030/reference/UPSTREAM-LICENSE.txt`](third_party/dafeiyu-astrbot/assets/character/v1-20261030/reference/UPSTREAM-LICENSE.txt)
    - [`third_party/dafeiyu-astrbot/deploy/memory_observatory/static/character/LICENSE.txt`](third_party/dafeiyu-astrbot/deploy/memory_observatory/static/character/LICENSE.txt)
- **依赖生态**：
  - [AstrBot](https://github.com/AstrBotDevs/AstrBot)（AGPL-3.0）— 上游 `deploy/patches/` 中的部分文件是 AstrBot v4.29.0 源码的修改版，继续按 AGPL-3.0 分发；声明见 [`third_party/dafeiyu-astrbot/deploy/patches/README.md`](third_party/dafeiyu-astrbot/deploy/patches/README.md)
  - [NapCat](https://github.com/NapNeko/NapCatQQ) — QQ 协议端（不随本仓库分发，请遵循其自身许可）
  - [astrbot_plugin_livingmemory](https://github.com/lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory) — 长期记忆
  - [astrbot_plugin_proactive_chat](https://github.com/Pancakes-Labs/astrbot_plugin_proactive_chat)（AGPL-3.0）— 主动消息；其补丁声明见 [`third_party/dafeiyu-astrbot/deploy/patches/proactive_chat/README.md`](third_party/dafeiyu-astrbot/deploy/patches/proactive_chat/README.md)

## 2. 许可汇总

| 范围 | 许可 | 说明 |
|---|---|---|
| 本项目自有部分（根目录文档、`bot/`、`scripts/` 等） | MIT | 见根目录 [`LICENSE`](LICENSE) |
| `third_party/dafeiyu-astrbot/`（除另有声明处） | MIT | 版权归 dafeiyu-astrbot contributors；完整文本见其 `LICENSE` |
| 角色素材 / 参考图（如 `assets/character/`、`deploy/memory_observatory/static/character/`） | 大肥鱼项目署名许可 1.0 | 需保留 YunYueSama 署名与仓库地址；原文见上列 `LICENSE.txt` / `UPSTREAM-LICENSE.txt` |
| `third_party/dafeiyu-astrbot/deploy/patches/` | AGPL-3.0（源自 AstrBot） | 修改自 AstrBot v4.29.0；再分发请遵循 AGPL-3.0 |
| 外部服务 / 模型（DeepSeek、阿里云百炼、Ollama、硅基流动等） | 各自服务条款 | 不包含在本仓库中，需自行申请与配置 |

## 3. 修改声明

本仓库对三方库快照本身未作修改；我们自己的配置、脚本与后续自定义集中在根目录层（`bot/`、`scripts/`、`docs/` 等），修改记录见本仓库 Git 历史。
