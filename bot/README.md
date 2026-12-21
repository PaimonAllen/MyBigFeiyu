# bot · 我们自己的定制层

| 路径 | 用途 |
|---|---|
| `persona/dafeiyu.md` | 当前使用的「蓝色大肥鱼 / 鱼鱼」人设（改完保存即热加载，无需重启） |
| `persona/NOTICE.md` | 人设来源、改编说明与署名（MITNC-1.0，含 NO CLAUDE 第 2 节） |
| `assets/avatar.png` | 可爱大肥鱼头像（640×640，由 `big-blue-fish/regular.png` 去底合成；可用于 QQ 开放平台机器人资料） |
| `assets/big-blue-fish/` | 从 Bai-Cute/big-blue-fish-desktop-pet 搬运的角色立绘/图标/预览图/动作清单/人设原文与许可 |
| `assets/big-blue-fish/animations/` | （本地按需下载，Git 忽略）440 段 WebM 完整动作包，见该目录 README 与 `scripts/fetch-big-blue-fish-animations.ps1` |

- 修改人设后，下一次回复就会生效；想清空当前会话的记忆与上下文，在 QQ 里发送 `/reset`。
- 头像上传：当前程序无法通过 QQ 消息 API 修改机器人资料头像；请到 QQ 开放平台机器人管理端 → 机器人资料 → 头像，上传 `bot/assets/avatar.png`。
- 来源与三方项目致谢见根目录 [CREDITS.md](../CREDITS.md)。

> 蓝色大肥鱼是 DeepSeek 蓝鲸的社区二创形象（非官方），与腾讯、深度求索无关。
> 导入素材与人设文本遵循 MITNC-1.0（含 NO CLAUDE 第 2 节），再分发请保留许可原文。
