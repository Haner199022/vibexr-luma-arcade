"""
PIGMENT. 琉璃弹珠 XR (pigment-pinball-xr) — Blender 5.2.0 LTS Cycles METAL 3A Sculpt & Bake Pipeline
Generates 6 production GLB assets + assembled Cycles METAL studio beauty render (test-artifacts/studio_hero.png):
  1. pinball_cabinet.glb  — Sculpted walnut-obsidian & aged-bronze cabinet with 26.36° funnel, twin top rail, crescent wings, drain glow
  2. flipper_blade.glb    — Gilded brass pivot + sculpted tapered bronze blade with luminous lapis guide strip
  3. crystal_bumper.glb   — Octahedral faceted luminous crystal bumper on carved bronze lotus pedestal
  4. chime_target.glb     — Pentatonic bronze-frame glazed chime standing target
  5. plunger_rod.glb      — Helical brass spring plunger rod with carved octagonal grip & luminous gem knob
  6. jade_marble.glb      — Luminous mercury-glaze pinball sphere with glowing swirling jade-gold equator bands

Coordinate convention (1 Blender unit = 0.1 m; Three.js TABLE_SCALE = 0.1):
  Physics/Three.js (px, py, pz) -> Blender (bx=px, by=-pz, bz=py).
  Under glTF export_yup=True: (bx, by, bz) -> (bx, bz, -by) == (px, py, pz) with 0.00 error!
"""
import fcntl
import math
import os
import sys
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

PROJ_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/pigment-pinball-xr")
OUT_DIR = PROJ_DIR / "assets" / "glb"
STUDIO_PNG = PROJ_DIR / "test-artifacts" / "studio_hero.png"
LOCK_FILE = "/tmp/blender_metal_bake.lock"

OUT_DIR.mkdir(parents=True, exist_ok=True)
STUDIO_PNG.parent.mkdir(parents=True, exist_ok=True)

# =============================================================================
# 1. SHARED 1:1 EXACT GEOMETRY CONSTANTS (IDENTICAL TO src/config.js & src/physics.js)
# =============================================================================
BALL_R = 0.115
LEFT_X = -1.92
RIGHT_X = 1.50        # Main playfield right wall (left face of shooter divider)
DIVIDER_X = 1.54      # Center of shooter divider wall (thickness 0.08 -> 1.50..1.58)
OUTER_RIGHT_X = 1.92  # Right wall of shooter lane (lane: 1.58..1.92, width 0.34)
SHOOTER_X = 1.75
TOP_ARC_CX = 0.0
TOP_ARC_CZ = -0.78
TOP_ARC_R = 1.92      # Topmost inner wall at z = -2.70; matches x = -1.92 and x = +1.92 seamlessly!

CENTER_X = (LEFT_X + RIGHT_X) * 0.5  # -0.21
SLOPE_ANGLE = 0.46                    # 26.36 deg golden pinball funnel angle
ARC_R = 0.84
PIVOT_DX = 0.85
PIVOT_LX = CENTER_X - PIVOT_DX        # -1.06
PIVOT_RX = CENTER_X + PIVOT_DX        # +0.64
PIVOT_Z = 1.98
FLIPPER_LEN = 0.67
R_START = 0.082
R_END = 0.052
DRAIN_HALF_W = 0.27                   # Drain slot x in [-0.48, +0.06]

# Exact 0.00-step tangent arc derivation (mirrors pigment-ink-pinball FUNNEL invariant)
TOP_LX = PIVOT_LX + math.sin(SLOPE_ANGLE) * R_START
TOP_LZ = PIVOT_Z - math.cos(SLOPE_ANGLE) * R_START
CX_L = LEFT_X + ARC_R                 # -1.08
CX_R = RIGHT_X - ARC_R                # +0.66
ACUT_L = math.pi * 0.5 + SLOPE_ANGLE
ACUT_R = math.pi * 0.5 - SLOPE_ANGLE
LTAN_X = CX_L + math.cos(ACUT_L) * ARC_R
LTAN_Z = TOP_LZ - (TOP_LX - LTAN_X) * math.tan(SLOPE_ANGLE)
ARC_Z = LTAN_Z - math.sin(ACUT_L) * ARC_R


def p2b(px: float, pz: float, py: float = 0.0) -> Vector:
    """Map Three.js/Physics (px, py, pz) -> Blender (bx, by, bz)."""
    return Vector((px, -pz, py))


def sample_arc_xz(cx, cz, r, a0, a1, steps):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        a = a0 + (a1 - a0) * t
        pts.append((cx + math.cos(a) * r, cz + math.sin(a) * r))
    return pts


def merge_pts(parts, eps=0.008):
    out = []
    for part in parts:
        for p in part:
            if not out or math.hypot(out[-1][0] - p[0], out[-1][1] - p[1]) > eps:
                out.append(p)
    return out


def compute_main_inner_loop():
    """Playfield wall polyline in Three.js XZ coordinates (matches physics.js walls 1:1)."""
    tan_s = math.tan(SLOPE_ANGLE)
    top_rx = CENTER_X * 2.0 - TOP_LX
    top_rz = TOP_LZ
    under_drop = R_START * 2.05 / math.cos(SLOPE_ANGLE)
    drain_r = CENTER_X + DRAIN_HALF_W
    drain_l = CENTER_X - DRAIN_HALF_W
    drain_z = top_rz + (top_rx - drain_r) * tan_s + under_drop * 0.72
    drain_bot_z = 2.66

    rtan_x = CX_R + math.cos(ACUT_R) * ARC_R
    rtan_z = ARC_Z + math.sin(ACUT_R) * ARC_R
    ltan_x = CX_L + math.cos(ACUT_L) * ARC_R
    ltan_z = ARC_Z + math.sin(ACUT_L) * ARC_R

    piv_bot_rx = PIVOT_RX - math.sin(SLOPE_ANGLE) * (R_START + 0.015)
    piv_bot_rz = PIVOT_Z + math.cos(SLOPE_ANGLE) * (R_START + 0.015)
    piv_bot_lx = PIVOT_LX + math.sin(SLOPE_ANGLE) * (R_START + 0.015)
    piv_bot_lz = PIVOT_Z + math.cos(SLOPE_ANGLE) * (R_START + 0.015)

    # Top dome covers full width [-1.92 .. +1.92]
    top_dome = sample_arc_xz(TOP_ARC_CX, TOP_ARC_CZ, TOP_ARC_R, math.pi, 2.0 * math.pi, 44)
    # Right shooter outer wall goes straight down to bottom plunger stop
    right_shooter = [(OUTER_RIGHT_X, TOP_ARC_CZ), (OUTER_RIGHT_X, 2.58), (1.58, 2.58), (1.58, -1.25)]
    # Left playfield lower funnel
    left_funnel_arc = sample_arc_xz(CX_L, ARC_Z, ARC_R, ACUT_L, math.pi, 18)
    right_funnel_arc = sample_arc_xz(CX_R, ARC_Z, ARC_R, 0.0, ACUT_R, 18)

    main_right_and_bottom = merge_pts([
        [(RIGHT_X, -1.25), (RIGHT_X, ARC_Z)],
        right_funnel_arc,
        [
            (rtan_x, rtan_z),
            (top_rx, top_rz),
            (piv_bot_rx, piv_bot_rz),
            (drain_r, drain_z),
            (drain_r, drain_bot_z),
            (drain_l, drain_bot_z),
            (drain_l, drain_z),
            (piv_bot_lx, piv_bot_lz),
            (TOP_LX, TOP_LZ),
            (ltan_x, ltan_z),
        ],
        left_funnel_arc,
        [(LEFT_X, ARC_Z), (LEFT_X, TOP_ARC_CZ)],
    ])
    return {
        "top_dome": top_dome,
        "right_shooter": right_shooter,
        "main_funnel": main_right_and_bottom,
        "drain_l": drain_l,
        "drain_r": drain_r,
        "drain_z": drain_z,
        "drain_bot_z": drain_bot_z,
    }


