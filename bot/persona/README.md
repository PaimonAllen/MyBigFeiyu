# 人格（persona）

默认情况下，我们的 bot 直接使用三方库自带的大肥鱼人格：
`third_party/dafeiyu-astrbot/persona/大肥鱼-人格.md`（运行 `scripts\prepare.ps1` 后会生成
可直接粘贴的纯正文 `third_party/dafeiyu-astrbot/payload/persona/大肥鱼-system-prompt.txt`）。

## 想改成我们自己的人设

1. 复制一份到本目录，例如 `bot/persona/my-bot.md`；
2. 按需要修改（建议保留「聊天节奏」「实际能力与工具」等约束段落，避免编造能力/经历）；
3. 打开 AstrBot 面板 → 配置 → 人格 → 新建（或编辑默认人格），把正文整段粘贴进去并设为默认人格；
4. 重启 AstrBot 后用一句话验证语气。

## 署名提醒

- 大肥鱼是 DeepSeek 蓝鲸 Logo 的社区二创形象，非官方角色，与腾讯、深度求索无关。
- 若沿用了大肥鱼角色设定 / 立绘 / 参考素材，请保留 `CREDITS.md` 中要求的署名：
  - 作者：YunYueSama
  - 仓库：https://github.com/YunYueSama/codex-deepseek-pet
- 上游人格文本为 MIT 许可，可自由使用修改，转载注明出处即可。
