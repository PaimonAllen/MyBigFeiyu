# 蓝色大肥鱼 · 角色素材（从上游搬入）

这里是从 [Bai-Cute/big-blue-fish-desktop-pet](https://github.com/Bai-Cute/big-blue-fish-desktop-pet)（1.1.7）导入的「蓝色大肥鱼 / 鱼鱼」角色视觉素材与人设原文。
**没有修改原文件**；本目录下的原始文件继续遵循它们各自的许可（见 `licenses/`）。
> 说明：`3d/` 子目录是另外引入的**社区现成开源 3D 模型**（AconHol/little-whale-3d，CC BY-NC-SA 4.0），不属于 Bai-Cute 上游，也不适用 MITNC-1.0。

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
| `3d/` | **社区现成开源的大肥鱼 Blender 3D 模型 Little Whale V39**：`LittleWhale_V39.blend`（约 79.4MB，本地 gitignore，用脚本下载；1,706 个可编辑网格、1,143,263 面、159 根骨骼、24 个 NPR 材质、16 条动作、女仆装+冬装）、预览图、许可与说明，详见 [`3d/README.md`](3d/README.md) |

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

## 现成开源 3D 模型（Blender · Little Whale V39）

`3d/LittleWhale_V39.blend` 是社区作者 **[AconHol/little-whale-3d](https://github.com/AconHol/little-whale-3d)** 发布的现成「大肥鱼 / 小鲸鱼」3D 模型（V39，2026-12-21），比之前本项目程序化生成的版本更贴近社区原设；本项目直接采用原模型（本地展示副本由 `scripts/apply-little-whale-3d-preset.py` 调整了默认动作/相机/背景等展示设置，未改模型数据、材质、骨架、动作；官方原始文件另存为 gitignored 的 `LittleWhale_V39.original.blend`）：

- **内容**：1,706 个独立可编辑网格、1,143,263 面、159 根骨骼（127 主骨 + 32 物理摆动骨）、24 个 NPR 卡通渲染材质、16 条纯 3D 动作、25 个预设机位；
- **双季节换装**：海盐女仆装（Maid）+ 奶油针织冬装（Winter），通过主骨架自定义属性 `Winter` 切换；
- **打开版本**：需要 **Blender 5.2 LTS 或更新版本**；本机便携版位于 `runtime/blender-5.2.3-windows-x64/blender.exe`，请双击 `3d/Open_LittleWhale_3D_Blender52.cmd` 打开（自动切到 Rendered 视口）；
- **⚠️ 查看注意**：Solid 视口只显示顶点色，**不会显示眼睛的渐变虹膜与高光层**（看起来会像灰蓝小眼睛、无高光）；请用 Rendered 视口或 F12 Cycles 渲染。本地默认已设为 `R00 原画对照 · 偏头微笑` 第 1 帧（张嘴笑 + 大蓝眼），对应参考图表情；`000 闭嘴平视` 是默认待机闭嘴表情；
- **下载**：`.blend` 约 79.4MB 已 gitignore，不随 Git 分发；首次使用运行 `node scripts/fetch-little-whale-3d.mjs`（含 SHA-256 校验，下载官方原始版；再运行 `scripts/apply-little-whale-3d-preset.py` 可恢复本机展示预设）；
- **许可**：**CC BY-NC-SA 4.0**（署名 - 非商业性使用 - 相同方式共享），仅限非商业使用，详见 `3d/LICENSE`、`3d/THIRD_PARTY_NOTICES.md` 与模型内置 `CREDITS` 文本块。

详细说明、预览图、署名链与编辑提示见 [`3d/README.md`](3d/README.md)。

## 我们需要保留的署名 / 许可

- **上游项目与许可**：Bai-Cute/big-blue-fish-desktop-pet，MIT + NO CLAUDE License (MITNC-1.0)，Copyright (c) 2026 Bai-Cute。
  - 引用的人设文本、动作清单、图标与项目自身素材受 MITNC-1.0 约束，**必须保留完整许可与第 2 节 NO CLAUDE 条款**；不得向 Anthropic / Claude 相关主体许可。
- **角色动画与素材来源**：PC2005-cloud/dsh-pet（MIT，Copyright (c) 2026 PC2005-cloud），见 `licenses/PC2005-cloud-dsh-pet-LICENSE.txt`；上游在 README 说明 106 段透明动画来自该项目并做了分辨率/帧率提升（Real-ESRGAN/RIFE 离线处理）。
- 上游还列出 Character-MIT / Character-pet-MIT 等致谢，一并原样保留在 `licenses/`。
- **3D 模型（`3d/`，不属于上述 Bai-Cute 上游）**：**AconHol/little-whale-3d** 的 Little Whale V39，**CC BY-NC-SA 4.0**（Copyright (c) 2026 AconHol），**仅限非商业使用**；再分发/修改须保留署名、相同方式共享，并保留 `3d/LICENSE`、`3d/THIRD_PARTY_NOTICES.md` 与模型内置 `CREDITS`。原始角色形象：上善无形；女仆版二次设计：ZipZipPipe；冬装设定：波波鱼中单；社区 Q 版设定参考：YunYueSama；AI 辅助六视图整理：xiaoweigen。.blend 文件约 79.4MB 不随 Git 分发，用 `node scripts/fetch-little-whale-3d.mjs` 下载。
- 本项目使用这些素材的再分发说明见根目录 [`CREDITS.md`](../../../CREDITS.md) 与 [`docs/UPSTREAM.md`](../../../docs/UPSTREAM.md)。
