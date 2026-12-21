# 大肥鱼表情包（nekowhale）来源与许可

本目录的 `catalog.json` 与 `gif/` 来自开源项目：

- **整理与知识库**：[Loping151/dsh-nekowhale-stickers](https://github.com/Loping151/dsh-nekowhale-stickers)（Apache-2.0 代码；`meta/` 知识数据为 CC BY-NC 4.0）
- **表情包作者**：可以叫我云大人 / 雾雪
  - Bilibili：https://space.bilibili.com/103739
  - 网站：https://kiriyuki.com
  - 套组展示：https://kiriyuki.com/showcase?p=%E5%A4%A7%E8%82%A5%E9%B1%BC
- **大肥鱼角色形象**：基于 ZipZipPipe（https://space.bilibili.com/4168597）与上善无形（https://space.bilibili.com/4456176）提供的形象
- **表情资源**：`https://kiriyuki.com/media/gif/`（原始 322 张 GIF，共约 388 MB，不随 Git 提交，由 `node scripts/fetch-nekowhale-stickers.mjs` 下载）

## 使用限制

- 以上表情包与知识数据 **仅限非商业使用/分享**，不要付费提供或用于商业用途；
- 再分发或公开展示时请保留作者署名、Bilibili 链接与 kiriyuki.com 链接；
- `catalog.json` 中的标签、场景、描述等知识数据采用 **CC BY-NC 4.0**：https://creativecommons.org/licenses/by-nc/4.0/
- 表情 GIF 原图版权归原作者所有；本项目只做本地收集与发送，不声称拥有这些素材。

## 本项目中的用途

- 机器人本地检索这套表情（`src/stickers/sticker-store.js`），模型在回复末尾写 `[表情:关键词]`；
- 运行时通过 QQ 官方 Bot API 的图片/富媒体消息发送对应的本地 GIF；
- 目录按情绪、标签、使用场景和画面描述评分，并避开同一会话最近用过的表情。

如需完全移除该表情包：删除本目录及 `bot/assets/stickers/`，并在 `.env` 设置 `STICKER_ENABLED=false`。
