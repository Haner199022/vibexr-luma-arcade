"""
《重屏灯匣 · LUMINA SCREEN》Blender 5.2.0 LTS Cycles METAL 3A Sculpt & Multi-Material Bake Pipeline (V2 Master Art Pass)
Fixes & Upgrades from Studio V1 Inspection:
  - True Linear-RGB calibrated Song Zitan Rosewood (deep warm mahogany lacquer, zero pale washout)
  - Rich Imperial Gilded Bronze (deep burnished gold, Metallic=0.0 bake -> 0.84/0.26 export)
  - Vivid Wang Ximeng Blue-Green Mineral Mountains (ochre -> malachite -> azurite + mud-gold ridges)
  - Open lower viewing arches on all 3 screens so Bridge, Double-Eave Pavilion & Peaks shine unobstructed
  - Sweeping curved Song flying-eave corners & refined openwork lotus lantern crown
  - Elevated front gilded lotus optical emitter (Y_b=-1.24, Z=2.30) aligned through all 3 screen gates to Xuanhe Cinnabar Seal (Y_b=+1.24, Z=1.72)
"""

import fcntl
import math
import random
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

PROJ_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/lumina-screen-xr")
GLB_DIR = PROJ_DIR / "assets" / "glb"
ART_DIR = PROJ_DIR / "test-artifacts"
LOCK_FILE = Path("/tmp/blender_metal_bake.lock")

GLB_DIR.mkdir(parents=True, exist_ok=True)
ART_DIR.mkdir(parents=True, exist_ok=True)


def reset_scene(samples=24):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        has_gpu = False
        for d in prefs.devices:
            if d.type == "METAL":
                d.use = True
                has_gpu = True
            else:
                d.use = False
        scene.cycles.device = "GPU" if has_gpu else "CPU"
    except Exception:
        scene.cycles.device = "CPU"

    world = bpy.data.worlds.new("BakeWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        bg.inputs["Strength"].default_value = 1.0
    return scene


def ensure_smart_uv(obj, margin=0.014):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def add_bevel(obj, width=0.016, segments=1):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(30)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True


def set_smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), rotation=(0, 0, 0), smooth=False):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    if smooth:
        set_smooth(obj)
    return obj


