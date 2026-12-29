# 引用、致谢与第三方许可

MyBigFeiyu 站在开源社区和官方 SDK 的肩膀上。这里列出实际使用的项目、搬运/改编关系与许可。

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
- **引入方式**：参考其协议细节与设计，并**改写**了以下部分（不依赖 DSH）：
  - `src/platform/reply-limiter.js` ← 改编自 `src/transport/reply-limiter.ts`，并补充 QQ 业务错误码判断（`isPassiveFallbackError`）
  - `src/util/text.js` 的 `chunkMarkdownText` ← 改编自 `src/transport/chunker.ts`，补充超长单行硬切分
  - 被动回复失败降级主动消息、分片发送的整体思路 ← 参考 `src/transport/outbound-buffer.ts`、`src/gateway/bootstrap.ts`

## 3. 蓝色大肥鱼（鱼鱼）人设与角色素材：Bai-Cute/big-blue-fish-desktop-pet

- **项目**：蓝色大肥鱼桌宠 / Big Blue Fish Desktop Pet（1.1.7）
- **作者 / 维护者**：Bai-Cute 及贡献者
- **仓库**：<https://github.com/Bai-Cute/big-blue-fish-desktop-pet>
- **许可**：**MIT + NO CLAUDE License (MITNC-1.0)**，Copyright (c) 2026 Bai-Cute
  - **重要**：该许可包含第 2 节「NO CLAUDE EXCLUSION」：Anthropic / Claude 相关主体不属于被许可对象；任何再分发、再许可或衍生作品都必须继续受第 2 节约束。完整原文见 [`third_party/licenses/big-blue-fish-desktop-pet-LICENSE.txt`](third_party/licenses/big-blue-fish-desktop-pet-LICENSE.txt)（并随导入素材放在 `bot/assets/big-blue-fish/licenses/`）。
- **搬运与改编内容**：
  - **人设**：`bot/persona/dafeiyu.md` 完整保留上游 `docs/CHARACTER_CARD.txt` 的身份、性格、说话感觉、小愿望、10 条语气演示与问候语，并参考 `code/BigBlueFish.Agent/Skills/persona.md`；按 QQ 纯文本机器人改写场景与能力边界，增加记忆诚实、群聊隐私、`[NO_REPLY]` 与自动接话约束。详见 [`bot/persona/NOTICE.md`](bot/persona/NOTICE.md)。
  - **角色素材（原样搬运，放在 `bot/assets/big-blue-fish/`，未改动原文件；不含 `3d/` 子目录）**：
    - 立绘 `regular.png`（常服）、`winter.png`（冬装）
    - 图标 `icon.ico`
    - 动作清单 `animations.json` 与 `animations-manifest.txt`（440 段 WebM 路径）
    - 上游 README 预览图 `docs/`（透明立绘、说话气泡、6 个 GIF）
    - 上游人设与说明原文 `source/CHARACTER_CARD.txt`、`source/persona.md`、`source/desktop-pet-SKILL.md`、`source/THIRD-PARTY.md`
    - 相关许可见 `bot/assets/big-blue-fish/licenses/`
  - **头像**：`bot/assets/avatar.png`（640×640）是本项目从 `regular.png` 去白底、裁剪头肩并合成浅蓝渐变/气泡背景的**衍生作品**，继续受 MITNC-1.0（含第 2 节）约束。
  - **未默认收入 Git 的部分**：上游 4 套共 440 段 WebM 动作视频约 943 MB，放在被 `.gitignore` 忽略的 `bot/assets/big-blue-fish/animations/`，可用 `scripts/fetch-big-blue-fish-animations.ps1` 从上游一键下载（许可与署名不变）。详见 [`bot/assets/big-blue-fish/README.md`](bot/assets/big-blue-fish/README.md)。
- **素材上游致谢**：上游 README / THIRD-PARTY 注明 106 段透明角色动画来自 **PC2005-cloud/dsh-pet**（MIT，Copyright (c) 2026 PC2005-cloud；仓库 <https://github.com/PC2005-cloud/dsh-pet>，commit `eb7426771342413cdbf55298dae576b1d8137f52`），经 Real-ESRGAN/RIFE 离线提升到 1280×720/60fps 并保留 `compat` 原分辨率版本。许可原文：[`third_party/licenses/PC2005-cloud-dsh-pet-LICENSE.txt`](third_party/licenses/PC2005-cloud-dsh-pet-LICENSE.txt)。
- 上游还在 `source/THIRD-PARTY.md` 与 `licenses/` 中列出了 Character-MIT / Character-pet-MIT 等致谢；本仓库未搬运上游的 .NET 程序、GStreamer、llama.cpp、Qwen 模型权重等运行时组件。

**衷心感谢 Bai-Cute、PC2005-cloud 与所有贡献者**，让鱼鱼拥有这么可爱的形象、动作与完整人设。

### 大肥鱼形象与社区说明

- 「蓝色大肥鱼 / 大肥鱼」来自对 DeepSeek 蓝鲸的二创虚拟形象社区梗，**非官方角色**；与腾讯、深度求索（DeepSeek）无关，也不代表其认可或背书。

### 大肥鱼 3D 模型：Little Whale V39（AconHol/little-whale-3d）

> 该 3D 模型是**独立于 Bai-Cute 上游**引入的社区现成开源模型，放在 `bot/assets/big-blue-fish/3d/`，**不适用 MITNC-1.0**，而是适用 **CC BY-NC-SA 4.0**。

- **模型**：`LittleWhale_V39.blend`（V39 旗舰精简版，2026-12-21 发布；官方原始文件 83,300,541 字节，SHA-256 `a28b6900ddce67633c5da3a48ac4922895766d4f30fbc86c3fe1885faa5a4f44`；本机文件被 `.gitignore` 忽略，不随 Git 分发）
- **作者 / 维护者**：**AconHol**（GitHub）
- **仓库 / 发布页**：<https://github.com/AconHol/little-whale-3d> · <https://github.com/AconHol/little-whale-3d/releases/tag/v39>
- **许可**：**[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)**（署名 - 非商业性使用 - 相同方式共享），Copyright (c) 2026 AconHol
  - 仅限**非商业用途**；修改、再分发须保留署名、采用相同许可，并保留 `bot/assets/big-blue-fish/3d/LICENSE`、`THIRD_PARTY_NOTICES.md` 与模型内置 `CREDITS` 文本块。
  - 许可原文与完整第三方声明见 [`bot/assets/big-blue-fish/3d/LICENSE`](bot/assets/big-blue-fish/3d/LICENSE) 与 [`bot/assets/big-blue-fish/3d/THIRD_PARTY_NOTICES.md`](bot/assets/big-blue-fish/3d/THIRD_PARTY_NOTICES.md)。
- **本项目引入内容（已标明修改）**：
  - 官方原始文件：由 `scripts/fetch-little-whale-3d.mjs` 按 SHA-256 下载；本机原始副本备份为 `bot/assets/big-blue-fish/3d/LittleWhale_V39.original.blend`（未修改）
  - 本地展示副本 `bot/assets/big-blue-fish/3d/LittleWhale_V39.blend`：由 `scripts/apply-little-whale-3d-preset.py` **仅修改场景展示参数**（默认动作设为 `R00 原画对照` 第 1 帧、默认相机 `04 斜前`、白色背景、视角采样 16 / 渲染采样 32 + 降噪）；未修改网格、骨骼、材质节点、动作数据或内置 `CREDITS`
  - 作者仓库预览图 4 张（`3d/previews/01_hero_showcase.jpg`、`02_breakdown_4pass.jpg`、`03_dual_season_fullbody.jpg`、`06_winter_snow_props.jpg`，CC BY-NC-SA 4.0）
  - 本地预设实拍预览 1 张（`3d/previews/07_ref_look_r00.jpg`，Blender 5.2.3 Cycles 对本地展示副本 `R00` 第 1 帧的实际渲染，CC BY-NC-SA 4.0）
  - 许可、校验文件、打开/预设脚本与说明：`3d/LICENSE`、`3d/THIRD_PARTY_NOTICES.md`、`3d/LittleWhale_V39.blend.sha256`、`3d/Open_LittleWhale_3D_Blender52.cmd`、`3d/README.md`、`scripts/open-little-whale-3d.py`、`scripts/apply-little-whale-3d-preset.py`
