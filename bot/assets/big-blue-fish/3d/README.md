# 大肥鱼 3D 形象 · Little Whale V39（社区现成开源模型）

本目录使用的是社区公开的**现成 Blender 3D 模型**，不是本项目自行程序化生成的模型。

- **模型**：`LittleWhale_V39.blend`（约 79.44 MB，本地文件，已 gitignore，可用脚本下载）
- **作者 / 仓库**：**[AconHol/little-whale-3d](https://github.com/AconHol/little-whale-3d)**（发布页：[Release v39](https://github.com/AconHol/little-whale-3d/releases/tag/v39)）
- **版本**：V39 旗舰精简版（2026-12-21），需要 **Blender 5.2 LTS 或更新版本**；本机便携版位于 `runtime/blender-5.2.3-windows-x64/blender.exe`
- **许可**：**[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)**（署名 - 非商业性使用 - 相同方式共享），详见 [`LICENSE`](LICENSE) 与 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)
- **校验**：官方原始文件 SHA-256 `a28b6900ddce67633c5da3a48ac4922895766d4f30fbc86c3fe1885faa5a4f44`（见 [`LittleWhale_V39.blend.sha256`](LittleWhale_V39.blend.sha256)）

> 本项目仅本地下载用于个人非商业 QQ 机器人/桌面展示。本地工作副本用 `scripts/apply-little-whale-3d-preset.py` 调整了默认动作/相机/背景等展示设置（原始官方文件备份为 gitignored 的 `LittleWhale_V39.original.blend`，未修改；模型数据、材质、骨架、动作与内置 `CREDITS` 均保持原样）。社区二创角色与 DeepSeek 官方无关。

## ⚠️ 先看这里：为什么视口里眼睛/颜色和预览图不一样？

**不是眼睛模型不对，而是查看模式不对：**

1. 原工程把 Blender 视口保存在 **Solid + Vertex 颜色模式**。Solid 模式不运行材质节点，只显示顶点底色，所以**眼睛的星蓝渐变虹膜、瞳孔高光、眼里星光等分层材质全部不会显示**，看起来就会变成“灰蓝小眼睛 + 大片眼白”，头发/裙子也会发平、没有高光。
2. 原工程默认动作是 `000 闭嘴平视 · 轻呼吸`（闭嘴表情）；你发的参考图是**张嘴笑 + 大蓝眼**，对应模型内置的 **`R00 原画对照 · 偏头微笑` 第 1 帧**（`F01` 第 68 帧也接近）。
3. V39 的眼睛是用**多层独立 3D 网格 + 节点材质**（`虹膜 · 星蓝渐变.L/R`、`瞳孔 · 深海蓝`、`瞳光 · 主光/次光/折射/外晕`、`眼里星光` 等）实现，不是原画那张 2D 眼睛贴图直接贴上去；设定一致、观感很接近，但不是逐像素相同。

**正确查看方式：**
- 双击 [`Open_LittleWhale_3D_Blender52.cmd`](Open_LittleWhale_3D_Blender52.cmd)：会用 Blender 5.2.3 打开模型并**自动切到 Rendered（Cycles）视口**；本地文件也已预设为 `R00` 第 1 帧 + `04 斜前` 相机。
- 如果手动打开 `.blend`：在 3D 视口按 **`Z` → `Rendered`**（或直接按 `F12` 用 Cycles 渲染），不要用 Solid 模式判断颜色和眼睛。
- 用 Blender 5.0 打开时不仅会丢数据告警，且你打开的旧窗口仍处于 Solid 模式；请关闭旧窗口（不要保存）后改用上面的 `.cmd`。

![V39 原画对照预设（Blender 5.2.3 Cycles 实拍）](previews/07_ref_look_r00.jpg)

> 上图是本地用 Blender 5.2.3 Cycles 对 `R00` 第 1 帧（相机 `04 斜前`）的实际渲染。其余 4 张为作者仓库预览图。

## 预览（作者仓库 `previews/`，CC BY-NC-SA 4.0）

![Little Whale V39 hero](previews/01_hero_showcase.jpg)

![双季服装展示](previews/03_dual_season_fullbody.jpg)

![四通道拆解](previews/02_breakdown_4pass.jpg)

![冬装玩雪与动作示例](previews/06_winter_snow_props.jpg)

## 模型内容

