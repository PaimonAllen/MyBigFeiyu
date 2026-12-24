#!/usr/bin/env python3
"""Build the editable 3D "大肥鱼 / DaFeiYu" character in Blender.

Usage (from repository root):
    blender.exe -b --factory-startup --python scripts/blender/build_dafeiyu_3d.py
    blender.exe -b --factory-startup --python scripts/blender/build_dafeiyu_3d.py -- --no-render

The generated .blend contains separate named mesh parts, materials, an armature
rig with rigid part weights, cameras/lights, studio backdrop and packed
reference images. The design follows the project's 大肥鱼 persona:
blue long hair, maid headdress, whale fin ears, navy maid dress with white
apron + whale emblem, blue ribbon bow, white socks/navy shoes and whale tail.
"""

from __future__ import annotations

import argparse
import math
import os
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ROOT_DIR = Path(__file__).resolve().parents[2]
DEFAULT_OUTPUT = ROOT_DIR / "bot" / "assets" / "big-blue-fish" / "3d" / "DaFeiYu.blend"
DEFAULT_PREVIEW_DIR = ROOT_DIR / "bot" / "assets" / "big-blue-fish" / "3d" / "previews"
REF_REGULAR = ROOT_DIR / "bot" / "assets" / "big-blue-fish" / "regular.png"
REF_AVATAR = ROOT_DIR / "bot" / "assets" / "avatar.png"


# ---------------------------------------------------------------------------
# Colour helpers
# ---------------------------------------------------------------------------