- **模型规格**：1,706 个独立可编辑网格；1,143,263 面；159 根骨骼（127 主骨 + 32 头发/裙摆/鲸尾物理摆动骨）；24 个 NPR 卡通渲染材质；16 条纯 3D 动作；女仆装（Maid）+ 冬装（Winter）双季节换装；需要 **Blender 5.2 LTS 或更新版本** 打开。
- **上游角色 / 社区参考署名**：
  - **原始角色形象**：上善无形（<https://space.bilibili.com/4456176>）
  - **女仆形象二次设计**：ZipZipPipe（<https://www.pixiv.net/artworks/148186519>、<https://www.bilibili.com/video/BV1tE9XBbErS/>）
  - **冬装设定**：波波鱼中单（<https://x.com/boboyuzhongdan/status/2127348268816552104>）
  - **社区 Q 版设定与神态参考**：YunYueSama（<https://github.com/YunYueSama/codex-deepseek-pet>，《大肥鱼项目署名许可 1.0》）
  - **AI 辅助改编与基础六视图整理**：xiaoweigen（<https://github.com/xiaoweigen/deepseek-dafeiyu-assets>，CC BY-NC-SA 4.0）
  - 其余工具链/绑定向致谢（Tiby、Tsumiki、KayKit、Blender Rigify、Godot XR Tools、VRMC_springBone 等）见 `THIRD_PARTY_NOTICES.md`。
- **说明**：该模型为社区非官方二创，与 DeepSeek 官方无任何关联或背书；本项目仅本地个人非商业使用，官方原始模型文件未修改，也未将 `.blend` 重新分发到 Git 仓库。如原作者或权利人要求，会移除相关本地文件与预览。

## 4. 大肥鱼表情包（322 张 GIF）：Loping151/dsh-nekowhale-stickers

- **整理 / 知识库**：<https://github.com/Loping151/dsh-nekowhale-stickers>
  - 代码 Apache-2.0；`meta/` 标签/场景/描述知识数据为 **CC BY-NC 4.0**
  - 本仓库**未复制其代码**，只使用了表情资源与按同一思路整理的本地目录 `bot/assets/stickers/nekowhale/catalog.json`
- **表情包作者**：可以叫我云大人 / 雾雪
  - Bilibili：<https://space.bilibili.com/103739>
  - 网站：<https://kiriyuki.com>
  - 套组展示：<https://kiriyuki.com/showcase?p=%E5%A4%A7%E8%82%A5%E9%B1%BC>
- **大肥鱼角色形象**：基于 ZipZipPipe（<https://space.bilibili.com/4168597>）与上善无形（<https://space.bilibili.com/4456176>）提供的形象
- **引入方式与许可**：
  - 表情 GIF 原图与知识数据**仅限非商业使用/分享**，再分发必须保留作者署名、Bilibili 链接与 kiriyuki.com 链接；本项目不声称拥有这些素材。
  - 知识数据许可：[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)。
  - 322 张 GIF 共约 388 MB，不随 Git 提交，放在 `.gitignore` 排除的 `bot/assets/stickers/nekowhale/gif/`；`scripts/fetch-nekowhale-stickers.mjs` 用于按 SHA-1 校验下载/刷新；详细说明见 [`bot/assets/stickers/nekowhale/ATTRIBUTION.md`](bot/assets/stickers/nekowhale/ATTRIBUTION.md)。

## 5. 电棍（Otto）表情包（33 张）：网络公开合集

