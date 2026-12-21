# 蓝色大肥鱼 · 角色素材（从上游搬入）

这里是从 [Bai-Cute/big-blue-fish-desktop-pet](https://github.com/Bai-Cute/big-blue-fish-desktop-pet)（1.1.7）导入的「蓝色大肥鱼 / 鱼鱼」角色视觉素材与人设原文。
**没有修改原文件**；本目录下的原始文件继续遵循它们各自的许可（见 `licenses/`）。

## 目录内容

| 路径 | 是什么 |
|---|---|
| `regular.png` | 常服立绘/模型主图（355×480，白底；`bot/assets/avatar.png` 即由此图去底裁剪合成） |
| `winter.png` | 冬装（鲸鱼兜帽）立绘（344×480） |
| `icon.ico` | 上游应用图标 / 可爱的鱼鱼头像图标 |
| `animations.json` | 106+ 动作清单与权重（动作名、文件、场景、节日/季节/工作等触发条件） |
| `docs/` | 上游 README 展示图：透明底立绘、说话气泡示例与 6 张 GIF 预览 |
| `source/CHARACTER_CARD.txt` | 上游完整人设卡原文 |
| `source/persona.md` | 上游 Agent 人设模板（含 `{{自称}}`/`{{称呼}}` 占位符） |
| `source/desktop-pet-SKILL.md` | 上游桌宠操作技能说明（仅作资料，QQ 机器人不使用其 MCP 工具） |
| `source/THIRD-PARTY.md` | 上游第三方声明（动画/模型/运行时等；本仓库只搬了素材，没有搬 .NET 程序与模型权重） |
| `licenses/` | MITNC-1.0、PC2005-cloud MIT、Character-MIT 等许可原文 |
| `animations-manifest.txt` | 完整动作资源相对路径清单（440 个 WebM） |

## 完整动作资源（约 943 MB）

上游「建模」的实际组成是 **2 套立绘 + 4 套共 440 段 WebM 动作**（`regular` 高清 1280×720/60fps、`compat` 原分辨率 640×360/24fps、`winter` 高清、`winter/compat`），总计约 943 MB。
Git 仓库不适合放接近 1 GB 的视频（会明显拖慢 clone/push 并接近 GitHub 体积建议上限），所以：

- 默认只提交静态模型素材（立绘、图标、预览图、动作清单与清单文件，共约 8 MB）；
- 完整 WebM 动作包放在 `animations/` 目录，该目录已被 `.gitignore` 忽略；
- 需要时可一键拉取到本地（断点续传）：

```powershell
# 拉取全部 440 段（约 943MB；已存在的会跳过）
powershell -ExecutionPolicy Bypass -File scripts\fetch-big-blue-fish-animations.ps1

# 只拉兼容版（220 段，约 135MB）
powershell -ExecutionPolicy Bypass -File scripts\fetch-big-blue-fish-animations.ps1 -CompatOnly

# 只拉常服/冬装其中一种（可选 -Outfit regular|winter）
```

素材将保存在 `bot/assets/big-blue-fish/animations/`（或 `-OutDir` 指定目录）。

## 我们需要保留的署名 / 许可

- **上游项目与许可**：Bai-Cute/big-blue-fish-desktop-pet，MIT + NO CLAUDE License (MITNC-1.0)，Copyright (c) 2026 Bai-Cute。
  - 引用的人设文本、动作清单、图标与项目自身素材受 MITNC-1.0 约束，**必须保留完整许可与第 2 节 NO CLAUDE 条款**；不得向 Anthropic / Claude 相关主体许可。
- **角色动画与素材来源**：PC2005-cloud/dsh-pet（MIT，Copyright (c) 2026 PC2005-cloud），见 `licenses/PC2005-cloud-dsh-pet-LICENSE.txt`；上游在 README 说明 106 段透明动画来自该项目并做了分辨率/帧率提升（Real-ESRGAN/RIFE 离线处理）。
- 上游还列出 Character-MIT / Character-pet-MIT 等致谢，一并原样保留在 `licenses/`。
- 本项目使用这些素材的再分发说明见根目录 [`CREDITS.md`](../../../CREDITS.md) 与 [`docs/UPSTREAM.md`](../../../docs/UPSTREAM.md)。
