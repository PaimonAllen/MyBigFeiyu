# 大肥鱼 3D 形象 · Little Whale V39（社区现成开源模型）

本目录使用的是社区公开的**现成 Blender 3D 模型**，不是本项目自行程序化生成的模型。

- **模型**：`LittleWhale_V39.blend`（79.44 MB，本地文件，已 gitignore，可用脚本下载）
- **作者 / 仓库**：**[AconHol/little-whale-3d](https://github.com/AconHol/little-whale-3d)**（发布页：[Release v39](https://github.com/AconHol/little-whale-3d/releases/tag/v39)）
- **版本**：V39 旗舰精简版（2026-12-21），需要 **Blender 5.2 LTS 或更新版本**；本机便携版位于 `runtime/blender-5.2.3-windows-x64/blender.exe`
- **许可**：**[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)**（署名 - 非商业性使用 - 相同方式共享），详见 [`LICENSE`](LICENSE) 与 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)
- **校验**：SHA-256 `a28b6900ddce67633c5da3a48ac4922895766d4f30fbc86c3fe1885faa5a4f44`（见 [`LittleWhale_V39.blend.sha256`](LittleWhale_V39.blend.sha256)）

> 本项目仅本地下载用于个人非商业 QQ 机器人/桌面展示；未修改原 `.blend` 文件。原模型内置 `CREDITS` 文本块与署名，请保留。社区二创角色与 DeepSeek 官方无关。

## 预览（来源：作者仓库 `previews/`，CC BY-NC-SA 4.0）

![Little Whale V39 hero](previews/01_hero_showcase.jpg)

![双季服装展示](previews/03_dual_season_fullbody.jpg)

![四通道拆解](previews/02_breakdown_4pass.jpg)

![冬装玩雪与动作示例](previews/06_winter_snow_props.jpg)

> 预览图均来自作者仓库 `previews/`（CC BY-NC-SA 4.0）。模型也已在本机用 Blender 5.2.3 LTS 实际打开并以 Cycles 渲染验证，无误。

## 模型内容

- **1,706 个独立可编辑网格对象**，约 114 万面；全部贴图已打包进 `.blend`，无外部贴图依赖。
- **159 根骨骼**：127 根主控制骨骼 + 32 根头发/裙摆/鲸尾物理摆动骨（含独立缓存 `海风 | SIM 独立缓存`）。
- **24 个 NPR 卡通渲染材质**，`Standard` 色彩管理；Cycles GPU 渲染（原工程默认设置）。
- **双季节换装**：海盐女仆装（Maid）+ 奶油针织冬装（Winter，实体 3D 绞花纹理）；选中主骨架修改自定义属性 `Winter`（False 女仆 / True 冬装）即可切换。
- **16 条纯 3D 动作**（24 fps）：`000 待机`、`F00 六种表情`、`F01 追视微表情`、`H00 手掌五指`、`R00/R01 原画对照`、`G01-G03`/`WG01-WG03 双季招呼与追光小跳`、`N01-N04 冬装玩雪等`。
- **25 个预设机位**：`01 参照·正面`、`04 斜前`、`07 肖像·神情`、`09 肖像·侧前`、`13/14 转面 45°`、`17/18 转面正背`、`85 正面全身` 等。
- 角色脸部、头发、服装、鲸鳍、鲸尾均为分层独立对象，方便继续修形、改材质或绑定。

## 如何打开 / 重新下载

### 本机直接打开

双击本目录的 [`Open_LittleWhale_3D_Blender52.cmd`](Open_LittleWhale_3D_Blender52.cmd)，它会用本机 `runtime/blender-5.2.3-windows-x64/blender.exe` 打开模型。

或直接运行：

```powershell
& "E:\GitHub_SYNC\MyBigFeiyu\runtime\blender-5.2.3-windows-x64\blender.exe" `
  "E:\GitHub_SYNC\MyBigFeiyu\bot\assets\big-blue-fish\3d\LittleWhale_V39.blend"
```

> ⚠️ 你需要 **Blender 5.2 LTS** 打开此模型。Blender 5.0 虽然能强制读取，但会提示 `File written by newer Blender binary (502.x), expect loss of data!`，不建议使用；不要用旧版保存覆盖 `.blend`。

### 从 GitHub 重新下载

```powershell
node scripts\fetch-little-whale-3d.mjs
# 已存在且校验通过时会跳过；强制重新下载：
node scripts\fetch-little-whale-3d.mjs --force
```

脚本会下载模型到 `bot/assets/big-blue-fish/3d/LittleWhale_V39.blend` 并校验 SHA-256。

### 编辑提示

- 在 Blender 5.2.3 打开后，切换到 **Animation** 工作区 / Dope Sheet → Action Editor，选择上面任意 Action 播放或修改关键帧。
- 选中主骨架 `小鱼 | POSE 根 · 换装与表情` → 物体属性 → 自定义属性中修改 `Winter`、`Gaze.X`、`Gaze.Y`、`Expression` 等参数；`ActiveHands` 控制手部露出。
- 集合按 `01 小鱼 COMMON` / `02 海盐女仆 MAID` / `03 奶油针织 WINTER` 等分层；每个网格都可单独进入编辑模式。
- 默认相机 `01 参照 · 正面`；按 `0` 进入相机视角，`F12` 渲染。
- 由于这是 5.2 原生工程，请务必使用 Blender 5.2 LTS 保存，避免版本降级丢失数据。

## 许可、署名与来源（必须保留）

本模型及附带的贴图、绑定、材质、NPR 节点、预览图等按 **CC BY-NC-SA 4.0** 发布，**严禁商业使用**；二次修改/再分发需保留署名、许可与相同方式共享。完整第三方署名与原许可见 [`LICENSE`](LICENSE)、[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) 及模型内置 `CREDITS` 文本块。

- **3D 模型制作 / 绑定 / 材质 / 动作**：**AconHol**（[GitHub](https://github.com/AconHol/little-whale-3d)，[V39 Release](https://github.com/AconHol/little-whale-3d/releases/tag/v39)），使用 6.3Astra 辅助建模与 Blender 5.2 LTS。
- **原始角色「溟月」**：**上善无形**（<https://space.bilibili.com/4456176>）。
- **女仆版二次设计**：**ZipZipPipe**（<https://www.pixiv.net/artworks/148186519>、<https://www.bilibili.com/video/BV1tE9XBbErS/>）。
- **冬装设定**：**波波鱼中单**（<https://x.com/boboyuzhongdan/status/2127348268816552104>）。
- **社区 Q 版设定与神态参考**：**YunYueSama**（<https://github.com/YunYueSama/codex-deepseek-pet>，《大肥鱼项目署名许可 1.0》）。
- **AI 辅助改编与基础六视图整理**：**xiaoweigen**（<https://github.com/xiaoweigen/deepseek-dafeiyu-assets>，CC BY-NC-SA 4.0）。
- **其他绑定向/工具链致谢**（Tiby、Tsumiki、KayKit、Blender Rigify、Godot XR Tools、VRMC_springBone 等）：见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。

> 本模型为社区非官方二创，与 DeepSeek 官方无任何关联或背书；原角色、服装设计、商标等权利归各自权利人所有。如权利人不便，请联系原作者仓库下架。