- **内容**：主播电棍（Otto / 侯国玉 / 稳健棍 / 吉吉国王）的直播切片动图与二创梗图，共 33 张（6 张 GIF + 27 张 JPG/PNG），目录 `bot/assets/stickers/otto/`，`catalog.json` 为本地检索元数据。
- **来源**：
  - [CandaceZcc/otto-pet](https://github.com/CandaceZcc/otto-pet)：6 张透明背景 GIF；代码 MIT，**GIF/spritesheet/预览图等视觉素材为 CC BY-NC-SA 4.0**；原始人物与片段版权归原权利人。
  - [WorseFive/Clover_Database](https://github.com/WorseFive/Clover_Database/tree/main/otto)：9 张梗图；仓库 README 注明 otto 分类来源 `gengtu.net`。
  - 其余为通过百度图片等公开检索收集整理的「电棍 表情包」相关二创梗图与直播截图。
- **版权与使用限制**：
  - 版权归原作者、直播切片作者、被摄人物及相关权利人所有；本项目不声称拥有这些素材，也不授予额外许可。
  - **仅限个人非商业使用**；媒体文件 `bot/assets/stickers/otto/media/` 已被 `.gitignore` 忽略，不随 Git 仓库公开分发；如权利人要求会删除。
  - 详细说明见 [`bot/assets/stickers/otto/ATTRIBUTION.md`](bot/assets/stickers/otto/ATTRIBUTION.md)。

## 6. 超时空辉夜姬（超かぐや姫！）表情包（617 张）：B 站公开合集整理

- **内容**：2026 年动画电影《超时空辉夜姬》（超かぐや姫！）相关表情包与动图，共 617 张（440 张 GIF 动图、157 张 JPG、20 张 PNG，约 1.03 GB），存放于 `bot/assets/stickers/kaguya/`，`catalog.json` 为本地检索元数据。
- **整理来源**：哔哩哔哩公开专栏与 opus 合集（完整列表见 `ATTRIBUTION.md`）：
  - 表情包专栏（超总合！其一 / 其二）：`cv45161921`、`cv45162022`
  - 自截自存 / 最后一期：`cv45088548`、`cv46122505`
  - GIF 表情包 / 动图：`opus/1174502572813189121`、`cv45346288`、`opus/1164074323545161734`、`cv45570957` 等
  - 100 张 Q 版表情合集：`cv45386211`
  - 其他个人收集 / 特辑：`opus/1171442838164996150`、`opus/1161456343420239875` 等
- **版权与使用限制**：
  - 《超时空辉夜姬》的角色、画面与表情素材版权归电影制作委员会、原作者、动画制作公司及各位二创整理者所有；本项目不声称拥有这些素材，也不授予额外许可。
  - **仅限个人非商业本地使用**；媒体文件 `bot/assets/stickers/kaguya/media/` 已被 `.gitignore` 忽略，不随 Git 仓库公开分发；如权利人要求会删除。
  - 详细来源列表见 [`bot/assets/stickers/kaguya/ATTRIBUTION.md`](bot/assets/stickers/kaguya/ATTRIBUTION.md)。

## 7. 哈基米 / Gemini 猫猫娘表情包（188 张）与哈基米形象头像：社区同人非商业素材

- **内容**：Gemini 拟人化紫猫猫娘「哈基米 / Gemini 猫猫娘」表情包共 188 张（166 张 240×240 透明动态 GIF + 22 张 Q 版静态 PNG，约 89 MB），存放于 `bot/assets/stickers/hachimi/`，`catalog.json` 为本地检索元数据；另含哈基米人设本地形象头像 `bot/assets/personas/hachimi/avatar.png`（640×640）。
- **角色原设**：**ZipZipPipe（胖次狐）** 的 Gemini 娘设计（蓝紫渐变发、猫耳猫尾、异色瞳、星形发饰、深蓝紫白星辰服饰），版权归原作者所有；外观核对参考萌娘百科「Gemini娘」条目 <https://zh.moegirl.org.cn/Gemini%E5%A8%98>。
- **动态 GIF（166 张）**：来自 **[YuAiXi0914/gemini-catgirl-stickers](https://github.com/YuAiXi0914/gemini-catgirl-stickers)**（版本 v2026.11.30，`gemini-catgirl-stickers-gif-240-500k.zip`）。仓库说明：外观图层由 Gemini 4 Neon 调用 ChatGPT 6.2sol 完成，素材整理与组装由 Gemini 4 Neon 完成；基础骨架与预设动作来自 **EmoteLab v0.7.0** 的 **CoffeeBean** 内置资源（EmoteLab 渲染导出）。
- **静态 PNG（22 张）**：来自 **[Pixel-fish-123/gemini-catgirl-stickers](https://github.com/Pixel-fish-123/gemini-catgirl-stickers)**，作者 **Pixel_fish**（使用 Gpt-image2.6 辅助制作），采用 **CC BY-NC-SA 4.0**（<https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans>），已获原设作者非商业发布授权。
- **形象头像**：`bot/assets/personas/hachimi/avatar.png` 由 **[StevenYang37/dsh-gemini-cat-theme](https://github.com/StevenYang37/dsh-gemini-cat-theme)** 的 `gemini-sidebar-seated-v1.png` 裁切、缩放并合成浅紫星夜背景制作；该立绘基于 **ApprenTice** 的高清 Gemini 二创（<https://github.com/Apprentice-Geo/AI-Fanworks>，CC BY-NC-SA 4.0），形象原设仍为 ZipZipPipe。继续按 **CC BY-NC-SA 4.0** 保留署名链（ZipZipPipe → ApprenTice → StevenYang37 → 本项目）。
- **版权与使用限制**：与 Google 官方无关，未获 Google 背书；**仅限个人非商业分享/使用**。再分发或二次创作请保留署名链与许可链接（适用部分沿用 CC BY-NC-SA 4.0）。媒体文件 `media/` 已被 `.gitignore` 忽略，不随 Git 仓库分发；如权利人认为不合适可删除对应本地目录/文件。
- 详细来源与许可见 [`bot/assets/stickers/hachimi/ATTRIBUTION.md`](bot/assets/stickers/hachimi/ATTRIBUTION.md) 与 [`bot/assets/personas/hachimi/NOTICE.md`](bot/assets/personas/hachimi/NOTICE.md)。

## 8. 奶龙 / 奶蛙表情包（1494 张）：公开社区档案整理

- **内容**：奶龙 / 奶蛙（Naiwa）表情包共 1494 张（327 张动态 GIF + 519 张 WebP + 496 张 JPG + 152 张 PNG，约 394 MB），存放于 `bot/assets/stickers/nailong/`，`catalog.json` 为本地检索元数据（含标题、描述、情绪、标签）。
- **来源 1：fisher-byte/NaiwaHub（1479 张）**：<https://github.com/fisher-byte/NaiwaHub> · <https://naiwahub.com/zh>。NaiwaHub 是独立社区维护的奶蛙表情/梗图档案，`originals/` 按原文件字节保存并附 `metadata.json`、`sources.json`、`RIGHTS.md`。本项目筛选其 `奶蛙` / `小奶蛙` / `奶龙本体` 系列（GIF ≤ 2 MB，静态图 ≤ 500 KB），下载 1482 张、剔除 3 张不适宜内容后收录 1479 张，逐文件校验 SHA-256。
- **来源 2：Nailong-Studio/NaiWa-Wallpaper（去重后 15 张）**：<https://github.com/Nailong-Studio/NaiWa-Wallpaper>（奶蛙艺术圣殿）。从其 `emotes/` + `laugh-gallery/` 92 件中按 SHA-256 去重后保留 15 张，其中 8 张为奶蛙艺术圣殿自制（清单标注 MIT），7 张来自 TarelX/Milk-Frog（清单标注 MIT）。
- **版权与使用限制**：
  - 奶龙（Nailong）为原创 3D 动画 IP，角色与相关美术形象版权归原权利人（深圳第七印象文化传媒等）所有；奶蛙（Naiwa）为社区二创/AI 变异形象，版权归各原作者与整理者所有；本项目不声称拥有任何素材权利，与上述站点/原作者无隶属或合作关系。
  - **仅限个人非商业本地使用**；NaiwaHub 档案不授予统一媒体许可，逐文件权利状态见其 `metadata.json` / `RIGHTS.md`。媒体文件 `bot/assets/stickers/nailong/media/` 已被 `.gitignore` 忽略，不随 Git 仓库分发；如权利人要求可删除对应目录/文件。
  - 详细来源与使用说明见 [`bot/assets/stickers/nailong/ATTRIBUTION.md`](bot/assets/stickers/nailong/ATTRIBUTION.md)。

## 9. 维维 / 张维为（VV）表情包（433 张）：社区公开合集整理

- **内容**：张维为（网友常称「维维 / VV」）表情包共 433 张（428 张 PNG + 3 张 JPG + 1 张 GIF + 1 张 WebP，约 32.7 MB），存放于 `bot/assets/stickers/weiwei/`；`catalog.json` 保存文件名/画面配字（`text`）、情绪与标签，支持按台词/梗检索。
- **来源 1：ArtichoKaleyard/VVQuest**（<https://github.com/ArtichoKaleyard/VVQuest>，MIT 代码许可）：收录 `data/images/` 433 张；README 标注表情包数据来源于知乎回答 <https://www.zhihu.com/question/656505859/answer/55843704436>，在线体验 <https://vv.xy0v0.top/>。
- **来源 2：HMSRenown/MemeMeow 默认资源包**（<https://github.com/HMSRenown/MemeMeow>，MIT 代码许可）：下载 `resource_packs/default_pack/images/` 416 张并按 `manifest.json` 校验 SHA-256；与 VVQuest 849 张合并按 SHA-256 去重后共 433 张独立素材（重复项优先保留更清晰的配字文件名）。
- **版权与使用限制**：
  - 画面来自张维为参与的电视节目/公开活动截图与网络二创配字；肖像、节目画面版权归原权利人（本人、节目制作方/播出平台等）及各位二创作者所有；两个仓库的 MIT 许可只覆盖其代码，不自动覆盖图片/截图/肖像。
  - 本项目与张维为本人、节目组、知乎及上述仓库作者均无隶属或合作关系，不声称拥有任何素材权利。**仅限个人非商业娱乐、本地聊天表情使用**；媒体文件 `bot/assets/stickers/weiwei/media/` 已被 `.gitignore` 忽略，不随 Git 仓库分发；如权利人要求可删除对应目录/文件。
  - 详细来源与许可见 [`bot/assets/stickers/weiwei/ATTRIBUTION.md`](bot/assets/stickers/weiwei/ATTRIBUTION.md)。

## 10. 瑞了么 / 瑞幸联动表情包（87 张）：公开视频表情包合集提取

- **内容**：`bot/assets/stickers/ruileme/` 下 87 张「瑞了么」大眼凝视/卖萌角色特写表情（JPG，高 720px，宽 720~1187px，约 12.5 MB），编号 `rlm-001.jpg` ~ `rlm-087.jpg`；`catalog.json` 保存编号、情绪与标签，支持 `/瑞了么`、`/瑞了么 N张`、`/表情 瑞了么` 等指令随机/批量发送。
- **来源**：B 站视频 **[BV1TYycz1Eq3《瑞了吗？请你喝！大家一起瑞幸联动表情包合集！》](https://www.bilibili.com/video/BV1TYycz1Eq3/)**（UP 主：可莉小朋友，uid `45591045`，时长 91.85 秒）。视频约每秒展示一张表情，本项目下载其 720p 视频后按场景切换逐帧提取、裁去黑边并保留 87 张不重复表情（3.83s 起；其中 1 张在视频中停留 2 秒）；片头 Sandrone 动效未收入表情套组。
- **视频简介标注的灵感来源**：Sandrone 原图及变体来自 X **[@SavedClickGI status/2130975474285457503](https://x.com/SavedClickGI/status/2130975474285457503)**；标题灵感来自 B 站 `BV1Kz4y1V7VA`。
- **版权与使用限制**：
  - 图中角色/IP（原神 / 米哈游、瑞幸咖啡联动等）、原图、二创与视频版权归米哈游、瑞幸咖啡、B 站 UP 主、X 原作者及其他相关权利人所有；本项目与上述主体均无隶属或合作关系，不声称拥有任何素材权利。
  - **仅限个人非商业本地使用**；媒体文件 `bot/assets/stickers/ruileme/media/` 已被 `.gitignore` 忽略，不随 Git 仓库分发；如权利人要求可删除对应目录/文件。
  - 详细来源与使用说明见 [`bot/assets/stickers/ruileme/ATTRIBUTION.md`](bot/assets/stickers/ruileme/ATTRIBUTION.md)。

## 11. 翻唱语音（/唱歌）：hanser / 泠鸢yousa / FeiyuVoice-RVC 声库与推理栈

- **功能**：`/唱歌 <歌名>` 用当前唱歌音色（默认 **hanser 声线**，可用 `/音色` 切换为 **泠鸢yousa 声线（yousa）** 或 **feiyu 大肥鱼声线**）翻唱约 45 秒副歌；`/唱歌全曲 <歌名>`（别名 `/唱歌完整版`、`/唱歌整首`、`/singfull`，也支持 `/唱歌 全曲 歌名`）翻唱整首完整版（不截断）；**音源优先 B 站**（B 站搜索+热门版本识别：支持无空格/括号/同音错字如「雨爱司风版 → 雨爱司凤版」，优先音乐分区、非音乐视频不采用），**B 站无可信音乐候选/失败时回退网易云曲库**（公开搜索接口 + 匿名可播外链，过滤 VIP/伴奏）；之后 `HTDemucs` 分离人声/伴奏 → RVC v2 或 So-VITS-SVC 4.1 换成当前音色 → 混音 → `silk-wasm` 编码为 SILK 后经 QQ 官方语音消息发送；生成结果缓存在 gitignored 的 `data/voice/cache/`（片段/全曲/音色分别使用独立缓存键，缓存键含音色 id、后端与推理参数指纹；网易云兜底缓存会记录实际歌名/歌手）。`/音色`（别名 `/切换音色`、`/修改音色`、`/声线`、`/切换声线`、`/voice`）查看/切换音色：唱歌音色私聊改全局默认（`data/voice/state.json`），群里改本群会话 `voiceId`，`/音色 跟随全局` 清除本群覆盖，仅主人可改；说话 TTS 声线「大肥鱼」（`dafeiyu`）与「肥鱼娘」（`feiyuniang`）也由同一指令入口管理（见第 17 节），走独立设置 `ttsVoiceId` / `data/tts/state.json`；消歧规则为 `/切换声线 大肥鱼` 切 TTS 大肥鱼，`/音色 大肥鱼` 仍切翻唱 feiyu。

- **泠鸢yousa 声线（`yousa`，可切换；仅个人本地非商业自用）**：**[yousaforever/yousa_so-vits-svc4.1_v1](https://huggingface.co/yousaforever/yousa_so-vits-svc4.1_v1)**（So-VITS-SVC 4.1 歌声转换，iteration 569 / 25,000 步）。
  - 使用文件（由 `scripts/fetch-voice-assets.mjs` 下载并校验 SHA-256 到 gitignored 的 `bot/assets/voice/models/yousa/`）：`yousa.pth`（原 `G_25000.pth`，542,789,405 字节，SHA-256 `4bd2ebf081dbf11c5ae9b6f9b3f3029bc2133d44f7b9d8a35af2cc7a654c2cb1`）、`config.json`（1,575 字节，SHA-256 `cd99b95671695cc7bc26e37ecb8acacb1b555fc7b5caf11b95dc8b32052b99ad`）、`kmeans_10000.pt`（15,422,521 字节，SHA-256 `51851476dc93038a6c77031b562e5bc65a73800a09cd4a5c5d21e98290f1c221`）；权重/配置/聚类模型均**未修改**。
  - 训练数据：**[yousaforever/yousa_data_0](https://huggingface.co/datasets/yousaforever/yousa_data_0)**（约 138 分钟、约 50 首 2016–2022 年泠鸢yousa 歌曲切片，796 个 4–15s WAV；约 9 分钟说话声的同作者 TTS 数据 `yousa_data_1` 未用于本模型；模型/数据集仓库标注 `gpl-3.0`）。
  - 推理引擎：**[So-VITS-SVC 4.1-Stable](https://github.com/svc-develop-team/so-vits-svc)**（固定 commit `730930d337d171479eadf305f96cbed4bb393e77`，`730930d3...`，**AGPL-3.0**；`scripts/fetch-voice-assets.mjs` 下载源码 zip 840,868 字节 / SHA-256 `491a15935d5f72965cee51768a2d0a7ab91fc7a868ab619dbc6bebce16025b05` 并解压到 gitignored 的 `runtime/voice-sovits/so-vits-svc-4.1-Stable/`，不随仓库分发；本项目仅通过自有 `scripts/voice/sovits_engine.py` 调用其推理 API，未把 AGPL 源码复制进仓库）。`config.json` 缺 `speech_encoder`，引擎在加载时按 `ssl_dim=256` 自动补 `vec256l9` 以兼容旧 4.0 模型。
  - 引擎依赖模型：RMVPE 基频模型来自 **[yxlllc/RMVPE 230917](https://github.com/yxlllc/RMVPE/releases/tag/230917)** 的 `rmvpe.zip`（340,638,958 字节，SHA-256 `54ae40d9c066d998b94574f6ef0deea19ed1565bd655b3f0d9b1ad612fb5309c`；解压 `model.pt` -> `pretrain/rmvpe.pt`，368,492,925 字节，SHA-256 `19dc1809cf4cdb0a18db93441816bc327e14e5644b72eeaae5220560c6736fe2`；与 RVC 版 rmvpe.pt 格式不同）；ContentVec/HuBERT 复用 RVC 基础模型 `hubert_base.pt`（硬链接/复制为 `pretrain/checkpoint_best_legacy_500.pt`）；新增 `scikit-learn` 依赖用于聚类检索。
  - **推理调音**：默认 `f0Predictor=rmvpe`、`clusterInferRatio=0.3`、`noiceScale=0.4`、`f0UpKey=0`、`autoPredictF0=false`、`padSeconds=0.5`、`sliceDb=-40`、`clipSeconds=20`（`yousa` 声线由 `scripts/voice/sovits_worker.py` 调度独立子进程：HTDemucs 分离 → 子进程 So-VITS 换声 → 混音；`clipSeconds=20` 防长段 OOM；`bot/assets/voice/models/yousa/voice.json` 的 `sovits` 字段可覆盖；改参数或换权重后缓存键自动变化，旧缓存不混用）。
  - **为何不用官方 DiffSinger 换声**：泠鸢yousa 官方有授权制作的 DiffSinger 声库（官方发布文档当前版本 V1.7，CC BY-NC-SA 4.0），但它需要 MIDI + 歌词输入，不能直接对任意歌曲人声换声；`/唱歌` 是源歌曲音频 → 目标声线的 SVC 任务，故选用 So-VITS-SVC 4.1。`/唱歌` 的 `yousa` 声线由 `scripts/voice/sovits_worker.py` 轻量父进程按任务依次启动独立子进程：HTDemucs 分离 → So-VITS 换声（`sovits_engine.py` 调用外部源码，`clipSeconds=20` 强制分片）→ 父进程混音，GPU 阶段结束即释放显存。官方 DiffSinger 未被下载/打包进本仓库。
  - **授权与限制**：**第三方粉丝二创模型**，训练素材为网络收集的泠鸢yousa 歌曲音频；**未取得泠鸢yousa 本人、泠鸢yousa 创作组/官方或相关权利人的授权/背书**。仅按需求在本地**个人非商业**使用（个人翻唱/娱乐），不公开分发权重/源码、不商用、不冒充本人或官方、不制作违法侵权内容；如权利人要求会立即删除本地文件。详见 [`bot/assets/voice/ATTRIBUTION.md`](bot/assets/voice/ATTRIBUTION.md) 与目录内 `NOTICE.md`。

- **hanser 声线（默认；仅个人本地非商业自用）**
  - 使用文件（由 `scripts/fetch-voice-assets.mjs` 从 `SilverWolf.zip` 解压并校验后保存到 gitignored 的 `bot/assets/voice/models/hanser/`）：`hanser.pth`（原 `SW_e275_s6050.pth`，55,226,033 字节，SHA-256 `d2f8769e4a77f379d43b26a2aa239389db7f4b49f48f42cb9e87e04df03a53c0`）与 `hanser.index`（原 `added_IVF1016_Flat_nprobe_1_SW_v2.index`，125,279,139 字节，SHA-256 `6419a49d854d228ca9073644fd81149f584f91e769b690f2dcc309e276a5e197`）；压缩包 129,458,908 字节（SHA-256 `be4cb1d9b049620cc882aed1363c878854708c096c442db14c3ba3f6d0a1c007`）；元数据标题 `Silver Wolf CN (Honkai Star Rail) (RVC V2) 275 Epochs RMVPE`（RVC v2 / 40kHz / 275 epochs，40k 权重，无需改 pitch）。权重与索引**未修改**。
    - **推理调音**：hanser 默认 `f0_method=crepe`、`index_rate=0.1`、`protect=0.33`、`filter_radius=3`、`rms_mix_rate=1.0`（`bot/assets/voice/models/hanser/voice.json` 可覆盖）；用于改善该偏高音声库在低音区的发闷/不稳，旧缓存版本 v1 已失效（当前使用 v2 缓存键）。
- **授权与限制**：第三方粉丝二创模型，训练素材为游戏角色「银狼 / Silver Wolf」（CV hanser）语音，**未取得 hanser 本人或米哈游/相关权利人授权**；仅按需求在本地个人非商业自用（个人翻唱娱乐），不公开分发权重、不商用、不冒充；如权利人要求会删除本地文件。参考同款听感来自 B 站 `BV11GsK6REZS《这一口吃了几个hanser？》`（仅作听感参考，未下载/再分发其音频）。
- **大肥鱼音色声库（feiyu，可切换）**：**[Esmerubphire/FeiyuVoice-RVC](https://huggingface.co/Esmerubphire/FeiyuVoice-RVC)**（Hugging Face / ModelScope 镜像）
  - 使用文件：`FeiyuVoice-RVC-v2.pth`（W61，55,172,901 字节，SHA-256 `53a0b3aa0482a327e01281a91566a3ffc04ca8dd8c9b1d2d82b4927cfb981445`）与 `FeiyuVoice-RVC-v1.index`（32,004,419 字节，SHA-256 `3821de84cf7ad3e2be40475ee06c261da03be25b0583e571f568da2658a0732a`），权重与索引**未修改**。
  - **原始音频素材 / 训练授权**：B 站 UP 主 **星落落_oi**（<https://space.bilibili.com/30584746/>）；声库 README/COPYRIGHT 声明训练素材已取得原 UP 主授权同意用于本项目声库训练。
  - **许可与限制**：模型仓库采用自定义 `feiyuvoice-distribution-notice`（见 [`NOTICE.md`](https://huggingface.co/Esmerubphire/FeiyuVoice-RVC/blob/main/NOTICE.md) 与 [`COPYRIGHT.md`](https://huggingface.co/Esmerubphire/FeiyuVoice-RVC/blob/main/COPYRIGHT.md)）：**不授予统一开源或商业使用许可**；本项目仅在本地个人非商业娱乐场景使用，不随 Git 分发权重；如再分发须遵循原发布说明并保留署名。原始音频及其中作品权利归各自权利人所有。
  - **参考调音**：模型卡推荐 RMVPE、pitch 0、index 0.3、protect 0.33、volume envelope 1.0；参考视频 B 站 **BV1Baxj61ESa《【AI翻唱】雨爱（司凤版）· 大鲸鱼版》**（UP 主 美味的肥鱼饭团，音频二创来源 BV1faak6AEzm、原唱杨丞琳）仅用于确认音色风格，本项目未下载/再分发该视频音频。
  - 权重与基础模型下载脚本：`scripts/fetch-voice-assets.mjs`（校验 SHA-256），本地路径 `bot/assets/voice/models/feiyu/` 已被 `.gitignore` 忽略；说明见 [`bot/assets/voice/ATTRIBUTION.md`](bot/assets/voice/ATTRIBUTION.md)。
- **推理依赖（安装在 gitignored 的 `runtime/voice-venv/`，不随仓库分发）**：
  - **[HTDemucs / demucs](https://github.com/facebookresearch/demucs)**（MIT，© Meta / Alexandre Défossez）：分离人声与伴奏；`htdemucs` 权重由 demucs 首次运行时从 Hugging Face `adefossez/HTDemucs` 缓存下载（约 84MB），不随本仓库提交。
  - **[rvc-python](https://pypi.org/project/rvc-python/) 0.1.5** 及 RVC 基础模型 `hubert_base.pt` / `rmvpe.pt`（来自 Hugging Face `Daswer123/RVC_Base`）、`fairseq==0.12.2`、`faiss-cpu==1.7.3`、`librosa`、`torchcrepe`、`praat-parselmouth`、`pyworld`、`soundfile`、`soxr`、`scipy`、`numpy` 等：遵循各自上游开源许可；仅安装在本机隔离环境。
  - **[So-VITS-SVC 4.1-Stable](https://github.com/svc-develop-team/so-vits-svc)（AGPL-3.0）** 与 **RMVPE 基频模型（yxlllc/RMVPE）**：用于 `yousa` 声线歌声转换；源码/基频模型由 `scripts/fetch-voice-assets.mjs` 下载到 gitignored 的 `runtime/voice-sovits/`，不随仓库分发；本机额外安装 `scikit-learn` 用于聚类检索。本项目通过自有 `scripts/voice/sovits_engine.py` 调用，不复制 AGPL 源码进仓库；如再分发运行时需遵守 AGPL-3.0。
  - **PyTorch 2.3.1+cu121 / torchaudio 2.3.1+cu121**：BSD 风格许可，复用本机已有的 CUDA Python 环境（或由 `scripts/setup-voice.ps1` 安装官方 cu121 wheel）。
  - **`silk-wasm` 3.7.1、`mpg123-decoder` 1.0.3**（npm）：MIT，SILK 编码与可选音频解码。
- **歌曲源音频**：优先通过 B 站公开搜索/播放接口按需下载（WBI 签名 + 指纹 Cookie，热门版本识别/音乐分区过滤）；B 站无可信音乐候选或失败时，回退网易云音乐公开搜索接口与匿名播放外链（不登录、不保存 Cookie，过滤 VIP/伴奏，临时下载处理完即删）。歌曲、录音与 MV 版权归原唱片公司、歌手、词曲作者及上传者所有，本项目不随仓库分发源音频；如需清除缓存可删除 `data/voice/`。
- **与其他声库的关系**：调研阶段也参考过公开的 [HermitST/dafeiyu-rvc](https://github.com/HermitST/dafeiyu-rvc)（CC BY-NC 4.0，RVC v2 48k 演唱模型）与 [Esmerubphire/astrbot_plugin_feiyu_voice](https://github.com/Esmerubphire/astrbot_plugin_feiyu_voice) 的集成思路；最终选用 FeiyuVoice-RVC 声库及上述自建 Node+Python 工作进程实现，未复制上述仓库代码。

## 12. 历史版本与调研时参考过的项目

- [whyever77/dafeiyu-astrbot](https://github.com/whyever77/dafeiyu-astrbot)（MIT，Copyright (c) 2026 dafeiyu-astrbot contributors）：本仓库 v0.1 版本的人设曾改编自其 `persona/大肥鱼-人格.md`（v2.1）并保留参考；**当前人设已整体切换为上面的 Bai-Cute 蓝色大肥鱼人设**。旧文本与旧快照仅留在 Git 历史中，许可原文仍保存在 [`third_party/licenses/whyever77-dafeiyu-astrbot-LICENSE.txt`](third_party/licenses/whyever77-dafeiyu-astrbot-LICENSE.txt)。上游参考的角色设定作者 YunYueSama（<https://github.com/YunYueSama/codex-deepseek-pet>）亦在此致谢。
- 选型调研阶段参考过（未复制代码）：[aureth-labs/dsh-aurabot](https://github.com/aureth-labs/dsh-aurabot)、[zou-hong-run/dafeiyu-qqbot](https://github.com/zou-hong-run/dafeiyu-qqbot)、[AstrBotDevs/AstrBot](https://github.com/AstrBotDevs/AstrBot)。

## 13. 许可汇总

| 范围 | 许可 | 说明 |
|---|---|---|
| 本仓库自有代码、脚本、文档 | MIT | 根目录 [`LICENSE`](LICENSE)；不覆盖下述第三方素材 |
| `src/platform/reply-limiter.js` 改编部分、`src/util/text.js` 的 `chunkMarkdownText` | MIT，© 2026 Tencent Connect | 改自 `tencent-connect/dsh-qqbot` |
| `bot/persona/dafeiyu.md`（当前蓝色大肥鱼人设）、`bot/assets/big-blue-fish/` 导入素材（不含 `3d/`）、`bot/assets/avatar.png` 衍生头像 | **MITNC-1.0**（含 NO CLAUDE 第 2 节），© 2026 Bai-Cute | 改编/搬运自 `Bai-Cute/big-blue-fish-desktop-pet`；必须保留完整许可与第 2 节；不得向 Anthropic / Claude 相关主体许可 |
| `bot/assets/big-blue-fish/3d/`（Little Whale V39 说明、许可、第三方声明、4 张作者预览图 + 1 张本地预设实拍；本地 `LittleWhale_V39.blend` 为展示预设副本，官方原始文件备份为 `LittleWhale_V39.original.blend`，均不随 Git 分发） | **CC BY-NC-SA 4.0**，Copyright (c) 2026 AconHol；仅限非商业使用；原始角色/服装/社区 Q 版设定归各原作者 | 来自 `AconHol/little-whale-3d` Release v39（Blender 5.2 LTS）；再分发/修改须署名、注明修改、相同方式共享并保留 `LICENSE`/`THIRD_PARTY_NOTICES.md`/模型内 `CREDITS`；本地副本仅修改默认动作/相机/背景/采样等展示参数（`scripts/apply-little-whale-3d-preset.py`）；`.blend` 用 `scripts/fetch-little-whale-3d.mjs` 按 SHA-256 下载；上游署名链见本节 3 与 `3d/README.md` |
| 角色动画源（`animations/` 下载内容、资产清单对应动画） | MIT，© 2026 PC2005-cloud | 来自 `PC2005-cloud/dsh-pet`，上游已保留许可 |
| `bot/assets/stickers/nekowhale/`（表情目录知识数据与下载的 GIF） | 知识数据 CC BY-NC 4.0；GIF 仅限非商业分享并保留署名，作者 可以叫我云大人 / 雾雪（kiriyuki.com） | 整理自 `Loping151/dsh-nekowhale-stickers`；大肥鱼形象基于 ZipZipPipe 与上善无形；不随 Git 分发 GIF 原图 |
| `bot/assets/stickers/otto/catalog.json` 与本地 `media/`（电棍 Otto 表情包） | 归原作者/权利人所有，仅限个人非商业使用 | 来源含 `CandaceZcc/otto-pet`（视觉素材 CC BY-NC-SA 4.0）、`WorseFive/Clover_Database`（标注 gengtu.net）及公开网络检索；媒体不随 Git 分发 |
| `bot/assets/stickers/kaguya/catalog.json` 与本地 `media/`（超时空辉夜姬表情包） | 归电影制作委员会/原作者/整理者所有，仅限个人非商业本地使用 | 整理自 Bilibili 公开专栏与 opus 合集；媒体不随 Git 分发 |
| `bot/assets/stickers/hachimi/catalog.json` 与本地 `media/`（哈基米 / Gemini 猫猫娘表情包 188 张） | 角色原设归 ZipZipPipe 所有；素材为社区同人非商业创作（Pixel-fish-123 套图 CC BY-NC-SA 4.0） | 动态 GIF 来自 YuAiXi0914/gemini-catgirl-stickers（Gemini 4 Neon / EmoteLab CoffeeBean）；静态 PNG 来自 Pixel-fish-123/gemini-catgirl-stickers；媒体不随 Git 分发 |
| `bot/assets/stickers/nailong/catalog.json` 与本地 `media/`（奶龙 / 奶蛙表情包 1494 张） | 奶龙角色版权归原权利人所有；奶蛙二创素材归各原作者/整理者所有；仅限个人非商业本地使用 | 来自 fisher-byte/NaiwaHub（1479 张，社区公开档案，逐文件权利记录见原仓库）与 Nailong-Studio/NaiWa-Wallpaper（去重后 15 张，含奶蛙艺术圣殿自制 MIT 与 TarelX/Milk-Frog MIT）；媒体不随 Git 分发 |
| `bot/assets/stickers/weiwei/catalog.json` 与本地 `media/`（维维 / 张维为 VV 表情包 433 张） | 仓库代码 MIT；节目截图、肖像与二创配字版权归原权利人及二创作者所有；仅限个人非商业娱乐本地使用 | 来自 ArtichoKaleyard/VVQuest（433 张，数据来源知乎回答）与 HMSRenown/MemeMeow 默认资源包（416 张，SHA-256 校验），合并去重后 433 张；媒体不随 Git 分发 |
| `bot/assets/stickers/ruileme/catalog.json` 与本地 `media/`（瑞了么 / 瑞幸联动表情包 87 张） | 角色/IP、原图与二创版权归米哈游、瑞幸咖啡、B 站 UP 主、X 原作者等权利人所有；仅限个人非商业本地使用 | 逐帧提取自 B 站视频 BV1TYycz1Eq3（UP 主 可莉小朋友）；视频简介标注 Sandrone 原图/变体灵感来自 X @SavedClickGI；媒体不随 Git 分发 |
| `bot/assets/personas/hachimi/avatar.png` 与 `NOTICE.md`（哈基米形象头像） | 角色原设归 ZipZipPipe 所有；衍生图 **CC BY-NC-SA 4.0** | 由 StevenYang37/dsh-gemini-cat-theme 的 `gemini-sidebar-seated-v1.png` 衍生（基于 ApprenTice 的 Gemini 二创，CC BY-NC-SA 4.0）；仅限非商业使用 |
| `bot/assets/big-blue-fish/licenses/Character-MIT.txt`、`Character-pet-MIT.txt` | MIT / 上游原样保留 | 上游额外致谢，随素材保留 |
| `@tencent-connect/qqbot-nodejs`（npm 依赖） | MIT，© 2026 Tencent Connect | 通过 npm 安装，不随仓库源码分发 |
| `sharp`（npm 依赖，`/地震速报` SVG→PNG 绘图） | Apache-2.0，© 2013 Lovell Fuller 及贡献者（含 libvips 等依赖，按其各自许可） | 通过 npm 安装，不随仓库源码分发 |
| `bot/assets/geo/ne_110m_land.geojson`（世界陆地轮廓） | Public Domain（Natural Earth） | 来自 Natural Earth 1:110m land，详见 `bot/assets/geo/NOTICE.md`；用于 `/地震速报` 地图绘制 |
| `hanser.pth` / `hanser.index`（`/唱歌` 默认 hanser 声线，本地下载不随 Git 分发） | 第三方粉丝二创模型（`Ranzee/SilverWolf`，仓库未声明统一开源/商业许可）；训练素材为游戏角色语音，权利归米哈游 / hanser 等权利人所有，**未获本人或官方授权**；仅限个人本地非商业自用，禁止公开分发/商用/冒充 | 来自 `Ranzee/SilverWolf`（镜像 `jsnsbsbjwj/SilverWolf`）；RVC v2 40k 275 epochs（原 `SW_e275_s6050.pth` + `added_IVF1016_Flat_nprobe_1_SW_v2.index`）；`scripts/fetch-voice-assets.mjs` 下载并校验 SHA-256；详见 `bot/assets/voice/ATTRIBUTION.md`；权重不随 Git 分发 |
| `FeiyuVoice-RVC-v2.pth` / `FeiyuVoice-RVC-v1.index`（`/唱歌` 大肥鱼音色声库，本地下载不随 Git 分发） | 自定义 `feiyuvoice-distribution-notice`：**无统一开源/商业许可，仅限个人非商业使用并需保留署名**；原始素材来自 B 站 星落落_oi（已获训练授权） | 来自 `Esmerubphire/FeiyuVoice-RVC`；参数 RMVPE / pitch 0 / index 0.3 / protect 0.33；详见 `bot/assets/voice/ATTRIBUTION.md` 与模型 `NOTICE.md`/`COPYRIGHT.md`；媒体/权重不随 Git 分发；源歌曲音频版权归原权利人所有，仅按需缓存于 `data/voice/` |
| `yousa.pth` / `config.json` / `kmeans_10000.pt`（`/唱歌` 泠鸢yousa 声线，本地下载不随 Git 分发） | 第三方粉丝二创模型（`yousaforever/yousa_so-vits-svc4.1_v1`，仓库标注 GPL-3.0；训练数据 `yousaforever/yousa_data_0` 来自网络收集的泠鸢yousa 歌曲音频）；权利归泠鸢yousa 本人/创作组/相关权利人所有，**未获本人或官方授权**；仅限个人本地非商业自用，禁止公开分发/商用/冒充 | 来自 `yousaforever/yousa_so-vits-svc4.1_v1`（So-VITS-SVC 4.1，iteration 569，25,000 步）；`scripts/fetch-voice-assets.mjs` 下载并校验 SHA-256，保存到 gitignored 的 `bot/assets/voice/models/yousa/`；默认 `f0Predictor=rmvpe`、`clusterInferRatio=0.3`、`noiceScale=0.4`；详见 `bot/assets/voice/ATTRIBUTION.md` 与 `NOTICE.md` |
| So-VITS-SVC 4.1-Stable 源码（commit `730930d3...`）与 RMVPE 基频模型（`runtime/voice-sovits/`，gitignore，不随 Git 分发） | **AGPL-3.0**（So-VITS-SVC）；RMVPE 模型遵循上游许可；仅本地个人非商业使用 | 由 `scripts/fetch-voice-assets.mjs` 按 SHA-256 下载并解压；本项目仅通过自有 `scripts/voice/sovits_engine.py` 调用其推理接口，不复制源码进仓库；详见 `bot/assets/voice/ATTRIBUTION.md` |
| `silk-wasm`、`mpg123-decoder`（npm 依赖） | MIT | 通过 npm 安装；SILK 语音编码与可选音频解码（翻唱与 TTS 共用） |
| `mynya/jingjing-voice` 参考音（肥鱼娘/鲸鱼娘 TTS 声线，本地/远端 gitignored，不随 Git 分发） | 上游允许非商业使用并要求署名作者 **B站 @萌音nya**（仅个人非商业，不得商用/冒充/违法用途） | 来自 B 站视频 `BV1Uh2wzXEVF` 对应的 `https://github.com/mynya/jingjing-voice`（commit `b5d3928...`）；本项目只使用 `refs/` 参考音做 Qwen3-TTS 零样本克隆，不下载微调权重；`scripts/fetch-tts-assets.mjs` 按 SHA-256 下载并生成 `NOTICE.md`；详见第 17 节 |
| `dafeiyu_ref.wav`（大肥鱼 TTS 声线参考音，本地/远端 gitignored，不随 Git 分发） | 仅本地个人非商业使用；**非官方/非开源权重**；参考片段源自视频 `BV1AFpB6TEaR` 的分离人声（其 BGM 为活跃黑江乐 `BV1hXbN6VEKV` 使用商业声库 Synthesizer V 夢ノ結唱 HALO 翻唱的《朋友的酒》DJ 版）；合成歌声/声库权利归 Dreamtonics、活跃黑江乐及相关权利人所有；如权利人要求会移除 | 从视频 `BV1AFpB6TEaR` 音频经 Demucs 分离人声，截取 54.8–62.0s（歌词「理想改变了我们的模样，也让我懂得了要珍惜朋友的肩膀」），经 Qwen3-TTS 零样本克隆派生为说话参考音 `dafeiyu_ref.wav`（参考文本「今天天气真好呀，我们一起出去玩吧！」）；`scripts/extract-dafeiyu-ref.mjs` 可提取原始翻唱片段，`scripts/setup-tts-nodes.mjs` 同步到远端 `TTS_DAFEIYU_REFS_DIR`；详见第 17 节与 `bot/assets/voice/models/dafeiyu/NOTICE.md` |
| `Qwen3-TTS-12Hz-1.7B-Base` 模型权重（远端/本地 gitignored，约 4.5GB，不随 Git 分发） | **Apache-2.0**（© Alibaba Cloud / Qwen Team）；仅个人非商业娱乐使用 | 来自 Hugging Face `Qwen/Qwen3-TTS-12Hz-1.7B-Base`（ModelScope 镜像 `Qwen/Qwen3-TTS-12Hz-1.7B-Base`）；`scripts/fetch-tts-assets.mjs` 下载并逐文件 SHA-256 校验；推理依赖 `qwen-tts 0.1.1`、`transformers 4.57.3`、`accelerate 1.12.0`、`librosa`、`soundfile`、`sox`、`onnxruntime`、`einops` 等上游开源组件；详见第 17 节 |
| B 站公开接口 / 网易云音乐公开搜索与匿名外链（`/唱歌` 音源） | 音频版权归原唱片公司/歌手/上传者/词曲作者所有；本项目仅做本地个人非商业翻唱 | 优先 B 站（热门版本识别、音乐分区过滤、无空格/同音错字匹配）；B 站无可信候选时回退网易云公开搜索（不登录、不存 Cookie、过滤 VIP/伴奏，匿名可播曲目临时下载处理完即删）；不随仓库分发源音频，仅按需缓存于 gitignored 的 `data/voice/`；详见 `bot/assets/voice/ATTRIBUTION.md` |
| Python 翻唱推理环境（`runtime/voice-venv/`，gitignore）：demucs、rvc-python、fairseq、faiss-cpu、librosa、scikit-learn 等 | 各上游开源许可（demucs 为 MIT）；HTDemucs 权重与 HuBERT/RMVPE 基础模型按各自上游条款使用；So-VITS-SVC 源码为 AGPL-3.0（仅运行时下载到 gitignored 目录） | 仅在本机安装与下载，不随 Git 分发；见 `scripts/setup-voice.ps1`、`scripts/fetch-voice-assets.mjs` 与 `bot/assets/voice/ATTRIBUTION.md` |
| `/地震速报` 地震数据（USGS `summary/all_day.geojson`） | 美国政府公开数据 / Public Domain（USGS Earthquake Hazards Program） | 实时通过 HTTPS 拉取近 24 小时全球地震，仅 2 分钟内存缓存，不存储离线地震数据；速报图保存在 gitignored 的 `data/earthquake/` 并自动清理 |
| 天气数据（`/天气` 命令实时查询） | Open-Meteo 免费 API（CC BY 4.0）；地名兜底：OpenStreetMap Nominatim（© OpenStreetMap contributors，ODbL）、维基百科（CC BY-SA）；必应搜索结果摘要 | 通过 HTTPS 实时查询，不存储离线数据；回复保留「数据来源：Open-Meteo」署名，联网搜索定位时在回复中注明维基百科/必应；Nominatim 请求带项目 User-Agent 并限制在查询失败兜底时调用 |
| `/图图` 图片搜索结果（Wallhaven / 百度图片 / 必应图片）与中文译名查询 | 搜索接口与检索到的图片版权归各平台及原作者所有；译名查询参考萌娘百科（优先，二次元为主）与维基百科公开条目（维基百科 CC BY-SA）；本项目仅个人非商业下载转发 | 通过公开接口/网页按准确标签与关键词联网检索清晰壁纸图片并校验分辨率；萌娘百科/维基百科仅提取英文名/罗马字译名用于检索且缓存 24 小时，消歧义词会交叉核对两站词条与关键词上下文、不存储百科正文；画师名会查必应中文网页核实 Pixiv 画师并按画师公开作品列表/标签筛选 SFW 插画（版权归画师/权利人所有，附作品页链接）；每次检索保存图片与 `history.json` 用于避免重复，图片仅保存在 gitignored 的 `data/image-search/`（7 天/100 张自动清理），回复附带来源页面链接 |
| 外部服务（QQ 开放平台、OpenCode API 等） | 各自服务条款 | 不在本仓库中，需自行申请与配置 |

> 说明：MITNC-1.0 是**源码可见的社区许可**，不是 OSI 认证的开源许可；其第 2 节仅排除 Anthropic/Claude 相关主体，不影响其他个人/项目按许可使用。若你不接受该条款，请删除 `bot/assets/big-blue-fish/` 与 `bot/assets/avatar.png`，并把人设文件替换为你自己的原创文本；核心机器人代码仍为 MIT。

## 14. 附加人设：哈基米（Gemini 拟人态 · 紫猫猫娘）

- `bot/persona/hachimi.md` 为项目使用者提供的自定义角色人设（Gemini 拟人化紫猫猫娘「哈基米」，蓝紫渐变长发、猫耳猫尾、异色瞳、星形发饰、深蓝紫白星辰服饰），通过 `/修改人设 哈基米` 切换；默认人设仍是蓝色大肥鱼（Bai-Cute）。
- frontmatter 中 `default_stickers: 哈基米`、`avatar: bot/assets/personas/hachimi/avatar.png`，切换人设时默认表情套组与本地形象头像一起切换（同步到 `data/active-avatar.png`），不清空记忆/归档/活跃度；QQ 资料头像仍需在开放平台手动上传。
- 人设补充的外观描述参考萌娘百科「Gemini娘」与 ZipZipPipe 原设、`StevenYang37/dsh-gemini-cat-theme` 立绘；`bot/persona/hachimi.md` 其余原始提示词由项目使用者提供。
- **`bot/persona/niren.md`「拟人（群友口吻）」**：本项目原创人设文本，无第三方素材；`style_mode: mimic_group` 触发按群口吻模仿，数据来自本群群友聊天并由 `MemoryAnalyzer` 持续总结为 `speechStyle`（用户可随时 `/reset` 外删除会话文件清除）；不冒充具体群友、不复制隐私/攻击性/违规内容，私聊与不同群之间隔离。
- **按群切换人设**：群内 `/切换人设`/`/修改人设` 仅修改该群会话的 `personaId`，私聊 `/修改人设` 修改全局默认；`/切换人设 跟随全局` 清除本群覆盖；所有切换仅主人可用。

## 15. 修改声明

- 本仓库对 MIT / MITNC 项目的引用均保留了版权与许可声明（本文件 + `third_party/licenses/` + `bot/assets/big-blue-fish/licenses/` + 源码头注释）。
- 我们自己的修改：独立 Node.js 架构、OpenCode 客户端、会话记忆与摘要、群聊触发与自动接话、聊天归档与每小时记忆分析（含按群群友说话风格画像）、本地表情包检索与富媒体发送、按群切换人设与拟人模仿模式、说话 TTS 工作进程/零样本克隆编排与普通回复混合语音、诊断与 CLI 工具、人设的 QQ 场景改写、头像去底合成等，详见仓库 Git 历史。

## 16. 本地开源二次元画图（`/画图`）

- **模型**：**NoobAI-XL V-Pred 1.0**（HuggingFace：[`Laxhar/noobai-XL-Vpred-1.0`](https://huggingface.co/Laxhar/noobai-XL-Vpred-1.0)），基于 `Laxhar/noobai-XL_v1.0` / Illustrious-XL / SDXL 的 v-prediction 动漫模型，由 Laxhar Lab 发布。
- **许可**：**Fair AI Public License 1.0-SD**（<https://freedevproject.org/faipl-1.0-sd/>）+ NoobAI 附加使用条款；**禁止任何商业化使用**（包括把模型权重、衍生模型或生成结果用于收费服务/商业产品等），仅限个人非商业使用；使用本功能即表示遵守该许可。模型权重约 6.5GB，不随 Git 分发，由 `scripts/fetch-image-assets.mjs` 下载到 gitignored 目录（默认 `runtime/image-models/`，可通过 `IMAGE_MODEL_DIR` 放到其它磁盘），可随时删除。
- **运行组件**：`diffusers`（Apache-2.0）、`transformers`（Apache-2.0）、`accelerate`（Apache-2.0）、`PyTorch`（BSD-3-Clause）等开源依赖通过 `scripts/setup-image.ps1` 安装到本地 Python 环境，不随仓库分发。
- **联网角色参考**：`/画图` 复用 `/图图` 的萌娘百科/维基百科公开条目的摘要与信息框（发色、瞳色、萌点、外文名、作品、性别等）辅助生成提示词；百科内容版权归原作者/平台所有，本项目仅在生成时实时查询并缓存短时结果，不存储百科正文。
- **生成图片**：AI 生成的二次元同人插画仅供个人非商业娱乐；涉及的具体动漫角色/作品版权仍归原作者与权利方所有，生成图不代表官方美术，请勿冒充官方或用于商业用途。生成图片保存在 gitignored 的 `data/image-gen/`，按 `IMAGE_KEEP_DAYS` / `IMAGE_KEEP_FILES` 自动清理。

## 17. 说话语音（TTS：`/说话`、`/切换声线 大肥鱼 / 肥鱼娘`、普通回复混合语音）

- **肥鱼娘（feiyuniang）声线来源与参考音**：B 站视频 **[BV1Uh2wzXEVF《鲸鱼娘终版声音模型已开源！情绪丰富真实！》](https://www.bilibili.com/video/BV1Uh2wzXEVF/)** 简介指向的开源项目 **[mynya/jingjing-voice](https://github.com/mynya/jingjing-voice)**（作者 **B站 @萌音nya**，<https://space.bilibili.com/548945918>；固定 commit `b5d3928c58bcfbe36bd8af37e52dd6034be709d2`）。上游项目的「鲸鱼娘 / 肥鱼娘」说话声线通过多套参考音实现，本项目**不下载、不训练、不再分发任何微调权重**，仅使用 `refs/` 下的参考音 WAV 与对应参考文本做 Qwen3-TTS 零样本声音克隆（5 种风格：清晰 `B01_669.wav`、撒娇 `05_408.wav`、温柔 `07_434.wav`、吃醋 `05_690.wav`、轻声 `12_1247.wav`；完整 `refs/` 目录按上游清单同步到 gitignored 目录）。参考音与上游 README/署名文件由 `scripts/fetch-tts-assets.mjs` 按 SHA-256 下载/校验，不随仓库提交。
- **大肥鱼（dafeiyu）附加说话声线（视频 BV1AFpB6TEaR 同款参考）**：
  - 视频 **[BV1AFpB6TEaR《【Wallpaper Engine】壁纸推荐 DS大肥鱼》](https://www.bilibili.com/video/BV1AFpB6TEaR/)** 是 Wallpaper Engine 壁纸合集，其 BGM 经音频色度/音乐标签比对，为 UP 主 **活跃黑江乐** 的视频 **[BV1hXbN6VEKV《🥳kkr：⚡️‌朋友的酒🍺DJ 完整版⚡️‌》](https://www.bilibili.com/video/BV1hXbN6VEKV/)**（视频简介注明「基于：Synthesizer V 夢ノ結唱 halo」），即使用商业歌声合成声库 **Synthesizer V 夢ノ結唱 HALO** 翻唱的《朋友的酒》DJ 版。**该视频里没有大肥鱼 TTS 说话声线，也没有可提取的 HALO 官方权重/开源权重**。
  - 本项目按用户要求新增名为 **大肥鱼**（id `dafeiyu`）的 TTS 声线：用 Demucs（htdemucs）从视频音频分离出人声轨，截取 54.8–62.0s（歌词「理想改变了我们的模样，也让我懂得了要珍惜朋友的肩膀」）作为原始翻唱参考片段（`scripts/extract-dafeiyu-ref.mjs` 可复现该步），再经 Qwen3-TTS 零样本克隆生成 24kHz 说话参考音 `dafeiyu_ref.wav`（参考文本「今天天气真好呀，我们一起出去玩吧！」），供 `/切换声线 大肥鱼` 与 `/说话` 使用。五种说话风格共用同一参考音以保持音色一致。
  - **性质与限制**：`dafeiyu` 只是以视频中高度相似的音色为目标做的本地零样本参考音克隆，**不是 Synthesizer V HALO 官方模型、不是开源大肥鱼权重、也不代表 Dreamtonics/活跃黑江乐/任何权利人授权或背书**；仅限本地个人非商业测试/娱乐使用，不公开分发参考音或模型权重，不冒充官方或本人；如权利人要求会立即移除本地文件。参考音存储在 gitignored 的 `bot/assets/voice/models/dafeiyu/` 与远端 `~/mybigfeiyu-gpu/tts/dafeiyu/`，不随仓库提交。
- **上游署名与使用限制**：按上游项目与作者 **B站 @萌音nya** 的要求，衍生/使用须保留作者署名与出处；上游仅限**非商业使用**，不得商用、冒充本人/官方或用于违法侵权内容；如权利人要求会删除本地文件。`bot/assets/voice/models/feiyuniang/NOTICE.md` 与远端 `~/mybigfeiyu-gpu/tts/feiyuniang/` 会随资源下载保留说明。
- **底模**：**[Qwen3-TTS-12Hz-1.7B-Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base)**（ModelScope 镜像 `Qwen/Qwen3-TTS-12Hz-1.7B-Base`，约 4.54GB），由 **Alibaba Cloud / Qwen Team** 发布，许可 **Apache-2.0**；`scripts/fetch-tts-assets.mjs` 多连接断点续传并逐文件 SHA-256 校验，下载到 gitignored 目录或远端 `~/mybigfeiyu-gpu/models/Qwen3-TTS-12Hz-1.7B-Base`，不随仓库分发。Qwen3-TTS 的 `speech_tokenizer` 组件同时存在于权重目录中。
- **推理与编码组件**：`qwen-tts==0.1.1`、`transformers==4.57.3`、`accelerate==1.12.0`、`librosa`、`soundfile`、`sox`、`onnxruntime`、`einops`、`torch/torchaudio` 等安装在 gitignored 的远端/本地 Python 环境（`scripts/setup-tts-nodes.mjs`），各自遵循上游开源许可；本地 `ffmpeg` 转 PCM + `silk-wasm`（MIT）编码为 QQ 语音 SILK。工作进程 `scripts/tts/qwen_tts_worker.py` 为本项目原创代码，调用上游 `Qwen3TTSModel.generate_voice_clone()`；不复制上游推理源码进仓库。
- **隐私与缓存**：TTS 生成的 SILK 与文本/声线/风格元数据缓存在 gitignored 的 `data/tts/`；TTS 节点为自有服务器/本机环境，参考音与模型不随 Git 分发；普通聊天混合语音概率/冷却可关闭（`TTS_REPLY_ENABLED=false` 或 `TTS_REPLY_PROBABILITY=0`）。
- **与翻唱 `/唱歌` 的区别**：视频 BV1Uh2wzXEVF 对应的是 **TTS 参考音**（jingjing-voice），视频 BV1AFpB6TEaR 的 BGM 则是 Synthesizer V HALO 翻唱；两者都不是 RVC/So-VITS 翻唱权重；`/唱歌` 的 hanser / 泠鸢yousa / feiyu 声线保持原有 RVC / So-VITS-SVC 方案不变，说话 TTS 使用独立声线选择（`ttsVoiceId` / `data/tts/state.json`）。`/切换声线 大肥鱼` 切换 TTS 大肥鱼，`/音色 大肥鱼` 仍切换翻唱 feiyu，避免命令冲突。