def _srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgb(value: str, alpha: float = 1.0):
    value = value.lstrip("#")
    r, g, b = (int(value[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (_srgb_to_linear(r), _srgb_to_linear(g), _srgb_to_linear(b), alpha)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))


def lerp_color(c1, c2, t: float):
    t = clamp01(t)
    return tuple(lerp(c1[i], c2[i], t) for i in range(3)) + (1.0,)


def color3(c):
    return (c[0], c[1], c[2], 1.0)


# Palette (linear colours derived from sRGB hex)
C_SKIN = hex_rgb("#ffe1d1")
C_SKIN_WARM = hex_rgb("#f7c7b8")
C_BLUSH = hex_rgb("#ffb5c8")
C_MOUTH = hex_rgb("#9c5364")
C_HAIR_ROOT = hex_rgb("#17224f")
C_HAIR_MID = hex_rgb("#263f83")
C_HAIR_LIGHT = hex_rgb("#3d63b5")
C_HAIR_TIP = hex_rgb("#63b7ee")
C_HAIR_SHINE = hex_rgb("#95d6ff")
C_LASH = hex_rgb("#151a38")
C_EYE_WHITE = hex_rgb("#fbfdff")
C_IRIS_OUTER = hex_rgb("#163574")
C_IRIS_TOP = hex_rgb("#193a80")
C_IRIS_MID = hex_rgb("#2b7ee6")
C_IRIS_BOTTOM = hex_rgb("#73e2ff")
C_PUPIL = hex_rgb("#0a102b")
C_NAVY = hex_rgb("#1d2759")
C_NAVY_DARK = hex_rgb("#141b40")
C_CLOTH_WHITE = hex_rgb("#f6f3ec")
C_LACE = hex_rgb("#fffdf8")
C_GOLD = hex_rgb("#d9ae68")
C_RIBBON_NAVY = hex_rgb("#243573")
C_RIBBON_BLUE = hex_rgb("#4dabed")
C_RIBBON_LIGHT = hex_rgb("#8bd9ff")
C_GEM = hex_rgb("#33c8ff")
C_SHOE = hex_rgb("#1a2149")
C_SOLE = hex_rgb("#2c3157")
C_SOCK = hex_rgb("#f8f7f3")
C_WHALE_BLUE = hex_rgb("#4aa4e6")
C_WHALE_WHITE = hex_rgb("#f4fbff")
C_SPOUT = hex_rgb("#9de0ff")
C_FIN_WHITE = hex_rgb("#f1faff")


def hair_height_color(z: float):
    """Hair gradient from dark crown to lighter face-framing/tips."""
    if z >= 1.58:
        t = clamp01((z - 1.58) / 0.55)
        return lerp_color(C_HAIR_MID, C_HAIR_ROOT, t)
    if z >= 0.95:
        t = clamp01((z - 0.95) / 0.63)
        return lerp_color(C_HAIR_LIGHT, C_HAIR_MID, t)
    t = clamp01((z - 0.38) / 0.57)
    return lerp_color(C_HAIR_MID, C_HAIR_LIGHT, 0.15 + t * 0.35)


def hair_path_color(t: float, tip_only: bool = False):
    """Hair lock gradient from root (dark indigo) to tip (lighter blue)."""
    t = clamp01(t)
    tip_color = C_HAIR_LIGHT if tip_only else C_HAIR_TIP
    if t < 0.46:
        return lerp_color(C_HAIR_ROOT, C_HAIR_MID, t / 0.46)
    if t < 0.86:
        return lerp_color(C_HAIR_MID, C_HAIR_LIGHT, (t - 0.46) / 0.40)
    return lerp_color(C_HAIR_LIGHT, tip_color, (t - 0.86) / 0.14)


# ---------------------------------------------------------------------------
# Mesh generation helpers
# ---------------------------------------------------------------------------

def transform_point(point, center=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    mat = Euler(rot, "XYZ").to_matrix()
    local = Vector((point[0] * scale[0], point[1] * scale[1], point[2] * scale[2]))
    return mat @ local + Vector(center)


def ellipsoid(
    center=(0, 0, 0),
    radii=(1, 1, 1),
    rot=(0, 0, 0),
    u=28,
    v=18,
    color_fn=None,
):
    """Return (verts, faces, colors|None) for a UV ellipsoid.

    color_fn(world_vec, local_unit_vec, unit_phi, unit_theta) -> RGBA tuple.
    """
    center = Vector(center)
    rx, ry, rz = radii
    rot_mat = Euler(rot, "XYZ").to_matrix()
    verts = []
    colors = [] if color_fn else None

    # top pole
    local_top = Vector((0, 0, 1))
    world_top = rot_mat @ Vector((0, 0, rz)) + center
    verts.append(tuple(world_top))
    if color_fn:
        colors.append(color_fn(world_top, local_top, 0.0, 0.0))

    ring_start = len(verts)
    for j in range(1, v):
        theta = math.pi * j / v
        st, ct = math.sin(theta), math.cos(theta)
        for i in range(u):
            phi = 2.0 * math.pi * i / u
            unit = Vector((st * math.cos(phi), st * math.sin(phi), ct))
            world = rot_mat @ Vector((unit.x * rx, unit.y * ry, unit.z * rz)) + center
            verts.append(tuple(world))
            if color_fn:
                colors.append(color_fn(world, unit, phi, theta))

    bottom_index = len(verts)
    local_bottom = Vector((0, 0, -1))
    world_bottom = rot_mat @ Vector((0, 0, -rz)) + center
    verts.append(tuple(world_bottom))
    if color_fn:
        colors.append(color_fn(world_bottom, local_bottom, 0.0, math.pi))

    faces = []
    # top fan
    for i in range(u):
        a = ring_start + i
        b = ring_start + (i + 1) % u
        faces.append((0, a, b))
    # rings
    ring_count = v - 2
    for j in range(ring_count - 1):
        row0 = ring_start + j * u
        row1 = ring_start + (j + 1) * u
        for i in range(u):
            i2 = (i + 1) % u
            faces.append((row0 + i, row0 + i2, row1 + i2, row1 + i))
    # bottom fan
    last_row = ring_start + (ring_count - 1) * u
    for i in range(u):
        i2 = (i + 1) % u
        faces.append((bottom_index, last_row + i2, last_row + i))
    return verts, faces, colors


def catmull_chain(points, radii, per_seg=6):
    """Smooth a 3D path and its radii with a Catmull-Rom spline."""
    pts = [Vector(p) for p in points]
    rad = []
    for r in radii:
        if isinstance(r, (tuple, list)):
            rad.append((float(r[0]), float(r[1])))
        else:
            rad.append((float(r), float(r)))
    if len(pts) < 2:
        return pts, rad
    out_pts = []
    out_radii = []
    n = len(pts)
    for i in range(n - 1):
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(n - 1, i + 2)]
        r0 = rad[max(0, i - 1)]
        r1 = rad[i]
        r2 = rad[i + 1]
        r3 = rad[min(n - 1, i + 2)]
        for s in range(per_seg):
            t = s / float(per_seg)
            t2 = t * t
            t3 = t2 * t
            pos = 0.5 * (
                (2 * p1)
                + (-p0 + p2) * t
                + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
            )
            out_pts.append(pos)
            rr = []
            for k in range(2):
                rr.append(
                    0.5
                    * (
                        (2 * r1[k])
                        + (-r0[k] + r2[k]) * t
                        + (2 * r0[k] - 5 * r1[k] + 4 * r2[k] - r3[k]) * t2
                        + (-r0[k] + 3 * r1[k] - 3 * r2[k] + r3[k]) * t3
                    )
                )
            out_radii.append((max(0.002, rr[0]), max(0.002, rr[1])))
    out_pts.append(pts[-1].copy())
    out_radii.append(rad[-1])
    return out_pts, out_radii


def loft(points, radii, segments=12, color_fn=None, ref=(0, 1, 0), smooth_path=False, per_seg=6):
    """Build a tube along points with elliptical cross-section radii (rx, ry)."""
    if smooth_path:
        points, radii = catmull_chain(points, radii, per_seg=per_seg)
    pts = [Vector(p) for p in points]
    rad = []
    for r in radii:
        if isinstance(r, (tuple, list)):
            rad.append((float(r[0]), float(r[1])))
        else:
            rad.append((float(r), float(r)))
    n = len(pts)
    if n < 2:
        return [], [], None
    tangents = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        if t.length < 1e-8:
            t = Vector((0, 0, 1))
        tangents.append(t.normalized())
    ref_vec = Vector(ref)
    if abs(tangents[0].dot(ref_vec)) > 0.92:
        ref_vec = Vector((0, 0, 1)) if abs(tangents[0].dot(Vector((0, 0, 1)))) < 0.9 else Vector((1, 0, 0))
    s_vec = tangents[0].cross(ref_vec)
    if s_vec.length < 1e-6:
        s_vec = tangents[0].cross(Vector((1, 0, 0)))
    s_vec.normalize()
    b_vec = s_vec.cross(tangents[0]).normalized()

    verts = []
    colors = [] if color_fn else None
    for i in range(n):
        t_cur = tangents[i]
        if i > 0:
            # parallel transport the frame to avoid twisting
            s_vec = (s_vec - t_cur * s_vec.dot(t_cur))
            if s_vec.length < 1e-6:
                s_vec = t_cur.cross(Vector((0, 0, 1)))
            s_vec.normalize()
            b_vec = s_vec.cross(t_cur).normalized()
        rx, ry = rad[i]
        frac = i / float(max(1, n - 1))
        for k in range(segments):
            ang = 2.0 * math.pi * k / segments
            p = pts[i] + s_vec * (math.cos(ang) * rx) + b_vec * (math.sin(ang) * ry)
            verts.append(tuple(p))
            if color_fn:
                colors.append(color_fn(frac))
    faces = []
    for i in range(n - 1):
        base0 = i * segments
        base1 = (i + 1) * segments
        for k in range(segments):
            k2 = (k + 1) % segments
            faces.append((base0 + k, base0 + k2, base1 + k2, base1 + k))
    # end caps
    start_center = len(verts)
    verts.append(tuple(pts[0]))
    if color_fn:
        colors.append(color_fn(0.0))
    end_center = len(verts)
    verts.append(tuple(pts[-1]))
    if color_fn:
        colors.append(color_fn(1.0))
    for k in range(segments):
        k2 = (k + 1) % segments
        faces.append((start_center, k, k2))
        base = (n - 1) * segments
        faces.append((end_center, base + k2, base + k))
    return verts, faces, colors


def torus(
    center=(0, 0, 0),
    rx=1.0,
    ry=1.0,
    tube=0.05,
    u=40,
    v=12,
    rot=(0, 0, 0),
    color_fn=None,
):
    """Elliptical torus around the local Z axis, then rotated/translated."""
    center = Vector(center)
    rot_mat = Euler(rot, "XYZ").to_matrix()
    verts = []
    colors = [] if color_fn else None
    for i in range(u):
        phi = 2.0 * math.pi * i / u
        cphi, sphi = math.cos(phi), math.sin(phi)
        base = Vector((rx * cphi, ry * sphi, 0))
        # approximate outward normal in XY
        normal = Vector((cphi / max(rx, 1e-4), sphi / max(ry, 1e-4), 0))
        if normal.length < 1e-6:
            normal = Vector((cphi, sphi, 0))
        normal.normalize()
        up = Vector((0, 0, 1))
        for k in range(v):
            ang = 2.0 * math.pi * k / v
            local = base + normal * (math.cos(ang) * tube) + up * (math.sin(ang) * tube)
            world = rot_mat @ local + center
            verts.append(tuple(world))
            if color_fn:
                colors.append(color_fn(world, phi, ang))
    faces = []
    for i in range(u):
        i2 = (i + 1) % u
        for k in range(v):
            k2 = (k + 1) % v
            a = i * v + k
            b = i * v + k2
            c = i2 * v + k2
            d = i2 * v + k
            faces.append((a, b, c, d))
    return verts, faces, colors


def cloth_panel(
    profile,
    angle_half,
    u=18,
    rows=14,
    offset_x=0.0,
    offset_y=0.0,
    color_fn=None,
):
    """Curved front cloth panel. profile = [(z, rx, ry), ...] top→bottom."""
    # resample profile by row count using linear interpolation
    zs = [p[0] for p in profile]
    rxs = [p[1] for p in profile]
    rys = [p[2] for p in profile]

    def sample_profile(t):
        # t 0 (top) .. 1 (bottom)
        pos = t * (len(profile) - 1)
        idx = min(int(pos), len(profile) - 2)
        frac = pos - idx
        z = lerp(zs[idx], zs[idx + 1], frac)
        rx = lerp(rxs[idx], rxs[idx + 1], frac)
        ry = lerp(rys[idx], rys[idx + 1], frac)
        return z, rx, ry

    verts = []
    colors = [] if color_fn else None
    for r in range(rows + 1):
        t = r / float(rows)
        z, rx, ry = sample_profile(t)
        for i in range(u + 1):
            a = (i / float(u)) * 2.0 - 1.0
            phi = a * angle_half
            x = (rx + offset_x) * math.sin(phi)
            y = -(ry + offset_y) * math.cos(phi)
            verts.append((x, y, z))
            if color_fn:
                colors.append(color_fn(t, a))
    faces = []
    for r in range(rows):
        base0 = r * (u + 1)
        base1 = (r + 1) * (u + 1)
        for i in range(u):
            faces.append((base0 + i, base0 + i + 1, base1 + i + 1, base1 + i))
    return verts, faces, colors


def flat_grid_plane(size=20.0, z=0.0):
    h = size / 2.0
    verts = [(-h, -h, z), (h, -h, z), (h, h, z), (-h, h, z)]
    faces = [(0, 1, 2, 3)]
    return verts, faces, None


class MeshAssembler:
    def __init__(self):
        self.verts = []
        self.faces = []
        self.colors = []
        self.has_colors = False

    def add(self, geom):
        verts, faces, colors = geom
        offset = len(self.verts)
        self.verts.extend(verts)
        for f in faces:
            self.faces.append(tuple(i + offset for i in f))
        if colors is not None:
            self.colors.extend(colors)
            self.has_colors = colors is not None and len(self.colors) == len(self.verts)
        elif self.has_colors:
            # keep lengths aligned if mixing, fall back to white
            self.colors.extend([(1, 1, 1, 1)] * len(verts))
        return self

    def build(self):
        return self.verts, self.faces, self.colors if self.has_colors else None


# ---------------------------------------------------------------------------
# Scene / materials / objects
# ---------------------------------------------------------------------------

def make_material(name, color_hex=None, roughness=0.55, metallic=0.0, emission_hex=None, emission_strength=0.0, vertex_color=False, coat=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
    if vertex_color:
        attr = nodes.new("ShaderNodeAttribute")
        attr.attribute_name = "Col"
        links.new(attr.outputs["Color"], bsdf.inputs["Base Color"])
    elif color_hex:
        bsdf.inputs["Base Color"].default_value = color3(hex_rgb(color_hex))
    if emission_hex:
        bsdf.inputs["Emission Color"].default_value = color3(hex_rgb(emission_hex))
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    # viewport display colour (for solid mode)
    if color_hex:
        mat.diffuse_color = color3(hex_rgb(color_hex))
    elif vertex_color:
        mat.diffuse_color = color3(C_HAIR_MID)
    return mat


def create_materials():
    m = {}
    m["skin"] = make_material("MAT_Skin", "#ffe1d1", roughness=0.56, coat=0.08)
    m["blush"] = make_material("MAT_Blush", "#ffc1d0", roughness=0.8)
    m["mouth"] = make_material("MAT_Mouth", "#9c5364", roughness=0.6)
    m["hair"] = make_material("MAT_Hair_Gradient", roughness=0.5, vertex_color=True, coat=0.06)
    m["hair_dark"] = make_material("MAT_Lash_Brow", "#171c3d", roughness=0.5)
    m["eye_white"] = make_material("MAT_Eye_White", "#fbfdff", roughness=0.2, coat=0.25)
    m["iris_outer"] = make_material("MAT_Iris_Outer", "#163574", roughness=0.17, coat=0.25)
    m["iris"] = make_material("MAT_Iris_Gradient", roughness=0.14, vertex_color=True, coat=0.28)
    m["pupil"] = make_material("MAT_Pupil", "#0a102b", roughness=0.18)
    m["highlight"] = make_material("MAT_Eye_Highlight", "#ffffff", roughness=0.1, emission_hex="#ffffff", emission_strength=0.18)
    m["navy"] = make_material("MAT_Maid_Dress_Navy", "#1d2759", roughness=0.68, coat=0.05)
    m["navy_dark"] = make_material("MAT_Maid_Dress_Navy_Dark", "#161e46", roughness=0.7)
    m["white"] = make_material("MAT_Cloth_White", "#f6f3ec", roughness=0.72)
    m["lace"] = make_material("MAT_Lace", "#fffdf8", roughness=0.8)
    m["gold"] = make_material("MAT_Gold_Trim", "#d9ae68", roughness=0.28, metallic=0.55, coat=0.15)
    m["ribbon_navy"] = make_material("MAT_Ribbon_Navy", "#243573", roughness=0.45, coat=0.15)
    m["ribbon_blue"] = make_material("MAT_Ribbon_Blue", "#4dabed", roughness=0.4, coat=0.2)
    m["ribbon_light"] = make_material("MAT_Ribbon_LightBlue", "#8bd9ff", roughness=0.36, coat=0.25)
    m["gem"] = make_material("MAT_Blue_Gem", "#33c8ff", roughness=0.12, metallic=0.15, emission_hex="#33c8ff", emission_strength=0.35, coat=0.5)
    m["shoe"] = make_material("MAT_Shoe_Navy", "#1a2149", roughness=0.32, coat=0.25)
    m["sole"] = make_material("MAT_Shoe_Sole", "#2c3157", roughness=0.55)
    m["sock"] = make_material("MAT_Sock_White", "#f8f7f3", roughness=0.78)
    m["whale_blue"] = make_material("MAT_Whale_Emblem_Blue", "#4aa4e6", roughness=0.4, coat=0.15)
    m["whale_white"] = make_material("MAT_Whale_Emblem_White", "#f4fbff", roughness=0.45)
    m["spout"] = make_material("MAT_Whale_Spout", "#9de0ff", roughness=0.3, emission_hex="#9de0ff", emission_strength=0.15)
    m["fin_white"] = make_material("MAT_Fin_Underside", "#f1faff", roughness=0.55)
    return m


def make_collections():
    cols = {}
    names = [
        ("root", "00_Root_Rig_根骨骼"),
        ("head", "01_Head_Face_头部"),
        ("hair", "02_Hair_头发"),
        ("outfit", "03_Outfit_服装"),
        ("tail", "04_Tail_Fins_尾巴鱼鳍"),
        ("refs", "05_References_参考图"),
        ("studio", "06_Studio_灯光相机"),
    ]
    for key, name in names:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
        cols[key] = col
    return cols


def build_mesh_object(
    name,
    verts,
    faces,
    material,
    collection,
    rig=None,
    weight_bone=None,
    colors=None,
    smooth=True,
    origin="center",
    recalc_normals=True,
    solidify=0.0,
    subdivision=0,
    solidify_offset=0.0,
):
    if not verts or not faces:
        raise ValueError(f"empty mesh for {name}")
    origin_vec = Vector((0, 0, 0))
    if origin == "center":
        min_v = Vector((min(v[0] for v in verts), min(v[1] for v in verts), min(v[2] for v in verts)))
        max_v = Vector((max(v[0] for v in verts), max(v[1] for v in verts), max(v[2] for v in verts)))
        origin_vec = (min_v + max_v) * 0.5
    local_verts = [tuple(Vector(v) - origin_vec) for v in verts]
    mesh = bpy.data.meshes.new(name + "_Mesh")
    mesh.from_pydata(local_verts, [], [tuple(f) for f in faces])
    mesh.update()
    if recalc_normals:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
    for poly in mesh.polygons:
        poly.use_smooth = smooth
    if colors:
        attr = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
        for idx, col in enumerate(colors[: len(mesh.vertices)]):
            if len(col) == 3:
                col = (col[0], col[1], col[2], 1.0)
            attr.data[idx].color = col
        try:
            mesh.color_attributes.active_color = attr
        except Exception:
            pass
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    obj.location = origin_vec
    if solidify > 0:
        mod = obj.modifiers.new("Solidify_厚度", "SOLIDIFY")
        mod.thickness = solidify
        mod.offset = solidify_offset
        mod.use_rim = True
    if subdivision > 0:
        mod = obj.modifiers.new("Subdivision_细分", "SUBSURF")
        mod.levels = subdivision
        mod.render_levels = subdivision
    if rig is not None and weight_bone:
        vg = obj.vertex_groups.new(name=weight_bone)
        vg.add(list(range(len(mesh.vertices))), 1.0, "REPLACE")
        arm_mod = obj.modifiers.new("Armature_骨架", "ARMATURE")
        arm_mod.object = rig
        obj.parent = rig
        obj.matrix_parent_inverse = rig.matrix_world.inverted()
    return obj


# ---------------------------------------------------------------------------
# Armature
# ---------------------------------------------------------------------------

BONE_DEFS = [
    # name, head, tail, parent
    ("Root", (0, 0, 0), (0, 0, 0.25), None),
    ("Hips", (0, 0, 0.60), (0, 0, 0.88), "Root"),
    ("Spine", (0, 0, 0.88), (0, 0, 1.08), "Hips"),
    ("Chest", (0, 0, 1.08), (0, 0, 1.28), "Spine"),
    ("Neck", (0, 0, 1.28), (0, 0, 1.38), "Chest"),
    ("Head", (0, 0, 1.38), (0, 0, 1.96), "Neck"),
    ("Ahoge", (0.01, 0, 2.04), (0.24, 0, 2.30), "Head"),
    ("Hair_Back", (0, 0.18, 1.62), (0, 0.30, 0.72), "Head"),
    ("Hair_Side_L", (0.48, -0.04, 1.68), (0.55, -0.10, 0.82), "Head"),
    ("Hair_Side_R", (-0.48, -0.04, 1.68), (-0.55, -0.10, 0.82), "Head"),
    ("EarFin_L", (0.47, -0.02, 1.48), (0.84, 0.06, 1.37), "Head"),
    ("EarFin_R", (-0.47, -0.02, 1.48), (-0.84, 0.06, 1.37), "Head"),
    ("UpperArm_L", (0.29, 0, 1.20), (0.40, 0, 0.96), "Chest"),
    ("Forearm_L", (0.40, 0, 0.96), (0.455, 0, 0.78), "UpperArm_L"),
    ("Hand_L", (0.455, 0, 0.78), (0.47, -0.01, 0.67), "Forearm_L"),
    ("UpperArm_R", (-0.29, 0, 1.20), (-0.40, 0, 0.96), "Chest"),
    ("Forearm_R", (-0.40, 0, 0.96), (-0.455, 0, 0.78), "UpperArm_R"),
    ("Hand_R", (-0.455, 0, 0.78), (-0.47, -0.01, 0.67), "Forearm_R"),
    ("Leg_L", (0.145, 0, 0.52), (0.145, 0, 0.14), "Hips"),
    ("Foot_L", (0.145, 0, 0.14), (0.145, -0.18, 0.055), "Leg_L"),
    ("Leg_R", (-0.145, 0, 0.52), (-0.145, 0, 0.14), "Hips"),
    ("Foot_R", (-0.145, 0, 0.14), (-0.145, -0.18, 0.055), "Leg_R"),
    ("Tail_01", (0.05, 0.20, 0.58), (0.34, 0.42, 0.50), "Hips"),
    ("Tail_02", (0.34, 0.42, 0.50), (0.68, 0.40, 0.74), "Tail_01"),
    ("Tail_Fin", (0.68, 0.40, 0.74), (0.90, 0.35, 0.95), "Tail_02"),
]


def create_armature(col, root_empty):
    arm_data = bpy.data.armatures.new("DaFeiYu_Armature")
    arm_data.display_type = "OCTAHEDRAL"
    rig = bpy.data.objects.new("Rig_DaFeiYu", arm_data)
    rig.parent = root_empty
    rig.show_in_front = True
    col.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    edit_bones = {}
    for name, head, tail, parent in BONE_DEFS:
        eb = arm_data.edit_bones.new(name)
        eb.head = Vector(head)
        eb.tail = Vector(tail)
        if parent:
            eb.parent = edit_bones[parent]
        eb.use_connect = False
        edit_bones[name] = eb
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.select_set(False)
    for bone in arm_data.bones:
        bone.use_deform = True
    return rig


# ---------------------------------------------------------------------------
# Model builders
# ---------------------------------------------------------------------------

def build_head(ctx):
    M = ctx["m"]
    C = ctx["c"]
    rig = ctx["rig"]
    objs = {}

    # --- Head base ---
    v, f, _ = ellipsoid((0, 0, 1.60), (0.50, 0.43, 0.42), u=40, v=28)
    objs["head"] = build_mesh_object("Head_头部", v, f, M["skin"], C["head"], rig=rig, weight_bone="Head")

    # Small nose bump (subtle)
    v, f, _ = ellipsoid((0, -0.412, 1.445), (0.018, 0.012, 0.013), u=16, v=10)
    build_mesh_object("Nose_鼻子", v, f, M["skin"], C["head"], rig=rig, weight_bone="Head")

    # --- Eyes ---
    for side, suffix in ((1, "L"), (-1, "R")):
        center = Vector((side * 0.205, -0.394, 1.555))
        rz = side * 0.32
        rot = (0, 0, rz)
        eye_rot = Euler(rot, "XYZ").to_matrix()

        def eye_world(local):
            return center + eye_rot @ Vector(local)

        # sclera
        c0 = eye_world((0, 0, 0))
        v, f, _ = ellipsoid(c0, (0.138, 0.015, 0.160), rot=rot, u=32, v=20)
        build_mesh_object(f"Eye_{suffix}_Sclera", v, f, M["eye_white"], C["head"], rig=rig, weight_bone="Head")

        # outer iris
        c1 = eye_world((0, -0.012, -0.004))
        v, f, _ = ellipsoid(c1, (0.113, 0.012, 0.143), rot=rot, u=32, v=20)
        build_mesh_object(f"Eye_{suffix}_IrisOuter", v, f, M["iris_outer"], C["head"], rig=rig, weight_bone="Head")

        # gradient inner iris
        c2 = eye_world((0, -0.023, -0.004))

        def iris_color(world_v, unit, phi, theta):
            t = clamp01((unit.z + 1.0) * 0.5)  # 0 bottom, 1 top
            if t < 0.48:
                return lerp_color(C_IRIS_BOTTOM, C_IRIS_MID, t / 0.48)
            return lerp_color(C_IRIS_MID, C_IRIS_TOP, (t - 0.48) / 0.52)

        v, f, col = ellipsoid(c2, (0.095, 0.010, 0.123), rot=rot, u=32, v=22, color_fn=iris_color)
        build_mesh_object(f"Eye_{suffix}_IrisGradient", v, f, M["iris"], C["head"], rig=rig, weight_bone="Head", colors=col)

        # pupil
        c3 = eye_world((0, -0.033, -0.004))
        v, f, _ = ellipsoid(c3, (0.044, 0.007, 0.069), rot=rot, u=24, v=16)
        build_mesh_object(f"Eye_{suffix}_Pupil", v, f, M["pupil"], C["head"], rig=rig, weight_bone="Head")

        # highlights
        c4 = eye_world((-0.044, -0.040, 0.056))
        v, f, _ = ellipsoid(c4, (0.031, 0.006, 0.034), rot=rot, u=20, v=12)
        build_mesh_object(f"Eye_{suffix}_HighlightBig", v, f, M["highlight"], C["head"], rig=rig, weight_bone="Head")
        c5 = eye_world((0.050, -0.040, -0.062))
        v, f, _ = ellipsoid(c5, (0.015, 0.005, 0.017), rot=rot, u=16, v=10)
        build_mesh_object(f"Eye_{suffix}_HighlightSmall", v, f, M["highlight"], C["head"], rig=rig, weight_bone="Head")
        c6 = eye_world((0.012, -0.038, -0.101))
        v, f, _ = ellipsoid(c6, (0.059, 0.005, 0.014), rot=rot, u=20, v=10)
        build_mesh_object(f"Eye_{suffix}_Glow", v, f, M["highlight"], C["head"], rig=rig, weight_bone="Head")

        # eyelashes: thick upper arc + outer flicks + lower line
        lash = MeshAssembler()
        upper_local = [
            (-0.146, -0.046, 0.045),
            (-0.128, -0.047, 0.120),
            (-0.062, -0.047, 0.172),
            (0.020, -0.047, 0.187),
            (0.102, -0.047, 0.157),
            (0.158, -0.047, 0.086),
            (0.197, -0.048, 0.124),
        ]
        upper_pts = [eye_world(p) for p in upper_local]
        upper_radii = [(0.008, 0.008), (0.018, 0.013), (0.023, 0.016), (0.024, 0.016), (0.021, 0.014), (0.016, 0.011), (0.004, 0.004)]
        lash.add(loft(upper_pts, upper_radii, segments=10, smooth_path=True, per_seg=5))
        flick_local = [
            (0.112, -0.048, 0.092),
            (0.172, -0.048, 0.138),
            (0.228, -0.049, 0.176),
        ]
        lash.add(
            loft(
                [eye_world(p) for p in flick_local],
                [(0.014, 0.010), (0.010, 0.008), (0.002, 0.002)],
                segments=8,
                smooth_path=True,
                per_seg=4,
            )
        )
        lower_local = [
            (-0.085, -0.034, -0.145),
            (-0.010, -0.036, -0.166),
            (0.075, -0.035, -0.153),
            (0.128, -0.034, -0.110),
        ]
        lash.add(
            loft(
                [eye_world(p) for p in lower_local],
                [(0.003, 0.003), (0.007, 0.005), (0.006, 0.004), (0.002, 0.002)],
                segments=8,
                smooth_path=True,
                per_seg=4,
            )
        )
        lv, lf, lc = lash.build()
        build_mesh_object(f"Eyelash_{suffix}_睫毛", lv, lf, M["hair_dark"], C["head"], rig=rig, weight_bone="Head")

        # eyebrow
        brow_local = [
            (-0.115, -0.039, 0.255),
            (-0.030, -0.041, 0.278),
            (0.060, -0.040, 0.270),
            (0.112, -0.037, 0.252),
        ]
        bv, bf, _ = loft(
            [eye_world(p) for p in brow_local],
            [(0.006, 0.005), (0.010, 0.007), (0.009, 0.006), (0.004, 0.004)],
            segments=8,
            smooth_path=True,
            per_seg=4,
        )
        build_mesh_object(f"Eyebrow_{suffix}_眉毛", bv, bf, M["hair_dark"], C["head"], rig=rig, weight_bone="Head")

    # --- Blush ---
    for side, suffix in ((1, "L"), (-1, "R")):
        v, f, _ = ellipsoid(
            (side * 0.315, -0.289, 1.415),
            (0.076, 0.008, 0.032),
            rot=(0, 0, side * 0.52),
            u=24,
            v=12,
        )
        build_mesh_object(f"Blush_{suffix}_腮红", v, f, M["blush"], C["head"], rig=rig, weight_bone="Head")

    # --- Mouth ---
    mouth_pts = [(-0.038, -0.339, 1.338), (0.0, -0.343, 1.328), (0.038, -0.339, 1.338)]
    v, f, _ = loft(mouth_pts, [(0.003, 0.003), (0.007, 0.005), (0.003, 0.003)], segments=8, smooth_path=True, per_seg=4)
    build_mesh_object("Mouth_嘴", v, f, M["mouth"], C["head"], rig=rig, weight_bone="Head")

    return objs


def build_hair(ctx):
    M = ctx["m"]
    C = ctx["c"]
    rig = ctx["rig"]
    objs = {}

    # Hair cap (top/back of the head)
    def cap_color(world_v, unit, phi, theta):
        return hair_height_color(world_v.z)

    v, f, col = ellipsoid(
        (0, 0.075, 1.66),
        (0.56, 0.47, 0.45),
        u=44,
        v=30,
        color_fn=cap_color,
    )
    objs["cap"] = build_mesh_object("Hair_Cap_发顶", v, f, M["hair"], C["hair"], rig=rig, weight_bone="Head", colors=col)

    # Big back mass + side/back lower lobes
    back = MeshAssembler()

    def add_back_ellipsoid(center, radii, rot=(0, 0, 0), u=30, v=20):
        vv, ff, cc = ellipsoid(center, radii, rot=rot, u=u, v=v, color_fn=cap_color)
        back.add((vv, ff, cc))

    add_back_ellipsoid((0, 0.26, 1.19), (0.53, 0.25, 0.62))
    add_back_ellipsoid((0.30, 0.24, 0.82), (0.25, 0.20, 0.34))
    add_back_ellipsoid((-0.30, 0.24, 0.82), (0.25, 0.20, 0.34))
    add_back_ellipsoid((0, 0.30, 0.80), (0.34, 0.21, 0.34))
    bv, bf, bc = back.build()
    objs["back_mass"] = build_mesh_object("Hair_Back_Mass_后发底", bv, bf, M["hair"], C["hair"], rig=rig, weight_bone="Hair_Back", colors=bc)

    def lock(name, pts, widths, depths, bone="Head", material=None, tip_only=False, segments=14, per_seg=6, collection=None):
        radii = list(zip(widths, depths))
        vv, ff, cc = loft(
            pts,
            radii,
            segments=segments,
            smooth_path=True,
            per_seg=per_seg,
            color_fn=lambda t: hair_path_color(t, tip_only=tip_only),
        )
        return build_mesh_object(
            name,
            vv,
            ff,
            material or M["hair"],
            collection or C["hair"],
            rig=rig,
            weight_bone=bone,
            colors=cc,
        )

    # --- Back locks (wavy long hair silhouette) ---
    back_locks = [
        ("Hair_Back_Lock_Center", [(0.00, 0.42, 1.48), (0.02, 0.48, 1.16), (-0.04, 0.45, 0.82), (-0.02, 0.40, 0.50)], [0.085, 0.11, 0.095, 0.006], [0.032, 0.04, 0.032, 0.004]),
        ("Hair_Back_Lock_CenterR", [(0.13, 0.42, 1.54), (0.18, 0.49, 1.22), (0.14, 0.46, 0.84), (0.21, 0.41, 0.49)], [0.08, 0.105, 0.09, 0.006], [0.03, 0.038, 0.03, 0.004]),
        ("Hair_Back_Lock_CenterL", [(-0.13, 0.42, 1.54), (-0.18, 0.49, 1.22), (-0.14, 0.46, 0.84), (-0.21, 0.41, 0.49)], [0.08, 0.105, 0.09, 0.006], [0.03, 0.038, 0.03, 0.004]),
        ("Hair_Back_Lock_L1", [(0.27, 0.37, 1.59), (0.36, 0.44, 1.26), (0.33, 0.42, 0.88), (0.43, 0.37, 0.54)], [0.075, 0.10, 0.085, 0.006], [0.03, 0.036, 0.028, 0.004]),
        ("Hair_Back_Lock_R1", [(-0.27, 0.37, 1.59), (-0.36, 0.44, 1.26), (-0.33, 0.42, 0.88), (-0.43, 0.37, 0.54)], [0.075, 0.10, 0.085, 0.006], [0.03, 0.036, 0.028, 0.004]),
        ("Hair_Back_Lock_L2", [(0.39, 0.29, 1.59), (0.50, 0.34, 1.24), (0.47, 0.33, 0.90), (0.58, 0.28, 0.64)], [0.07, 0.095, 0.075, 0.006], [0.028, 0.034, 0.026, 0.004]),
        ("Hair_Back_Lock_R2", [(-0.39, 0.29, 1.59), (-0.50, 0.34, 1.24), (-0.47, 0.33, 0.90), (-0.58, 0.28, 0.64)], [0.07, 0.095, 0.075, 0.006], [0.028, 0.034, 0.026, 0.004]),
    ]
    for name, pts, w, d in back_locks:
        lock(name, pts, w, d, bone="Hair_Back", per_seg=7)

    # Top/back crown locks overlay the hair cap dome so the back reads as combed hair rather than a smooth helmet
    top_back_locks = [
        ("Hair_Crown_Lock_Center", [(0.00, 0.06, 2.08), (0.00, 0.32, 2.01), (0.00, 0.46, 1.82), (0.00, 0.49, 1.58)], [0.065, 0.105, 0.105, 0.018], [0.024, 0.034, 0.034, 0.008]),
        ("Hair_Crown_Lock_L1", [(0.20, 0.08, 2.04), (0.27, 0.34, 1.95), (0.31, 0.46, 1.77), (0.33, 0.48, 1.54)], [0.060, 0.095, 0.090, 0.016], [0.022, 0.032, 0.030, 0.008]),
        ("Hair_Crown_Lock_R1", [(-0.20, 0.08, 2.04), (-0.27, 0.34, 1.95), (-0.31, 0.46, 1.77), (-0.33, 0.48, 1.54)], [0.060, 0.095, 0.090, 0.016], [0.022, 0.032, 0.030, 0.008]),
        ("Hair_Crown_Lock_L2", [(0.38, 0.12, 1.96), (0.47, 0.34, 1.86), (0.52, 0.43, 1.70), (0.54, 0.43, 1.48)], [0.050, 0.082, 0.076, 0.014], [0.020, 0.028, 0.026, 0.008]),
        ("Hair_Crown_Lock_R2", [(-0.38, 0.12, 1.96), (-0.47, 0.34, 1.86), (-0.52, 0.43, 1.70), (-0.54, 0.43, 1.48)], [0.050, 0.082, 0.076, 0.014], [0.020, 0.028, 0.026, 0.008]),
    ]
    for name, pts, w, d in top_back_locks:
        lock(name, pts, w, d, bone="Hair_Back", tip_only=True, per_seg=7)

    # --- Face-framing side locks (front) ---
    side_locks = [
        ("Hair_Side_L_Main", "Hair_Side_L", [(0.48, -0.05, 1.71), (0.55, -0.15, 1.46), (0.61, -0.13, 1.12), (0.58, -0.10, 0.86), (0.50, -0.08, 0.67)], [0.075, 0.10, 0.09, 0.06, 0.006], [0.028, 0.035, 0.03, 0.02, 0.004]),
        ("Hair_Side_R_Main", "Hair_Side_R", [(-0.48, -0.05, 1.71), (-0.55, -0.15, 1.46), (-0.61, -0.13, 1.12), (-0.58, -0.10, 0.86), (-0.50, -0.08, 0.67)], [0.075, 0.10, 0.09, 0.06, 0.006], [0.028, 0.035, 0.03, 0.02, 0.004]),
        ("Hair_Side_L_Front", "Hair_Side_L", [(0.43, -0.17, 1.75), (0.50, -0.255, 1.48), (0.51, -0.24, 1.20), (0.47, -0.21, 1.02)], [0.05, 0.06, 0.045, 0.005], [0.022, 0.026, 0.02, 0.004]),
        ("Hair_Side_R_Front", "Hair_Side_R", [(-0.43, -0.17, 1.75), (-0.50, -0.255, 1.48), (-0.51, -0.24, 1.20), (-0.47, -0.21, 1.02)], [0.05, 0.06, 0.045, 0.005], [0.022, 0.026, 0.02, 0.004]),
    ]
    for name, bone, pts, w, d in side_locks:
        lock(name, pts, w, d, bone=bone, per_seg=7)

    # Fringe base fills the top of the forehead behind the bangs so the fringe reads as one soft mass
    v, f, col = ellipsoid(
        (0, -0.185, 1.935),
        (0.49, 0.245, 0.145),
        u=36,
        v=18,
        color_fn=lambda wv, unit, phi, theta: hair_height_color(max(1.68, wv.z)),
    )
    objs["fringe_base"] = build_mesh_object(
        "Hair_Fringe_Base_刘海底子", v, f, M["hair"], C["hair"], rig=rig, weight_bone="Head", colors=col
    )

    # --- Fringe / bangs ---
    bang_paths = [
        ("Hair_Bang_CenterL", [(-0.02, -0.16, 2.05), (-0.03, -0.36, 1.98), (-0.045, -0.462, 1.82), (-0.03, -0.466, 1.60)], [0.085, 0.098, 0.074, 0.006], [0.030, 0.038, 0.030, 0.004]),
        ("Hair_Bang_CenterR", [(0.065, -0.16, 2.05), (0.085, -0.36, 1.98), (0.105, -0.462, 1.82), (0.085, -0.466, 1.64)], [0.085, 0.098, 0.074, 0.006], [0.030, 0.038, 0.030, 0.004]),
        ("Hair_Bang_L1", [(-0.165, -0.14, 2.04), (-0.205, -0.36, 1.96), (-0.245, -0.460, 1.80), (-0.255, -0.452, 1.655)], [0.095, 0.102, 0.072, 0.006], [0.032, 0.040, 0.030, 0.004]),
        ("Hair_Bang_R1", [(0.165, -0.14, 2.04), (0.205, -0.36, 1.96), (0.245, -0.460, 1.80), (0.255, -0.452, 1.655)], [0.095, 0.102, 0.072, 0.006], [0.032, 0.040, 0.030, 0.004]),
        ("Hair_Bang_L2", [(-0.30, -0.10, 2.01), (-0.365, -0.32, 1.92), (-0.435, -0.422, 1.78), (-0.465, -0.396, 1.635)], [0.092, 0.098, 0.066, 0.006], [0.030, 0.038, 0.028, 0.004]),
        ("Hair_Bang_R2", [(0.30, -0.10, 2.01), (0.365, -0.32, 1.92), (0.435, -0.422, 1.78), (0.465, -0.396, 1.635)], [0.092, 0.098, 0.066, 0.006], [0.030, 0.038, 0.028, 0.004]),
        ("Hair_Bang_L3", [(-0.415, -0.05, 1.96), (-0.495, -0.25, 1.86), (-0.555, -0.34, 1.72), (-0.585, -0.305, 1.60)], [0.078, 0.084, 0.054, 0.005], [0.028, 0.032, 0.024, 0.004]),
        ("Hair_Bang_R3", [(0.415, -0.05, 1.96), (0.495, -0.25, 1.86), (0.555, -0.34, 1.72), (0.585, -0.305, 1.60)], [0.078, 0.084, 0.054, 0.005], [0.028, 0.032, 0.024, 0.004]),
        ("Hair_Bang_L4", [(-0.10, -0.15, 2.055), (-0.125, -0.35, 1.975), (-0.155, -0.46, 1.83), (-0.145, -0.46, 1.69)], [0.072, 0.082, 0.060, 0.006], [0.026, 0.034, 0.026, 0.004]),
        ("Hair_Bang_R4", [(0.10, -0.15, 2.055), (0.125, -0.35, 1.975), (0.155, -0.46, 1.83), (0.145, -0.46, 1.69)], [0.072, 0.082, 0.060, 0.006], [0.026, 0.034, 0.026, 0.004]),
    ]
    for name, pts, w, d in bang_paths:
        lock(name, pts, w, d, bone="Head", tip_only=True, per_seg=8)

    # --- Ahoge (big curly sprout) ---
    ahoge_pts = [
        (0.01, 0.02, 2.04),
        (-0.035, 0.015, 2.17),
        (0.025, 0.01, 2.29),
        (0.155, 0.0, 2.35),
        (0.30, -0.005, 2.31),
        (0.355, -0.01, 2.215),
        (0.285, -0.005, 2.155),
        (0.235, 0.0, 2.185),
    ]
    lock(
        "Hair_Ahoge_呆毛",
        ahoge_pts,
        [0.060, 0.062, 0.056, 0.048, 0.036, 0.022, 0.009, 0.003],
        [0.035, 0.038, 0.034, 0.028, 0.022, 0.014, 0.006, 0.003],
        bone="Ahoge",
        tip_only=False,
        per_seg=8,
    )
    objs["ahoge"] = None

    # --- Maid headdress band + scalloped lace ruffles ---
    arc_center = Vector((0, 0.03, 1.68))
    rx, rz = 0.55, 0.475
    band_pts = []
    for i in range(25):
        theta = -1.28 + 2.56 * i / 24.0
        band_pts.append((rx * math.sin(theta), 0.03 + 0.01 * math.cos(theta), 1.68 + rz * math.cos(theta)))
    band_radii = []
    for i in range(25):
        edge = min(i, 24 - i) / 3.0
        factor = min(1.0, 0.45 + edge * 0.55)
        band_radii.append((0.040 * factor, 0.078 * factor))
    v, f, _ = loft(band_pts, band_radii, segments=12)
    build_mesh_object("Headpiece_Band_发带", v, f, M["lace"], C["hair"], rig=rig, weight_bone="Head")

    frill = MeshAssembler()
    n_scallops = 21
    for i in range(n_scallops):
        theta = -1.27 + 2.54 * i / (n_scallops - 1)
        radial = Vector((math.sin(theta), 0, math.cos(theta)))
        pos = Vector((rx * math.sin(theta), -0.025, 1.68 + rz * math.cos(theta))) + radial * 0.035
        scale = 1.0 if i % 2 == 0 else 0.88
        vv, ff, _ = ellipsoid(
            pos,
            (0.062 * scale, 0.032, 0.052 * scale),
            rot=(0, theta, 0),
            u=20,
            v=14,
        )
        frill.add((vv, ff, None))
    # second row slightly behind for soft layered lace
    for i in range(19):
        theta = -1.23 + 2.46 * i / 18.0
        radial = Vector((math.sin(theta), 0, math.cos(theta)))
        pos = Vector((rx * math.sin(theta), 0.050, 1.68 + rz * math.cos(theta))) + radial * 0.055
        vv, ff, _ = ellipsoid(
            pos,
            (0.055, 0.034, 0.040),
            rot=(0, theta, 0),
            u=18,
            v=12,
        )
        frill.add((vv, ff, None))
    fv, ff, _ = frill.build()
    build_mesh_object("Headpiece_Ruffle_蕾丝花边", fv, ff, M["lace"], C["hair"], rig=rig, weight_bone="Head")

    # --- Hair bow on the right side of the image (+X, character's left) ---
    bow_center = Vector((0.515, -0.235, 1.66))
    bow_parts = [
        ("LoopTop", (0.565, -0.238, 1.70), (0.078, 0.024, 0.044), (0, 0.38, 0)),
        ("LoopBottom", (0.475, -0.242, 1.642), (0.075, 0.023, 0.043), (0, 0.35, 0)),
    ]
    for suffix, center, radii, rot in bow_parts:
        v, f, _ = ellipsoid(center, radii, rot=rot, u=22, v=14)
        build_mesh_object(f"Hair_Bow_{suffix}_蝴蝶结", v, f, M["ribbon_blue"], C["hair"], rig=rig, weight_bone="Head")
    v, f, _ = ellipsoid(bow_center, (0.035, 0.030, 0.038), u=18, v=12)
    build_mesh_object("Hair_Bow_Knot_结", v, f, M["ribbon_light"], C["hair"], rig=rig, weight_bone="Head")
    v, f, _ = ellipsoid((0.515, -0.268, 1.66), (0.017, 0.012, 0.019), u=14, v=10)
    build_mesh_object("Hair_Bow_Gem_宝石", v, f, M["gem"], C["hair"], rig=rig, weight_bone="Head")
    for idx, (pts, w, d) in enumerate(
        [
            ([(0.49, -0.245, 1.625), (0.46, -0.242, 1.575), (0.43, -0.24, 1.535)], [0.032, 0.030, 0.006], [0.016, 0.013, 0.004]),
            ([(0.535, -0.245, 1.628), (0.565, -0.242, 1.58), (0.60, -0.24, 1.54)], [0.032, 0.030, 0.006], [0.016, 0.013, 0.004]),
        ]
    ):
        v, f, _ = loft(pts, list(zip(w, d)), segments=10, smooth_path=True, per_seg=5)
        build_mesh_object(f"Hair_Bow_Tail{idx+1}_飘带", v, f, M["ribbon_blue"], C["hair"], rig=rig, weight_bone="Head")

    return objs


def build_fins_and_tail(ctx):
    M = ctx["m"]
    C = ctx["c"]
    rig = ctx["rig"]

    # --- Whale fin ears ---
    for side, suffix, bone in ((1, "L", "EarFin_L"), (-1, "R", "EarFin_R")):
        s = side
        # blue top fin
        pts = [
            (s * 0.46, 0.0, 1.49),
            (s * 0.59, 0.01, 1.475),
            (s * 0.73, 0.035, 1.435),
            (s * 0.86, 0.065, 1.375),
        ]
        widths = [0.095, 0.105, 0.070, 0.004]
        depths = [0.030, 0.033, 0.022, 0.003]
        v, f, col = loft(
            pts,
            list(zip(widths, depths)),
            segments=14,
            smooth_path=True,
            per_seg=6,
            color_fn=lambda t: lerp_color(C_HAIR_MID, C_HAIR_TIP if t > 0.65 else C_HAIR_LIGHT, t),
        )
        build_mesh_object(f"EarFin_{suffix}_Blue_鲸鳍", v, f, M["hair"], C["tail"], rig=rig, weight_bone=bone, colors=col, recalc_normals=True)
        # pale/white underside
        white_pts = [
            (s * 0.48, -0.015, 1.445),
            (s * 0.60, -0.020, 1.415),
            (s * 0.72, -0.010, 1.375),
            (s * 0.78, 0.005, 1.35),
        ]
        white_widths = [0.060, 0.062, 0.040, 0.004]
        white_depths = [0.022, 0.024, 0.016, 0.003]
        v, f, _ = loft(
            white_pts,
            list(zip(white_widths, white_depths)),
            segments=12,
            smooth_path=True,
            per_seg=6,
        )
        build_mesh_object(f"EarFin_{suffix}_White_鲸鳍白边", v, f, M["fin_white"], C["tail"], rig=rig, weight_bone=bone)

    # --- Whale tail ---
    tail_body_pts = [
        (0.03, 0.20, 0.58),
        (0.18, 0.30, 0.535),
        (0.38, 0.40, 0.50),
        (0.56, 0.455, 0.53),
        (0.68, 0.415, 0.69),
    ]
    tail_radii = [(0.095, 0.085), (0.09, 0.078), (0.078, 0.068), (0.062, 0.058), (0.042, 0.042)]
    v, f, col = loft(
        tail_body_pts,
        tail_radii,
        segments=18,
        smooth_path=True,
        per_seg=7,
        color_fn=lambda t: lerp_color(C_HAIR_ROOT, C_HAIR_LIGHT, t),
    )
    build_mesh_object("Tail_Body_尾巴", v, f, M["hair"], C["tail"], rig=rig, weight_bone="Tail_01", colors=col)

    fluke = MeshAssembler()
    lobe_paths = [
        [(0.66, 0.43, 0.68), (0.57, 0.39, 0.80), (0.47, 0.35, 0.93), (0.37, 0.32, 1.04)],
        [(0.67, 0.43, 0.68), (0.78, 0.39, 0.81), (0.93, 0.35, 0.92), (1.08, 0.31, 0.97)],
    ]
    for lobe_pts in lobe_paths:
        lw = [0.036, 0.088, 0.078, 0.004]
        ld = [0.024, 0.030, 0.024, 0.004]
        vv, ff, cc = loft(
            lobe_pts,
            list(zip(lw, ld)),
            segments=14,
            smooth_path=True,
            per_seg=6,
            color_fn=lambda t: lerp_color(C_HAIR_MID, C_HAIR_TIP, t),
        )
        fluke.add((vv, ff, cc))
    fv, ff, fc = fluke.build()
    build_mesh_object("Tail_Fluke_尾鳍", fv, ff, M["hair"], C["tail"], rig=rig, weight_bone="Tail_Fin", colors=fc)


def build_outfit(ctx):
    M = ctx["m"]
    C = ctx["c"]
    rig = ctx["rig"]
    objs = {}

    # --- Dress bodice (navy) ---
    bodice_pts = [(0, 0, 0.92), (0, 0, 1.01), (0, 0, 1.10), (0, 0, 1.19), (0, 0, 1.255), (0, 0, 1.285)]
    bodice_radii = [(0.225, 0.178), (0.242, 0.187), (0.260, 0.195), (0.278, 0.202), (0.285, 0.200), (0.205, 0.165)]
    v, f, _ = loft(bodice_pts, bodice_radii, segments=26, smooth_path=True, per_seg=5)
    build_mesh_object("Dress_Bodice_连衣裙上身", v, f, M["navy"], C["outfit"], rig=rig, weight_bone="Spine")

    # --- White apron bib (front) ---
    bib_profile = [(1.255, 0.220, 0.175), (1.18, 0.275, 0.205), (1.08, 0.265, 0.200), (0.99, 0.238, 0.188), (0.955, 0.235, 0.188)]
    v, f, _ = cloth_panel(bib_profile, angle_half=0.56, u=20, rows=14, offset_x=0.006, offset_y=0.012)
    build_mesh_object(
        "Apron_Bib_围裙胸片",
        v,
        f,
        M["white"],
        C["outfit"],
        rig=rig,
        weight_bone="Chest",
        solidify=0.012,
        recalc_normals=True,
    )

    # bib side ruffles
    bib_ruffle = MeshAssembler()
    for side in (-1, 1):
        phi = side * 0.56
        for z, rx, ry in [(1.21, 0.272, 0.202), (1.15, 0.281, 0.206), (1.09, 0.274, 0.202), (1.03, 0.257, 0.195), (0.985, 0.244, 0.190)]:
            x = (rx + 0.010) * math.sin(phi)
            y = -(ry + 0.015) * math.cos(phi)
            vv, ff, _ = ellipsoid((x, y, z), (0.028, 0.024, 0.045), rot=(0, 0, side * 0.45), u=16, v=10)
            bib_ruffle.add((vv, ff, None))
    rv, rf, _ = bib_ruffle.build()
    build_mesh_object("Apron_Bib_Ruffle_胸片花边", rv, rf, M["lace"], C["outfit"], rig=rig, weight_bone="Chest")

    # bib buttons
    for idx, z in enumerate((1.085, 1.145, 1.205)):
        ry = 0.20 if z < 1.23 else 0.18
        v, f, _ = ellipsoid((0, -(ry + 0.028), z), (0.018, 0.011, 0.018), u=14, v=10)
        build_mesh_object(f"Apron_Bib_Button_{idx+1}_纽扣", v, f, M["gold"], C["outfit"], rig=rig, weight_bone="Chest")

    # --- Waist band ---
    v, f, _ = torus((0, 0, 0.955), 0.251, 0.199, 0.028, u=40, v=12)
    build_mesh_object("Apron_Waistband_腰带", v, f, M["white"], C["outfit"], rig=rig, weight_bone="Spine")

    # --- Navy skirt (bell) ---
    skirt_pts = [(0, 0, 0.955), (0, 0, 0.88), (0, 0, 0.79), (0, 0, 0.68), (0, 0, 0.57), (0, 0, 0.50)]
    skirt_radii = [(0.255, 0.202), (0.315, 0.248), (0.372, 0.292), (0.425, 0.333), (0.468, 0.368), (0.485, 0.383)]
    v, f, _ = loft(skirt_pts, skirt_radii, segments=34, smooth_path=True, per_seg=5)
    build_mesh_object("Skirt_Navy_裙摆", v, f, M["navy"], C["outfit"], rig=rig, weight_bone="Hips")

    # --- White petticoat ruffle around hem ---
    petticoat = MeshAssembler()
    for i in range(28):
        phi = 2.0 * math.pi * i / 28.0
        rx, ry = 0.482, 0.385
        x, y = rx * math.cos(phi), ry * math.sin(phi)
        vv, ff, _ = ellipsoid(
            (x, y, 0.468 + 0.008 * math.sin(i * 2.1)),
            (0.080, 0.052, 0.062),
            rot=(0, 0, phi - math.pi / 2),
            u=18,
            v=12,
        )
        petticoat.add((vv, ff, None))
    pv, pf, _ = petticoat.build()
    build_mesh_object("Skirt_Petticoat_Ruffle_裙摆衬裙花边", pv, pf, M["lace"], C["outfit"], rig=rig, weight_bone="Hips")

    # --- Gold trim rings on skirt ---
    for idx, (z, rx, ry, tube) in enumerate(((0.522, 0.474, 0.375, 0.011), (0.602, 0.453, 0.358, 0.0055))):
        v, f, _ = torus((0, 0, z), rx, ry, tube, u=44, v=8)
        build_mesh_object(f"Skirt_Gold_Trim_{idx+1}_金边", v, f, M["gold"], C["outfit"], rig=rig, weight_bone="Hips")

    # --- White apron front panel ---
    apron_profile = [(0.945, 0.265, 0.21), (0.86, 0.335, 0.266), (0.74, 0.397, 0.314), (0.61, 0.449, 0.354), (0.512, 0.480, 0.381)]
    v, f, _ = cloth_panel(apron_profile, angle_half=0.92, u=28, rows=18, offset_x=0.014, offset_y=0.014)
    build_mesh_object(
        "Apron_Skirt_围裙裙片",
        v,
        f,
        M["white"],
        C["outfit"],
        rig=rig,
        weight_bone="Hips",
        solidify=0.010,
        recalc_normals=True,
    )

    # apron scalloped border: bottom + sides
    apron_ruffle = MeshAssembler()

    def apron_radius_at(z):
        prof = apron_profile
        # linear interpolation top->bottom (z descending)
        for idx in range(len(prof) - 1):
            z0, rx0, ry0 = prof[idx]
            z1, rx1, ry1 = prof[idx + 1]
            if z1 <= z <= z0:
                t = (z0 - z) / (z0 - z1)
                return lerp(rx0, rx1, t), lerp(ry0, ry1, t)
        return prof[-1][1], prof[-1][2]

    bottom_z = 0.512
    brx, bry = apron_radius_at(bottom_z)
    for i in range(17):
        phi = -0.95 + 1.90 * i / 16.0
        x = (brx + 0.018) * math.sin(phi)
        y = -(bry + 0.018) * math.cos(phi)
        vv, ff, _ = ellipsoid((x, y, bottom_z - 0.012), (0.054, 0.038, 0.044), rot=(0, 0, phi), u=16, v=10)
        apron_ruffle.add((vv, ff, None))
    for side in (-1, 1):
        phi = side * 0.94
        for k in range(7):
            z = 0.55 + k * 0.055
            arx, ary = apron_radius_at(z)
            x = (arx + 0.014) * math.sin(phi)
            y = -(ary + 0.014) * math.cos(phi)
            vv, ff, _ = ellipsoid((x, y, z), (0.026, 0.030, 0.040), rot=(0, 0, side * 0.5), u=14, v=10)
            apron_ruffle.add((vv, ff, None))
    arv, arf, _ = apron_ruffle.build()
    build_mesh_object("Apron_Ruffle_围裙花边", arv, arf, M["lace"], C["outfit"], rig=rig, weight_bone="Hips")

    # --- Whale emblem on apron ---
    whale_y = -0.345
    whale = MeshAssembler()
    whale.add(ellipsoid((-0.010, whale_y, 0.725), (0.082, 0.012, 0.050), rot=(0, -0.08, 0), u=24, v=16))
    # tail lobes
    whale.add(ellipsoid((0.072, whale_y + 0.004, 0.758), (0.034, 0.010, 0.018), rot=(0, -0.55, 0), u=18, v=12))
    whale.add(ellipsoid((0.076, whale_y + 0.004, 0.790), (0.030, 0.010, 0.016), rot=(0, 0.42, 0), u=18, v=12))
    # small fin
    whale.add(ellipsoid((-0.010, whale_y - 0.004, 0.690), (0.035, 0.009, 0.014), rot=(0, 0.5, 0), u=16, v=10))
    wv, wf, _ = whale.build()
    build_mesh_object("Apron_Whale_Body_围裙鲸鱼", wv, wf, M["whale_blue"], C["outfit"], rig=rig, weight_bone="Hips")

    white = MeshAssembler()
    white.add(ellipsoid((-0.016, whale_y - 0.010, 0.703), (0.050, 0.006, 0.023), rot=(0, -0.06, 0), u=20, v=12))
    white.add(ellipsoid((-0.045, whale_y - 0.012, 0.742), (0.008, 0.004, 0.008), u=12, v=8))
    wwv, wwf, _ = white.build()
    build_mesh_object("Apron_Whale_White_鲸鱼白肚", wwv, wwf, M["whale_white"], C["outfit"], rig=rig, weight_bone="Hips")

    spout = MeshAssembler()
    for dx, dz, rad in [(-0.020, 0.810, 0.010), (0.015, 0.832, 0.011), (0.050, 0.814, 0.009)]:
        spout.add(ellipsoid((dx, whale_y, dz), (rad, 0.006, rad), u=12, v=8))
    sv, sf, _ = spout.build()
    build_mesh_object("Apron_Whale_Spout_鲸鱼水花", sv, sf, M["spout"], C["outfit"], rig=rig, weight_bone="Hips")

    # --- White collar ---
    v, f, _ = torus((0, 0.01, 1.275), 0.205, 0.165, 0.026, u=36, v=10)
    build_mesh_object("Collar_Band_领圈", v, f, M["white"], C["outfit"], rig=rig, weight_bone="Chest")
    for side, suffix in ((1, "L"), (-1, "R")):
        v, f, _ = ellipsoid(
            (side * 0.112, -0.192, 1.245),
            (0.105, 0.052, 0.040),
            rot=(0, 0, side * 0.32),
            u=22,
            v=12,
        )
        build_mesh_object(f"Collar_Flap_{suffix}_领片", v, f, M["white"], C["outfit"], rig=rig, weight_bone="Chest")

    # --- Navy collar bow + blue gem ---
    for side, suffix in ((1, "L"), (-1, "R")):
        v, f, _ = ellipsoid(
            (side * 0.078, -0.236, 1.247),
            (0.080, 0.026, 0.050),
            rot=(0, side * 0.26, 0),
            u=22,
            v=12,
        )
        build_mesh_object(f"Collar_Bow_{suffix}_领结", v, f, M["ribbon_navy"], C["outfit"], rig=rig, weight_bone="Chest")
        tail_pts = [(side * 0.035, -0.228, 1.225), (side * 0.055, -0.232, 1.165), (side * 0.070, -0.225, 1.115)]
        v, f, _ = loft(tail_pts, [(0.030, 0.014), (0.036, 0.014), (0.006, 0.004)], segments=10, smooth_path=True, per_seg=5)
        build_mesh_object(f"Collar_Bow_{suffix}_Tail_领结飘带", v, f, M["ribbon_navy"], C["outfit"], rig=rig, weight_bone="Chest")
    v, f, _ = ellipsoid((0, -0.242, 1.247), (0.034, 0.026, 0.038), u=18, v=12)
    build_mesh_object("Collar_Bow_Knot_领结结", v, f, M["ribbon_navy"], C["outfit"], rig=rig, weight_bone="Chest")
    v, f, _ = ellipsoid((0, -0.268, 1.252), (0.025, 0.016, 0.027), u=18, v=12)
    build_mesh_object("Collar_Gem_蓝宝石", v, f, M["gem"], C["outfit"], rig=rig, weight_bone="Chest")

    # --- Sleeves, cuffs and hands ---
    for side, suffix in ((1, "L"), (-1, "R")):
        upper_bone = f"UpperArm_{suffix}"
        forearm_bone = f"Forearm_{suffix}"
        hand_bone = f"Hand_{suffix}"
        # shoulder puff + upper sleeve
        upper = MeshAssembler()
        upper.add(
            ellipsoid(
                (side * 0.285, -0.005, 1.195),
                (0.105, 0.100, 0.095),
                rot=(0, side * 0.18, 0),
                u=24,
                v=16,
            )
        )
        upper_pts = [(side * 0.295, -0.005, 1.18), (side * 0.345, -0.005, 1.07), (side * 0.395, -0.005, 0.965)]
        upper.add(loft(upper_pts, [(0.085, 0.085), (0.082, 0.082), (0.070, 0.070)], segments=18, smooth_path=True, per_seg=5))
        uv, uf, _ = upper.build()
        build_mesh_object(f"Sleeve_Upper_{suffix}_上袖", uv, uf, M["navy"], C["outfit"], rig=rig, weight_bone=upper_bone)

        # forearm sleeve (slightly flared cuff end)
        fore_pts = [(side * 0.398, -0.005, 0.97), (side * 0.425, -0.008, 0.885), (side * 0.455, -0.010, 0.79)]
        fore = loft(fore_pts, [(0.072, 0.072), (0.067, 0.067), (0.078, 0.078)], segments=18, smooth_path=True, per_seg=5)
        fv, ff, _ = fore
        build_mesh_object(f"Sleeve_Forearm_{suffix}_下袖", fv, ff, M["navy"], C["outfit"], rig=rig, weight_bone=forearm_bone)

        # white ruffled cuff at wrist
        cuff = MeshAssembler()
        cuff_center = Vector((side * 0.457, -0.010, 0.785))
        cuff.add(torus(cuff_center, 0.080, 0.080, 0.022, u=28, v=10, rot=(0, side * 0.25, 0)))
        for k in range(10):
            ang = 2.0 * math.pi * k / 10.0
            lx = math.cos(ang) * 0.083
            ly = math.sin(ang) * 0.083
            pos = cuff_center + Vector((lx * math.cos(side * 0.25), ly, lx * math.sin(side * 0.25) - 0.005))
            vv, ff, _ = ellipsoid(pos, (0.030, 0.030, 0.038), rot=(0, side * 0.25, 0), u=14, v=10)
            cuff.add((vv, ff, None))
        cv, cf, _ = cuff.build()
        build_mesh_object(f"Sleeve_Cuff_{suffix}_袖口花边", cv, cf, M["lace"], C["outfit"], rig=rig, weight_bone=forearm_bone)

        # hand + thumb
        hand = MeshAssembler()
        hand.add(ellipsoid((side * 0.468, -0.015, 0.708), (0.056, 0.058, 0.070), u=22, v=14))
        hand.add(ellipsoid((side * 0.425, -0.035, 0.712), (0.028, 0.032, 0.038), rot=(0, side * 0.4, 0), u=16, v=10))
        hv, hf, _ = hand.build()
        build_mesh_object(f"Hand_{suffix}_手", hv, hf, M["skin"], C["outfit"], rig=rig, weight_bone=hand_bone)

    # --- White socks / legs ---
    for side, suffix in ((1, "L"), (-1, "R")):
        leg_pts = [(side * 0.145, 0.0, 0.48), (side * 0.145, 0.0, 0.32), (side * 0.145, -0.005, 0.16), (side * 0.145, -0.008, 0.095)]
        leg_radii = [(0.078, 0.078), (0.066, 0.068), (0.058, 0.060), (0.055, 0.058)]
        v, f, _ = loft(leg_pts, leg_radii, segments=20, smooth_path=True, per_seg=5)
        build_mesh_object(f"Leg_Sock_{suffix}_白袜", v, f, M["sock"], C["outfit"], rig=rig, weight_bone=f"Leg_{suffix}")

    # --- Navy Mary Jane shoes ---
    for side, suffix in ((1, "L"), (-1, "R")):
        shoe = MeshAssembler()
        shoe.add(
            ellipsoid(
                (side * 0.145, -0.062, 0.082),
                (0.084, 0.135, 0.060),
                rot=(0, 0, side * 0.04),
                u=28,
                v=16,
            )
        )
        # strap across instep (thin band)
        strap_pts = [
            (side * 0.145 - 0.078, -0.062, 0.116),
            (side * 0.145, -0.092, 0.136),
            (side * 0.145 + 0.078, -0.062, 0.116),
        ]
        shoe.add(loft(strap_pts, [(0.012, 0.016), (0.013, 0.018), (0.012, 0.016)], segments=10, smooth_path=True, per_seg=5))
        sv, sf, _ = shoe.build()
        build_mesh_object(f"Shoe_{suffix}_皮鞋", sv, sf, M["shoe"], C["outfit"], rig=rig, weight_bone=f"Foot_{suffix}")
        # sole
        v, f, _ = ellipsoid((side * 0.145, -0.058, 0.027), (0.090, 0.142, 0.026), u=28, v=12)
        build_mesh_object(f"Shoe_{suffix}_Sole_鞋底", v, f, M["sole"], C["outfit"], rig=rig, weight_bone=f"Foot_{suffix}")
        # small gold buckle on outer side
        v, f, _ = ellipsoid((side * 0.226, -0.088, 0.118), (0.014, 0.018, 0.016), u=14, v=10)
        build_mesh_object(f"Shoe_{suffix}_Button_鞋扣", v, f, M["gold"], C["outfit"], rig=rig, weight_bone=f"Foot_{suffix}")

    return objs


# ---------------------------------------------------------------------------
# Studio, references, render
# ---------------------------------------------------------------------------

def setup_world_and_render(scene):
    world = bpy.data.worlds.new("DaFeiYu_Studio_World")
    world.use_nodes = True
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = color3(hex_rgb("#e8f2fc"))
        bg.inputs["Strength"].default_value = 1.15
    scene.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "OPTIX"
        prefs.get_devices()
        gpu_found = False
        for device in prefs.devices:
            device.use = device.type in ("OPTIX", "CUDA") and device.name != "CPU"
            if device.use:
                gpu_found = True
        scene.cycles.device = "GPU" if gpu_found else "CPU"
    except Exception as exc:
        print("Cycles GPU setup fallback:", exc)
        try:
            scene.cycles.device = "CPU"
        except Exception:
            pass
    try:
        scene.cycles.samples = 48
        scene.cycles.use_denoising = True
        scene.cycles.max_bounces = 4
        scene.cycles.diffuse_bounces = 2
        scene.cycles.glossy_bounces = 3
        scene.cycles.transmission_bounces = 2
    except Exception as exc:
        print("cycles settings:", exc)
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        try:
            scene.view_settings.view_transform = "Standard"
        except Exception:
            pass
    scene.render.fps = 24


def look_at(obj, target):
    target_v = Vector(target)
    direction = target_v - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def build_studio(ctx):
    C = ctx["c"]
    M = ctx["m"]
    scene = ctx["scene"]

    # backdrop floor
    mat_floor = make_material("MAT_Studio_Floor", "#e4eef9", roughness=0.94)
    v, f, _ = flat_grid_plane(size=70.0, z=-0.005)
    floor = build_mesh_object(
        "Studio_Backdrop_背景地面",
        v,
        f,
        mat_floor,
        C["studio"],
        smooth=False,
        origin=None,
        recalc_normals=False,
    )

    # Far backdrop walls behind the front and back camera positions (soft matte pastel)
    mat_wall = make_material(
        "MAT_Studio_Wall",
        "#e8f2fc",
        roughness=0.96,
        emission_hex="#e8f2fc",
        emission_strength=0.18,
    )
    for wall_name, wall_y in (
        ("Studio_Backdrop_Wall_Back", 9.0),
        ("Studio_Backdrop_Wall_Front", -9.0),
    ):
        wall_verts = [(-30.0, wall_y, -0.005), (30.0, wall_y, -0.005), (30.0, wall_y, 18.0), (-30.0, wall_y, 18.0)]
        wall_faces = [(0, 1, 2, 3)]
        build_mesh_object(
            wall_name,
            wall_verts,
            wall_faces,
            mat_wall,
            C["studio"],
            smooth=False,
            origin=None,
            recalc_normals=False,
        )

    # area lights
    def add_area(name, loc, energy, size, color_hex, target=(0, 0, 1.15)):
        data = bpy.data.lights.new(name, type="AREA")
        data.energy = energy
        data.shape = "DISK"
        data.size = size
        data.color = hex_rgb(color_hex)[:3]
        obj = bpy.data.objects.new(name, data)
        obj.location = loc
        C["studio"].objects.link(obj)
        look_at(obj, target)
        return obj

    add_area("Light_Key_主光", (-3.0, -4.4, 4.2), 560, 4.0, "#fff4e8")
    add_area("Light_Fill_辅光", (3.4, -3.0, 2.5), 220, 3.6, "#dcecff")
    add_area("Light_Rim_轮廓光", (1.4, 3.8, 3.6), 460, 3.0, "#cfe6ff")
    add_area("Light_Top_顶光", (0.0, 0.2, 4.8), 160, 3.0, "#ffffff")

    # cameras
    def add_camera(name, loc, target, lens=68.0, ortho_scale=None):
        data = bpy.data.cameras.new(name)
        if ortho_scale:
            data.type = "ORTHO"
            data.ortho_scale = ortho_scale
        else:
            data.type = "PERSP"
            data.lens = lens
        obj = bpy.data.objects.new(name, data)
        obj.location = loc
        C["studio"].objects.link(obj)
        look_at(obj, target)
        return obj

    cams = {
        "front": add_camera("Cam_Front_正面", (0, -6.7, 1.38), (0, 0, 1.18), lens=70),
        "three_quarter": add_camera("Cam_ThreeQuarter_四分之三", (-3.75, -5.55, 1.85), (0.02, 0.02, 1.18), lens=72),
        "three_quarter_right": add_camera("Cam_ThreeQuarterRight_右四分之三", (3.8, -5.5, 1.8), (0.02, 0.03, 1.16), lens=72),
        "back": add_camera("Cam_Back_背面", (0, 6.8, 1.45), (0, 0.05, 1.18), lens=70),
    }
    scene.camera = cams["three_quarter"]
    return cams


def build_references(ctx):
    C = ctx["c"]
    for name, file_path, loc, size in [
        ("Reference_Regular_立绘参考", REF_REGULAR, (2.65, 1.2, 1.25), 2.2),
        ("Reference_Avatar_头像参考", REF_AVATAR, (2.65, 1.2, 3.35), 2.0),
    ]:
        if not file_path.exists():
            continue
        try:
            img = bpy.data.images.load(str(file_path), check_existing=True)
            img.pack()
            obj = bpy.data.objects.new(name, None)
            obj.empty_display_type = "IMAGE"
            obj.data = img
            obj.empty_display_size = size
            obj.location = loc
            obj.rotation_euler = (math.radians(90), 0, math.radians(-18))
            obj.hide_render = True
            obj.hide_viewport = True
            C["refs"].objects.link(obj)
        except Exception as exc:
            print("reference load failed:", name, exc)


def render_previews(scene, cams, preview_dir):
    preview_dir = Path(preview_dir)
    preview_dir.mkdir(parents=True, exist_ok=True)
    outputs = []
    for key, filename in [
        ("front", "preview_front.png"),
        ("three_quarter", "preview_three_quarter.png"),
        ("back", "preview_back.png"),
    ]:
        cam = cams.get(key)
        if cam is None:
            continue
        scene.camera = cam
        scene.render.filepath = str(preview_dir / filename)
        bpy.ops.render.render(write_still=True)
        outputs.append(str(preview_dir / filename))
    # leave the blend opening on the nicer three-quarter camera
    scene.camera = cams.get("three_quarter") or scene.camera
    return outputs


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def add_readme_text():
    text = bpy.data.texts.new("README_使用说明")
    text.write(
        "大肥鱼 DaFeiYu · 可编辑 3D 角色\n"
        "================================\n"
        "参考：bot/assets/big-blue-fish/regular.png、bot/assets/avatar.png、bot/persona/dafeiyu.md\n\n"
        "集合说明：\n"
        "  00_Root_Rig_根骨骼：DaFeiYu_Root 空物体 + Rig_DaFeiYu 骨架（可摆姿势）\n"
        "  01_Head_Face_头部：头、眼睛分层、睫毛、眉毛、腮红、嘴\n"
        "  02_Hair_头发：发顶、后发、刘海、侧发、呆毛、女仆蕾丝发带、蓝色蝴蝶结\n"
        "  03_Outfit_服装：深蓝女仆裙、白围裙胸片/裙片、花边、鲸鱼徽章、领结蓝宝石、袖子、白袜与皮鞋\n"
        "  04_Tail_Fins_尾巴鱼鳍：鲸鳍耳、鲸鱼尾巴与尾鳍\n"
        "  05_References_参考图：已打包的参考图（默认隐藏，不参与渲染）\n"
        "  06_Studio_灯光相机：摄影棚地面/背景、四盏面光、正面/四分之三/背面相机\n\n"
        "编辑提示：\n"
        "  - 所有部件都是独立命名的网格对象，可直接 Tab 进入编辑模式修改，或调整修改器（Solidify/Armature）\n"
        "  - 材质按用途命名：MAT_Hair_Gradient、MAT_Iris_Gradient、MAT_Maid_Dress_Navy、MAT_Gold_Trim 等\n"
        "  - 骨架 Rig_DaFeiYu 使用刚性权重：头部/头发/呆毛/发侧/鲸鳍耳/手臂/腿/脚/尾巴可分别摆姿；\n"
        "    0 帧为默认站姿，可按姿态模式旋转骨骼后 K 帧\n"
        "  - 这套模型由 scripts/blender/build_dafeiyu_3d.py 程序化生成，修改脚本后可重建\n"
        "  - 角色设定源自仓库既有大肥鱼人设与 Bai-Cute/big-blue-fish-desktop-pet 参考（MITNC-1.0）；\n"
        "    第三方许可与署名见仓库 CREDITS.md 与 bot/assets/big-blue-fish/README.md。\n"
    )


def main():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT))
    parser.add_argument("--preview-dir", default=str(DEFAULT_PREVIEW_DIR))
    parser.add_argument("--no-render", action="store_true")
    args = parser.parse_args(argv)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    try:
        bpy.context.preferences.filepaths.save_version = 0
    except Exception:
        pass
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0

    cols = make_collections()
    mats = create_materials()

    root = bpy.data.objects.new("DaFeiYu_Root_角色根", None)
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = 0.3
    root["asset"] = "大肥鱼 / DaFeiYu"
    root["version"] = "1.0"
    root["reference"] = "bot/assets/big-blue-fish/regular.png; bot/assets/avatar.png; bot/persona/dafeiyu.md"
    root["license_note"] = "Character reference assets follow project terms (see CREDITS.md / bot/assets/big-blue-fish/README.md)."
    root["rebuild_script"] = "scripts/blender/build_dafeiyu_3d.py"
    cols["root"].objects.link(root)

    rig = create_armature(cols["root"], root)

    ctx = {"scene": scene, "m": mats, "c": cols, "rig": rig, "root": root}

    build_head(ctx)
    build_hair(ctx)
    build_fins_and_tail(ctx)
    build_outfit(ctx)

    setup_world_and_render(scene)
    cams = build_studio(ctx)
    build_references(ctx)
    add_readme_text()

    # Set better viewport defaults for opening the file
    try:
        for area in bpy.context.screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.shading.type = "MATERIAL"
                space.overlay.show_floor = True
    except Exception:
        pass

    out_path = Path(args.output)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(out_path), compress=True)
    print(f"[build_dafeiyu_3d] saved: {out_path}")

    if not args.no_render:
        outputs = render_previews(scene, cams, args.preview_dir)
        print("[build_dafeiyu_3d] previews:", outputs)
        # save again so the file opens on the final camera/settings
        bpy.ops.wm.save_as_mainfile(filepath=str(out_path), compress=True)

    total_objects = len([o for o in bpy.data.objects if o.type == "MESH"])
    print(
        f"[build_dafeiyu_3d] done: {total_objects} mesh objects, "
        f"{len(bpy.data.materials)} materials, {len(bpy.data.armatures)} armature"
    )


if __name__ == "__main__":
    main()
