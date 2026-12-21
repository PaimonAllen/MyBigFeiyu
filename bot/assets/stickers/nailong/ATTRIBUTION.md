# 奶龙 / 奶蛙表情包来源与说明

本目录的 `catalog.json` 与 `media/` 是本地收集的「奶龙 / 奶蛙」表情包，共 **1494 张**（约 394 MB）：

- **327 张动态 GIF**（最长 226 帧，单个 ≤ 2 MB）
- **519 张 WebP**、**496 张 JPG**、**152 张 PNG**（静态图，单个 ≤ 500 KB）
- 元数据（标题、描述、标签、分类）保留在 `catalog.json`；媒体文件 `media/` 已被 `.gitignore` 忽略，不随 Git 仓库分发。

> 说明：用户所称的「奶龙」表情包既包含奶龙本体，也包含社区最常见的 **奶蛙（Naiwa）** 二创变异形象（黄色圆润身体、浅米色肚皮、绿色大眼睛、灰褐色爪子）。两者已统一收录在本套组，标签同时包含 `奶龙` / `奶蛙` / `小奶龙` / `Nailong` / `Naiwa`。

## 来源与署名

### 1. NaiwaHub 公开社区档案（1479 张）

- 仓库：<https://github.com/fisher-byte/NaiwaHub>
- 站点：<https://naiwahub.com/zh>
- 档案说明：NaiwaHub 是独立社区建设的奶蛙相关表情/梗图档案（非官方角色收藏），仓库 `originals/` 按原文件字节保存并附 `metadata.json`（标题、双语描述、来源系列、情绪、标签、宽高/帧数、SHA-256 等）与 `RIGHTS.md`。
- 本次从档案中筛选 `奶蛙` / `小奶蛙` / `奶龙本体` 系列：动态 GIF ≤ 2 MB、静态 PNG/JPG/WebP ≤ 500 KB，共下载 1482 张，剔除 3 张不适宜内容后收录 **1479 张**；每个文件均校验了字节数与 SHA-256。
- **权利状态**：NaiwaHub 明确说明其为社区档案，**不授予统一媒体许可**；每个文件的来源、作者/权利状态以原仓库 `metadata.json` 与 `RIGHTS.md` 为准（多数为 `rights.status = unknown`，仅作个人非商业本地留存）。
- 该档案元数据中记录的上游来源包括（不限于）：`musemantic/NaiLoong`、`nai-hub.com`、`WencueCryforme/NaiWa-Universe`、`Maple498/nai-wa-codex-pet`、`sandytruant/codex-pet-naiwa`、`TarelX/Milk-Frog` 及公开社区投稿；具体逐文件来源见原仓库 `metadata.json` / `sources.json`。

### 2. Nailong-Studio/NaiWa-Wallpaper（独立不重复 15 张）

- 仓库：<https://github.com/Nailong-Studio/NaiWa-Wallpaper>
- 站点：<https://nailoong-wallpaper.pages.dev/>（奶蛙艺术圣殿官方素材仓库）
- 从该仓库 `assets.json` 清单的 `emotes/`（表情收藏，70 件）与 `laugh-gallery/`（大笑藏馆，22 件）下载 92 件，与 NaiwaHub 已有文件按 SHA-256 去重（77 件重复），保留 **15 张**不重复素材：
  - 8 张：奶蛙艺术圣殿自制，清单标注 **MIT（本仓库自制）**
  - 7 张：来自 **TarelX/Milk-Frog**，清单标注 **MIT**
- 原始逐文件清单：<https://github.com/Nailong-Studio/NaiWa-Wallpaper/blob/main/assets.json>（含 `license` / `source` / `narrative` 字段）。

## 版权与使用限制

- **奶龙（Nailong）** 为原创 3D 动画 IP，其角色、名称与相关美术形象版权归原权利人（深圳第七印象文化传媒等）所有；**奶蛙（Naiwa）** 是社区基于奶龙衍生的民间二创/AI 变异形象，相关二创素材版权归各原作者与整理者所有。
- 本项目与奶龙/奶蛙原权利人、NaiwaHub、NaiWa-Wallpaper 等均无隶属或合作关系；收录仅为个人聊天机器人本地表情功能使用，**不声称拥有任何素材权利，不授予商业使用许可**。
- **仅限个人非商业本地使用**；请勿将 `media/` 素材用于商业分发、售卖或二次打包。若需商用或公开再分发，请自行联系原权利人/原作者取得授权。
- 媒体文件已被 `.gitignore` 忽略，不随 Git 仓库公开分发；如原作者或权利人认为不合适，可删除 `bot/assets/stickers/nailong/` 或对应本地媒体文件。

## 在本项目中的用途

- 套组名：`奶龙`；可在任意人设下通过 `/表情 奶龙 [关键词]` 指定本套组（别名：`乃龙` / `奶蛙` / `小奶龙` / `Naiwa` / `Nailong`）。
- 模型也可用 `[表情:奶龙 关键词]`（如 `[表情:奶龙 大笑]`、`[表情:奶龙 无语]`、`[表情:奶龙 生气]`）自动配一张奶龙/奶蛙表情；只写 `[表情:奶龙]` 则随机挑一张。
- 本套组不会改变默认人设（大肥鱼 / 哈基米）的默认表情套组；普通关键词仍只在当前人设默认套组中挑选。