- **1,706 个独立可编辑网格对象**，约 114 万面；全部贴图已打包进 `.blend`，无外部贴图依赖。
- **159 根骨骼**：127 根主控制骨骼 + 32 根头发/裙摆/鲸尾物理摆动骨（含独立缓存 `海风 | SIM 独立缓存`）。
- **24 个 NPR 卡通渲染材质**，`Standard` 色彩管理；Cycles GPU 渲染（原工程默认设置）。
- **双季节换装**：海盐女仆装（Maid）+ 奶油针织冬装（Winter，实体 3D 绞花纹理）；选中主骨架修改自定义属性 `Winter`（False 女仆 / True 冬装）即可切换。
- **16 条纯 3D 动作**（24 fps）：`000 待机`、`F00 六种表情`、`F01 追视微表情`、`H00 手掌五指`、`R00/R01 原画对照`、`G01-G03`/`WG01-WG03 双季招呼与追光小跳`、`N01-N04 冬装玩雪等`。
- **25 个预设机位**：`01 参照·正面`、`04 斜前`、`07 肖像·神情`、`09 肖像·侧前`、`13/14 转面 45°`、`17/18 转面正背`、`85 正面全身` 等。
- 角色脸部、头发、服装、鲸鳍、鲸尾均为分层独立对象，方便继续修形、改材质或绑定。

## 如何打开 / 重新下载

### 本机直接打开（推荐）

双击本目录的 [`Open_LittleWhale_3D_Blender52.cmd`](Open_LittleWhale_3D_Blender52.cmd)：它会用本机 `runtime/blender-5.2.3-windows-x64/blender.exe` 打开模型，并通过 `scripts/open-little-whale-3d.py` 自动把视口切到 **Rendered（Cycles）** 相机视角。

也可以手动执行（注意：这样启动后若视口是 Solid，请按 `Z` → `Rendered`）：

```powershell
& "E:\GitHub_SYNC\MyBigFeiyu\runtime\blender-5.2.3-windows-x64\blender.exe" `
  "E:\GitHub_SYNC\MyBigFeiyu\bot\assets\big-blue-fish\3d\LittleWhale_V39.blend"
```

> ⚠️ 请使用 **Blender 5.2 LTS** 打开此模型。Blender 5.0 虽能强制读取，但会提示 `File written by newer Blender binary (502.x), expect loss of data!`，不建议使用；更不要用旧版保存覆盖 `.blend`。

### 从 GitHub 重新下载 / 恢复官方原始文件

```powershell
node scripts\fetch-little-whale-3d.mjs
# 已存在且校验通过时会跳过；强制重新下载官方原始版：
node scripts\fetch-little-whale-3d.mjs --force
```

脚本会把官方原始版下载到 `bot/assets/big-blue-fish/3d/LittleWhale_V39.blend` 并校验 SHA-256（下载得到的官方原始版默认动作仍是 `000`，视口设置也由文件自带）。如果本机已有校验通过的 `LittleWhale_V39.original.blend` 备份，普通运行会保留当前本地展示预设、不覆盖；`--force` 才会重新下载并覆盖 `LittleWhale_V39.blend`。

重新下载官方原始版后，如需恢复“打开即原画对照”的本地展示预设，用 Blender 5.2.3 运行：

```powershell
& "runtime\blender-5.2.3-windows-x64\blender.exe" -b --factory-startup `
  --python scripts\apply-little-whale-3d-preset.py
```

### 编辑提示

- 在 Blender 5.2.3 打开后，切换到 **Animation** 工作区 / Dope Sheet → Action Editor，选择 `R00 原画对照 · 偏头微笑`（第 1 帧）或 `F01 看见你 · 微表情`（第 68 帧左右）都有张嘴笑 + 大蓝眼；也可选择 `F00`、`G01`、`N01-N04` 等动作播放或修改关键帧。
- 选中主骨架 `小鱼 | POSE 根 · 换装与表情` → 物体属性 → 自定义属性中修改 `Winter`、`Gaze.X`、`Gaze.Y`、`Expression`、`Open`、`Mouth` 等参数；`ActiveHands` 控制手部露出。
- 眼睛相关对象按层独立：`虹膜 · 星蓝渐变.L/R`、`瞳孔 · 深海蓝.L/R`、`瞳孔 · 边缘.L/R`、`瞳光 · 主光/次光/折射/外晕/下沿`、`眼里星光.L/R`、`上眼睑/下眼睑` 等，材质主要是 `V32 虹膜 / 晴海与初…` 与 `SALT / Iris · 晴海与冬…`；要改眼睛大小/风格就改这些，不要在 Solid 模式下判断效果。
- 集合按 `01 小鱼 COMMON` / `02 海盐女仆 MAID` / `03 奶油针织 WINTER` 等分层；每个网格都可单独进入编辑模式。
- 本地预设的默认相机为 `04 斜前`；按 `0` 进入相机视角，按 `F12` 用 Cycles 渲染（预设 32 采样并开启降噪）。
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