def make_box(name, size_xyz, mat, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, taper_top=(1.0, 1.0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size_xyz, verts=bm.verts)
    if taper_top != (1.0, 1.0):
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= taper_top[0]
                v.co.y *= taper_top[1]
    o = create_mesh_obj(name, bm, mat, location=loc, rotation=rot)
    if bevel > 0:
        add_bevel(o, bevel, 1)
    return o


def make_cyl(name, r1, r2, depth, segs, mat, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
    o = create_mesh_obj(name, bm, mat, location=loc, rotation=rot, smooth=smooth)
    if bevel > 0:
        add_bevel(o, bevel, 1)
    return o


def make_ring_frame(name, r_in, r_out, thickness_y, segs, mat, loc=(0, 0, 0), rot=(0, 0, 0), ang_start=0.0, ang_end=math.tau, closed=True):
    bm = bmesh.new()
    hy = thickness_y * 0.5
    count = segs if closed else segs + 1
    ring_fi, ring_fo, ring_bi, ring_bo = [], [], [], []
    for i in range(count):
        t = i / segs
        a = ang_start + (ang_end - ang_start) * t
        ca, sa = math.cos(a), math.sin(a)
        ring_fi.append(bm.verts.new((ca * r_in, -hy, sa * r_in)))
        ring_fo.append(bm.verts.new((ca * r_out, -hy, sa * r_out)))
        ring_bi.append(bm.verts.new((ca * r_in, hy, sa * r_in)))
        ring_bo.append(bm.verts.new((ca * r_out, hy, sa * r_out)))

    for i in range(segs):
        n = (i + 1) % count
        bm.faces.new((ring_fi[i], ring_fo[i], ring_fo[n], ring_fi[n]))
        bm.faces.new((ring_bo[i], ring_bi[i], ring_bi[n], ring_bo[n]))
        bm.faces.new((ring_fo[i], ring_bo[i], ring_bo[n], ring_fo[n]))
        bm.faces.new((ring_bi[i], ring_fi[i], ring_fi[n], ring_bi[n]))

    if not closed:
        bm.faces.new((ring_bi[0], ring_bo[0], ring_fo[0], ring_fi[0]))
        bm.faces.new((ring_fi[-1], ring_fo[-1], ring_bo[-1], ring_bi[-1]))

    return create_mesh_obj(name, bm, mat, location=loc, rotation=rot, smooth=True)


def make_curved_song_roof(name, width, depth, height, eave_curl, mat, loc=(0, 0, 0)):
    """Sculpts a genuine concave sweeping Song-dynasty hipped/gabled pagoda roof with upturned corner wings."""
    bm = bmesh.new()
    nx, ny = 8, 4
    top_grid = []
    bot_grid = []
    for iy in range(ny + 1):
        v = (iy / ny) * 2.0 - 1.0  # -1..1
        t_row, b_row = [], []
        for ix in range(nx + 1):
            u = (ix / nx) * 2.0 - 1.0  # -1..1
            x = u * width * 0.5
            y = v * depth * 0.5
            # Distance from center ridge (ridge runs along X from -0.35 to +0.35)
            du = max(0.0, abs(u) - 0.36) / 0.64
            dv = abs(v)
            dist = max(du, dv)
            # Classic Song concave catenary slope + dramatic corner curl up
            z_slope = height * ((1.0 - dist) ** 1.45)
            corner_boost = eave_curl * (abs(u) ** 2.6) * (abs(v) ** 1.6 + 0.35)
            z = z_slope + corner_boost
            t_row.append(bm.verts.new((x, y, z)))
            b_row.append(bm.verts.new((x * 0.96, y * 0.94, z - 0.045)))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    for iy in range(ny):
        for ix in range(nx):
            bm.faces.new((top_grid[iy][ix], top_grid[iy][ix + 1], top_grid[iy + 1][ix + 1], top_grid[iy + 1][ix]))
            bm.faces.new((bot_grid[iy + 1][ix], bot_grid[iy + 1][ix + 1], bot_grid[iy][ix + 1], bot_grid[iy][ix]))
    # Rim skirts
    for ix in range(nx):
        bm.faces.new((bot_grid[0][ix], bot_grid[0][ix + 1], top_grid[0][ix + 1], top_grid[0][ix]))
        bm.faces.new((top_grid[ny][ix], top_grid[ny][ix + 1], bot_grid[ny][ix + 1], bot_grid[ny][ix]))
    for iy in range(ny):
        bm.faces.new((top_grid[iy][0], top_grid[iy + 1][0], bot_grid[iy + 1][0], bot_grid[iy][0]))
        bm.faces.new((bot_grid[iy][nx], bot_grid[iy + 1][nx], top_grid[iy + 1][nx], top_grid[iy][nx]))

    return create_mesh_obj(name, bm, mat, location=loc, smooth=True)


def join_parts(parts, name, apply_xform=True):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    if apply_xform:
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


# ==============================================================================
# LINEAR-RGB CALIBRATED SONG DYNASTY PROCEDURAL SOURCE MATERIALS
# (Remember: Blender shader colors are Linear RGB; 0.04 Linear ≈ 0.23 sRGB!)
# ==============================================================================
def make_rosewood_src(name="Src_Rosewood"):
    """Authentic imperial Song Zitan rosewood: deep burgundy-mahogany wood grain + warm rubbed lacquer edges."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (2.0, 2.0, 7.5)
    nt.links.new(tc.outputs["Object"], mapping.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.6
    noise.inputs["Detail"].default_value = 7.0
    noise.inputs["Roughness"].default_value = 0.62
    noise.inputs["Distortion"].default_value = 1.6
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    # Deep Zitan rosewood in Linear RGB (warm dark mahogany, NOT washed-out beige & NOT dead black!)
    ramp_w = nt.nodes.new("ShaderNodeValToRGB")
    ramp_w.color_ramp.elements[0].position = 0.25
    ramp_w.color_ramp.elements[0].color = (0.042, 0.012, 0.008, 1.0)
    ramp_w.color_ramp.elements[1].position = 0.78
    ramp_w.color_ramp.elements[1].color = (0.118, 0.032, 0.016, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp_w.inputs["Fac"])

    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.505
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.585
    ramp_p.color_ramp.elements[1].color = (0.76, 0.76, 0.76, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix_e = nt.nodes.new("ShaderNodeMix")
    mix_e.data_type = "RGBA"
    mix_e.blend_type = "MIX"
    nt.links.new(ramp_p.outputs["Color"], mix_e.inputs["Factor"])
    nt.links.new(ramp_w.outputs["Color"], mix_e.inputs["A"])
    mix_e.inputs["B"].default_value = (0.26, 0.085, 0.036, 1.0)
    nt.links.new(mix_e.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.28
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.68
    return mat


def make_gilded_bronze_src(name="Src_GildedBronze", dark=(0.44, 0.21, 0.025), bright=(0.88, 0.54, 0.075), edge=(1.0, 0.80, 0.24)):
    """Rich burnished Imperial Song Gilded Bronze. Metallic=0.0 during bake, restored to 0.84 after bake!"""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 11.0
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.58
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp_m = nt.nodes.new("ShaderNodeValToRGB")
    ramp_m.color_ramp.elements[0].position = 0.25
    ramp_m.color_ramp.elements[0].color = (*dark, 1.0)
    ramp_m.color_ramp.elements[1].position = 0.75
    ramp_m.color_ramp.elements[1].color = (*bright, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp_m.inputs["Fac"])

    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.51
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.59
    ramp_p.color_ramp.elements[1].color = (0.85, 0.85, 0.85, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix_w = nt.nodes.new("ShaderNodeMix")
    mix_w.data_type = "RGBA"
    mix_w.blend_type = "MIX"
    nt.links.new(ramp_p.outputs["Color"], mix_w.inputs["Factor"])
    nt.links.new(ramp_m.outputs["Color"], mix_w.inputs["A"])
    mix_w.inputs["B"].default_value = (*edge, 1.0)
    nt.links.new(mix_w.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.20
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.26
    return mat


def make_mineral_src(name, col_a, col_b, edge_col, scale=5.0, bump_str=0.36, rough=0.72):
    """Linear-calibrated Song mineral pigment / stone / lacquer / roof tile matte PBR source."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 7.0
    noise.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.24
    ramp.color_ramp.elements[0].color = (*col_a, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (*col_b, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])

    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.51
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.59
    ramp_p.color_ramp.elements[1].color = (0.72, 0.72, 0.72, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MIX"
    nt.links.new(ramp_p.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = (*edge_col, 1.0)
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_str
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = rough
    return mat


def make_bluegreen_mountain_src(name="Src_SongBlueGreen"):
    """Vivid Wang Ximeng 'A Thousand Li of Rivers & Mountains' Linear-RGB mineral gradient:
    warm ochre foothills -> intense malachite green -> deep azurite sapphire peaks + mud-gold ridge ink."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 6.0
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.68
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    m_add = nt.nodes.new("ShaderNodeMath")
    m_add.operation = "MULTIPLY_ADD"
    m_add.inputs[1].default_value = 0.20
    nt.links.new(noise.outputs["Fac"], m_add.inputs[0])
    nt.links.new(sep.outputs["Z"], m_add.inputs[2])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.elements[0].position = 0.12
    cr.elements[0].color = (0.32, 0.14, 0.04, 1.0)    # Rich warm ochre mineral base
    e1 = cr.elements.new(0.42)
    e1.color = (0.025, 0.34, 0.19, 1.0)               # Intense Song malachite green
    cr.elements[2].position = 0.80
    cr.elements[2].color = (0.018, 0.12, 0.38, 1.0)   # Deep mineral azurite summit
    nt.links.new(m_add.outputs["Value"], ramp.inputs["Fac"])

    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.515
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.585
    ramp_p.color_ramp.elements[1].color = (0.86, 0.86, 0.86, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MIX"
    nt.links.new(ramp_p.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = (0.86, 0.56, 0.11, 1.0)  # Gold-leaf ridge outline
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.52
    bump.inputs["Distance"].default_value = 0.04
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.78
    return mat


def make_emissive_mat(name, base_col, em_col, strength=2.0, roughness=0.34):
    """Warm amber / jade / cinnabar Song emissive calibrated so AgX & ACES glow richly without washing white."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_col, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Emission Color"].default_value = (*em_col, 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def bake_material_slot(obj, prefix, diff_res, norm_res, ao_strength, out_metallic, out_roughness, norm_strength=0.85, gain=1.02):
    ensure_smart_uv(obj, margin=0.015)

    img_diff = bpy.data.images.new(f"{prefix}_diff", width=diff_res, height=diff_res, alpha=False)
    img_ao = bpy.data.images.new(f"{prefix}_ao", width=diff_res, height=diff_res, alpha=False)
    img_norm = bpy.data.images.new(f"{prefix}_norm", width=norm_res, height=norm_res, alpha=False)
    img_norm.colorspace_settings.name = "Non-Color"

    bake_nodes = []
    for mat in obj.data.materials:
        if not mat or not mat.node_tree:
            continue
        nt = mat.node_tree
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = img_diff
        nt.nodes.active = tn
        bake_nodes.append((nt, tn))

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.context.scene.render.bake.margin = 8

    # 1. Diffuse Color
    bpy.context.scene.cycles.bake_type = "DIFFUSE"
    bpy.context.scene.render.bake.use_pass_direct = False
    bpy.context.scene.render.bake.use_pass_indirect = False
    bpy.context.scene.render.bake.use_pass_color = True
    bpy.ops.object.bake(type="DIFFUSE")

    # 2. Ambient Occlusion
    for nt, tn in bake_nodes:
        tn.image = img_ao
        nt.nodes.active = tn
    bpy.context.scene.cycles.bake_type = "AO"
    bpy.ops.object.bake(type="AO")

    # 3. Normal
    for nt, tn in bake_nodes:
        tn.image = img_norm
        nt.nodes.active = tn
    bpy.context.scene.cycles.bake_type = "NORMAL"
    bpy.context.scene.render.bake.normal_space = "TANGENT"
    bpy.ops.object.bake(type="NORMAL")

    d_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    a_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    img_diff.pixels.foreach_get(d_px)
    img_ao.pixels.foreach_get(a_px)

    d_rgba = d_px.reshape((diff_res, diff_res, 4))
    ao = np.clip(a_px.reshape((diff_res, diff_res, 4))[:, :, :3], 0.0, 1.0)
    ao_shaped = np.power(ao, 1.40)
    # ZERO linear additive lift (+0.015 removed so deep rosewood & mineral colors stay velvety rich!)
    rgb = np.clip(d_rgba[:, :, :3] * ((1.0 - ao_strength) + ao_strength * ao_shaped) * gain, 0.0, 1.0)
    d_rgba[:, :, :3] = rgb
    img_diff.pixels.foreach_set(d_rgba.ravel())
    img_diff.pack()
    img_norm.pack()

    for nt, tn in bake_nodes:
        nt.nodes.remove(tn)
    bpy.data.images.remove(img_ao)

    mat = bpy.data.materials.new(f"{prefix}_BakedPBR")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    td = nt.nodes.new("ShaderNodeTexImage")
    td.image = img_diff
    nt.links.new(td.outputs["Color"], bsdf.inputs["Base Color"])

    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.image = img_norm
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = norm_strength
    nt.links.new(tn.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = out_metallic
    bsdf.inputs["Roughness"].default_value = out_roughness
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def export_glb(filename: str):
    out_path = GLB_DIR / filename
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=84,
        export_yup=True,
        export_apply=True,
        export_lights=False,
        export_cameras=False,
    )
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
    kb = out_path.stat().st_size / 1024.0
    print(f"  [EXPORTED] {filename:20s} | tris={tris:5d} | size={kb:6.1f} KB")
    return tris, kb


# ==============================================================================
# ASSET 1: LANTERN BOX (lantern_box.glb)
# ==============================================================================
def build_lantern_box():
    print("\n=== [1/7] Building lantern_box.glb (V2 Rosewood & Gilded Song Lantern Box) ===")
    reset_scene(samples=24)

    mat_wood = make_rosewood_src("Src_BoxWood")
    mat_gold = make_gilded_bronze_src("Src_BoxGold")
    mat_amber = make_emissive_mat("Box_LanternCore_Amber", (1.0, 0.56, 0.12), (1.0, 0.54, 0.10), strength=2.05)
    mat_jade = make_emissive_mat("Box_RailScale_Jade", (0.08, 0.72, 0.54), (0.06, 0.74, 0.56), strength=1.85)
    mat_seal = make_emissive_mat("Box_CinnabarSeal", (0.86, 0.12, 0.05), (0.94, 0.14, 0.05), strength=2.15)

    root = bpy.data.objects.new("lantern_box", None)
    bpy.context.collection.objects.link(root)

    wood_parts, gold_parts = [], []
    glow_amber_parts, glow_jade_parts, glow_seal_parts = [], [], []

    # 1. Song Sumeru Plinth Base (Z = 0.0 .. 0.48)
    wood_parts.append(make_box("PlinthFoot", (4.24, 3.04, 0.14), mat_wood, (0, 0, 0.07), bevel=0.024))
    wood_parts.append(make_box("PlinthWaist", (3.86, 2.70, 0.16), mat_wood, (0, 0, 0.22), bevel=0.02))
    wood_parts.append(make_box("StageDeck", (4.16, 2.98, 0.18), mat_wood, (0, 0, 0.39), bevel=0.022))

    # Gilded corner feet & deck cloud brackets
    for sx in (-1, 1):
        for sy in (-1, 1):
            gold_parts.append(make_box(f"FootCap_{sx}_{sy}", (0.34, 0.34, 0.16), mat_gold, (sx * 1.98, sy * 1.38, 0.08), bevel=0.018))
            gold_parts.append(make_box(f"DeckCorner_{sx}_{sy}", (0.38, 0.38, 0.20), mat_gold, (sx * 1.94, sy * 1.34, 0.39), bevel=0.016))

    # Gilded cloud-key studs in waist
    for x_stud in (-1.45, -0.72, 0.0, 0.72, 1.45):
        gold_parts.append(make_box(f"WaistStudF_{x_stud:.2f}", (0.42, 0.08, 0.09), mat_gold, (x_stud, -1.38, 0.22), bevel=0.012))
        gold_parts.append(make_box(f"WaistStudB_{x_stud:.2f}", (0.42, 0.08, 0.09), mat_gold, (x_stud, 1.38, 0.22), bevel=0.012))
    for y_stud in (-0.82, 0.0, 0.82):
        for sx in (-1, 1):
            gold_parts.append(make_box(f"WaistStudS_{sx}_{y_stud:.2f}", (0.08, 0.44, 0.09), mat_gold, (sx * 1.96, y_stud, 0.22), bevel=0.012))

    # 3 Precision Graduated Slide Rails on Stage Deck (Y_b = -0.82, -0.06, +0.68)
    for idx, ry in enumerate((-0.82, -0.06, 0.68)):
        gold_parts.append(make_box(f"TrackRailA_{idx}", (3.44, 0.052, 0.042), mat_gold, (0, ry - 0.072, 0.484), bevel=0.008))
        gold_parts.append(make_box(f"TrackRailB_{idx}", (3.44, 0.052, 0.042), mat_gold, (0, ry + 0.072, 0.484), bevel=0.008))
        glow_jade_parts.append(make_box(f"TrackGroove_{idx}", (3.30, 0.036, 0.018), mat_jade, (0, ry, 0.483)))
        glow_amber_parts.append(make_box(f"TrackCenter_{idx}", (0.14, 0.14, 0.028), mat_amber, (0, ry, 0.492), rot=(0, 0, math.pi * 0.25)))
        gold_parts.append(make_cyl(f"PivotSocket_{idx}", 0.16, 0.13, 0.055, 8, mat_gold, (0, ry, 0.50), bevel=0.008))
        for tx in (-1.2, -0.75, -0.45, 0.45, 0.75, 1.2):
            gold_parts.append(make_box(f"Tick_{idx}_{tx:.2f}", (0.032, 0.11, 0.032), mat_gold, (tx, ry, 0.49)))

    # 2. Four Carved Octagonal Rosewood Corner Columns + Gilded Cloud Brackets
    col_xy = [(-1.90, -1.32), (1.90, -1.32), (-1.90, 1.32), (1.90, 1.32)]
    for ci, (cx, cy) in enumerate(col_xy):
        wood_parts.append(make_cyl(f"ColWood_{ci}", 0.115, 0.105, 2.38, 8, mat_wood, (cx, cy, 1.67), bevel=0.012))
        gold_parts.append(make_cyl(f"ColBaseG_{ci}", 0.155, 0.135, 0.18, 8, mat_gold, (cx, cy, 0.57), bevel=0.012))
        gold_parts.append(make_cyl(f"ColMidG_{ci}", 0.132, 0.132, 0.10, 8, mat_gold, (cx, cy, 1.67), bevel=0.010))
        gold_parts.append(make_cyl(f"ColCapG_{ci}", 0.145, 0.175, 0.20, 8, mat_gold, (cx, cy, 2.76), bevel=0.012))

        sx = -1 if cx < 0 else 1
        sy = -1 if cy < 0 else 1
        gold_parts.append(make_box(f"CornerBraceX_{ci}", (0.44, 0.075, 0.15), mat_gold, (cx - sx * 0.25, cy, 2.68), bevel=0.012))
        gold_parts.append(make_box(f"CornerBraceY_{ci}", (0.075, 0.36, 0.15), mat_gold, (cx, cy - sy * 0.22, 2.68), bevel=0.012))

    # Side Openwork Rails
    for sx in (-1, 1):
        wood_parts.append(make_box(f"SideTopBeam_{sx}", (0.12, 2.66, 0.15), mat_wood, (sx * 1.90, 0, 2.80), bevel=0.014))
        wood_parts.append(make_box(f"SideMidRail_{sx}", (0.08, 2.52, 0.07), mat_wood, (sx * 1.90, 0, 0.90), bevel=0.008))
        for by in (-0.95, -0.48, 0.0, 0.48, 0.95):
            wood_parts.append(make_box(f"SideBal_{sx}_{by:.2f}", (0.055, 0.055, 0.40), mat_wood, (sx * 1.90, by, 0.69), bevel=0.006))
        gold_parts.append(make_box(f"SideValance_{sx}", (0.06, 2.38, 0.075), mat_gold, (sx * 1.90, 0, 2.56), bevel=0.008))

    # Front & Back Architrave Beams + Imperial Plaque
    wood_parts.append(make_box("FrontTopBeam", (3.94, 0.16, 0.17), mat_wood, (0, -1.32, 2.82), bevel=0.016))
    wood_parts.append(make_box("BackTopBeam", (3.94, 0.16, 0.17), mat_wood, (0, 1.32, 2.82), bevel=0.016))
    gold_parts.append(make_box("FrontPlaque", (0.96, 0.09, 0.24), mat_gold, (0, -1.37, 2.82), bevel=0.016))
    glow_amber_parts.append(make_box("FrontPlaqueInlay", (0.76, 0.04, 0.11), mat_amber, (0, -1.405, 2.82)))

    # 3. Rear Wall Frame & Imperial Xuanhe Cinnabar Seal Mirror (Y_b = +1.24, Z = 1.72)
    wood_parts.append(make_box("BackLowerPanel", (3.70, 0.09, 0.56), mat_wood, (0, 1.32, 0.76), bevel=0.012))
    wood_parts.append(make_box("BackUpperSpandrel", (3.70, 0.09, 0.34), mat_wood, (0, 1.32, 2.56), bevel=0.012))
    for bx in (-1.38, -0.78, 0.78, 1.38):
        wood_parts.append(make_box(f"BackMullion_{bx:.2f}", (0.08, 0.08, 1.92), mat_wood, (bx, 1.32, 1.66), bevel=0.008))

    gold_parts.append(make_cyl("SealOuterFrame", 0.46, 0.42, 0.12, 8, mat_gold, (0, 1.27, 1.72), rot=(math.radians(90), 0, math.pi / 8), bevel=0.014))
    wood_parts.append(make_cyl("SealBackPlate", 0.38, 0.38, 0.08, 8, mat_wood, (0, 1.30, 1.72), rot=(math.radians(90), 0, math.pi / 8)))
    glow_seal_parts.append(make_box("XuanheSealDisc", (0.42, 0.06, 0.42), mat_seal, (0, 1.24, 1.72), bevel=0.014))
    for sx_bar, sz_bar, sw, sh in [
        (0.0, 0.11, 0.28, 0.032), (0.0, 0.0, 0.24, 0.032), (0.0, -0.11, 0.28, 0.032),
        (-0.08, 0.0, 0.032, 0.26), (0.08, 0.0, 0.032, 0.26),
    ]:
        gold_parts.append(make_box(f"SealGlyph_{sx_bar}_{sz_bar}", (sw, 0.04, sh), mat_gold, (sx_bar, 1.205, 1.72 + sz_bar), bevel=0.004))

    # 4. Curved Sweeping Song Eave Roof Canopy + Openwork Lotus Lantern Hood & Main Amber Core
    wood_parts.append(make_curved_song_roof("BoxCanopyRoof", 4.56, 3.36, 0.24, 0.14, mat_wood, (0, 0, 2.86)))
    # 4 Delicate upturned gilded corner dragon-horn finials along roof corners
    for sx in (-1, 1):
        for sy in (-1, 1):
            ang_z = math.atan2(sy * 3.36, sx * 4.56)
            gold_parts.append(make_cyl(f"CornerHorn_{sx}_{sy}", 0.075, 0.020, 0.34, 6, mat_gold, (sx * 2.26, sy * 1.66, 3.04), rot=(0, math.radians(52), ang_z)))
            gold_parts.append(make_cyl(f"CornerBell_{sx}_{sy}", 0.042, 0.058, 0.12, 8, mat_gold, (sx * 2.24, sy * 1.64, 2.84)))

    # Openwork Octagonal Lotus Dome Lantern Hood (Z = 3.04 .. 3.68)
    gold_parts.append(make_cyl("LotusBaseRing", 0.94, 0.84, 0.11, 8, mat_gold, (0, 0, 3.10), bevel=0.012))
    for pi in range(8):
        ang = pi * (math.tau / 8.0) + math.pi / 8.0
        px, py = math.cos(ang) * 0.62, math.sin(ang) * 0.62
        gold_parts.append(
            make_box(
                f"LotusPetalRib_{pi}",
                (0.095, 0.22, 0.46),
                mat_gold,
                (px, py, 3.32),
                rot=(0, math.radians(-28), ang),
                bevel=0.012,
            )
        )
    glow_amber_parts.append(make_cyl("TopMainLanternCore", 0.56, 0.36, 0.36, 8, mat_amber, (0, 0, 3.28), smooth=True))
    gold_parts.append(make_cyl("CrownCap", 0.42, 0.14, 0.14, 8, mat_gold, (0, 0, 3.54), bevel=0.012))
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.105)
    gold_parts.append(create_mesh_obj("CrownJewel", bm, mat_gold, (0, 0, 3.66), smooth=True))

    # 5. Elevated Refined Front Gilded Lotus Optical Emitter (Blender (0, -1.24, 2.30) -> glTF (0, 2.30, +1.24))
    # Compact & poised high under front architrave so it NEVER blocks the moon window below!
    gold_parts.append(make_cyl("EmitterStem", 0.036, 0.030, 0.36, 8, mat_gold, (0, -1.24, 2.58)))
    gold_parts.append(make_cyl("EmitterCageTop", 0.15, 0.08, 0.08, 8, mat_gold, (0, -1.24, 2.40), bevel=0.008))
    gold_parts.append(make_cyl("EmitterCageBot", 0.08, 0.13, 0.07, 8, mat_gold, (0, -1.24, 2.20), bevel=0.008))
    for ei in range(4):
        ea = ei * math.pi * 0.5 + math.pi * 0.25
        gold_parts.append(make_box(f"EmitterRib_{ei}", (0.026, 0.026, 0.18), mat_gold, (math.cos(ea) * 0.11, -1.24 + math.sin(ea) * 0.11, 2.30)))
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.085)
    glow_amber_parts.append(create_mesh_obj("EmitterCorePearl", bm, mat_amber, (0, -1.24, 2.30), smooth=True))

    obj_wood = join_parts(wood_parts, "Box_Rosewood")
    obj_gold = join_parts(gold_parts, "Box_GildedBronze")
    obj_amber = join_parts(glow_amber_parts, "Box_GlowAmber")
    obj_jade = join_parts(glow_jade_parts, "Box_GlowJade")
    obj_seal = join_parts(glow_seal_parts, "Box_GlowSeal")
    for o in (obj_wood, obj_gold, obj_amber, obj_jade, obj_seal):
        o.parent = root

    bake_material_slot(obj_wood, "box_wood", 1024, 512, ao_strength=0.42, out_metallic=0.0, out_roughness=0.68, norm_strength=0.78, gain=1.05)
    bake_material_slot(obj_gold, "box_gold", 1024, 512, ao_strength=0.34, out_metallic=0.84, out_roughness=0.26, norm_strength=0.65, gain=1.05)
    for g in (obj_amber, obj_jade, obj_seal):
        ensure_smart_uv(g)

    return export_glb("lantern_box.glb")


# ==============================================================================
# ASSETS 2-4: THREE OPEN-LOWER-VIEW CARVED LUMINOUS SCREENS
# Lower viewing bay (Z = 0.12 .. lower_rail_z) is COMPLETELY UNOBSTRUCTED so the
# three unfolded pop-up Song landscapes frame through all 3 screens like layered theater!
# ==============================================================================
def build_screen(filename: str, style: str, ap_z: float, glow_tint: str):
    print(f"\n=== Building {filename} ({style}, aperture Z={ap_z:.2f}) ===")
    reset_scene(samples=24)

    mat_wood = make_rosewood_src(f"Src_{style}_Wood")
    mat_gold = make_gilded_bronze_src(f"Src_{style}_Gold")
    if glow_tint == "amber":
        mat_paper = make_emissive_mat(f"ScreenPaper_{style}", (0.95, 0.56, 0.14), (1.0, 0.54, 0.12), strength=1.82, roughness=0.44)
    elif glow_tint == "dual":
        mat_paper = make_emissive_mat(f"ScreenPaper_{style}", (0.58, 0.74, 0.34), (0.76, 0.64, 0.22), strength=1.92, roughness=0.40)
    else:
        mat_paper = make_emissive_mat(f"ScreenPaper_{style}", (0.10, 0.74, 0.56), (0.08, 0.78, 0.58), strength=2.02, roughness=0.38)

    root = bpy.data.objects.new(filename.replace(".glb", ""), None)
    bpy.context.collection.objects.link(root)

    wood_parts, gold_parts, paper_parts = [], [], []

    W = 2.24
    H = 2.28
    T = 0.082
    hw = W * 0.5

    # Outer carved rosewood frame
    wood_parts.append(make_box("FrameLeft", (0.11, T, H), mat_wood, (-hw + 0.055, 0, H * 0.5), bevel=0.012))
    wood_parts.append(make_box("FrameRight", (0.11, T, H), mat_wood, (hw - 0.055, 0, H * 0.5), bevel=0.012))
    wood_parts.append(make_box("FrameTop", (W, T + 0.01, 0.11), mat_wood, (0, 0, H - 0.055), bevel=0.012))
    wood_parts.append(make_box("FrameBot", (W, T + 0.03, 0.10), mat_wood, (0, 0, 0.05), bevel=0.012))

    # Gilded corners + tactile side grasp handles + slide shoe
    for sx in (-1, 1):
        gold_parts.append(make_box(f"TopCornerG_{sx}", (0.24, T + 0.025, 0.14), mat_gold, (sx * (hw - 0.10), 0, H - 0.06), bevel=0.01))
        gold_parts.append(make_box(f"BotCornerG_{sx}", (0.24, T + 0.04, 0.14), mat_gold, (sx * (hw - 0.10), 0, 0.06), bevel=0.01))
        gold_parts.append(make_cyl(f"HandleLug_{sx}", 0.068, 0.052, 0.16, 8, mat_gold, (sx * (hw + 0.06), 0, ap_z), rot=(0, math.radians(90), 0), bevel=0.008))

    gold_parts.append(make_box("BotRunnerShoe", (0.68, 0.135, 0.06), mat_gold, (0, 0, 0.03), bevel=0.008))
    gold_parts.append(make_cyl("TopAxisKnob", 0.075, 0.048, 0.11, 8, mat_gold, (0, 0, H + 0.045), bevel=0.008))

    # Upper Luminous Screen Zone ONLY above lower_rail_z -> LOWER ZONE IS A WIDE OPEN STAGE PROSCENIUM!
    gate_half_w = 0.44
    lower_rail_z = max(0.86, ap_z - 0.46)
    upper_rail_z = min(H - 0.16, ap_z + 0.43)
    upper_zone_h = (H - 0.10) - lower_rail_z

    # Inner stiles ONLY in the upper optical-gate band (zero vertical bars slicing the bridge/pavilion!)
    for sx in (-1, 1):
        wood_parts.append(make_box(f"InnerStile_{sx}", (0.06, T * 0.82, upper_zone_h), mat_wood, (sx * gate_half_w, 0, lower_rail_z + upper_zone_h * 0.5), bevel=0.008))
        # Carved Song lower spandrel corner brackets framing the open stage bay
        gold_parts.append(make_box(f"StageCorner_{sx}", (0.28, T * 0.78, 0.12), mat_gold, (sx * (hw - 0.22), 0, lower_rail_z - 0.06), bevel=0.008))

    for sx in (-1, 1):
        wing_cx = sx * (gate_half_w + hw - 0.08) * 0.5
        wing_w = (hw - 0.08) - gate_half_w
        wood_parts.append(make_box(f"WingRailBot_{sx}", (wing_w, T * 0.78, 0.055), mat_wood, (wing_cx, 0, lower_rail_z), bevel=0.006))
        wood_parts.append(make_box(f"WingRailTop_{sx}", (wing_w, T * 0.78, 0.055), mat_wood, (wing_cx, 0, upper_rail_z), bevel=0.006))

        paper_h = upper_rail_z - lower_rail_z - 0.05
        paper_parts.append(make_box(f"WingPaper_{sx}", (wing_w - 0.04, 0.018, paper_h), mat_paper, (wing_cx, 0, (upper_rail_z + lower_rail_z) * 0.5)))
        frieze_h = (H - 0.11) - upper_rail_z - 0.03
        if frieze_h > 0.06:
            paper_parts.append(make_box(f"FriezePaper_{sx}", (wing_w - 0.04, 0.018, frieze_h), mat_paper, (wing_cx, 0, (H - 0.11 + upper_rail_z) * 0.5)))

        # Distinct Song lattice patterns per screen
        if style == "front":
            for k in range(3):
                zz = lower_rail_z + (k + 1) * (paper_h / 4.0)
                wood_parts.append(make_box(f"WaveBar_{sx}_{k}", (wing_w - 0.02, 0.042, 0.030), mat_wood, (wing_cx, 0, zz)))
        elif style == "mid":
            wood_parts.append(make_box(f"DiagA_{sx}", (wing_w * 0.94, 0.042, 0.030), mat_wood, (wing_cx, 0, ap_z), rot=(0, math.radians(32 * sx), 0)))
            wood_parts.append(make_box(f"DiagB_{sx}", (wing_w * 0.94, 0.042, 0.030), mat_wood, (wing_cx, 0, ap_z), rot=(0, math.radians(-32 * sx), 0)))
        else:
            for k, (dx, hbar) in enumerate([(-0.14, 0.34), (0.0, 0.48), (0.14, 0.30)]):
                wood_parts.append(make_box(f"PeakMullion_{sx}_{k}", (0.034, 0.044, hbar), mat_wood, (wing_cx + dx * sx, 0, lower_rail_z + hbar * 0.5 + 0.04)))
            gold_parts.append(make_box(f"PeakCloud_{sx}", (wing_w * 0.85, 0.048, 0.036), mat_gold, (wing_cx, 0, ap_z + 0.16), bevel=0.005))

    # Central Optical Gate Aperture (exact match to beam axis!)
    if style == "front":
        gold_parts.append(make_ring_frame("MoonApertureGold", 0.34, 0.42, T * 0.95, 24, mat_gold, (0, 0, ap_z)))
        wood_parts.append(make_ring_frame("MoonApertureWood", 0.42, 0.46, T * 0.85, 24, mat_wood, (0, 0, ap_z)))
    elif style == "mid":
        gold_parts.append(make_ring_frame("ArchTopGold", 0.33, 0.41, T * 0.95, 16, mat_gold, (0, 0, ap_z + 0.04), ang_start=0.0, ang_end=math.pi, closed=False))
        for sx in (-1, 1):
            gold_parts.append(make_box(f"ArchJamb_{sx}", (0.075, T * 0.95, 0.42), mat_gold, (sx * 0.37, 0, ap_z - 0.17), bevel=0.008))
        gold_parts.append(make_box("ArchSill", (0.82, T * 0.95, 0.065), mat_gold, (0, 0, ap_z - 0.38), bevel=0.008))
        gold_parts.append(make_box("ArchCrown", (0.56, T + 0.02, 0.085), mat_gold, (0, 0, ap_z + 0.47), bevel=0.01))
    else:
        gold_parts.append(make_ring_frame("OctApertureGold", 0.34, 0.43, T * 0.95, 8, mat_gold, (0, 0, ap_z), rot=(0, math.pi / 8, 0)))
        wood_parts.append(make_ring_frame("OctApertureWood", 0.43, 0.47, T * 0.85, 8, mat_wood, (0, 0, ap_z), rot=(0, math.pi / 8, 0)))
        for ai in range(4):
            a = ai * math.pi * 0.5
            gold_parts.append(make_box(f"RuyiNode_{ai}", (0.10, T + 0.025, 0.10), mat_gold, (math.cos(a) * 0.42, 0, ap_z + math.sin(a) * 0.42), rot=(0, math.pi * 0.25, 0), bevel=0.008))

    paper_parts.append(make_ring_frame("ApertureInnerGlow", 0.315, 0.34, 0.03, 20 if style != "back" else 8, mat_paper, (0, 0, ap_z)))

    obj_wood = join_parts(wood_parts, f"Screen_{style}_Wood")
    obj_gold = join_parts(gold_parts, f"Screen_{style}_Gold")
    obj_paper = join_parts(paper_parts, f"Screen_{style}_Paper")
    for o in (obj_wood, obj_gold, obj_paper):
        o.parent = root

    bake_material_slot(obj_wood, f"scr_{style}_wood", 512, 512, ao_strength=0.40, out_metallic=0.0, out_roughness=0.68, norm_strength=0.75, gain=1.05)
    bake_material_slot(obj_gold, f"scr_{style}_gold", 512, 512, ao_strength=0.34, out_metallic=0.84, out_roughness=0.26, norm_strength=0.62, gain=1.05)
    ensure_smart_uv(obj_paper)

    return export_glb(filename)


# ==============================================================================
# ASSET 5: POP-UP BOOK 1 — SONG RAINBOW BRIDGE & JADE WAVES (popup_bridge.glb)
# ==============================================================================
def build_popup_bridge():
    print("\n=== [5/7] Building popup_bridge.glb (V2 Song Rainbow Bridge Pop-up) ===")
    reset_scene(samples=24)

    mat_stone = make_mineral_src("Src_BridgeStone", (0.24, 0.22, 0.18), (0.44, 0.40, 0.32), (0.68, 0.62, 0.48), scale=6.0, bump_str=0.42, rough=0.74)
    mat_lacquer = make_mineral_src("Src_BridgeLacquer", (0.32, 0.032, 0.018), (0.58, 0.065, 0.028), (0.82, 0.22, 0.09), scale=5.0, bump_str=0.22, rough=0.66)
    mat_gold = make_gilded_bronze_src("Src_BridgeGold")
    mat_wave = make_emissive_mat("PopupBridge_JadeWave", (0.06, 0.68, 0.56), (0.06, 0.72, 0.58), strength=1.82, roughness=0.30)
    mat_lamp = make_emissive_mat("PopupBridge_LanternAmber", (1.0, 0.56, 0.12), (1.0, 0.54, 0.10), strength=2.15, roughness=0.28)

    root = bpy.data.objects.new("popup_bridge", None)
    bpy.context.collection.objects.link(root)

    matte_parts, gold_parts, wave_parts, lamp_parts = [], [], [], []

    wave_specs = [
        (-0.82, -0.14, 0.18, 0.52), (-0.28, -0.16, 0.24, 0.64), (0.28, -0.15, 0.22, 0.60), (0.82, -0.14, 0.18, 0.52),
        (-0.56, 0.14, 0.22, 0.58), (0.0, 0.15, 0.28, 0.70), (0.56, 0.14, 0.22, 0.58),
    ]
    for wi, (wx, wy, wh, ww) in enumerate(wave_specs):
        bm = bmesh.new()
        segs = 10
        v_bot, v_top, v_bot_b, v_top_b = [], [], [], []
        for s in range(segs + 1):
            u = s / segs
            x = wx + (u - 0.5) * ww
            z_top = wh * (0.25 + 0.75 * math.sin(u * math.pi))
            v_bot.append(bm.verts.new((x, wy - 0.022, 0.02)))
            v_top.append(bm.verts.new((x, wy - 0.022, z_top)))
            v_bot_b.append(bm.verts.new((x, wy + 0.022, 0.02)))
            v_top_b.append(bm.verts.new((x, wy + 0.022, z_top)))
        for s in range(segs):
            bm.faces.new((v_bot[s], v_bot[s + 1], v_top[s + 1], v_top[s]))
            bm.faces.new((v_top_b[s], v_top_b[s + 1], v_bot_b[s + 1], v_bot_b[s]))
            bm.faces.new((v_top[s], v_top[s + 1], v_top_b[s + 1], v_top_b[s]))
            bm.faces.new((v_bot_b[s], v_bot_b[s + 1], v_bot[s + 1], v_bot[s]))
        bm.faces.new((v_bot_b[0], v_bot[0], v_top[0], v_top_b[0]))
        bm.faces.new((v_bot[-1], v_bot_b[-1], v_top_b[-1], v_top[-1]))
        wave_parts.append(create_mesh_obj(f"WaveSlice_{wi}", bm, mat_wave))
        gold_parts.append(make_box(f"WaveTrim_{wi}", (ww * 0.72, 0.055, 0.024), mat_gold, (wx, wy, wh + 0.01)))

    for sx in (-1, 1):
        matte_parts.append(make_box(f"BankBase_{sx}", (0.44, 0.36, 0.24), mat_stone, (sx * 0.94, 0, 0.12), bevel=0.02, taper_top=(0.88, 0.86)))

    n_seg = 11
    span = 1.92
    arch_h = 0.56
    base_z = 0.20

    def arch_z(x):
        u = max(-1.0, min(1.0, x / (span * 0.5)))
        return base_z + arch_h * (1.0 - u * u)

    def arch_slope(x):
        return -2.0 * arch_h * x / ((span * 0.5) ** 2)

    for i in range(n_seg):
        x0 = -span * 0.5 + (i + 0.5) * (span / n_seg)
        z0 = arch_z(x0)
        ang = math.atan(arch_slope(x0))
        seg_len = (span / n_seg) * 1.12
        matte_parts.append(make_box(f"DeckSeg_{i}", (seg_len, 0.28, 0.055), mat_stone, (x0, 0, z0), rot=(0, -ang, 0), bevel=0.008))
        matte_parts.append(make_box(f"ArchRib_{i}", (seg_len * 1.06, 0.22, 0.068), mat_lacquer, (x0, 0, z0 - 0.06), rot=(0, -ang, 0), bevel=0.008))
        for sy in (-1, 1):
            matte_parts.append(make_box(f"RailPost_{i}_{sy}", (0.036, 0.036, 0.16), mat_lacquer, (x0, sy * 0.125, z0 + 0.095)))
            gold_parts.append(make_box(f"RailTop_{i}_{sy}", (seg_len * 1.02, 0.042, 0.032), mat_gold, (x0, sy * 0.125, z0 + 0.175), rot=(0, -ang, 0), bevel=0.005))

    for sx in (-0.84, 0.84):
        z_end = arch_z(sx)
        matte_parts.append(make_cyl(f"BridgeLampPost_{sx:.2f}", 0.045, 0.035, 0.34, 6, mat_stone, (sx, -0.14, z_end + 0.17)))
        gold_parts.append(make_cyl(f"BridgeLampRoof_{sx:.2f}", 0.10, 0.025, 0.08, 6, mat_gold, (sx, -0.14, z_end + 0.44), bevel=0.006))
        lamp_parts.append(make_cyl(f"BridgeLampCore_{sx:.2f}", 0.055, 0.055, 0.10, 6, mat_lamp, (sx, -0.14, z_end + 0.36)))

    gold_parts.append(make_box("BridgeApexCrest", (0.24, 0.32, 0.08), mat_gold, (0, 0, base_z + arch_h + 0.02), bevel=0.01))

    obj_matte = join_parts(matte_parts, "Bridge_StoneWood")
    obj_gold = join_parts(gold_parts, "Bridge_GildedTrim")
    obj_wave = join_parts(wave_parts, "Bridge_JadeWave")
    obj_lamp = join_parts(lamp_parts, "Bridge_LanternGlow")
    for o in (obj_matte, obj_gold, obj_wave, obj_lamp):
        o.parent = root

    bake_material_slot(obj_matte, "bridge_matte", 512, 512, ao_strength=0.44, out_metallic=0.0, out_roughness=0.72, norm_strength=0.80, gain=1.04)
    bake_material_slot(obj_gold, "bridge_gold", 512, 512, ao_strength=0.34, out_metallic=0.84, out_roughness=0.26, norm_strength=0.60, gain=1.05)
    ensure_smart_uv(obj_wave)
    ensure_smart_uv(obj_lamp)

    return export_glb("popup_bridge.glb")


# ==============================================================================
# ASSET 6: POP-UP BOOK 2 — DOUBLE-EAVE FLYING-ROOF SONG PAVILION (popup_pavilion.glb)
# ==============================================================================
def build_popup_pavilion():
    print("\n=== [6/7] Building popup_pavilion.glb (V2 Sweeping Curved-Roof Song Pavilion) ===")
    reset_scene(samples=24)

    mat_stone = make_mineral_src("Src_PavStone", (0.34, 0.30, 0.24), (0.58, 0.52, 0.42), (0.82, 0.76, 0.62), scale=6.0, bump_str=0.36, rough=0.74)
    mat_crimson = make_mineral_src("Src_PavCrimson", (0.32, 0.028, 0.016), (0.58, 0.058, 0.024), (0.82, 0.18, 0.08), scale=5.0, bump_str=0.20, rough=0.66)
    mat_tile = make_mineral_src("Src_PavTile", (0.022, 0.055, 0.095), (0.055, 0.125, 0.185), (0.24, 0.42, 0.52), scale=8.0, bump_str=0.42, rough=0.70)
    mat_gold = make_gilded_bronze_src("Src_PavGold")
    mat_window = make_emissive_mat("PopupPavilion_WarmWindow", (1.0, 0.58, 0.14), (1.0, 0.54, 0.10), strength=2.15, roughness=0.28)

    root = bpy.data.objects.new("popup_pavilion", None)
    bpy.context.collection.objects.link(root)

    matte_parts, gold_parts, glow_parts = [], [], []

    # 1. White-Jade Song Sumeru Terrace Platform (Z = 0.0 .. 0.28)
    matte_parts.append(make_box("PavBase1", (1.68, 0.48, 0.13), mat_stone, (0, 0, 0.065), bevel=0.016))
    matte_parts.append(make_box("PavBase2", (1.46, 0.42, 0.15), mat_stone, (0, 0, 0.205), bevel=0.014))
    for si in range(3):
        matte_parts.append(make_box(f"Step_{si}", (0.38, 0.10, 0.055), mat_stone, (0, -0.25 - si * 0.03, 0.22 - si * 0.07), bevel=0.008))
    for bx in (-0.68, -0.36, 0.36, 0.68):
        matte_parts.append(make_box(f"BalPost_{bx:.2f}", (0.045, 0.045, 0.12), mat_stone, (bx, -0.19, 0.33)))

    # 2. First Floor Hall + Warm Golden Lattice Windows
    matte_parts.append(make_box("Hall1Core", (1.06, 0.28, 0.42), mat_crimson, (0, 0, 0.49), bevel=0.01))
    for wx in (-0.32, 0.0, 0.32):
        glow_parts.append(make_box(f"Win1F_{wx:.2f}", (0.21, 0.31, 0.28), mat_window, (wx, 0, 0.49)))
    for cx in (-0.60, -0.20, 0.20, 0.60):
        for cy in (-0.17, 0.17):
            matte_parts.append(make_cyl(f"Col1_{cx:.2f}_{cy:.2f}", 0.038, 0.034, 0.44, 8, mat_crimson, (cx, cy, 0.50)))
            gold_parts.append(make_cyl(f"Col1Cap_{cx:.2f}_{cy:.2f}", 0.048, 0.048, 0.045, 8, mat_gold, (cx, cy, 0.70)))
    gold_parts.append(make_box("DouGong1", (1.32, 0.38, 0.07), mat_gold, (0, 0, 0.74), bevel=0.01))

    # 3. Genuine Sweeping Curved Lower Song Flying Roof (一重起翘黛青飞檐)
    matte_parts.append(make_curved_song_roof("Roof1Curved", 1.98, 0.58, 0.20, 0.14, mat_tile, (0, 0, 0.77)))
    for sx in (-1, 1):
        gold_parts.append(make_cyl(f"Roof1Tip_{sx}", 0.045, 0.012, 0.16, 6, mat_gold, (sx * 1.00, 0, 0.94), rot=(0, sx * math.radians(58), 0)))

    # 4. Second Floor Belvedere Sanctuary + Warm Lantern Windows
    matte_parts.append(make_box("Hall2Core", (0.80, 0.24, 0.30), mat_crimson, (0, 0, 1.08), bevel=0.01))
    for wx in (-0.22, 0.0, 0.22):
        glow_parts.append(make_box(f"Win2F_{wx:.2f}", (0.17, 0.27, 0.22), mat_window, (wx, 0, 1.08)))
    for cx in (-0.42, 0.0, 0.42):
        for cy in (-0.14, 0.14):
            matte_parts.append(make_cyl(f"Col2_{cx:.2f}_{cy:.2f}", 0.030, 0.026, 0.30, 8, mat_crimson, (cx, cy, 1.08)))
    gold_parts.append(make_box("DouGong2", (0.98, 0.32, 0.06), mat_gold, (0, 0, 1.25), bevel=0.008))

    # 5. Sweeping Curved Upper Imperial Xieshan Roof + Gilded Ridge & Spire
    matte_parts.append(make_curved_song_roof("Roof2Curved", 1.54, 0.50, 0.22, 0.14, mat_tile, (0, 0, 1.27)))
    for sx in (-1, 1):
        gold_parts.append(make_box(f"Roof2Chiwen_{sx}", (0.09, 0.08, 0.11), mat_gold, (sx * 0.36, 0, 1.50), bevel=0.008))
    gold_parts.append(make_box("RoofRidge", (0.76, 0.075, 0.06), mat_gold, (0, 0, 1.49), bevel=0.008))
    gold_parts.append(make_cyl("RoofSpire", 0.065, 0.012, 0.16, 8, mat_gold, (0, 0, 1.58), bevel=0.006))

    obj_matte = join_parts(matte_parts, "Pavilion_Architecture")
    obj_gold = join_parts(gold_parts, "Pavilion_GildedTrim")
    obj_glow = join_parts(glow_parts, "Pavilion_WindowGlow")
    for o in (obj_matte, obj_gold, obj_glow):
        o.parent = root

    bake_material_slot(obj_matte, "pav_arch", 1024, 512, ao_strength=0.44, out_metallic=0.0, out_roughness=0.70, norm_strength=0.80, gain=1.04)
    bake_material_slot(obj_gold, "pav_gold", 512, 512, ao_strength=0.34, out_metallic=0.84, out_roughness=0.26, norm_strength=0.62, gain=1.05)
    ensure_smart_uv(obj_glow)

    return export_glb("popup_pavilion.glb")


# ==============================================================================
# ASSET 7: POP-UP BOOK 3 — A THOUSAND LI BLUE-GREEN PEAKS (popup_peaks.glb)
# ==============================================================================
def build_mountain_peak(name, cx, cy, width, depth, height, seed, mat):
    rng = random.Random(seed)
    bm = bmesh.new()
    segs = 10
    tiers = 6
    rings = []
    for ti in range(tiers + 1):
        t = ti / tiers
        z = t * height
        r_scale = max(0.05, (1.0 - t ** 1.24) * (1.0 + 0.16 * math.sin(t * math.pi * 2.6)))
        ring = []
        for si in range(segs):
            a = si * (math.tau / segs)
            jit = 0.80 + rng.random() * 0.40
            if ti == 0:
                jit = 0.94 + rng.random() * 0.12
            px = cx + math.cos(a) * (width * 0.5) * r_scale * jit
            py = cy + math.sin(a) * (depth * 0.5) * r_scale * (0.85 + rng.random() * 0.30)
            px += math.sin(t * math.pi) * (0.10 if cx < 0 else -0.10)
            ring.append(bm.verts.new((px, py, z)))
        rings.append(ring)

    for ti in range(tiers):
        for si in range(segs):
            sn = (si + 1) % segs
            bm.faces.new((rings[ti][si], rings[ti][sn], rings[ti + 1][sn], rings[ti + 1][si]))
    bm.faces.new(tuple(reversed(rings[0])))
    apex = bm.verts.new((cx + (rng.random() - 0.5) * 0.08, cy, height + 0.05))
    for si in range(segs):
        sn = (si + 1) % segs
        bm.faces.new((rings[-1][si], rings[-1][sn], apex))

    return create_mesh_obj(name, bm, mat, smooth=False)


def build_popup_peaks():
    print("\n=== [7/7] Building popup_peaks.glb (V2 Vivid Song Blue-Green Mountain Range) ===")
    reset_scene(samples=24)

    mat_mtn = make_bluegreen_mountain_src("Src_BlueGreenMtn")
    mat_gold = make_gilded_bronze_src("Src_MtnGold")
    mat_mist = make_emissive_mat("PopupPeaks_JadeMist", (0.06, 0.72, 0.58), (0.06, 0.76, 0.60), strength=1.90, roughness=0.32)
    mat_amber = make_emissive_mat("PopupPeaks_TempleLight", (1.0, 0.56, 0.12), (1.0, 0.54, 0.10), strength=2.10, roughness=0.28)

    root = bpy.data.objects.new("popup_peaks", None)
    bpy.context.collection.objects.link(root)

    mtn_parts, gold_parts, mist_parts, amber_parts = [], [], [], []

    peak_specs = [
        ("Peak_FarLeft",   -1.36,  0.04, 0.94, 0.36, 2.16, 201),
        ("Peak_MidLeft",   -0.84, -0.05, 0.84, 0.32, 1.72, 202),
        ("Peak_LowLeft",   -0.46,  0.03, 0.60, 0.25, 1.02, 203),
        ("Peak_CenterSdl",  0.00,  0.05, 0.76, 0.22, 0.64, 204),
        ("Peak_LowRight",   0.48,  0.02, 0.62, 0.25, 1.12, 205),
        ("Peak_MidRight",   0.86, -0.04, 0.86, 0.32, 1.80, 206),
        ("Peak_FarRight",   1.36,  0.04, 0.92, 0.36, 2.08, 207),
    ]
    for ps in peak_specs:
        mtn_parts.append(build_mountain_peak(*ps, mat_mtn))

    cloud_specs = [
        (-1.18, -0.15, 0.98, 0.68),
        (-0.58, -0.14, 0.58, 0.50),
        ( 0.60, -0.14, 0.64, 0.52),
        ( 1.18, -0.15, 1.12, 0.68),
    ]
    for ci, (cx, cy, cz, cw) in enumerate(cloud_specs):
        gold_parts.append(make_box(f"GoldCloudBar_{ci}", (cw, 0.055, 0.05), mat_gold, (cx, cy, cz), bevel=0.012))
        gold_parts.append(make_box(f"GoldCloudCurl_{ci}", (cw * 0.56, 0.055, 0.044), mat_gold, (cx + (0.12 if cx < 0 else -0.12), cy, cz + 0.056), bevel=0.01))
        mist_parts.append(make_box(f"JadeMistRibbon_{ci}", (cw * 0.84, 0.03, 0.034), mat_mist, (cx, cy - 0.018, cz - 0.044)))

    # Cascading luminous jade waterfalls
    mist_parts.append(make_box("WaterfallUpper", (0.10, 0.04, 0.66), mat_mist, (0.76, -0.16, 1.06), rot=(0, math.radians(-8), 0)))
    mist_parts.append(make_box("WaterfallLower", (0.14, 0.04, 0.58), mat_mist, (0.68, -0.16, 0.45), rot=(0, math.radians(-5), 0)))
    mist_parts.append(make_box("LeftMistFall", (0.11, 0.04, 0.56), mat_mist, (-0.74, -0.16, 0.74), rot=(0, math.radians(7), 0)))

    # Cliffside gilded mountain pavilion (半山亭) with warm lantern on left peak
    gold_parts.append(make_box("CliffKioskBase", (0.24, 0.18, 0.06), mat_gold, (-0.84, -0.14, 1.72), bevel=0.006))
    gold_parts.append(make_cyl("CliffKioskRoof", 0.19, 0.03, 0.12, 6, mat_gold, (-0.84, -0.14, 1.90), bevel=0.005))
    amber_parts.append(make_cyl("CliffKioskLantern", 0.072, 0.072, 0.11, 6, mat_amber, (-0.84, -0.14, 1.80)))

    gold_parts.append(make_box("PeaksHingeBar", (3.20, 0.09, 0.05), mat_gold, (0, 0, 0.025), bevel=0.008))

    obj_mtn = join_parts(mtn_parts, "Peaks_BlueGreenMineral")
    obj_gold = join_parts(gold_parts, "Peaks_GildedCloud")
    obj_mist = join_parts(mist_parts, "Peaks_JadeWaterfall")
    obj_amber = join_parts(amber_parts, "Peaks_KioskGlow")
    for o in (obj_mtn, obj_gold, obj_mist, obj_amber):
        o.parent = root

    bake_material_slot(obj_mtn, "peaks_mineral", 1024, 512, ao_strength=0.42, out_metallic=0.0, out_roughness=0.78, norm_strength=0.88, gain=1.06)
    bake_material_slot(obj_gold, "peaks_gold", 512, 512, ao_strength=0.34, out_metallic=0.84, out_roughness=0.26, norm_strength=0.60, gain=1.05)
    ensure_smart_uv(obj_mist)
    ensure_smart_uv(obj_amber)

    return export_glb("popup_peaks.glb")


# ==============================================================================
# STUDIO HERO BEAUTY RENDER (test-artifacts/studio_hero.png, 800x600, 24 samples)
# ==============================================================================
def render_studio_hero():
    print("\n=== Rendering V2 Cycles METAL Studio Hero Verification (800x600, 24 samples) ===")
    scene = reset_scene(samples=24)
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.view_settings.view_transform = "AgX"

    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.018, 0.028, 0.042, 1.0)
    bg.inputs["Strength"].default_value = 0.45

    def import_at(fname, loc=(0, 0, 0), rot=(0, 0, 0)):
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(GLB_DIR / fname))
        added = [o for o in bpy.context.scene.objects if o not in before]
        roots = [o for o in added if o.parent is None]
        for r in roots:
            r.location = loc
            r.rotation_euler = rot
        return roots

    import_at("lantern_box.glb", (0, 0, 0))
    import_at("screen_front.glb", (0, -0.82, 0.48))
    import_at("screen_mid.glb", (0, -0.06, 0.48))
    import_at("screen_back.glb", (0, 0.68, 0.48))
    import_at("popup_bridge.glb", (0, -0.44, 0.48))
    import_at("popup_pavilion.glb", (0, 0.31, 0.48))
    import_at("popup_peaks.glb", (0, 1.00, 0.48))

    # Golden Tyndall alignment shaft passing straight from Emitter (0, -1.24, 2.30) to Seal (0, +1.24, 1.72)
    beam_mat = make_emissive_mat("StudioBeam", (1.0, 0.56, 0.12), (1.0, 0.54, 0.10), strength=2.2)
    p0 = Vector((0, -1.24, 2.30))
    p1 = Vector((0, 1.24, 1.72))
    mid = (p0 + p1) * 0.5
    diff = p1 - p0
    q = diff.normalized().to_track_quat("Z", "Y")
    make_cyl("StudioLightShaft", 0.032, 0.044, diff.length, 12, beam_mat, loc=mid, rot=q.to_euler(), smooth=True)

    floor_mat = bpy.data.materials.new("StudioFloor")
    bsdf = floor_mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.015, 0.02, 0.03, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.38
    make_box("StudioTable", (16.0, 16.0, 0.1), floor_mat, (0, 0, -0.05))

    def add_area(name, loc, rot_deg, energy, size, col):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    # Dramatic Tanizaki museum lighting: rich dark lacquer shadows + crisp gold edge speculars + inner candle warmth
    add_area("KeyWarm", (4.6, -5.8, 5.2), (50, 0, 38), 260, 2.8, (1.0, 0.84, 0.62))
    add_area("RimJade", (-5.0, 3.8, 4.4), (58, 0, -132), 240, 2.6, (0.35, 0.90, 0.92))
    add_area("FillFront", (-2.6, -5.8, 2.0), (78, 0, -24), 75, 3.4, (0.95, 0.86, 0.72))

    # Warm candle illumination inside box revealing Bridge, Pavilion & Blue-Green Mountains!
    for idx, (lx, ly, lz, en) in enumerate([(0, -0.55, 2.15, 115), (0, 0.45, 2.00, 95)]):
        pl = bpy.data.lights.new(f"CandleInner_{idx}", type="POINT")
        pl.energy = en
        pl.shadow_soft_size = 0.42
        pl.color = (1.0, 0.74, 0.34)
        plo = bpy.data.objects.new(f"CandleInner_{idx}", pl)
        bpy.context.collection.objects.link(plo)
        plo.location = (lx, ly, lz)

    cam_d = bpy.data.cameras.new("HeroCam")
    cam_d.lens = 42
    cam_o = bpy.data.objects.new("HeroCam", cam_d)
    bpy.context.collection.objects.link(cam_o)
    # Full heroic 3/4 framing showing Plinth Base, Open Proscenium Layers, Unfolded Pop-ups AND Lotus Crown!
    cam_o.location = (2.85, -7.10, 2.75)
    direction = Vector((0.0, 0.05, 1.82)) - cam_o.location
    cam_o.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_o

    out_png = ART_DIR / "studio_hero.png"
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    print(f"  [STUDIO RENDER SAVED] {out_png}")


def main():
    lock_fd = open(LOCK_FILE, "w")
    print(f"Acquiring exclusive METAL GPU lock: {LOCK_FILE} ...")
    fcntl.flock(lock_fd, fcntl.LOCK_EX)
    try:
        total_tris = 0
        total_kb = 0.0
        for fn in [
            lambda: build_lantern_box(),
            lambda: build_screen("screen_front.glb", "front", 1.72, "amber"),
            lambda: build_screen("screen_mid.glb", "mid", 1.54, "dual"),
            lambda: build_screen("screen_back.glb", "back", 1.37, "jade"),
            lambda: build_popup_bridge(),
            lambda: build_popup_pavilion(),
            lambda: build_popup_peaks(),
        ]:
            t, kb = fn()
            total_tris += t
            total_kb += kb

        print(f"\n=== ALL 7 V2 GLB ASSETS BUILT: {total_tris:,} tris total | {total_kb:.1f} KB ({total_kb/1024:.2f} MB) ===")
        render_studio_hero()
    finally:
        fcntl.flock(lock_fd, fcntl.LOCK_UN)
        lock_fd.close()
        print("Released METAL GPU lock.")


if __name__ == "__main__":
    main()
