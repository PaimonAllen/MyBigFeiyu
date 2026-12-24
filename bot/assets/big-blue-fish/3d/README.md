# 大肥鱼 DaFeiYu · 可编辑 Blender 3D 形象

这是根据项目现有「蓝色大肥鱼 / 鱼鱼」人设与参考立绘设计制作的**可编辑 Blender 3D 角色模型**（Q 版三头身比例）。

- **Blender 文件**：[`DaFeiYu.blend`](DaFeiYu.blend)（Blender 5.0 保存，约 2 MB；可编辑网格 + 骨架 + 材质 + 灯光相机）
- **生成脚本**：[`scripts/blender/build_dafeiyu_3d.py`](../../../../scripts/blender/build_dafeiyu_3d.py)
- **角色参考**：[`../regular.png`](../regular.png)、[`../../avatar.png`](../../avatar.png)、[`../../../persona/dafeiyu.md`](../../../persona/dafeiyu.md)
- **制作环境**：Blender 5.0（Cycles / OptiX GPU 渲染），模型文件内已打包参考图，不依赖外部贴图。

## 效果预览

| 正面 | 四分之三 | 背面 |
|---|---|---|
| ![正面](previews/preview_front.png) | ![四分之三](previews/preview_three_quarter.png) | ![背面](previews/preview_back.png) |

## 形象设计

- **头部与表情**：圆润 Q 版脸型、白色皮肤；大眼睛采用多层网格（眼白、深蓝外虹膜、渐变蓝青内虹膜、瞳孔、三处高光）；深蓝粗上睫毛与外眼角睫毛、细眉、腮红、小嘴。
- **头发**：深蓝到浅蓝青渐变（顶点色 `Col` + `MAT_Hair_Gradient`），包含发顶、刘海底子、10 片刘海、两侧长发、后发主体与后发发束、顶部大卷呆毛。
- **女仆发饰**：白色弧形发带 + 两排蕾丝花边；右侧（角色左侧）浅蓝蝴蝶结与蓝色宝石。
- **鲸鱼特征**：两侧鲸鳍耳（蓝面 + 白腹）、身后鲸鱼尾巴与分叉尾鳍。
- **服装**：深蓝长袖女仆连衣裙；白色围裙胸片、腰带、裙片与围裙花边；胸口金扣；领口白领 + 深蓝领结 + 蓝宝石；袖口白色花边；白色长袜与深蓝玛丽珍皮鞋。
- **围裙徽章**：白围裙中央的蓝色小鲸鱼（白肚皮 + 喷水水花）。
- **材质**：共 27 个命名材质（`MAT_Skin`、`MAT_Hair_Gradient`、`MAT_Iris_Gradient`、`MAT_Maid_Dress_Navy`、`MAT_Cloth_White`、`MAT_Lace`、`MAT_Gold_Trim`、`MAT_Blue_Gem` 等），无第三方付费插件依赖。

## 文件内结构（108 个角色网格对象 + 摄影棚）

| 集合 | 内容 |
|---|---|
| `00_Root_Rig_根骨骼` | `DaFeiYu_Root_角色根` 空物体 + `Rig_DaFeiYu` 骨架（25 根骨骼） |
| `01_Head_Face_头部` | 头、眼睛各层、睫毛、眉毛、腮红、嘴、鼻子 |
| `02_Hair_头发` | 发顶、刘海、侧发、后发、发束、呆毛、发带蕾丝、蝴蝶结 |
| `03_Outfit_服装` | 连衣裙、围裙、花边、鲸鱼徽章、领结宝石、袖子、袖口、手、袜子、鞋 |
| `04_Tail_Fins_尾巴鱼鳍` | 左右鲸鳍耳（蓝/白）、鲸鱼尾巴、尾鳍 |
| `05_References_参考图` | 已打包的 `regular.png` / `avatar.png` 参考图（默认隐藏，不参与渲染） |
| `06_Studio_灯光相机` | 无缝摄影棚地面/背景、四盏面光、正面/左四分之三/右四分之三/背面相机 |

角色真实高度约 2.4 个 Blender 单位（含呆毛），脚底位于 `Z = 0`，面向 `-Y` 方向。

## 骨架与可编辑性

- **骨骼（25 根）**：`Root`、`Hips`、`Spine`、`Chest`、`Neck`、`Head`、`Ahoge`、`Hair_Back`、`Hair_Side_L/R`、`EarFin_L/R`、`UpperArm_L/R`、`Forearm_L/R`、`Hand_L/R`、`Leg_L/R`、`Foot_L/R`、`Tail_01`、`Tail_02`、`Tail_Fin`。
- 角色网格使用 **Armature 修改器 + 刚性顶点权重** 绑定到对应骨骼，在姿态模式旋转骨骼即可摆姿势（例如抬手臂、摇尾巴、歪头、动呆毛）；所有部件也可单独在编辑模式修改。
- 主要网格对象独立命名（如 `Head_头部`、`Hair_Cap_发顶`、`Eye_L_IrisGradient`、`Apron_Whale_Body_围裙鲸鱼`、`Tail_Fluke_尾鳍`），可在 Outliner 按集合/名称查找。
- 材质基础色、金属度、粗糙度、自发光等均可直接在 Shader Editor 调整；头发/眼睛/尾巴使用 `Col` 顶点色渐变属性。
- 文件内 `README_使用说明` 文本块也包含以上中文说明。
- 默认打开在 `Cam_ThreeQuarter_四分之三` 相机，集合 `06_Studio_灯光相机` 可整体隐藏后再编辑/导出模型。

## 重新生成 / 渲染

```powershell
# 重新生成 DaFeiYu.blend 并渲染三张预览（约 8 秒；使用 Cycles GPU）
& "C:\Program Files\Blender Foundation\Blender 5.0\blender.exe" -b --factory-startup `
  --python scripts\blender\build_dafeiyu_3d.py

# 只生成 .blend、不渲染预览
& "C:\Program Files\Blender Foundation\Blender 5.0\blender.exe" -b --factory-startup `
  --python scripts\blender\build_dafeiyu_3d.py -- --no-render
```

生成脚本同时会把参考图打包进 `.blend`，并默认保存三张 1024×1024 预览图到 `previews/`。

## 许可与署名

- 该 3D 模型由本项目基于现有大肥鱼角色设定与参考素材原创建模（程序化生成），属于角色二创/衍生呈现，**不是官方模型**，不代表原角色作者或任何第三方背书。
- 参考立绘与角色设定来自 [Bai-Cute/big-blue-fish-desktop-pet](https://github.com/Bai-Cute/big-blue-fish-desktop-pet)（MIT + NO CLAUDE License / MITNC-1.0，Copyright (c) 2026 Bai-Cute）；相关授权条款与完整署名见 [`../README.md`](../README.md)、[`../../../CREDITS.md`](../../../CREDITS.md) 与 `../licenses/`。使用/再分发本 3D 模型时请遵守仓库及角色素材的许可与署名要求。
