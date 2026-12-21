# 哈基米（Gemini 猫猫娘）表情包来源与说明

本目录的 `catalog.json` 与 `media/` 是本地收集的 Gemini 拟人化紫猫猫「哈基米 / Gemini娘」表情包，共 **188 张**：

- **166 张透明背景动态 GIF**（240×240 轻量版，15 个聊天语义分类；720HD 高清版为同一套 166 个动作，未重复下载）
- **22 张静态 PNG 表情**（高完成度 Q 版表情包）

## 来源与署名

### 1. 动态 GIF：YuAiXi0914/gemini-catgirl-stickers

- 仓库：<https://github.com/YuAiXi0914/gemini-catgirl-stickers>
- 版本：v2026.11.30（`gemini-catgirl-stickers-gif-240-500k.zip`）
- 角色原设（形象来源）：**ZipZipPipe（胖次狐）** 的 Gemini娘设计
  - B 站：<https://space.bilibili.com/4168597>
  - Pixiv《AI娘化》：<https://www.pixiv.net/artworks/148186519>
- 外观图层：Gemini 4 Neon 调用 ChatGPT 6.2sol 完成
- 素材整理与组装：Gemini 4 Neon
- 基础骨架与预设动作：**EmoteLab v0.7.0** 的 **CoffeeBean** 内置资源（EmoteLab 渲染导出）
- 许可：仓库 `LICENSE-ASSETS.md` 说明成品素材为社区同人非商业分享；详见原仓库。

### 2. 静态 PNG：Pixel-fish-123/gemini-catgirl-stickers

- 仓库：<https://github.com/Pixel-fish-123/gemini-catgirl-stickers>
- 作者：**Pixel_fish**（使用 Gpt-image2.6 辅助制作）
- 角色原设：ZipZipPipe（胖次狐）的 Gemini娘设计；已获原设作者非商业发布授权
- 许可：**CC BY-NC-SA 4.0**（<https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans>）
- 22 张：Ciallo!、比心、大笑、期待、害羞、得意、吃瓜、拜谢、疑惑、思考、赞同、反对、震惊、过载、无语、赌气、生气、续标识、委屈、道歉、摆烂、犯困

### 3. 形象立绘 / 头像参考

- **StevenYang37/dsh-gemini-cat-theme**：<https://github.com/StevenYang37/dsh-gemini-cat-theme>
  - 主题中的 `gemini-sidebar-seated-v1.png` 等立绘参考自 **ApprenTice** 的高清 Gemini 二创（<https://github.com/Apprentice-Geo/AI-Fanworks>，CC BY-NC-SA 4.0），形象原设为 ZipZipPipe；详见该仓库 `ASSETS.md` 与 `ApprenTice-NOTICE.md`。
  - 本项目的哈基米头像 `bot/assets/personas/hachimi/avatar.png` 即由该坐姿衍生立绘裁切、缩放并合成浅紫星夜背景制作，继续按 **CC BY-NC-SA 4.0** 保留署名。
- 外观核对参考：萌娘百科「Gemini娘」条目 <https://zh.moegirl.org.cn/Gemini%E5%A8%98>（蓝紫渐变发色、猫耳、异色瞳、星形发饰、深蓝紫白星辰服饰）。

## 版权与使用限制

- Gemini娘角色原设版权归 **ZipZipPipe** 所有；本套表情为其社区非商业同人二创，与 Google 官方无关，也未获 Google 背书。
- 素材仅限个人、非商业分享使用；再分发或二次创作请保留 **ZipZipPipe → 各表情作者（Gemini 4 Neon / EmoteLab CoffeeBean / Pixel_fish / ApprenTice）→ 本仓库** 的署名链与许可链接，并沿用 **CC BY-NC-SA 4.0**（适用部分）。
- 媒体文件 `media/` 已被 `.gitignore` 忽略，不随 Git 仓库分发；`catalog.json` 只保存索引/标签/使用场景元数据。
- 如原作者或权利人认为不合适，请删除 `bot/assets/stickers/hachimi/` 或联系仓库维护者移除。

## 在本项目中的用途

- 作为「哈基米（Gemini 拟人态）」人设的**默认表情包**：`/修改人设 哈基米` 后，普通 `/表情 关键词` 与自动接话标记 `[表情:关键词]` 默认从本套组挑选；
- 显式带 `哈基米 / Gemini / 猫娘` 等关键词也可以从其它人设下指定本套组；
- 显式带 `大肥鱼 / GPT娘 / 电棍 / 超时空辉夜姬` 关键词仍可切换到对应套组。