def compute_crescent_wing(side: int):
    """Concentric crescent guide wing with guaranteed 0.308 clearance (>1.34x ball diameter)."""
    def mirror(x, z):
        return (x, z) if side < 0 else (CENTER_X * 2.0 - x, z)

    cx = CX_L
    cz = ARC_Z
    r_mid = 0.48
    half_t = 0.052
    a_start = 2.94
    a_end = 2.08
    steps = 18
    outer_s = []
    inner_s = []
    for i in range(steps + 1):
        t = i / steps
        a = a_start + (a_end - a_start) * t
        outer_s.append(mirror(cx + math.cos(a) * (r_mid + half_t), cz + math.sin(a) * (r_mid + half_t)))
        inner_s.append(mirror(cx + math.cos(a) * (r_mid - half_t), cz + math.sin(a) * (r_mid - half_t)))
    top_cx = cx + math.cos(a_start) * r_mid
    top_cz = cz + math.sin(a_start) * r_mid
    bot_cx = cx + math.cos(a_end) * r_mid
    bot_cz = cz + math.sin(a_end) * r_mid
    cap_top = [mirror(p[0], p[1]) for p in sample_arc_xz(top_cx, top_cz, half_t, a_start + math.pi, a_start, 8)]
    cap_bot = [mirror(p[0], p[1]) for p in sample_arc_xz(bot_cx, bot_cz, half_t, a_end, a_end - math.pi, 8)]
    inner_s.reverse()
    return merge_pts([outer_s, cap_bot, inner_s, cap_top], eps=0.004)


# =============================================================================
# 2. BLENDER SCENE, CYCLES METAL & PROCEDURAL BAKE ENGINE
# =============================================================================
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
        bg.inputs["Color"].default_value = (0.85, 0.88, 0.92, 1.0)
        bg.inputs["Strength"].default_value = 1.0


def ensure_smart_uv(obj, margin=0.015):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def add_bevel(obj, width=0.018, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(28)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True


def set_smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), rotation=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    return obj


