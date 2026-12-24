# 在 Blender 中为 Little Whale V39 应用“原画对照”展示预设。
#
# 用法（需要 Blender 5.2 LTS）：
#   "runtime\blender-5.2.3-windows-x64\blender.exe" -b --factory-startup ^
#     --python scripts\apply-little-whale-3d-preset.py
#
# 可传入自定义 .blend 路径：
#   blender -b --factory-startup --python scripts\apply-little-whale-3d-preset.py -- path\to\LittleWhale_V39.blend
#
# 只调整场景展示参数，不修改网格、骨骼、材质、贴图或内置 CREDITS：
# - 默认动作：R00 原画对照 · 偏头微笑，第 1 帧（张嘴笑、蓝眼高光）
# - 默认相机：04 斜前；film_transparent=False 以便直接看到白色背景
# - Cycles 采样：预览 16、最终 32；开启降噪
# 注意：Blender 的 Solid 视口只显示顶点色（眼睛会变灰蓝、没高光），
# 请用 Rendered 视图查看，或双击 Open_LittleWhale_3D_Blender52.cmd。

import os
import shutil
import sys

import bpy


def _default_blend_path():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    return os.path.join(
        os.path.dirname(script_dir),
        "bot",
        "assets",
        "big-blue-fish",
        "3d",
        "LittleWhale_V39.blend",
    )


def _arg_path():
    if "--" in sys.argv:
        rest = sys.argv[sys.argv.index("--") + 1 :]
        if rest:
            return os.path.abspath(rest[0])
    return _default_blend_path()


def _find_by_prefix(collection, prefix):
    for item in collection:
        if item.name.startswith(prefix):
            return item
    raise RuntimeError(f"找不到以 {prefix!r} 开头的对象/动作")


def apply_preset(blend_path):
    if not os.path.isfile(blend_path):
        raise FileNotFoundError(
            f"找不到模型文件：{blend_path}\n先运行 node scripts/fetch-little-whale-3d.mjs 下载原始模型。"
        )

    # 首次应用预设前保留一份官方原始文件，便于对比/恢复。
    if os.path.basename(blend_path) == "LittleWhale_V39.blend":
        backup_path = os.path.join(os.path.dirname(blend_path), "LittleWhale_V39.original.blend")
        if not os.path.exists(backup_path):
            shutil.copy2(blend_path, backup_path)
            print(f"[preset] 已备份官方原始文件：{backup_path}")

    bpy.ops.wm.open_mainfile(filepath=blend_path)
    scene = bpy.context.scene

    rig = next(
        o for o in bpy.data.objects if o.type == "ARMATURE" and len(o.data.bones) > 50
    )
    action = _find_by_prefix(bpy.data.actions, "R00")
    if rig.animation_data is None:
        rig.animation_data_create()
    rig.animation_data.action = action
    # Blender 4.4+ 的分层动作需要显式指定 slot，否则不会驱动骨架/形态键。
    if hasattr(rig.animation_data, "action_slot") and getattr(action, "slots", None):
        rig.animation_data.action_slot = action.slots[0]

    scene.frame_set(1)
    scene.camera = _find_by_prefix(
        (o for o in bpy.data.objects if o.type == "CAMERA"), "04"
    )
    scene.render.film_transparent = False

    # 提高视口/F12 的观感（原工程默认 12 采样且无降噪）。
    scene.cycles.preview_samples = 16
    scene.cycles.samples = 32
    for attr, value in (
        ("use_preview_denoising", True),
        ("use_denoising", True),
    ):
        if hasattr(scene.cycles, attr):
            try:
                setattr(scene.cycles, attr, value)
            except Exception as exc:  # 例如无 OIDN 的构建
                print(f"[preset] 跳过 {attr}: {exc}")

    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=blend_path, check_existing=False)
    print(f"[preset] 已应用 R00 第 1 帧 + 相机 04 预设：{blend_path}")


if __name__ == "__main__":
    apply_preset(_arg_path())
