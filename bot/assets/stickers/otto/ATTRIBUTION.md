# 电棍（Otto）表情包来源与说明

本目录的 `catalog.json` 与 `media/` 是本地收集的「电棍」（Otto / 侯国玉 / 稳健棍 / 吉吉国王）相关表情包与梗图（33 张，其中 6 张 GIF 动图）。

## 来源

- **CandaceZcc/otto-pet**：<https://github.com/CandaceZcc/otto-pet>
  - 6 张透明背景 GIF（破防了、轮椅冲刺、发呆等待、吹唢呐、急眼、急眼2）
  - 仓库 README 说明：代码 MIT；**GIF、spritesheet、预览图等视觉素材采用 CC BY-NC-SA 4.0**；原始素材中的人物、直播片段及相关权利归原权利人所有
- **WorseFive/Clover_Database**（`otto/` 分类）：<https://github.com/WorseFive/Clover_Database/tree/main/otto>
  - 9 张梗图（唐笑、急眼特写、我有国玉证、副作用、螺旋丸、身残志坚、亚托莉、世界第一中单等）
  - 该仓库 README 标注 otto 图片分类来源：`gengtu.net`
- **公开网络检索整理**：通过百度图片等公开搜索收集的「电棍 表情包」相关直播截图、二创梗图（如冲刺、轮椅竞速、可爱滴捏、红温、凝视、西游寄等）
  - 检索入口：<https://image.baidu.com/search/index?tn=baiduimage&word=%E7%94%B5%E6%A3%8D%20%E8%A1%A8%E6%83%85%E5%8C%85>

## 版权与使用限制

- 表情包内容涉及主播 **电棍（Otto / 侯国玉）** 的直播画面、二创梗图与网络流传表情，**版权归原作者、直播切片作者及相关权利人所有**；
- 本目录仅用于个人、非商业的本地聊天娱乐；本项目不声称拥有上述素材，也不对其授予额外许可；
- 如原作者或权利人认为不合适，请删除 `bot/assets/stickers/otto/` 或联系仓库维护者移除；
- 素材文件 `media/` 已被 `.gitignore` 忽略，不随 Git 仓库公开分发；`catalog.json` 只保存标签/场景等索引元数据（用于本地检索）。

## 在本项目中的用途

- 机器人本地检索这套表情（`src/stickers/sticker-store.js`）；
- 群聊/私聊发送 `/表情 电棍 [关键词]`（或 `/表情 Otto [关键词]`）会从本套组挑选对应 GIF/图片，通过 QQ 官方富媒体图片消息发送；
- 普通聊天提到电棍、Otto、稳健棍、吉吉国王等时，模型也可以用 `[表情:电棍 关键词]` 自动配一张；
- 普通关键词（如 `/表情 摸鱼`）默认仍使用大肥鱼单人套组，不会混入电棍表情。

如需完全移除该表情包：删除本目录并在 `.env` 调整 `STICKER_DIR` 或设置 `STICKER_ENABLED=false`。
