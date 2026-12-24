# 由 Open_LittleWhale_3D_Blender52.cmd 在启动 Blender 后自动执行：
# 把 3D 视口切到 Rendered（Cycles）模式并进入相机视角。
# 原 .blend 的 Solid 视口只显示顶点色，会看不到虹膜渐变、眼睛高光等节点材质，
# 所以需要通过本脚本（或手动按 Z → Rendered / F12）查看真实材质效果。

import bpy


def _apply_rendered_view():
    try:
        for window in bpy.context.window_manager.windows:
            screen = window.screen
            if not screen:
                continue
            for area in screen.areas:
                if area.type != "VIEW_3D":
                    continue
                space = area.spaces.active
                if not space:
                    continue
                try:
                    space.shading.type = "RENDERED"
                    space.shading.use_scene_lights = True
                    space.shading.use_scene_world = True
                except Exception:
                    pass
                try:
                    space.overlay.show_overlays = False
                except Exception:
                    pass
                try:
                    if space.region_3d:
                        space.region_3d.view_perspective = "CAMERA"
                except Exception:
                    pass
    except Exception as exc:  # 不让视口脚本影响打开文件
        print(f"[LittleWhale3D] 切换 Rendered 视口失败：{exc}")
    return None


_apply_rendered_view()
# 等 UI 初始化完成后再设一次，避免被启动布局覆盖。
bpy.app.timers.register(_apply_rendered_view, first_interval=0.8)