def join_parts(parts, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


def make_walnut_obsidian_src(name="Src_WalnutObsidian"):
    """Rich dark walnut-obsidian carved wood grain (Metallic=0.0, subtle warm sheen for OST)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (4.5, 1.1, 4.5)
    nt.links.new(tc.outputs["Object"], mapping.inputs["Vector"])

    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.inputs["Scale"].default_value = 3.2
    wave.inputs["Distortion"].default_value = 5.5
    wave.inputs["Detail"].default_value = 6.0
    nt.links.new(mapping.outputs["Vector"], wave.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 14.0
    noise.inputs["Detail"].default_value = 7.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    # Warm dark walnut (kept bright enough so OST additive display still reveals rich wood grain!)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.22
    ramp.color_ramp.elements[0].color = (0.14, 0.10, 0.08, 1.0)
    ramp.color_ramp.elements[1].position = 0.80
    ramp.color_ramp.elements[1].color = (0.31, 0.22, 0.16, 1.0)
    nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])

    # Pointiness carved wood rim catchlight
    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.50
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.59
    ramp_p.color_ramp.elements[1].color = (0.55, 0.55, 0.55, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MIX"
    nt.links.new(ramp_p.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = (0.48, 0.35, 0.24, 1.0)
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.26
    bump.inputs["Distance"].default_value = 0.015
    nt.links.new(wave.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.56
    return mat


def make_carved_bronze_src(
    name="Src_CarvedBronze",
    dark_col=(0.42, 0.29, 0.13),
    bright_col=(0.76, 0.57, 0.26),
    edge_col=(1.0, 0.86, 0.46),
    bump_scale=14.0,
    bump_strength=0.22,
):
    """
    Antique sculpted Oriental bronze with Pointiness gilded edge wear & hammered patina.
    IRON RULE: Metallic=0.0 on bake source so Cycles DIFFUSE bake captures 100% rich albedo!
    Final Metallic=0.84, Roughness=0.26 is applied right after bake on exported glTF material.
    """
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = bump_scale
    noise.inputs["Detail"].default_value = 7.0
    noise.inputs["Roughness"].default_value = 0.62
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp_m = nt.nodes.new("ShaderNodeValToRGB")
    ramp_m.color_ramp.elements[0].position = 0.25
    ramp_m.color_ramp.elements[0].color = (*dark_col, 1.0)
    ramp_m.color_ramp.elements[1].position = 0.78
    ramp_m.color_ramp.elements[1].color = (*bright_col, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp_m.inputs["Fac"])

    # Pointiness gilded edge wear
    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.515
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.595
    ramp_p.color_ramp.elements[1].color = (0.90, 0.90, 0.90, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix_wear = nt.nodes.new("ShaderNodeMix")
    mix_wear.data_type = "RGBA"
    mix_wear.blend_type = "MIX"
    nt.links.new(ramp_p.outputs["Color"], mix_wear.inputs["Factor"])
    nt.links.new(ramp_m.outputs["Color"], mix_wear.inputs["A"])
    mix_wear.inputs["B"].default_value = (*edge_col, 1.0)
    nt.links.new(mix_wear.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # IRON RULE: Metallic=0.0 during bake!
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.28
    return mat


def make_mercury_jade_src(name="Src_MercuryJade"):
    """Swirled pearlescent silver-jade glaze for pinball marble (Metallic=0 during bake -> 0.72 after)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")

    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "RINGS"
    wave.inputs["Scale"].default_value = 6.5
    wave.inputs["Distortion"].default_value = 4.2
    wave.inputs["Detail"].default_value = 5.0
    nt.links.new(tc.outputs["Object"], wave.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.20
    ramp.color_ramp.elements[0].color = (0.58, 0.88, 0.92, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (0.94, 0.98, 1.00, 1.0)
    nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.10
    bump.inputs["Distance"].default_value = 0.01
    nt.links.new(wave.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.16
    return mat


def make_glaze_emissive(name, base_rgb, emissive_rgb, strength=2.2, roughness=0.18, metallic=0.08):
    """Saturated luminous glaze crystal material (Emission 2.0-2.5, never white-out under ACES!)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Emission Color"].default_value = (*emissive_rgb, 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def bake_material_group(obj, prefix, diff_res, norm_res, ao_strength, out_metallic, out_roughness, norm_strength):
    """Cycles METAL GPU bake for cleanly separated material class (Wood vs Bronze vs Mercury)."""
    ensure_smart_uv(obj, margin=0.016)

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

    # 3. Tangent Normal
    for nt, tn in bake_nodes:
        tn.image = img_norm
        nt.nodes.active = tn
    bpy.context.scene.cycles.bake_type = "NORMAL"
    bpy.context.scene.render.bake.normal_space = "TANGENT"
    bpy.ops.object.bake(type="NORMAL")

    # Composite AO into Diffuse with controlled luminance lift
    d_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    a_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    img_diff.pixels.foreach_get(d_px)
    img_ao.pixels.foreach_get(a_px)

    d_rgba = d_px.reshape((diff_res, diff_res, 4))
    ao = np.clip(a_px.reshape((diff_res, diff_res, 4))[:, :, :3], 0.0, 1.0)
    ao_shaped = np.power(ao, 1.38)
    rgb = d_rgba[:, :, :3] * ((1.0 - ao_strength) + ao_strength * ao_shaped)
    rgb = np.clip(rgb * 1.05 + 0.015, 0.0, 1.0)
    d_rgba[:, :, :3] = rgb
    img_diff.pixels.foreach_set(d_rgba.ravel())
    img_diff.pack()
    img_norm.pack()

    for nt, tn in bake_nodes:
        nt.nodes.remove(tn)
    bpy.data.images.remove(img_ao)

    # Create final clean glTF PBR material (restoring true Metallic=0.84 / Roughness=0.26!)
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


def export_glb(filepath: Path):
    bpy.ops.export_scene.gltf(
        filepath=str(filepath),
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=85,
        export_yup=True,
        export_apply=True,
        export_lights=False,
        export_cameras=False,
    )
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
    kb = filepath.stat().st_size / 1024.0
    print(f"  -> Exported {filepath.name:24s}: {tris:5d} tris, {kb:6.1f} KB")
    return tris, kb


# =============================================================================
# 3. GEOMETRY EXTRUSION HELPERS (POLYLINE RIBBONS & CLOSED POLYGONS)
# =============================================================================
def build_wall_ribbon(name, pts_xz, width, z_bot, z_top, mat, offset_side=0.0, outward_from=None):
    """
    Extrude a smooth rectangular-section wall ribbon along a 2D XZ polyline.
    If outward_from=(ox, oz) is provided, automatically orients offset AWAY from that interior reference point
    so wall thickness NEVER protrudes into the playfield!
    """
    bm = bmesh.new()
    n = len(pts_xz)
    if n < 2:
        bm.free()
        return None

    normals = []
    for i in range(n):
        if i == 0:
            dx = pts_xz[1][0] - pts_xz[0][0]
            dz = pts_xz[1][1] - pts_xz[0][1]
        elif i == n - 1:
            dx = pts_xz[-1][0] - pts_xz[-2][0]
            dz = pts_xz[-1][1] - pts_xz[-2][1]
        else:
            dx1 = pts_xz[i][0] - pts_xz[i - 1][0]
            dz1 = pts_xz[i][1] - pts_xz[i - 1][1]
            l1 = max(1e-6, math.hypot(dx1, dz1))
            dx2 = pts_xz[i + 1][0] - pts_xz[i][0]
            dz2 = pts_xz[i + 1][1] - pts_xz[i][1]
            l2 = max(1e-6, math.hypot(dx2, dz2))
            dx = dx1 / l1 + dx2 / l2
            dz = dz1 / l1 + dz2 / l2
        ln = max(1e-6, math.hypot(dx, dz))
        nx, nz = -dz / ln, dx / ln
        normals.append((nx, nz))

    if outward_from is not None:
        mid = n // 2
        mx, mz = pts_xz[mid]
        vx, vz = mx - outward_from[0], mz - outward_from[1]
        if vx * normals[mid][0] + vz * normals[mid][1] < 0:
            normals = [(-nx, -nz) for (nx, nz) in normals]

    rings = []
    hw = width * 0.5
    for i in range(n):
        px, pz = pts_xz[i]
        nx, nz = normals[i]
        p_in = (px + nx * (offset_side - hw), pz + nz * (offset_side - hw))
        p_out = (px + nx * (offset_side + hw), pz + nz * (offset_side + hw))
        v0 = bm.verts.new(p2b(p_in[0], p_in[1], z_bot))
        v1 = bm.verts.new(p2b(p_out[0], p_out[1], z_bot))
        v2 = bm.verts.new(p2b(p_out[0], p_out[1], z_top))
        v3 = bm.verts.new(p2b(p_in[0], p_in[1], z_top))
        rings.append((v0, v1, v2, v3))

    for i in range(n - 1):
        a = rings[i]
        b = rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((a[k], a[kn], b[kn], b[k]))

    bm.faces.new((rings[0][3], rings[0][2], rings[0][1], rings[0][0]))
    bm.faces.new((rings[-1][0], rings[-1][1], rings[-1][2], rings[-1][3]))
    return create_mesh_obj(name, bm, mat)


def build_extruded_poly(name, pts_xz, z_bot, z_top, mat):
    """Extrude a closed 2D XZ polygon cleanly from z_bot to z_top with top bevel crown."""
    bm = bmesh.new()
    bot_v = [bm.verts.new(p2b(px, pz, z_bot)) for (px, pz) in pts_xz]
    top_v = [bm.verts.new(p2b(px, pz, z_top)) for (px, pz) in pts_xz]
    n = len(pts_xz)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bot_v[i], bot_v[j], top_v[j], top_v[i]))
    bm.faces.new(tuple(reversed(bot_v)))
    bm.faces.new(tuple(top_v))
    return create_mesh_obj(name, bm, mat)


# =============================================================================
# 4. ASSET 1: PINBALL CABINET (pinball_cabinet.glb)
# =============================================================================
def build_pinball_cabinet():
    print("\n[1/6] Building pinball_cabinet.glb (Walnut-Obsidian + Carved Bronze + Luminous Glaze)...")
    reset_scene(samples=24)

    mat_wood = make_walnut_obsidian_src("Src_CabinetWood")
    mat_bronze = make_carved_bronze_src(
        "Src_CabinetBronze",
        dark_col=(0.24, 0.17, 0.08),
        bright_col=(0.56, 0.41, 0.18),
        edge_col=(0.98, 0.80, 0.36),
        bump_scale=12.0,
        bump_strength=0.26,
    )
    mat_glow_jade = make_glaze_emissive("Cabinet_JadeGlow", (0.04, 0.72, 0.60), (0.06, 0.88, 0.72), strength=1.95)
    mat_glow_gold = make_glaze_emissive("Cabinet_GoldGlow", (0.86, 0.50, 0.06), (0.98, 0.62, 0.10), strength=1.95)

    root = bpy.data.objects.new("pinball_cabinet", None)
    bpy.context.collection.objects.link(root)

    wood_parts = []
    bronze_parts = []
    glow_jade_parts = []
    glow_gold_parts = []

    geom_data = compute_main_inner_loop()

    # 1A. Outer museum-box walnut-obsidian base hull (arched top matching R=2.18, straight sides to z=2.86)
    hull_pts = merge_pts([
        sample_arc_xz(TOP_ARC_CX, TOP_ARC_CZ, 2.18, math.pi, 2.0 * math.pi, 36),
        [(2.18, TOP_ARC_CZ), (2.18, 2.86), (-2.18, 2.86), (-2.18, TOP_ARC_CZ)],
    ], eps=0.008)
    base_slab = build_extruded_poly("WalnutBaseHull", hull_pts, -0.34, -0.012, mat_wood)
    add_bevel(base_slab, 0.025, 1)
    wood_parts.append(base_slab)

    # Outer stepped walnut-obsidian side wall collar framing the bronze interior
    outer_rim_pts = merge_pts([
        sample_arc_xz(TOP_ARC_CX, TOP_ARC_CZ, 2.11, math.pi, 2.0 * math.pi, 38),
        [(2.11, TOP_ARC_CZ), (2.11, 2.78), (-2.11, 2.78), (-2.11, TOP_ARC_CZ)],
    ], eps=0.008)
    # Build closed loop for outer walnut frame border
    outer_rim_closed = outer_rim_pts + [outer_rim_pts[0]]
    walnut_frame = build_wall_ribbon("WalnutOuterFrame", outer_rim_closed, 0.16, -0.08, 0.22, mat_wood, offset_side=0.0)
    add_bevel(walnut_frame, 0.016, 1)
    wood_parts.append(walnut_frame)

    # Sculpted underside pedestal feet (gives gallery object floating museum weight)
    for fx, fz in [(-1.55, 2.30), (1.55, 2.30), (-1.45, -1.35), (1.45, -1.35)]:
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.26, radius2=0.18, depth=0.14)
        foot = create_mesh_obj(f"WoodFoot_{fx}_{fz}", bm, mat_wood, location=p2b(fx, fz, -0.40))
        add_bevel(foot, 0.012, 1)
        wood_parts.append(foot)

    # 1B. Precision-matched Carved Bronze Inner Rails (strictly pushed OUTWARD from interior!)
    top_wall = build_wall_ribbon("TopDomeBronzeWall", geom_data["top_dome"], 0.11, -0.01, 0.28, mat_bronze, offset_side=0.055, outward_from=(0.0, -0.78))
    add_bevel(top_wall, 0.014, 1)
    bronze_parts.append(top_wall)

    # Second elevated Twin-Arch Decorative Bronze Crest Rail arching above top dome!
    crest_pts = sample_arc_xz(TOP_ARC_CX, TOP_ARC_CZ, TOP_ARC_R + 0.13, math.pi * 1.06, math.pi * 1.94, 32)
    crest_rail = build_wall_ribbon("TwinArchCrestRail", crest_pts, 0.075, 0.14, 0.36, mat_bronze, offset_side=0.0)
    add_bevel(crest_rail, 0.012, 1)
    bronze_parts.append(crest_rail)

    # Oriental sculpted cloud-finial emblem crowning apex (0, -2.84)
    for ox, oy_h, sx, sy, sz in [
        (0.0, 0.29, 0.54, 0.14, 0.24),
        (-0.34, 0.26, 0.24, 0.11, 0.16),
        (0.34, 0.26, 0.24, 0.11, 0.16),
    ]:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
        fin = create_mesh_obj(f"ApexCrown_{ox}", bm, mat_bronze, location=p2b(ox, -2.82, oy_h))
        add_bevel(fin, 0.022, 1)
        bronze_parts.append(fin)

    # Apex luminous jade inlay medallion
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.11, radius2=0.08, depth=0.06)
    glow_jade_parts.append(create_mesh_obj("ApexJadeGem", bm, mat_glow_jade, location=p2b(0.0, -2.76, 0.38)))

    # Right shooter lane outer wall (x = 1.92) & left playfield wall (x = -1.92)
    shooter_wall = build_wall_ribbon("ShooterOuterBronze", [(1.92, -0.78), (1.92, 2.60)], 0.10, -0.01, 0.27, mat_bronze, offset_side=0.05, outward_from=(0.0, 0.5))
    add_bevel(shooter_wall, 0.012, 1)
    bronze_parts.append(shooter_wall)

    # Shooter divider bronze rib (x = 1.54, thickness 0.08 -> faces at 1.50 and 1.58!)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.08, 3.84, 0.26), verts=bm.verts)
    div_wall = create_mesh_obj("ShooterDivider", bm, mat_bronze, location=p2b(DIVIDER_X, 0.67, 0.12))
    add_bevel(div_wall, 0.012, 1)
    bronze_parts.append(div_wall)

    # Decorative lotus cap on top end of shooter divider (1.54, -1.25)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.062, radius2=0.042, depth=0.31)
    div_cap = create_mesh_obj("DividerFinial", bm, mat_bronze, location=p2b(DIVIDER_X, -1.25, 0.155))
    add_bevel(div_cap, 0.008, 1)
    bronze_parts.append(div_cap)

    # Left outer playfield wall (x = -1.92) down to ARC_Z
    left_wall = build_wall_ribbon("LeftInnerBronze", [(-1.92, -0.78), (-1.92, ARC_Z)], 0.10, -0.01, 0.27, mat_bronze, offset_side=0.05, outward_from=(0.0, 0.5))
    add_bevel(left_wall, 0.012, 1)
    bronze_parts.append(left_wall)

    # Left & Right 26.36° Golden Funnel Rails:
    # Stop cleanly right behind flipper pivots (TOP_LX/TOP_RX) so the twin blades float freely in full relief!
    left_arc = sample_arc_xz(CX_L, ARC_Z, ARC_R, ACUT_L, math.pi, 18)
    left_funnel_pts = merge_pts([
        [(TOP_LX - 0.02, TOP_LZ - 0.01)],
        left_arc,
    ], eps=0.006)
    lf_wall = build_wall_ribbon("LeftFunnelBronze", left_funnel_pts, 0.11, -0.01, 0.25, mat_bronze, offset_side=0.055, outward_from=(CX_L, ARC_Z))
    add_bevel(lf_wall, 0.012, 1)
    bronze_parts.append(lf_wall)

    right_arc = sample_arc_xz(CX_R, ARC_Z, ARC_R, 0.0, ACUT_R, 18)
    top_rx = CENTER_X * 2.0 - TOP_LX
    right_funnel_pts = merge_pts([
        right_arc,
        [(top_rx + 0.02, TOP_LZ - 0.01)],
    ], eps=0.006)
    rf_wall = build_wall_ribbon("RightFunnelBronze", right_funnel_pts, 0.11, -0.01, 0.25, mat_bronze, offset_side=0.055, outward_from=(CX_R, ARC_Z))
    add_bevel(rf_wall, 0.012, 1)
    bronze_parts.append(rf_wall)

    # Low sculpted bronze under-flipper gutter guides flanking the glowing drain trough (kept below flipper sweep!)
    piv_bot_lx = PIVOT_LX + math.sin(SLOPE_ANGLE) * (R_START + 0.06)
    piv_bot_lz = PIVOT_Z + math.cos(SLOPE_ANGLE) * (R_START + 0.06)
    piv_bot_rx = PIVOT_RX - math.sin(SLOPE_ANGLE) * (R_START + 0.06)
    piv_bot_rz = PIVOT_Z + math.cos(SLOPE_ANGLE) * (R_START + 0.06)

    drain_guide_l = build_wall_ribbon(
        "DrainGuideL",
        [(geom_data["drain_l"], geom_data["drain_bot_z"]), (geom_data["drain_l"], geom_data["drain_z"] + 0.03), (piv_bot_lx, piv_bot_lz + 0.03)],
        0.10, -0.01, 0.19, mat_bronze, offset_side=0.05, outward_from=(CENTER_X, 1.8)
    )
    add_bevel(drain_guide_l, 0.010, 1)
    bronze_parts.append(drain_guide_l)

    drain_guide_r = build_wall_ribbon(
        "DrainGuideR",
        [(piv_bot_rx, piv_bot_rz + 0.03), (geom_data["drain_r"], geom_data["drain_z"] + 0.03), (geom_data["drain_r"], geom_data["drain_bot_z"])],
        0.10, -0.01, 0.19, mat_bronze, offset_side=0.05, outward_from=(CENTER_X, 1.8)
    )
    add_bevel(drain_guide_r, 0.010, 1)
    bronze_parts.append(drain_guide_r)

    # Recessed dark walnut-obsidian corner shoulders under the funnels (keeps bronze rails razor sharp!)
    apron_l = [(-2.06, ARC_Z + 0.32), (-2.06, 2.72), (geom_data["drain_l"] - 0.10, 2.72), (geom_data["drain_l"] - 0.10, geom_data["drain_z"] + 0.14), (piv_bot_lx - 0.08, piv_bot_lz + 0.10), (-1.78, ARC_Z + 0.56)]
    ap_l = build_extruded_poly("ApronLeftWood", apron_l, -0.02, 0.12, mat_wood)
    add_bevel(ap_l, 0.012, 1)
    wood_parts.append(ap_l)

    apron_r = [(1.48, ARC_Z + 0.32), (1.36, ARC_Z + 0.56), (piv_bot_rx + 0.08, piv_bot_rz + 0.10), (geom_data["drain_r"] + 0.10, geom_data["drain_z"] + 0.14), (geom_data["drain_r"] + 0.10, 2.72), (1.48, 2.72)]
    ap_r = build_extruded_poly("ApronRightWood", apron_r, -0.02, 0.12, mat_wood)
    add_bevel(ap_r, 0.012, 1)
    wood_parts.append(ap_r)

    # Bottom front bronze crossbar & drain trough surround
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(4.32, 0.18, 0.30), verts=bm.verts)
    front_bar = create_mesh_obj("FrontBronzeApronBar", bm, mat_bronze, location=p2b(0.0, 2.82, 0.11))
    add_bevel(front_bar, 0.018, 1)
    bronze_parts.append(front_bar)

    # Four ornate corner bronze brackets + rivets
    for cx, cz in [(-2.12, 2.78), (2.12, 2.78), (-2.12, -0.78), (2.12, -0.78)]:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.24, 0.24, 0.34), verts=bm.verts)
        brk = create_mesh_obj(f"CornerBracket_{cx}_{cz}", bm, mat_bronze, location=p2b(cx, cz, 0.08))
        add_bevel(brk, 0.020, 1)
        bronze_parts.append(brk)

    # 1C. Left & Right Concentric Crescent Guide Wings (exact 1:1 with physics!)
    for side in (-1, 1):
        w_pts = compute_crescent_wing(side)
        wing = build_extruded_poly(f"CrescentWing_{side}", w_pts, 0.0, 0.21, mat_bronze)
        add_bevel(wing, 0.012, 1)
        bronze_parts.append(wing)

        # Glowing jade guide ribbon along spine of each crescent wing
        cx = CX_L
        cz = ARC_Z
        r_mid = 0.48
        spine = []
        for i in range(15):
            a = 2.90 + (2.12 - 2.90) * (i / 14.0)
            px = cx + math.cos(a) * r_mid
            pz = cz + math.sin(a) * r_mid
            if side > 0:
                px = CENTER_X * 2.0 - px
            spine.append((px, pz))
        glow_strip = build_wall_ribbon(f"WingJadeGlow_{side}", spine, 0.036, 0.205, 0.235, mat_glow_jade, offset_side=0.0)
        glow_jade_parts.append(glow_strip)

    # 1D. Luminous Glaze Accent Strips (Top Dome + Side Slopes + Glowing Drain Trough!)
    top_glow_pts = sample_arc_xz(TOP_ARC_CX, TOP_ARC_CZ, TOP_ARC_R + 0.055, math.pi * 1.03, math.pi * 1.97, 36)
    glow_jade_parts.append(build_wall_ribbon("TopDomeJadeRibbon", top_glow_pts, 0.034, 0.275, 0.305, mat_glow_jade, offset_side=0.0))

    # Side slope luminous strips aligned precisely atop the outward funnel walls
    glow_jade_parts.append(build_wall_ribbon("LeftSlopeGlow", [(LTAN_X - 0.025, LTAN_Z + 0.048), (TOP_LX - 0.04, TOP_LZ + 0.04)], 0.028, 0.246, 0.270, mat_glow_jade))
    rtan_x = CX_R + math.cos(ACUT_R) * ARC_R
    rtan_z = ARC_Z + math.sin(ACUT_R) * ARC_R
    glow_jade_parts.append(build_wall_ribbon("RightSlopeGlow", [(rtan_x + 0.025, rtan_z + 0.048), (top_rx + 0.04, TOP_LZ + 0.04)], 0.028, 0.246, 0.270, mat_glow_jade))

    # Glowing Golden Drain Trough Basin at bottom center!
    drain_w = geom_data["drain_r"] - geom_data["drain_l"]
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(drain_w + 0.06, 0.26, 0.045), verts=bm.verts)
    glow_gold_parts.append(create_mesh_obj("DrainTroughGlow", bm, mat_glow_gold, location=p2b(CENTER_X, 2.54, 0.025)))

    # Glowing Shooter Lane Guide Rails (so player immediately spots launch channel in OST)
    glow_gold_parts.append(build_wall_ribbon("DividerTopGlow", [(DIVIDER_X, -1.20), (DIVIDER_X, 2.48)], 0.028, 0.250, 0.276, mat_glow_gold))

    # Join cleanly by separated material class & run Cycles METAL GPU Bakes!
    obj_wood = join_parts(wood_parts, "Cabinet_WalnutWood")
    obj_bronze = join_parts(bronze_parts, "Cabinet_AgedBronze")
    obj_glow_jade = join_parts(glow_jade_parts, "Cabinet_JadeGlow")
    obj_glow_gold = join_parts(glow_gold_parts, "Cabinet_GoldGlow")

    for o in (obj_wood, obj_bronze, obj_glow_jade, obj_glow_gold):
        o.parent = root

    print("  Baking Cabinet Walnut-Obsidian Wood (1024px Diffuse+AO, 512px Normal, Metallic=0.0)...")
    bake_material_group(obj_wood, "cabinet_wood", 1024, 512, ao_strength=0.50, out_metallic=0.0, out_roughness=0.56, norm_strength=0.75)

    print("  Baking Cabinet Carved Bronze (1024px Diffuse+AO, 512px Normal, Metallic=0.84)...")
    bake_material_group(obj_bronze, "cabinet_bronze", 1024, 512, ao_strength=0.40, out_metallic=0.84, out_roughness=0.26, norm_strength=0.70)

    ensure_smart_uv(obj_glow_jade)
    ensure_smart_uv(obj_glow_gold)

    return export_glb(OUT_DIR / "pinball_cabinet.glb")


# =============================================================================
# 5. ASSET 2: FLIPPER BLADE (flipper_blade.glb)
# =============================================================================
def build_flipper_blade():
    print("\n[2/6] Building flipper_blade.glb (Gilded Pivot + Carved Bronze Blade + Lapis Guide)...")
    reset_scene(samples=24)

    mat_bronze = make_carved_bronze_src(
        "Src_FlipperBronze",
        dark_col=(0.50, 0.34, 0.14),
        bright_col=(0.90, 0.68, 0.28),
        edge_col=(1.0, 0.92, 0.56),
        bump_scale=16.0,
        bump_strength=0.18,
    )
    mat_lapis = make_glaze_emissive("Flipper_LapisGlow", (0.24, 0.64, 1.0), (0.22, 0.62, 1.0), strength=2.3)

    root = bpy.data.objects.new("flipper_blade", None)
    bpy.context.collection.objects.link(root)

    metal_parts = []
    glow_parts = []

    # Tapered capsule silhouette along +X from x=0 (r=R_START=0.082) to x=FLIPPER_LEN=0.67 (r=R_END=0.052)
    pts = []
    # Semicircle around pivot (0,0) from +90° to +270°
    for i in range(13):
        a = math.pi * 0.5 + math.pi * (i / 12.0)
        pts.append((math.cos(a) * R_START, math.sin(a) * R_START))
    # Semicircle around tip (FLIPPER_LEN, 0) from -90° to +90°
    for i in range(13):
        a = -math.pi * 0.5 + math.pi * (i / 12.0)
        pts.append((FLIPPER_LEN + math.cos(a) * R_END, math.sin(a) * R_END))

    blade = build_extruded_poly("FlipperBladeCore", pts, 0.015, 0.20, mat_bronze)
    add_bevel(blade, 0.016, 2)
    metal_parts.append(blade)

    # Stepped gilded brass pivot collar & engraved rivet cap at origin (0,0)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16, radius1=R_START * 1.04, radius2=R_START * 0.92, depth=0.25)
    piv = create_mesh_obj("PivotShaft", bm, mat_bronze, location=(0, 0, 0.125))
    add_bevel(piv, 0.010, 1)
    metal_parts.append(piv)

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=R_START * 0.68, radius2=R_START * 0.44, depth=0.055)
    cap = create_mesh_obj("PivotMedallion", bm, mat_bronze, location=(0, 0, 0.265))
    add_bevel(cap, 0.008, 1)
    metal_parts.append(cap)

    # Raised luminous lapis guide bar along top ridge & side bumper rails
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(FLIPPER_LEN * 0.86, 0.036, 0.035), verts=bm.verts)
    for v in bm.verts:
        if v.co.x > 0:
            v.co.y *= 0.65
    top_bar = create_mesh_obj("FlipperLapisRidge", bm, mat_lapis, location=(FLIPPER_LEN * 0.50, 0, 0.212))
    add_bevel(top_bar, 0.006, 1)
    glow_parts.append(top_bar)

    # Luminous pivot ring halo
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16, radius1=R_START * 0.78, radius2=R_START * 0.78, depth=0.025)
    glow_parts.append(create_mesh_obj("PivotGlowRing", bm, mat_lapis, location=(0, 0, 0.248)))

    obj_metal = join_parts(metal_parts, "Flipper_BronzeMetal")
    obj_glow = join_parts(glow_parts, "Flipper_LapisGlow")
    obj_metal.parent = root
    obj_glow.parent = root

    bake_material_group(obj_metal, "flipper_bronze", 512, 512, ao_strength=0.38, out_metallic=0.86, out_roughness=0.24, norm_strength=0.60)
    ensure_smart_uv(obj_glow)

    return export_glb(OUT_DIR / "flipper_blade.glb")


# =============================================================================
# 6. ASSET 3: CRYSTAL BUMPER (crystal_bumper.glb)
# =============================================================================
def build_crystal_bumper():
    print("\n[3/6] Building crystal_bumper.glb (Octahedral Faceted Crystal + Carved Bronze Lotus Base)...")
    reset_scene(samples=24)

    mat_bronze = make_carved_bronze_src(
        "Src_BumperBronze",
        dark_col=(0.26, 0.18, 0.08),
        bright_col=(0.60, 0.44, 0.19),
        edge_col=(0.98, 0.84, 0.40),
        bump_scale=15.0,
        bump_strength=0.24,
    )
    # Deep gem-saturated crystal glaze (never washes out pastel/white under AgX or ACES!)
    mat_crystal = make_glaze_emissive("Crystal_Core", (0.02, 0.62, 0.50), (0.05, 0.86, 0.70), strength=1.90, roughness=0.14, metallic=0.12)

    root = bpy.data.objects.new("crystal_bumper", None)
    bpy.context.collection.objects.link(root)

    bronze_parts = []
    crystal_parts = []

    # Lower octagonal bronze plinth base (outer radius 0.28 matches physics collision radius!)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.285, radius2=0.255, depth=0.095)
    base1 = create_mesh_obj("LotusPlinth", bm, mat_bronze, location=(0, 0, 0.048))
    add_bevel(base1, 0.012, 1)
    bronze_parts.append(base1)

    # 8 sculpted outward-curling bronze lotus petals cradling the crystal
    for i in range(8):
        ang = i * (math.tau / 8.0)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.11, 0.13, 0.17), verts=bm.verts)
        for v in bm.verts:
            if v.co.z > 0:
                v.co.y *= 0.45
                v.co.x += 0.035
        px = math.cos(ang) * 0.205
        py = math.sin(ang) * 0.205
        petal = create_mesh_obj(f"LotusPetal_{i}", bm, mat_bronze, location=(px, py, 0.145), rotation=(0, math.radians(-16), ang))
        add_bevel(petal, 0.012, 1)
        bronze_parts.append(petal)

    # 4 slender arched bronze cradle ribs clasping the crystal waist
    for i in range(4):
        ang = i * (math.tau / 4.0) + math.pi * 0.25
        px = math.cos(ang) * 0.235
        py = math.sin(ang) * 0.235
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.036, 0.044, 0.28), verts=bm.verts)
        rib = create_mesh_obj(f"CradleRib_{i}", bm, mat_bronze, location=(px, py, 0.26), rotation=(0, math.radians(10), ang))
        add_bevel(rib, 0.008, 1)
        bronze_parts.append(rib)

    # Upper gilded crown bezel ring
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.16, radius2=0.12, depth=0.055)
    crown = create_mesh_obj("CrownCap", bm, mat_bronze, location=(0, 0, 0.44))
    add_bevel(crown, 0.008, 1)
    bronze_parts.append(crown)

    # Octahedral faceted crystal core (sharp jewel-cut facets, flat shaded for crisp light glints!)
    bm = bmesh.new()
    segs = 8
    v_bot = bm.verts.new((0, 0, 0.09))
    v_top = bm.verts.new((0, 0, 0.56))
    ring_lo = [bm.verts.new((math.cos(i * math.tau / segs) * 0.22, math.sin(i * math.tau / segs) * 0.22, 0.21)) for i in range(segs)]
    ring_hi = [bm.verts.new((math.cos((i + 0.5) * math.tau / segs) * 0.20, math.sin((i + 0.5) * math.tau / segs) * 0.20, 0.36)) for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        bm.faces.new((v_bot, ring_lo[j], ring_lo[i]))
        bm.faces.new((ring_lo[i], ring_lo[j], ring_hi[i]))
        bm.faces.new((ring_lo[j], ring_hi[j], ring_hi[i]))
        bm.faces.new((ring_hi[i], ring_hi[j], v_top))
    crys = create_mesh_obj("Crystal_Core_Mesh", bm, mat_crystal)
    # Keep flat-faceted jewel brilliance!
    for p in crys.data.polygons:
        p.use_smooth = False
    crystal_parts.append(crys)

    # Glowing base bumper halo ring right at collision radius 0.28
    bm = bmesh.new()
    segs_r = 24
    r_in, r_out = 0.248, 0.278
    z0, z1 = 0.092, 0.128
    vi0 = [bm.verts.new((math.cos(i * math.tau / segs_r) * r_in, math.sin(i * math.tau / segs_r) * r_in, z0)) for i in range(segs_r)]
    vo0 = [bm.verts.new((math.cos(i * math.tau / segs_r) * r_out, math.sin(i * math.tau / segs_r) * r_out, z0)) for i in range(segs_r)]
    vo1 = [bm.verts.new((math.cos(i * math.tau / segs_r) * r_out, math.sin(i * math.tau / segs_r) * r_out, z1)) for i in range(segs_r)]
    vi1 = [bm.verts.new((math.cos(i * math.tau / segs_r) * r_in, math.sin(i * math.tau / segs_r) * r_in, z1)) for i in range(segs_r)]
    for i in range(segs_r):
        j = (i + 1) % segs_r
        bm.faces.new((vo0[i], vo0[j], vo1[j], vo1[i]))
        bm.faces.new((vo1[i], vo1[j], vi1[j], vi1[i]))
        bm.faces.new((vi1[i], vi1[j], vi0[j], vi0[i]))
        bm.faces.new((vi0[i], vi0[j], vo0[j], vo0[i]))
    ring_obj = create_mesh_obj("Crystal_RimHalo", bm, mat_crystal)
    set_smooth(ring_obj)
    crystal_parts.append(ring_obj)

    obj_bronze = join_parts(bronze_parts, "Bumper_LotusBronze")
    obj_crystal = join_parts(crystal_parts, "Crystal_Core")
    obj_bronze.parent = root
    obj_crystal.parent = root

    bake_material_group(obj_bronze, "bumper_bronze", 512, 512, ao_strength=0.42, out_metallic=0.84, out_roughness=0.25, norm_strength=0.65)
    ensure_smart_uv(obj_crystal)

    return export_glb(OUT_DIR / "crystal_bumper.glb")


# =============================================================================
# 7. ASSET 4: CHIME TARGET (chime_target.glb)
# =============================================================================
def build_chime_target():
    print("\n[4/6] Building chime_target.glb (Pentatonic Bronze Bell Frame + Glazed Chime Face)...")
    reset_scene(samples=24)

    mat_bronze = make_carved_bronze_src(
        "Src_ChimeBronze",
        dark_col=(0.26, 0.18, 0.08),
        bright_col=(0.60, 0.44, 0.19),
        edge_col=(0.98, 0.84, 0.40),
        bump_scale=16.0,
        bump_strength=0.22,
    )
    mat_face = make_glaze_emissive("Chime_Face", (0.06, 0.42, 0.88), (0.10, 0.56, 0.98), strength=1.95, roughness=0.16)

    root = bpy.data.objects.new("chime_target", None)
    bpy.context.collection.objects.link(root)

    bronze_parts = []
    face_parts = []

    # Carved bronze base beam
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.30, 0.12, 0.055), verts=bm.verts)
    b_base = create_mesh_obj("ChimeBase", bm, mat_bronze, location=(0, 0, 0.028))
    add_bevel(b_base, 0.010, 1)
    bronze_parts.append(b_base)

    # Twin side bronze bell-frame pillars
    for sx in (-0.135, 0.135):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.042, 0.075, 0.33), verts=bm.verts)
        pil = create_mesh_obj(f"ChimePillar_{sx}", bm, mat_bronze, location=(sx, 0, 0.19))
        add_bevel(pil, 0.008, 1)
        bronze_parts.append(pil)

    # Arched Oriental upturned eaves crossbeam + suspension loop
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.36, 0.09, 0.052), verts=bm.verts)
    for v in bm.verts:
        if abs(v.co.x) > 0.12:
            v.co.z += 0.022
    beam = create_mesh_obj("ChimeTopBeam", bm, mat_bronze, location=(0, 0, 0.36))
    add_bevel(beam, 0.010, 1)
    bronze_parts.append(beam)

    # Suspended Oriental Bianzhong (trapezoidal flared bronze-framed luminous chime bell!)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.20, 0.088, 0.23), verts=bm.verts)
    for v in bm.verts:
        if v.co.z > 0:
            v.co.x *= 0.76
            v.co.y *= 0.80
    bell = create_mesh_obj("Chime_Face_Bell", bm, mat_face, location=(0, 0, 0.20))
    add_bevel(bell, 0.015, 2)
    face_parts.append(bell)

    # Gilded decorative boss studs across bell waist
    for bx in (-0.055, 0.0, 0.055):
        for bz in (0.14, 0.24):
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.014)
            bronze_parts.append(create_mesh_obj(f"Boss_{bx}_{bz}", bm, mat_bronze, location=(bx, -0.046, bz)))

    obj_bronze = join_parts(bronze_parts, "Chime_BronzeFrame")
    obj_face = join_parts(face_parts, "Chime_Face")
    obj_bronze.parent = root
    obj_face.parent = root

    bake_material_group(obj_bronze, "chime_bronze", 512, 512, ao_strength=0.40, out_metallic=0.84, out_roughness=0.26, norm_strength=0.60)
    ensure_smart_uv(obj_face)

    return export_glb(OUT_DIR / "chime_target.glb")


# =============================================================================
# 8. ASSET 5: PLUNGER ROD (plunger_rod.glb)
# =============================================================================
def build_plunger_rod():
    print("\n[5/6] Building plunger_rod.glb (Helical Brass Spring + Carved Grip + Luminous Knob)...")
    reset_scene(samples=24)

    mat_bronze = make_carved_bronze_src(
        "Src_PlungerBrass",
        dark_col=(0.48, 0.34, 0.14),
        bright_col=(0.88, 0.68, 0.30),
        edge_col=(1.0, 0.92, 0.56),
        bump_scale=16.0,
        bump_strength=0.18,
    )
    mat_gem = make_glaze_emissive("Plunger_RubyGlow", (1.0, 0.30, 0.35), (1.0, 0.28, 0.32), strength=2.25)

    root = bpy.data.objects.new("plunger_rod", None)
    bpy.context.collection.objects.link(root)

    metal_parts = []
    glow_parts = []

    # Axis along Blender -Y (which exports to Three.js +Z toward the player!)
    # Front pusher head at by = 0 -> extends back to handle at by = -0.82
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=16,
        radius1=0.095, radius2=0.088, depth=0.06,
        matrix=Matrix.Rotation(math.radians(90), 4, "X"),
    )
    head = create_mesh_obj("PlungerHead", bm, mat_bronze, location=(0, -0.03, 0))
    add_bevel(head, 0.008, 1)
    metal_parts.append(head)

    # Central polished steel/brass rod shaft
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=12,
        radius1=0.032, radius2=0.032, depth=0.72,
        matrix=Matrix.Rotation(math.radians(90), 4, "X"),
    )
    shaft = create_mesh_obj("PlungerShaft", bm, mat_bronze, location=(0, -0.39, 0))
    set_smooth(shaft)
    metal_parts.append(shaft)

    # True 3D helical spring coils (8 turns around shaft, by = -0.08 to -0.50)
    bm = bmesh.new()
    turns = 8
    steps_per_turn = 14
    total_steps = turns * steps_per_turn
    coil_r = 0.068
    wire_r = 0.013
    ring_segs = 6
    prev_ring = None
    for i in range(total_steps + 1):
        u = i / total_steps
        ang = u * turns * math.tau
        cy = -0.08 - u * 0.42
        cx = math.cos(ang) * coil_r
        cz = math.sin(ang) * coil_r
        center = Vector((cx, cy, cz))
        # Local frame: radial out + axial Y
        rad_dir = Vector((math.cos(ang), 0.0, math.sin(ang)))
        ax_dir = Vector((0.0, 1.0, 0.0))
        ring = []
        for s in range(ring_segs):
            sa = s * (math.tau / ring_segs)
            pt = center + rad_dir * (math.cos(sa) * wire_r) + ax_dir * (math.sin(sa) * wire_r)
            ring.append(bm.verts.new(pt))
        if prev_ring:
            for s in range(ring_segs):
                sn = (s + 1) % ring_segs
                bm.faces.new((prev_ring[s], prev_ring[sn], ring[sn], ring[s]))
        prev_ring = ring
    spring = create_mesh_obj("HelicalSpring", bm, mat_bronze)
    set_smooth(spring)
    metal_parts.append(spring)

    # Rear octagonal carved pull handle collar
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=8,
        radius1=0.115, radius2=0.085, depth=0.14,
        matrix=Matrix.Rotation(math.radians(90), 4, "X"),
    )
    grip = create_mesh_obj("PullHandleCollar", bm, mat_bronze, location=(0, -0.72, 0))
    add_bevel(grip, 0.012, 1)
    metal_parts.append(grip)

    # Luminous vermilion-amber pull orb at rear end
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.088)
    orb = create_mesh_obj("PlungerGemOrb", bm, mat_gem, location=(0, -0.83, 0))
    set_smooth(orb)
    glow_parts.append(orb)

    obj_metal = join_parts(metal_parts, "Plunger_BrassMetal")
    obj_glow = join_parts(glow_parts, "Plunger_GemGlow")
    obj_metal.parent = root
    obj_glow.parent = root

    bake_material_group(obj_metal, "plunger_brass", 512, 512, ao_strength=0.40, out_metallic=0.86, out_roughness=0.24, norm_strength=0.58)
    ensure_smart_uv(obj_glow)

    return export_glb(OUT_DIR / "plunger_rod.glb")


# =============================================================================
# 9. ASSET 6: JADE MARBLE (jade_marble.glb)
# =============================================================================
def build_jade_marble():
    print("\n[6/6] Building jade_marble.glb (Luminous Mercury-Glaze Pinball Sphere)...")
    reset_scene(samples=24)

    mat_mercury = make_mercury_jade_src("Src_MercuryJade")
    mat_glow = make_glaze_emissive("Marble_JadeCore", (0.28, 0.96, 0.92), (0.22, 0.95, 0.88), strength=2.15, roughness=0.12)

    root = bpy.data.objects.new("jade_marble", None)
    bpy.context.collection.objects.link(root)

    # High-craft smooth sphere at radius BALL_R = 0.115
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=BALL_R)
    sphere = create_mesh_obj("Marble_MercuryBody", bm, mat_mercury)
    set_smooth(sphere)
    sphere.parent = root

    # Twin oblique luminous jade-gold meridian bands (gives unmistakable 3D rolling read + OST pop!)
    glow_parts = []
    for rx_deg, ry_deg in [(28, 0), (-32, 65)]:
        bm = bmesh.new()
        segs_u = 28
        segs_v = 6
        major_r = BALL_R * 1.005
        minor_r = 0.009
        rings = []
        for i in range(segs_u):
            u = i * math.tau / segs_u
            cu, su = math.cos(u), math.sin(u)
            ring = []
            for j in range(segs_v):
                v = j * math.tau / segs_v
                r = major_r + math.cos(v) * minor_r
                ring.append(bm.verts.new((cu * r, su * r, math.sin(v) * minor_r)))
            rings.append(ring)
        for i in range(segs_u):
            inext = (i + 1) % segs_u
            for j in range(segs_v):
                jnext = (j + 1) % segs_v
                bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jnext], rings[i][jnext]))
        band = create_mesh_obj(
            f"MarbleBand_{rx_deg}",
            bm,
            mat_glow,
            rotation=(math.radians(rx_deg), math.radians(ry_deg), 0),
        )
        set_smooth(band)
        glow_parts.append(band)

    obj_glow = join_parts(glow_parts, "Marble_LuminousBands")
    obj_glow.parent = root

    bake_material_group(sphere, "marble_mercury", 512, 256, ao_strength=0.18, out_metallic=0.72, out_roughness=0.14, norm_strength=0.35)
    ensure_smart_uv(obj_glow)

    return export_glb(OUT_DIR / "jade_marble.glb")


# =============================================================================
# 10. ASSEMBLED CYCLES METAL STUDIO HERO RENDER (800x600, 24 samples)
# =============================================================================
def render_assembled_studio_hero():
    print("\n=== Rendering Assembled Studio Hero Showcase (test-artifacts/studio_hero.png) ===")
    reset_scene(samples=24)
    scene = bpy.context.scene
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.view_settings.view_transform = "AgX"

    # Moody Oriental gallery studio backdrop
    world = scene.world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.045, 0.072, 0.095, 1.0)
        bg.inputs["Strength"].default_value = 0.75

    def import_glb(fname, loc=(0, 0, 0), rot_deg=(0, 0, 0), scale=1.0, tint_mat=None, tint_rgb=None):
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(OUT_DIR / fname))
        added = [o for o in bpy.context.scene.objects if o not in before]
        holder = bpy.data.objects.new(f"Holder_{fname}", None)
        bpy.context.collection.objects.link(holder)
        holder.location = loc
        holder.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        holder.scale = (scale, scale, scale)
        for o in added:
            if o.parent is None:
                o.parent = holder
            if tint_mat and tint_rgb and o.type == "MESH":
                for idx, m in enumerate(o.data.materials):
                    if m and tint_mat in m.name:
                        m_copy = m.copy()
                        bsdf = m_copy.node_tree.nodes.get("Principled BSDF")
                        if bsdf:
                            bsdf.inputs["Base Color"].default_value = (*tint_rgb, 1.0)
                            bsdf.inputs["Emission Color"].default_value = (*tint_rgb, 1.0)
                        o.data.materials[idx] = m_copy
        return holder

    # 1. Cabinet
    import_glb("pinball_cabinet.glb")

    # 2. Dome-Topped Glazed Playfield Plane (strictly trimmed inside arched cabinet silhouette!)
    pf_pts = merge_pts([
        sample_arc_xz(TOP_ARC_CX, TOP_ARC_CZ, 1.98, math.pi, 2.0 * math.pi, 36),
        [(1.98, TOP_ARC_CZ), (1.98, 2.72), (-1.98, 2.72), (-1.98, TOP_ARC_CZ)],
    ], eps=0.008)
    bm = bmesh.new()
    verts = [bm.verts.new(p2b(px, pz, 0.002)) for (px, pz) in pf_pts]
    bm.faces.new(verts)
    mat_pf = bpy.data.materials.new("PreviewPlayfield")
    nt = mat_pf.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.2
    noise.inputs["Detail"].default_value = 5.0
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (0.045, 0.085, 0.115, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (0.105, 0.175, 0.220, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.42
    pf_obj = create_mesh_obj("PreviewPlayfield", bm, mat_pf)

    # 3. Three Gem-Saturated Crystal Bumpers (Jade, Vermilion, Gamboge)
    bumpers = [
        (-0.74, -0.78, (0.04, 0.76, 0.62)),
        (0.32, -0.78, (0.90, 0.12, 0.18)),
        (-0.21, -0.04, (0.94, 0.56, 0.06)),
    ]
    for bx, bz, rgb in bumpers:
        import_glb("crystal_bumper.glb", loc=p2b(bx, bz, 0.0), tint_mat="Crystal_Core", tint_rgb=rgb)

    # 4. Five Pentatonic Chime Targets along upper arc
    chime_defs = [
        (-152, (0.04, 0.76, 0.62)),
        (-124, (0.08, 0.48, 0.94)),
        (-94,  (0.94, 0.56, 0.06)),
        (-64,  (0.90, 0.12, 0.18)),
        (-36,  (0.62, 0.22, 0.92)),
    ]
    for deg, rgb in chime_defs:
        rad = math.radians(deg)
        cx = CENTER_X + math.cos(rad) * 1.44
        cz = TOP_ARC_CZ + math.sin(rad) * 1.44
        # Face inward toward (CENTER_X, TOP_ARC_CZ)
        yaw_deg = -deg - 90.0
        import_glb("chime_target.glb", loc=p2b(cx, cz, 0.0), rot_deg=(0, 0, yaw_deg), tint_mat="Chime_Face", tint_rgb=rgb)

    # 5. Left & Right Flippers at rest angle 26.36°
    # Note: in Blender, +X rotated by -SLOPE_ANGLE around Z tilts toward -Y (= Three.js +Z)!
    import_glb("flipper_blade.glb", loc=p2b(PIVOT_LX, PIVOT_Z, 0.0), rot_deg=(0, 0, -math.degrees(SLOPE_ANGLE)))
    import_glb("flipper_blade.glb", loc=p2b(PIVOT_RX, PIVOT_Z, 0.0), rot_deg=(0, 0, -(180.0 - math.degrees(SLOPE_ANGLE))))

    # 6. Plunger Rod + 2 Jade Marbles (one in shooter lane, one in play near bumpers!)
    import_glb("plunger_rod.glb", loc=p2b(SHOOTER_X, 2.30, 0.115))
    import_glb("jade_marble.glb", loc=p2b(SHOOTER_X, 2.16, BALL_R + 0.005))
    import_glb("jade_marble.glb", loc=p2b(-0.21, -0.52, BALL_R + 0.005))

    # 3-Point Gallery Studio Lighting
    def add_area(name, loc, rot_deg, energy, size, col):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    add_area("KeyWarm", (4.8, -5.2, 6.2), (42, 0, 38), 680, 3.6, (1.0, 0.91, 0.78))
    add_area("RimJade", (-5.2, 4.5, 4.8), (52, 0, -135), 420, 3.2, (0.45, 0.92, 1.0))
    add_area("FillSoft", (-4.0, -4.5, 3.5), (58, 0, -35), 210, 4.5, (0.86, 0.90, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 45
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    # 3/4 hero elevated view capturing the ENTIRE table including brass plunger knob & twin flippers
    cam_obj.location = Vector((2.9, -7.2, 5.7))
    direction = Vector((0.0, -0.15, 0.05)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    scene.render.filepath = str(STUDIO_PNG)
    bpy.ops.render.render(write_still=True)
    print(f"  -> Studio hero render saved: {STUDIO_PNG}")


def main():
    print(f"Acquiring Blender METAL GPU lock: {LOCK_FILE} ...")
    lock_fh = open(LOCK_FILE, "w")
    try:
        fcntl.flock(lock_fh, fcntl.LOCK_EX)
        print("Lock acquired! Starting 6-asset Cycles METAL sculpt & bake pipeline...")
        stats = {}
        stats["pinball_cabinet.glb"] = build_pinball_cabinet()
        stats["flipper_blade.glb"] = build_flipper_blade()
        stats["crystal_bumper.glb"] = build_crystal_bumper()
        stats["chime_target.glb"] = build_chime_target()
        stats["plunger_rod.glb"] = build_plunger_rod()
        stats["jade_marble.glb"] = build_jade_marble()
        render_assembled_studio_hero()
        print("\n=== ALL 6 GLB ASSETS BAKED & STUDIO HERO RENDERED ===")
        for k, (tris, kb) in stats.items():
            print(f"  {k:24s} | {tris:5d} tris | {kb:6.1f} KB")
    finally:
        fcntl.flock(lock_fh, fcntl.LOCK_UN)
        lock_fh.close()
        print("Released Blender METAL GPU lock.")


if __name__ == "__main__":
    main()
