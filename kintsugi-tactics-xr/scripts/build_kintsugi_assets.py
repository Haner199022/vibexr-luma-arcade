"""
Kintsugi Tactics XR (金缮棋阵) — Blender 5.2.0 LTS Cycles METAL Sculpt & Multi-Material Bake Pipeline
Generates all 7 production GLB assets with strict material separation (Porcelain / Basalt-Obsidian / 24K Gold / Emissive)
and renders a studio showcase of the actual exported GLBs (`test-artifacts/studio_hero.png`).

Coordinate Convention (glTF export_yup=True):
  glTF X = Blender X
  glTF Y = Blender Z  (unit bases sit flush at Blender Z = 0.0 -> glTF Y = 0.0)
  glTF Z = -Blender Y (unit fronts face Blender -Y -> glTF +Z)
"""
import fcntl
import math
import random
import sys
import time
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

PROJ_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/kintsugi-tactics-xr")
GLB_DIR = PROJ_DIR / "assets" / "glb"
ARTIFACT_DIR = PROJ_DIR / "test-artifacts"
STUDIO_HERO_PNG = ARTIFACT_DIR / "studio_hero.png"
LOCK_FILE = "/tmp/blender_metal_bake.lock"

GLB_DIR.mkdir(parents=True, exist_ok=True)
ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)

# 6x6 Board Topology (must match src/config.js identically!)
GRID_SIZE = 6
TILE_STEP = 2.0
LAVA_TILES = {(2, 1), (4, 2), (1, 3), (3, 4)}
MOUNTAIN_TILES = {(0, 1), (5, 2), (2, 4)}


def grid_to_blender_xy(col: int, row: int):
    """Map (col, row) -> Blender (x, y) such that glTF (x, z) = ((col-2.5)*2, (row-2.5)*2)."""
    bx = (col - 2.5) * TILE_STEP
    by = -(row - 2.5) * TILE_STEP
    return bx, by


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


def ensure_smart_uv(obj, margin=0.015):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def add_bevel(obj, width=0.03, segments=2, weighted=True):
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(28)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True
    if weighted:
        try:
            wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
            wn.keep_sharp = False
            bpy.ops.object.modifier_apply(modifier=wn.name)
        except Exception:
            pass


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), rotation=(0, 0, 0), scale=(1, 1, 1)):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.scale = scale
    obj.data.materials.append(mat)
    return obj


def join_parts(parts, name):
    if not parts:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


# ==============================================================================
# PROCEDURAL SOURCE MATERIALS (STRICT LINEAR RGB CALIBRATION — ANTI-CHARCOAL!)
# ==============================================================================

def make_porcelain_src(name="Src_Porcelain"):
    """Warm museum Dehua ivory porcelain (Linear RGB 0.64-0.78, subtle crazing & glaze sheen)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.2
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Roughness"].default_value = 0.55
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 5.8
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    # Warm ivory porcelain base
    ramp_base = nt.nodes.new("ShaderNodeValToRGB")
    ramp_base.color_ramp.elements[0].position = 0.25
    ramp_base.color_ramp.elements[0].color = (0.64, 0.59, 0.52, 1.0)
    ramp_base.color_ramp.elements[1].position = 0.78
    ramp_base.color_ramp.elements[1].color = (0.78, 0.74, 0.67, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp_base.inputs["Fac"])

    # Subtle antique porcelain crazing hairline
    ramp_craze = nt.nodes.new("ShaderNodeValToRGB")
    ramp_craze.color_ramp.elements[0].position = 0.012
    ramp_craze.color_ramp.elements[0].color = (0.80, 0.74, 0.62, 1.0)
    ramp_craze.color_ramp.elements[1].position = 0.065
    ramp_craze.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    nt.links.new(vor.outputs["Distance"], ramp_craze.inputs["Fac"])

    mix_c = nt.nodes.new("ShaderNodeMix")
    mix_c.data_type = "RGBA"
    mix_c.blend_type = "MULTIPLY"
    mix_c.inputs["Factor"].default_value = 0.35
    nt.links.new(ramp_base.outputs["Color"], mix_c.inputs["A"])
    nt.links.new(ramp_craze.outputs["Color"], mix_c.inputs["B"])

    # Gentle edge porcelain highlight
    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.49
    ramp_p.color_ramp.elements[0].color = (0.92, 0.92, 0.92, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.58
    ramp_p.color_ramp.elements[1].color = (1.0, 0.99, 0.95, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix_p = nt.nodes.new("ShaderNodeMix")
    mix_p.data_type = "RGBA"
    mix_p.blend_type = "SCREEN"
    mix_p.inputs["Factor"].default_value = 0.22
    nt.links.new(mix_c.outputs["Result"], mix_p.inputs["A"])
    nt.links.new(ramp_p.outputs["Color"], mix_p.inputs["B"])
    nt.links.new(mix_p.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.14
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.22
    return mat


def make_basalt_src(name="Src_Basalt", is_mech=False):
    """Hand-carved obsidian basalt (Linear RGB 0.030-0.085 + crisp Pointiness bevel ridges so it NEVER reads as flat charcoal)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    n_broad = nt.nodes.new("ShaderNodeTexNoise")
    n_broad.inputs["Scale"].default_value = 1.6 if not is_mech else 4.2
    n_broad.inputs["Detail"].default_value = 6.0
    n_broad.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], n_broad.inputs["Vector"])

    n_fine = nt.nodes.new("ShaderNodeTexNoise")
    n_fine.inputs["Scale"].default_value = 8.5 if not is_mech else 14.0
    n_fine.inputs["Detail"].default_value = 7.0
    n_fine.inputs["Roughness"].default_value = 0.72
    nt.links.new(tc.outputs["Object"], n_fine.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 3.2 if not is_mech else 6.0
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    ramp_rock = nt.nodes.new("ShaderNodeValToRGB")
    ramp_rock.color_ramp.elements[0].position = 0.22
    ramp_rock.color_ramp.elements[0].color = (0.016, 0.019, 0.026, 1.0) if not is_mech else (0.020, 0.023, 0.032, 1.0)
    ramp_rock.color_ramp.elements[1].position = 0.78
    ramp_rock.color_ramp.elements[1].color = (0.044, 0.049, 0.060, 1.0) if not is_mech else (0.056, 0.062, 0.078, 1.0)
    nt.links.new(n_broad.outputs["Fac"], ramp_rock.inputs["Fac"])

    # Crisp mineral edge highlight along carved chamfers
    ramp_edge = nt.nodes.new("ShaderNodeValToRGB")
    ramp_edge.color_ramp.elements[0].position = 0.505
    ramp_edge.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_edge.color_ramp.elements[1].position = 0.585
    ramp_edge.color_ramp.elements[1].color = (0.85, 0.85, 0.85, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_edge.inputs["Fac"])

    mix_edge = nt.nodes.new("ShaderNodeMix")
    mix_edge.data_type = "RGBA"
    mix_edge.blend_type = "MIX"
    nt.links.new(ramp_edge.outputs["Color"], mix_edge.inputs["Factor"])
    nt.links.new(ramp_rock.outputs["Color"], mix_edge.inputs["A"])
    mix_edge.inputs["B"].default_value = (0.14, 0.16, 0.21, 1.0) if is_mech else (0.10, 0.115, 0.145, 1.0)
    nt.links.new(mix_edge.outputs["Result"], bsdf.inputs["Base Color"])

    math_b = nt.nodes.new("ShaderNodeMath")
    math_b.operation = "MULTIPLY_ADD"
    math_b.inputs[1].default_value = 0.65
    nt.links.new(n_fine.outputs["Fac"], math_b.inputs[0])
    nt.links.new(vor.outputs["Distance"], math_b.inputs[2])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.30 if is_mech else 0.52
    bump.inputs["Distance"].default_value = 0.035 if is_mech else 0.055
    nt.links.new(math_b.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.34 if is_mech else 0.66
    return mat


def make_gold24k_src(name="Src_Gold24K"):
    """24K Gilded Gold source material — Metallic=0.0 during bake to capture full rich albedo! Restored to 0.86 on export."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 10.0
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.58
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp_g = nt.nodes.new("ShaderNodeValToRGB")
    ramp_g.color_ramp.elements[0].position = 0.22
    ramp_g.color_ramp.elements[0].color = (0.78, 0.52, 0.12, 1.0)
    ramp_g.color_ramp.elements[1].position = 0.78
    ramp_g.color_ramp.elements[1].color = (1.00, 0.78, 0.26, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp_g.inputs["Fac"])

    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.515
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.595
    ramp_p.color_ramp.elements[1].color = (0.85, 0.85, 0.85, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix_w = nt.nodes.new("ShaderNodeMix")
    mix_w.data_type = "RGBA"
    mix_w.blend_type = "MIX"
    nt.links.new(ramp_p.outputs["Color"], mix_w.inputs["Factor"])
    nt.links.new(ramp_g.outputs["Color"], mix_w.inputs["A"])
    mix_w.inputs["B"].default_value = (1.00, 0.93, 0.56, 1.0)
    nt.links.new(mix_w.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.16
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # CRITICAL: Metallic = 0.0 for bake source so DIFFUSE bake gets 100% rich gold!
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.24
    return mat


def make_emissive_mat(name, base_rgb, emis_rgb, strength=2.2, metallic=0.2, roughness=0.2):
    """Rich saturated emissive material calibrated for ACES / AgX & VITURE OST (never white blowout)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Emission Color"].default_value = (*emis_rgb, 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def bake_material_group(obj, prefix: str, diff_res: int, norm_res: int, ao_strength: float,
                        out_metallic: float, out_roughness: float, norm_strength: float,
                        lift_bias: float = 0.015):
    """Cycles METAL GPU bake for a strictly isolated material class (Porcelain / Basalt / 24K Gold)."""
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

    # 2. Ambient Occlusion (scene-wide contact crevices)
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

    d_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    a_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    img_diff.pixels.foreach_get(d_px)
    img_ao.pixels.foreach_get(a_px)

    d_rgba = d_px.reshape((diff_res, diff_res, 4))
    ao = np.clip(a_px.reshape((diff_res, diff_res, 4))[:, :, :3], 0.0, 1.0)
    ao_shaped = np.power(ao, 1.35)
    rgb = d_rgba[:, :, :3] * ((1.0 - ao_strength) + ao_strength * ao_shaped)
    rgb = np.clip(rgb * 1.03 + lift_bias, 0.0, 1.0)
    d_rgba[:, :, :3] = rgb
    img_diff.pixels.foreach_set(d_rgba.ravel())
    img_diff.pack()
    img_norm.pack()

    for nt, tn in bake_nodes:
        nt.nodes.remove(tn)
    bpy.data.images.remove(img_ao)

    mat = bpy.data.materials.new(f"{prefix}_PBR")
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


def export_glb(out_path: Path, jpeg_quality=84):
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=jpeg_quality,
        export_yup=True,
        export_apply=True,
        export_lights=False,
        export_cameras=False,
    )
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
    kb = out_path.stat().st_size / 1024.0
    print(f"  [GLB] {out_path.name:26s} | {tris:6d} tris | {kb:6.1f} KB")
    return tris, kb


# ==============================================================================
# SHARED HELPER GEOMETRIES
# ==============================================================================

def add_kintsugi_pedestal(gold_parts, basalt_parts, glow_parts, mat_gold, mat_basalt, mat_glow, r_base=0.76):
    """Collector-grade stepped octagonal 24K gilded pedestal (base flush at Z=0.0, top at Z=0.24)."""
    # Lower dark obsidian footing ring (anchors visual weight on dark basalt board)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8,
                          radius1=r_base, radius2=r_base * 0.94, depth=0.09,
                          matrix=Matrix.Translation((0, 0, 0.045)))
    o = create_mesh_obj("PedFoot", bm, mat_basalt)
    add_bevel(o, 0.015, 2)
    basalt_parts.append(o)

    # Upper 24K gold stepped plinth
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8,
                          radius1=r_base * 0.90, radius2=r_base * 0.78, depth=0.14,
                          matrix=Matrix.Translation((0, 0, 0.16)))
    o2 = create_mesh_obj("PedGold", bm, mat_gold)
    add_bevel(o2, 0.018, 2)
    gold_parts.append(o2)

    # Fine luminous 24K kintsugi seam ring tucked between layers
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8,
                          radius1=r_base * 0.915, radius2=r_base * 0.915, depth=0.028,
                          matrix=Matrix.Translation((0, 0, 0.095)))
    glow_parts.append(create_mesh_obj("PedSeam", bm, mat_glow))


def add_kintsugi_seam_ribbon(glow_parts, mat_glow, pts, thickness=0.036, name="KintsugiSeam"):
    """Creates a crisp raised 3D liquid-gold kintsugi crack line connecting 3D surface points."""
    for i in range(len(pts) - 1):
        p0 = Vector(pts[i])
        p1 = Vector(pts[i + 1])
        d = p1 - p0
        length = d.length
        if length < 1e-4:
            continue
        mid = (p0 + p1) * 0.5
        quat = Vector((0, 0, 1)).rotation_difference(d.normalized())
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(thickness, thickness * 0.75, length + thickness * 0.5), verts=bm.verts)
        o = create_mesh_obj(f"{name}_{i}", bm, mat_glow, location=mid, rotation=quat.to_euler())
        glow_parts.append(o)


# ==============================================================================
# 1. TACTICS BOARD (tactics_board.glb) — 6x6 Molten Basalt & 24K Gold Diorama
# ==============================================================================

def build_tactics_board():
    print("\n=== [1/7] Building tactics_board.glb ===")
    reset_scene(samples=24)
    rng = random.Random(20260606)

    mat_basalt = make_basalt_src("Src_BoardBasalt", is_mech=False)
    mat_gold = make_gold24k_src("Src_BoardGold")
    mat_lava = make_emissive_mat("Board_MoltenLava", (1.0, 0.18, 0.01), (1.0, 0.16, 0.01), strength=3.2, metallic=0.04, roughness=0.22)
    mat_kintsugi = make_emissive_mat("Board_GoldVeins", (1.0, 0.60, 0.06), (1.0, 0.54, 0.04), strength=2.6, metallic=0.35, roughness=0.16)

    root = bpy.data.objects.new("tactics_board", None)
    bpy.context.collection.objects.link(root)

    basalt_parts = []
    gold_parts = []
    lava_parts = []
    vein_parts = []

    # 1A. 6x6 Grid Tiles (top faces at Z = 0.0!)
    for row in range(GRID_SIZE):
        for col in range(GRID_SIZE):
            bx, by = grid_to_blender_xy(col, row)
            coord = (col, row)

            if coord in LAVA_TILES:
                # Recessed glowing molten chasm tile with broken basalt ledges around perimeter
                bm = bmesh.new()
                bmesh.ops.create_cube(bm, size=1.0)
                bmesh.ops.scale(bm, vec=(1.90, 1.90, 0.12), verts=bm.verts)
                lava_parts.append(create_mesh_obj(f"LavaPool_{col}_{row}", bm, mat_lava, location=(bx, by, -0.34)))

                # 4 jagged fractured basalt rim ledges framing the molten pit
                rim_specs = [
                    (0.0, 0.80, 1.88, 0.30),
                    (0.0, -0.80, 1.88, 0.30),
                    (0.80, 0.0, 0.30, 1.32),
                    (-0.80, 0.0, 0.30, 1.32),
                ]
                for ri, (ox, oy, sx, sy) in enumerate(rim_specs):
                    bm = bmesh.new()
                    bmesh.ops.create_cube(bm, size=1.0)
                    bmesh.ops.scale(bm, vec=(sx, sy, 0.38), verts=bm.verts)
                    o = create_mesh_obj(f"LavaRim_{col}_{row}_{ri}", bm, mat_basalt, location=(bx + ox, by + oy, -0.195))
                    add_bevel(o, 0.04, 2)
                    basalt_parts.append(o)

                # 2 small dark floating basalt islets inside lava for rich depth
                for fi, (fx, fy, fr) in enumerate([(-0.26, 0.18, 0.22), (0.28, -0.22, 0.17)]):
                    bm = bmesh.new()
                    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6,
                                          radius1=fr, radius2=fr * 0.72, depth=0.14)
                    o = create_mesh_obj(f"LavaCrust_{col}_{row}_{fi}", bm, mat_basalt,
                                        location=(bx + fx, by + fy, -0.25), rotation=(0, 0, rng.uniform(0, 3.14)))
                    add_bevel(o, 0.02, 1)
                    basalt_parts.append(o)
                continue

            # Standard carved basalt tile slab (flush top Z = 0.0, tiny artisanal jitter)
            jz = rng.uniform(-0.008, 0.008)
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(1.86, 1.86, 0.42), verts=bm.verts)
            slab = create_mesh_obj(f"Tile_{col}_{row}", bm, mat_basalt, location=(bx, by, -0.21 + jz))
            add_bevel(slab, 0.05, 2)
            basalt_parts.append(slab)

            # Subtle recessed gold corner inlays on alternate checkerboard tiles for crisp tactical readability!
            if (col + row) % 2 == 0 and coord not in MOUNTAIN_TILES:
                bm = bmesh.new()
                bmesh.ops.create_cube(bm, size=1.0)
                bmesh.ops.scale(bm, vec=(1.58, 1.58, 0.02), verts=bm.verts)
                # Slightly below slab top except corners? Better: 4 crisp tiny gilded corner studs!
                bm.free()
                for sx in (-0.78, 0.78):
                    for sy in (-0.78, 0.78):
                        bm2 = bmesh.new()
                        bmesh.ops.create_cube(bm2, size=1.0)
                        bmesh.ops.scale(bm2, vec=(0.12, 0.12, 0.03), verts=bm2.verts)
                        gold_parts.append(create_mesh_obj(f"Stud_{col}_{row}_{sx}_{sy}", bm2, mat_gold,
                                                          location=(bx + sx, by + sy, -0.004 + jz)))

            # 3 Mountain Pillar Cover Obstacles (hexagonal basalt column cluster + glowing 24K gold vein!)
            if coord in MOUNTAIN_TILES:
                pillars = [
                    (0.0, 0.0, 0.56, 0.42, 1.58, 0.05),
                    (-0.46, 0.36, 0.36, 0.28, 0.96, -0.08),
                    (0.44, -0.34, 0.32, 0.25, 0.76, 0.10),
                ]
                for pi, (px, py, r1, r2, h, tilt) in enumerate(pillars):
                    bm = bmesh.new()
                    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6,
                                          radius1=r1, radius2=r2, depth=h,
                                          matrix=Matrix.Translation((0, 0, h * 0.5)))
                    for v in bm.verts:
                        if v.co.z > h * 0.8:
                            v.co.z += v.co.x * 0.28
                    o = create_mesh_obj(f"Mtn_{col}_{row}_{pi}", bm, mat_basalt,
                                        location=(bx + px, by + py, -0.04),
                                        rotation=(tilt, -tilt * 0.7, pi * 0.9))
                    add_bevel(o, 0.032, 2)
                    basalt_parts.append(o)

                # Glowing 24K kintsugi fissure belt wrapping main basalt pillar clearly outside rock shell
                bm = bmesh.new()
                bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6,
                                      radius1=0.58, radius2=0.55, depth=0.09)
                vein_parts.append(create_mesh_obj(f"MtnGoldVein_{col}_{row}", bm, mat_kintsugi,
                                                  location=(bx, by, 0.72), rotation=(0.14, -0.10, 0.2)))

    # 1B. Subtle glowing molten seam bed underneath the 0.14 grid gaps between tiles!
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(11.90, 11.90, 0.08), verts=bm.verts)
    vein_parts.append(create_mesh_obj("GridGoldSubBed", bm, mat_kintsugi, location=(0, 0, -0.39)))

    # 1C. Sculpted Floating Stepped Obsidian Basalt Plinth Base (tapering down to Z = -2.40)
    plinth_tiers = [
        (12.60, 12.20, 0.56, -0.68),
        (11.30, 9.60, 0.68, -1.26),
        (8.80, 6.20, 0.62, -1.86),
        (5.20, 2.80, 0.42, -2.30),
    ]
    for ti, (w_top, w_bot, h, zc) in enumerate(plinth_tiers):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(w_top, w_top, h), verts=bm.verts)
        ratio = w_bot / w_top
        for v in bm.verts:
            if v.co.z < 0:
                v.co.x *= ratio
                v.co.y *= ratio
        o = create_mesh_obj(f"PlinthTier_{ti}", bm, mat_basalt, location=(0, 0, zc))
        add_bevel(o, 0.08, 2)
        basalt_parts.append(o)

    # Glowing antigravity molten ring underneath floating basalt pedestal
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16,
                          radius1=3.9, radius2=3.5, depth=0.12)
    lava_parts.append(create_mesh_obj("UndersideCoreRing", bm, mat_lava, location=(0, 0, -2.14)))

    # 1D. 24K Gilded Perimeter Frame & Sculpted Corner Clasps
    frame_bars = [
        (0.0, 6.28, 12.92, 0.36, 0.32),
        (0.0, -6.28, 12.92, 0.36, 0.32),
        (6.28, 0.0, 0.36, 12.20, 0.32),
        (-6.28, 0.0, 0.36, 12.20, 0.32),
    ]
    for fi, (fx, fy, sx, sy, sz) in enumerate(frame_bars):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
        o = create_mesh_obj(f"GoldFrame_{fi}", bm, mat_gold, location=(fx, fy, -0.14))
        add_bevel(o, 0.04, 2)
        gold_parts.append(o)

    for cx in (-6.36, 6.36):
        for cy in (-6.36, 6.36):
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(0.74, 0.74, 0.48), verts=bm.verts)
            o = create_mesh_obj(f"CornerClasp_{cx}_{cy}", bm, mat_gold, location=(cx, cy, -0.12))
            add_bevel(o, 0.05, 2)
            gold_parts.append(o)

            bm2 = bmesh.new()
            bmesh.ops.create_icosphere(bm2, subdivisions=2, radius=0.14)
            vein_parts.append(create_mesh_obj(f"CornerGem_{cx}_{cy}", bm2, mat_kintsugi, location=(cx, cy, 0.14)))

    # Join by material class & Cycles METAL bake
    obj_basalt = join_parts(basalt_parts, "Board_Basalt")
    obj_gold = join_parts(gold_parts, "Board_GoldFrame")
    obj_lava = join_parts(lava_parts, "Board_LavaGlow")
    obj_vein = join_parts(vein_parts, "Board_GoldVeins")
    for o in (obj_basalt, obj_gold, obj_lava, obj_vein):
        o.parent = root

    bake_material_group(obj_basalt, "board_basalt", 1024, 1024, ao_strength=0.52, out_metallic=0.0, out_roughness=0.62, norm_strength=1.15, lift_bias=0.002)
    bake_material_group(obj_gold, "board_gold", 512, 512, ao_strength=0.34, out_metallic=0.86, out_roughness=0.24, norm_strength=0.65, lift_bias=0.015)
    ensure_smart_uv(obj_lava)
    ensure_smart_uv(obj_vein)

    return export_glb(GLB_DIR / "tactics_board.glb", jpeg_quality=84)


# ==============================================================================
# 2. KINTSUGI WARDEN (kintsugi_warden.glb) — Heavy Porcelain Shield Knight
# ==============================================================================

def build_kintsugi_warden():
    print("\n=== [2/7] Building kintsugi_warden.glb ===")
    reset_scene(samples=24)

    mat_porc = make_porcelain_src("Src_WardenPorc")
    mat_gold = make_gold24k_src("Src_WardenGold")
    mat_basalt = make_basalt_src("Src_WardenBase", is_mech=True)
    mat_glow = make_emissive_mat("Warden_KintsugiGlow", (1.0, 0.62, 0.06), (1.0, 0.54, 0.04), strength=2.85, metallic=0.35, roughness=0.16)

    root = bpy.data.objects.new("kintsugi_warden", None)
    bpy.context.collection.objects.link(root)

    porc_parts, gold_parts, basalt_parts, glow_parts = [], [], [], []
    add_kintsugi_pedestal(gold_parts, basalt_parts, glow_parts, mat_gold, mat_basalt, mat_glow, r_base=0.78)

    # Lower porcelain armored skirt / greaves
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.56, radius2=0.40, depth=0.62,
                          matrix=Matrix.Translation((0, 0, 0.54)))
    o = create_mesh_obj("WardenSkirt", bm, mat_porc)
    add_bevel(o, 0.03, 2)
    porc_parts.append(o)

    # Broad porcelain cuirass torso
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.94, 0.64, 0.86), verts=bm.verts)
    for v in bm.verts:
        if v.co.z < 0:
            v.co.x *= 0.76
            v.co.y *= 0.82
        if v.co.y < 0 and v.co.z > 0:
            v.co.y -= 0.08
    o = create_mesh_obj("WardenTorso", bm, mat_porc, location=(0, 0.02, 1.24))
    add_bevel(o, 0.06, 2)
    porc_parts.append(o)

    # Twin flared porcelain pauldrons trimmed with 24K gold bands
    for sx in (-0.56, 0.56):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.40, 0.56, 0.42), verts=bm.verts)
        o = create_mesh_obj(f"Pauldron_{sx}", bm, mat_porc, location=(sx, 0.04, 1.54), rotation=(0, math.radians(-18 if sx > 0 else 18), 0))
        add_bevel(o, 0.045, 2)
        porc_parts.append(o)

        bm2 = bmesh.new()
        bmesh.ops.create_cube(bm2, size=1.0)
        bmesh.ops.scale(bm2, vec=(0.44, 0.60, 0.09), verts=bm2.verts)
        g = create_mesh_obj(f"PauldronTrim_{sx}", bm2, mat_gold, location=(sx * 1.03, 0.04, 1.38), rotation=(0, math.radians(-18 if sx > 0 else 18), 0))
        add_bevel(g, 0.015, 2)
        gold_parts.append(g)

    # Golden armored waist belt
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.45, radius2=0.46, depth=0.14,
                          matrix=Matrix.Translation((0, 0.02, 0.85)))
    g = create_mesh_obj("WardenBelt", bm, mat_gold)
    add_bevel(g, 0.02, 2)
    gold_parts.append(g)

    # Knight porcelain helm + gilded faceplate & crest plume
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.31, radius2=0.24, depth=0.46,
                          matrix=Matrix.Translation((0, 0.02, 1.94)))
    o = create_mesh_obj("WardenHelm", bm, mat_porc)
    add_bevel(o, 0.04, 2)
    porc_parts.append(o)

    # Gilded helm crest
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.11, 0.56, 0.34), verts=bm.verts)
    for v in bm.verts:
        if v.co.z > 0 and v.co.y > 0:
            v.co.z += 0.14
    g = create_mesh_obj("HelmCrest", bm, mat_gold, location=(0, 0.08, 2.22))
    add_bevel(g, 0.02, 2)
    gold_parts.append(g)

    # Glowing visor eye slit facing front (-Y)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.34, 0.08, 0.07), verts=bm.verts)
    glow_parts.append(create_mesh_obj("VisorGlow", bm, mat_glow, location=(0, -0.25, 1.95)))

    # HERO PROP 1: Monumental Curved Ivory-Porcelain Tower Shield (Front-Left, facing -Y)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.88, 0.14, 1.38), verts=bm.verts)
    for v in bm.verts:
        if v.co.z < 0:
            v.co.x *= 0.74
        # Gentle convex curve outward toward -Y
        v.co.y += (v.co.x * v.co.x) * 0.24
    sh = create_mesh_obj("TowerShield", bm, mat_porc, location=(-0.38, -0.52, 1.06), rotation=(math.radians(-6), 0, math.radians(16)))
    add_bevel(sh, 0.032, 2)
    porc_parts.append(sh)

    # 24K Gilded Shield Rim & Central Boss
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.94, 0.11, 0.12), verts=bm.verts)
    for zoff in (0.66, -0.62):
        bm2 = bmesh.new()
        bmesh.ops.create_cube(bm2, size=1.0)
        bmesh.ops.scale(bm2, vec=(0.92 if zoff > 0 else 0.72, 0.16, 0.11), verts=bm2.verts)
        g = create_mesh_obj(f"ShieldTrim_{zoff}", bm2, mat_gold, location=(-0.38, -0.52, 1.06 + zoff), rotation=(math.radians(-6), 0, math.radians(16)))
        add_bevel(g, 0.015, 2)
        gold_parts.append(g)
    bm.free()

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.20, radius2=0.06, depth=0.14,
                          matrix=Matrix.Rotation(math.radians(90), 4, "X"))
    g = create_mesh_obj("ShieldBoss", bm, mat_gold, location=(-0.40, -0.64, 1.12), rotation=(math.radians(-6), 0, math.radians(16)))
    add_bevel(g, 0.012, 2)
    gold_parts.append(g)

    # HERO PROP 2: Heavy Gilded Ram-Gauntlet Punch Fist (Front-Right, -Y)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.34, 0.56, 0.36), verts=bm.verts)
    g = create_mesh_obj("RamGauntlet", bm, mat_gold, location=(0.56, -0.34, 1.04), rotation=(0, 0, math.radians(-10)))
    add_bevel(g, 0.038, 2)
    gold_parts.append(g)

    # 24K Luminous Kintsugi Crack Veins traversing Tower Shield & Torso (crisp raised gold veins!)
    add_kintsugi_seam_ribbon(glow_parts, mat_glow, [
        (-0.62, -0.58, 1.62), (-0.42, -0.66, 1.28), (-0.48, -0.66, 0.96), (-0.22, -0.60, 0.54)
    ], thickness=0.056, name="ShieldCrack")
    add_kintsugi_seam_ribbon(glow_parts, mat_glow, [
        (-0.42, -0.66, 1.28), (-0.16, -0.62, 1.38)
    ], thickness=0.042, name="ShieldCrackBranch")
    add_kintsugi_seam_ribbon(glow_parts, mat_glow, [
        (-0.34, -0.35, 1.56), (0.04, -0.36, 1.28), (0.28, -0.32, 0.98)
    ], thickness=0.050, name="TorsoCrackF")
    add_kintsugi_seam_ribbon(glow_parts, mat_glow, [
        (0.32, 0.37, 1.54), (-0.06, 0.37, 1.20), (-0.28, 0.35, 0.88)
    ], thickness=0.050, name="TorsoCrackB")

    obj_porc = join_parts(porc_parts, "Warden_Porcelain")
    obj_gold = join_parts(gold_parts, "Warden_Gold")
    obj_bas = join_parts(basalt_parts, "Warden_Base")
    obj_glow = join_parts(glow_parts, "Warden_KintsugiGlow")
    for o in (obj_porc, obj_gold, obj_bas, obj_glow):
        o.parent = root

    bake_material_group(obj_porc, "warden_porc", 512, 512, ao_strength=0.34, out_metallic=0.0, out_roughness=0.20, norm_strength=0.35, lift_bias=0.02)
    bake_material_group(obj_gold, "warden_gold", 512, 512, ao_strength=0.32, out_metallic=0.86, out_roughness=0.23, norm_strength=0.55, lift_bias=0.015)
    bake_material_group(obj_bas, "warden_base", 256, 256, ao_strength=0.40, out_metallic=0.0, out_roughness=0.42, norm_strength=0.50, lift_bias=0.008)
    ensure_smart_uv(obj_glow)

    return export_glb(GLB_DIR / "kintsugi_warden.glb")


# ==============================================================================
# 3. KINTSUGI ARCHER (kintsugi_archer.glb) — Piercing Gold-Laser Crossbow
# ==============================================================================

def build_kintsugi_archer():
    print("\n=== [3/7] Building kintsugi_archer.glb ===")
    reset_scene(samples=24)

    mat_porc = make_porcelain_src("Src_ArcherPorc")
    mat_gold = make_gold24k_src("Src_ArcherGold")
    mat_basalt = make_basalt_src("Src_ArcherBase", is_mech=True)
    mat_glow = make_emissive_mat("Archer_KintsugiGlow", (1.0, 0.62, 0.06), (1.0, 0.54, 0.04), strength=2.85, metallic=0.32, roughness=0.16)

    root = bpy.data.objects.new("kintsugi_archer", None)
    bpy.context.collection.objects.link(root)

    porc_parts, gold_parts, basalt_parts, glow_parts = [], [], [], []
    add_kintsugi_pedestal(gold_parts, basalt_parts, glow_parts, mat_gold, mat_basalt, mat_glow, r_base=0.74)

    # Slender sculpted porcelain robe silhouette
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.52, radius2=0.26, depth=0.92,
                          matrix=Matrix.Translation((0, 0.04, 0.68)))
    o = create_mesh_obj("ArcherRobe", bm, mat_porc)
    add_bevel(o, 0.028, 2)
    porc_parts.append(o)

    # Elegant tapered upper porcelain bodice & flowing back cloak
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.28, radius2=0.38, depth=0.64,
                          matrix=Matrix.Translation((0, 0.02, 1.44)))
    o = create_mesh_obj("ArcherBodice", bm, mat_porc)
    add_bevel(o, 0.032, 2)
    porc_parts.append(o)

    # Swept back porcelain scarf/mantle
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.56, 0.14, 1.05), verts=bm.verts)
    for v in bm.verts:
        if v.co.z < 0:
            v.co.y += 0.24
            v.co.x *= 1.18
    o = create_mesh_obj("ArcherCloak", bm, mat_porc, location=(0, 0.32, 1.18), rotation=(math.radians(14), 0, 0))
    add_bevel(o, 0.03, 2)
    porc_parts.append(o)

    # Hooded porcelain head + golden targeting diadem
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.28, radius2=0.14, depth=0.50,
                          matrix=Matrix.Translation((0, 0.02, 2.04)))
    o = create_mesh_obj("ArcherHood", bm, mat_porc)
    add_bevel(o, 0.035, 2)
    porc_parts.append(o)

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.31, radius2=0.30, depth=0.08,
                          matrix=Matrix.Translation((0, 0.02, 1.80)))
    g = create_mesh_obj("ArcherCollar", bm, mat_gold)
    add_bevel(g, 0.015, 2)
    gold_parts.append(g)

    # Glowing monocle eye facing -Y
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.075)
    glow_parts.append(create_mesh_obj("ArcherVisor", bm, mat_glow, location=(0.0, -0.22, 1.98)))

    # HERO PROP: Winged 24K Gold & Porcelain Rail-Crossbow aiming forward (-Y)!
    # Central stock rail
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.18, 1.12, 0.16), verts=bm.verts)
    g = create_mesh_obj("CrossbowRail", bm, mat_gold, location=(0, -0.52, 1.38))
    add_bevel(g, 0.022, 2)
    gold_parts.append(g)

    # Twin swept winged bow limbs (porcelain cores + gilded tips)
    for side in (-1.0, 1.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.78, 0.16, 0.14), verts=bm.verts)
        for v in bm.verts:
            if v.co.x * side > 0:
                v.co.y += 0.24
                v.co.z += 0.06
        o = create_mesh_obj(f"BowWingPorc_{side}", bm, mat_porc, location=(side * 0.42, -0.78, 1.40), rotation=(0, 0, side * math.radians(-16)))
        add_bevel(o, 0.022, 2)
        porc_parts.append(o)

        bm2 = bmesh.new()
        bmesh.ops.create_cube(bm2, size=1.0)
        bmesh.ops.scale(bm2, vec=(0.24, 0.18, 0.18), verts=bm2.verts)
        g = create_mesh_obj(f"BowTipGold_{side}", bm2, mat_gold, location=(side * 0.80, -0.56, 1.44), rotation=(0, 0, side * math.radians(-26)))
        add_bevel(g, 0.018, 2)
        gold_parts.append(g)

    # Luminous 24K Laser Bolt nocked & ready along rail (-Y) + energy bowstring!
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.055, radius2=0.012, depth=1.34,
                          matrix=Matrix.Rotation(math.radians(90), 4, "X"))
    glow_parts.append(create_mesh_obj("LaserArrow", bm, mat_glow, location=(0, -0.68, 1.49)))

    add_kintsugi_seam_ribbon(glow_parts, mat_glow, [(-0.78, -0.56, 1.46), (0.0, -0.22, 1.48), (0.78, -0.56, 1.46)],
                             thickness=0.024, name="BowString")
    # Kintsugi cracks on robe & cloak
    add_kintsugi_seam_ribbon(glow_parts, mat_glow, [(-0.22, -0.29, 1.56), (0.08, -0.36, 1.10), (-0.18, -0.48, 0.44)],
                             thickness=0.048, name="RobeCrackF")
    add_kintsugi_seam_ribbon(glow_parts, mat_glow, [(0.16, 0.44, 1.56), (-0.10, 0.50, 1.06), (0.14, 0.58, 0.68)],
                             thickness=0.048, name="CloakCrackB")

    obj_porc = join_parts(porc_parts, "Archer_Porcelain")
    obj_gold = join_parts(gold_parts, "Archer_Gold")
    obj_bas = join_parts(basalt_parts, "Archer_Base")
    obj_glow = join_parts(glow_parts, "Archer_KintsugiGlow")
    for o in (obj_porc, obj_gold, obj_bas, obj_glow):
        o.parent = root

    bake_material_group(obj_porc, "archer_porc", 512, 512, ao_strength=0.34, out_metallic=0.0, out_roughness=0.20, norm_strength=0.35, lift_bias=0.02)
    bake_material_group(obj_gold, "archer_gold", 512, 512, ao_strength=0.32, out_metallic=0.86, out_roughness=0.23, norm_strength=0.55, lift_bias=0.015)
    bake_material_group(obj_bas, "archer_base", 256, 256, ao_strength=0.40, out_metallic=0.0, out_roughness=0.42, norm_strength=0.50, lift_bias=0.008)
    ensure_smart_uv(obj_glow)

    return export_glb(GLB_DIR / "kintsugi_archer.glb")


# ==============================================================================
# 4. KINTSUGI PULSE (kintsugi_pulse.glb) — Zen Gravity-Wave Monk
# ==============================================================================

def build_kintsugi_pulse():
    print("\n=== [4/7] Building kintsugi_pulse.glb ===")
    reset_scene(samples=24)

    mat_porc = make_porcelain_src("Src_PulsePorc")
    mat_gold = make_gold24k_src("Src_PulseGold")
    mat_basalt = make_basalt_src("Src_PulseBase", is_mech=True)
    mat_glow = make_emissive_mat("Pulse_KintsugiGlow", (1.0, 0.62, 0.06), (1.0, 0.54, 0.04), strength=2.85, metallic=0.32, roughness=0.16)

    root = bpy.data.objects.new("kintsugi_pulse", None)
    bpy.context.collection.objects.link(root)

    porc_parts, gold_parts, basalt_parts, glow_parts = [], [], [], []
    add_kintsugi_pedestal(gold_parts, basalt_parts, glow_parts, mat_gold, mat_basalt, mat_glow, r_base=0.76)

    # Zen porcelain monk flowing robe (wide flared base + calm torso)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.60, radius2=0.34, depth=0.96,
                          matrix=Matrix.Translation((0, 0.0, 0.70)))
    o = create_mesh_obj("MonkRobe", bm, mat_porc)
    add_bevel(o, 0.035, 2)
    porc_parts.append(o)

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.36, radius2=0.30, depth=0.56,
                          matrix=Matrix.Translation((0, 0.0, 1.44)))
    o = create_mesh_obj("MonkTorso", bm, mat_porc)
    add_bevel(o, 0.035, 2)
    porc_parts.append(o)

    # Wide draped zen sleeves cupping forward (-Y)
    for side in (-1.0, 1.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.24, 0.56, 0.44), verts=bm.verts)
        o = create_mesh_obj(f"MonkSleeve_{side}", bm, mat_porc, location=(side * 0.36, -0.22, 1.32), rotation=(0, 0, side * math.radians(24)))
        add_bevel(o, 0.035, 2)
        porc_parts.append(o)

    # Serene porcelain head + golden zen crown ring
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.24)
    o = create_mesh_obj("MonkHead", bm, mat_porc, location=(0, 0.0, 1.94))
    porc_parts.append(o)

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.22, radius2=0.14, depth=0.18,
                          matrix=Matrix.Translation((0, 0.0, 2.18)))
    g = create_mesh_obj("MonkCrown", bm, mat_gold)
    add_bevel(g, 0.015, 2)
    gold_parts.append(g)

    # Glowing third-eye forehead mark (-Y)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.05)
    glow_parts.append(create_mesh_obj("ThirdEye", bm, mat_glow, location=(0, -0.23, 1.97)))

    # HERO PROP 1: Floating Gravity Resonance Orb held in front (-Y) + gyroscope gold bands
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.22)
    glow_parts.append(create_mesh_obj("GravityCoreOrb", bm, mat_glow, location=(0, -0.56, 1.34)))

    for rot in [(0.4, 0.3, 0.0), (-0.5, 0.8, 0.4)]:
        bm = bmesh.new()
        segs = 18
        r_maj, r_min = 0.30, 0.032
        for si in range(segs):
            a0 = si * (math.tau / segs)
            a1 = (si + 1) * (math.tau / segs)
            p0 = Vector((math.cos(a0) * r_maj, math.sin(a0) * r_maj, 0))
            p1 = Vector((math.cos(a1) * r_maj, math.sin(a1) * r_maj, 0))
            mid = (p0 + p1) * 0.5
            d = p1 - p0
            q = Vector((0, 0, 1)).rotation_difference(d.normalized())
            bm_seg = bmesh.new()
            bmesh.ops.create_cube(bm_seg, size=1.0)
            bmesh.ops.scale(bm_seg, vec=(r_min * 2, r_min * 2, d.length * 1.15), verts=bm_seg.verts)
            bmesh.ops.rotate(bm_seg, cent=(0, 0, 0), matrix=q.to_matrix(), verts=bm_seg.verts)
            bmesh.ops.translate(bm_seg, vec=mid, verts=bm_seg.verts)
            for f in bm_seg.faces:
                vs = [bm.verts.new(v.co) for v in f.verts]
                bm.faces.new(vs)
            bm_seg.free()
        g = create_mesh_obj(f"OrbRing_{rot[0]}", bm, mat_gold, location=(0, -0.56, 1.34), rotation=rot)
        gold_parts.append(g)

    # HERO PROP 2: Majestic Floating 24K Kintsugi Halo Wheel behind shoulders (+Y) with 8 beads!
    wheel_center = Vector((0, 0.32, 1.72))
    r_wheel = 0.68
    segs_w = 24
    for si in range(segs_w):
        a0 = si * (math.tau / segs_w)
        a1 = (si + 1) * (math.tau / segs_w)
        p0 = Vector((math.cos(a0) * r_wheel, 0, math.sin(a0) * r_wheel))
        p1 = Vector((math.cos(a1) * r_wheel, 0, math.sin(a1) * r_wheel))
        mid = wheel_center + (p0 + p1) * 0.5
        d = p1 - p0
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.075, 0.065, d.length * 1.15), verts=bm.verts)
        g = create_mesh_obj(f"HaloArc_{si}", bm, mat_gold, location=mid, rotation=q.to_euler())
        gold_parts.append(g)

    for bi in range(8):
        ang = bi * (math.tau / 8.0) + math.pi / 8.0
        bp = wheel_center + Vector((math.cos(ang) * r_wheel, 0, math.sin(ang) * r_wheel))
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.105 if bi % 2 == 0 else 0.085)
        if bi % 2 == 0:
            glow_parts.append(create_mesh_obj(f"HaloBeadGlow_{bi}", bm, mat_glow, location=bp))
        else:
            porc_parts.append(create_mesh_obj(f"HaloBeadPorc_{bi}", bm, mat_porc, location=bp))

    # Kintsugi cracks down zen robe
    add_kintsugi_seam_ribbon(glow_parts, mat_glow, [(-0.14, -0.36, 1.62), (0.12, -0.44, 1.12), (-0.16, -0.58, 0.42)],
                             thickness=0.052, name="MonkCrackF")
    add_kintsugi_seam_ribbon(glow_parts, mat_glow, [(0.16, 0.36, 1.54), (-0.14, 0.46, 0.96), (0.12, 0.58, 0.46)],
                             thickness=0.048, name="MonkCrackB")

    obj_porc = join_parts(porc_parts, "Pulse_Porcelain")
    obj_gold = join_parts(gold_parts, "Pulse_Gold")
    obj_bas = join_parts(basalt_parts, "Pulse_Base")
    obj_glow = join_parts(glow_parts, "Pulse_KintsugiGlow")
    for o in (obj_porc, obj_gold, obj_bas, obj_glow):
        o.parent = root

    bake_material_group(obj_porc, "pulse_porc", 512, 512, ao_strength=0.34, out_metallic=0.0, out_roughness=0.20, norm_strength=0.35, lift_bias=0.02)
    bake_material_group(obj_gold, "pulse_gold", 512, 512, ao_strength=0.32, out_metallic=0.86, out_roughness=0.23, norm_strength=0.55, lift_bias=0.015)
    bake_material_group(obj_bas, "pulse_base", 256, 256, ao_strength=0.40, out_metallic=0.0, out_roughness=0.42, norm_strength=0.50, lift_bias=0.008)
    ensure_smart_uv(obj_glow)

    return export_glb(GLB_DIR / "kintsugi_pulse.glb")


# ==============================================================================
# 5. OBSIDIAN BEETLE (obsidian_beetle.glb) — Heavy Molten Melee Mech
# ==============================================================================

def build_obsidian_beetle():
    print("\n=== [5/7] Building obsidian_beetle.glb ===")
    reset_scene(samples=24)

    mat_obs = make_basalt_src("Src_BeetleObsidian", is_mech=True)
    mat_gold = make_gold24k_src("Src_BeetleTrim")
    mat_lava = make_emissive_mat("Beetle_MoltenCore", (1.0, 0.16, 0.01), (1.0, 0.14, 0.01), strength=3.2, metallic=0.04, roughness=0.20)

    root = bpy.data.objects.new("obsidian_beetle", None)
    bpy.context.collection.objects.link(root)

    obs_parts, gold_parts, lava_parts = [], [], []

    # Low armored hexagonal under-chassis
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.64, radius2=0.58, depth=0.36,
                          matrix=Matrix.Translation((0, 0.04, 0.56)))
    o = create_mesh_obj("BeetleChassis", bm, mat_obs)
    add_bevel(o, 0.035, 2)
    obs_parts.append(o)

    # 3 Layered overlapping angled obsidian carapace plates (leaving glowing magma vents!)
    plate_specs = [
        (0.0, -0.22, 1.06, 1.08, 0.62, 0.34, math.radians(-18)),
        (0.0, 0.16, 1.24, 1.18, 0.66, 0.36, math.radians(-6)),
        (0.0, 0.52, 1.04, 0.96, 0.56, 0.34, math.radians(16)),
    ]
    for pi, (px, py, pz, sx, sy, sz, rx) in enumerate(plate_specs):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= 0.72
                v.co.y *= 0.84
        o = create_mesh_obj(f"Carapace_{pi}", bm, mat_obs, location=(px, py, pz), rotation=(rx, 0, 0))
        add_bevel(o, 0.048, 2)
        obs_parts.append(o)

    # Exposed molten magma core crystals pulsing between carapace ribs!
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.40)
    bmesh.ops.scale(bm, vec=(1.1, 1.25, 0.85), verts=bm.verts)
    lava_parts.append(create_mesh_obj("MoltenBellyCore", bm, mat_lava, location=(0, 0.08, 0.86)))

    for ci, cy in enumerate((-0.02, 0.34)):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.22, radius2=0.06, depth=0.48)
        lava_parts.append(create_mesh_obj(f"DorsalMagmaSpine_{ci}", bm, mat_lava, location=(0, cy, 1.46), rotation=(math.radians(12), 0, 0)))

    # 4 Articulated heavy mech beetle legs grounded cleanly at Z = 0.0
    for sx in (-1.0, 1.0):
        for sy_idx, py in enumerate((-0.34, 0.38)):
            # Upper thigh
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(0.46, 0.22, 0.22), verts=bm.verts)
            o = create_mesh_obj(f"LegThigh_{sx}_{sy_idx}", bm, mat_obs,
                                location=(sx * 0.62, py, 0.64),
                                rotation=(0, sx * math.radians(24), sx * (0.28 if sy_idx == 0 else -0.28)))
            add_bevel(o, 0.025, 2)
            obs_parts.append(o)

            # Lower armored tibia foot reaching Z = 0.0
            bm = bmesh.new()
            bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.14, radius2=0.19, depth=0.66)
            o2 = create_mesh_obj(f"LegShin_{sx}_{sy_idx}", bm, mat_obs,
                                 location=(sx * 0.78, py * 1.15, 0.32),
                                 rotation=(0, sx * math.radians(-12), 0))
            add_bevel(o2, 0.02, 2)
            obs_parts.append(o2)

            # Gilded knee rivet
            bm3 = bmesh.new()
            bmesh.ops.create_icosphere(bm3, subdivisions=1, radius=0.09)
            gold_parts.append(create_mesh_obj(f"KneePin_{sx}_{sy_idx}", bm3, mat_gold, location=(sx * 0.80, py * 1.1, 0.62)))

    # Giant forward serrated pincer horns (-Y) + menacing molten cyclops eye!
    for sx in (-1.0, 1.0):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.24, 0.82, 0.28), verts=bm.verts)
        for v in bm.verts:
            if v.co.y < 0:
                v.co.x *= 0.35
                v.co.z *= 0.45
                v.co.x -= sx * 0.16
        o = create_mesh_obj(f"HornPincer_{sx}", bm, mat_obs, location=(sx * 0.44, -0.78, 0.72), rotation=(math.radians(-10), 0, sx * math.radians(12)))
        add_bevel(o, 0.024, 2)
        obs_parts.append(o)

    # Dorsal ram horn
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.22, radius2=0.05, depth=0.84)
    o = create_mesh_obj("MainHorn", bm, mat_obs, location=(0, -0.66, 1.28), rotation=(math.radians(-48), 0, 0))
    add_bevel(o, 0.022, 2)
    obs_parts.append(o)

    # Glowing molten crimson-orange head visor (-Y)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.48, 0.14, 0.14), verts=bm.verts)
    lava_parts.append(create_mesh_obj("BeetleEye", bm, mat_lava, location=(0, -0.66, 0.88)))

    obj_obs = join_parts(obs_parts, "Beetle_Obsidian")
    obj_gold = join_parts(gold_parts, "Beetle_BronzeTrim")
    obj_lava = join_parts(lava_parts, "Beetle_MoltenGlow")
    for o in (obj_obs, obj_gold, obj_lava):
        o.parent = root

    bake_material_group(obj_obs, "beetle_obs", 512, 512, ao_strength=0.45, out_metallic=0.0, out_roughness=0.28, norm_strength=0.68, lift_bias=0.003)
    bake_material_group(obj_gold, "beetle_gold", 256, 256, ao_strength=0.30, out_metallic=0.84, out_roughness=0.28, norm_strength=0.45, lift_bias=0.015)
    ensure_smart_uv(obj_lava)

    return export_glb(GLB_DIR / "obsidian_beetle.glb")


# ==============================================================================
# 6. OBSIDIAN ARTILLERY (obsidian_artillery.glb) — Mortar Spider Mech
# ==============================================================================

def build_obsidian_artillery():
    print("\n=== [6/7] Building obsidian_artillery.glb ===")
    reset_scene(samples=24)

    mat_obs = make_basalt_src("Src_ArtyObsidian", is_mech=True)
    mat_gold = make_gold24k_src("Src_ArtyBronze")
    mat_lava = make_emissive_mat("Arty_MoltenCore", (1.0, 0.16, 0.01), (1.0, 0.14, 0.01), strength=3.2, metallic=0.04, roughness=0.20)

    root = bpy.data.objects.new("obsidian_artillery", None)
    bpy.context.collection.objects.link(root)

    obs_parts, gold_parts, lava_parts = [], [], []

    # 4 Tall Sharp Spider-Mech Legs resting at Z = 0.0
    for i in range(4):
        ang = i * (math.pi * 0.5) + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        # Upper femur rising upward & outward
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.56, 0.16, 0.18), verts=bm.verts)
        o = create_mesh_obj(f"SpiderFemur_{i}", bm, mat_obs,
                            location=(ca * 0.50, sa * 0.50, 0.86),
                            rotation=(0, math.radians(-26), ang))
        add_bevel(o, 0.02, 2)
        obs_parts.append(o)

        # Sharp vertical lower leg reaching Z = 0.0
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.07, radius2=0.16, depth=1.00)
        o2 = create_mesh_obj(f"SpiderTibia_{i}", bm, mat_obs,
                             location=(ca * 0.78, sa * 0.78, 0.50),
                             rotation=(0, math.radians(10), ang))
        add_bevel(o2, 0.018, 2)
        obs_parts.append(o2)

        # Gilded joint pin
        bm3 = bmesh.new()
        bmesh.ops.create_icosphere(bm3, subdivisions=1, radius=0.095)
        gold_parts.append(create_mesh_obj(f"SpiderJoint_{i}", bm3, mat_gold, location=(ca * 0.72, sa * 0.72, 0.98)))

    # Armored octagonal artillery hub chassis
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.58, radius2=0.46, depth=0.52,
                          matrix=Matrix.Translation((0, 0.04, 0.82)))
    o = create_mesh_obj("ArtyBody", bm, mat_obs)
    add_bevel(o, 0.036, 2)
    obs_parts.append(o)

    # Rear caged molten ammo hopper (+Y)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.34)
    lava_parts.append(create_mesh_obj("AmmoSphere", bm, mat_lava, location=(0, 0.54, 0.94)))

    for r_ang in (-0.45, 0.45):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.10, 0.68, 0.10), verts=bm.verts)
        g = create_mesh_obj(f"HopperCage_{r_ang}", bm, mat_gold, location=(math.sin(r_ang) * 0.34, 0.54, 1.08), rotation=(0.2, 0, r_ang))
        add_bevel(g, 0.014, 2)
        gold_parts.append(g)

    # Front targeting optics (-Y)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.34, 0.14, 0.14), verts=bm.verts)
    lava_parts.append(create_mesh_obj("ArtyEye", bm, mat_lava, location=(0, -0.52, 0.84)))

    # HERO PROP: High-Angle Hollow Octagonal Molten Mortar Barrel pitching forward (-Y) & up (+Z)!
    barrel_rot = Euler((math.radians(46), 0, 0), "XYZ")
    barrel_loc = Vector((0, -0.18, 1.48))

    # Main heavy mortar tube
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.34, radius2=0.28, depth=1.18)
    o = create_mesh_obj("MortarTube", bm, mat_obs, location=barrel_loc, rotation=barrel_rot)
    add_bevel(o, 0.025, 2)
    obs_parts.append(o)

    # Two gilded reinforcing collar bands along mortar barrel
    for offset_l in (-0.28, 0.24):
        p = barrel_loc + barrel_rot.to_matrix() @ Vector((0, 0, offset_l))
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.37, radius2=0.36, depth=0.14)
        g = create_mesh_obj(f"MortarBand_{offset_l}", bm, mat_gold, location=p, rotation=barrel_rot)
        add_bevel(g, 0.016, 2)
        gold_parts.append(g)

    # Flared hollow muzzle rim + glowing recessed magma bomb inside muzzle!
    p_muz = barrel_loc + barrel_rot.to_matrix() @ Vector((0, 0, 0.62))
    bm = bmesh.new()
    segs_m = 8
    r_b, r_o, r_i = 0.29, 0.40, 0.23
    z0, z1, z_d = -0.16, 0.16, -0.06
    rb, ro, ri, rd = [], [], [], []
    for si in range(segs_m):
        a = si * (math.tau / segs_m) + math.pi / 8.0
        ca, sa = math.cos(a), math.sin(a)
        rb.append(bm.verts.new((ca * r_b, sa * r_b, z0)))
        ro.append(bm.verts.new((ca * r_o, sa * r_o, z1)))
        ri.append(bm.verts.new((ca * r_i, sa * r_i, z1)))
        rd.append(bm.verts.new((ca * r_i * 0.85, sa * r_i * 0.85, z_d)))
    for si in range(segs_m):
        sn = (si + 1) % segs_m
        bm.faces.new((rb[si], ro[si], ro[sn], rb[sn]))
        bm.faces.new((ro[si], ri[si], ri[sn], ro[sn]))
        bm.faces.new((ri[si], rd[si], rd[sn], ri[sn]))
    bm.faces.new(tuple(reversed(rb)))
    bm.faces.new(tuple(rd))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    muz = create_mesh_obj("MortarMuzzle", bm, mat_gold, location=p_muz, rotation=barrel_rot)
    add_bevel(muz, 0.015, 2)
    gold_parts.append(muz)

    p_glow = barrel_loc + barrel_rot.to_matrix() @ Vector((0, 0, 0.62))
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.20)
    lava_parts.append(create_mesh_obj("MuzzlePayload", bm, mat_lava, location=p_glow))

    obj_obs = join_parts(obs_parts, "Arty_Obsidian")
    obj_gold = join_parts(gold_parts, "Arty_GoldTrim")
    obj_lava = join_parts(lava_parts, "Arty_MoltenGlow")
    for o in (obj_obs, obj_gold, obj_lava):
        o.parent = root

    bake_material_group(obj_obs, "arty_obs", 512, 512, ao_strength=0.45, out_metallic=0.0, out_roughness=0.28, norm_strength=0.68, lift_bias=0.003)
    bake_material_group(obj_gold, "arty_gold", 256, 256, ao_strength=0.30, out_metallic=0.84, out_roughness=0.26, norm_strength=0.48, lift_bias=0.015)
    ensure_smart_uv(obj_lava)

    return export_glb(GLB_DIR / "obsidian_artillery.glb")


# ==============================================================================
# 7. ENERGY SPIRE (energy_spire.glb) — Gold-Glazed Porcelain Grid Sanctuary
# ==============================================================================

def build_energy_spire():
    print("\n=== [7/7] Building energy_spire.glb ===")
    reset_scene(samples=24)

    mat_porc = make_porcelain_src("Src_SpirePorc")
    mat_gold = make_gold24k_src("Src_SpireGold")
    mat_basalt = make_basalt_src("Src_SpireBase", is_mech=False)
    mat_energy = make_emissive_mat("Spire_GoldenEnergy", (1.0, 0.72, 0.12), (1.0, 0.66, 0.08), strength=2.8, metallic=0.22, roughness=0.16)

    root = bpy.data.objects.new("energy_spire", None)
    bpy.context.collection.objects.link(root)

    porc_parts, gold_parts, basalt_parts, glow_parts = [], [], [], []
    add_kintsugi_pedestal(gold_parts, basalt_parts, glow_parts, mat_gold, mat_basalt, mat_energy, r_base=0.84)

    # Lower porcelain lotus sanctuary pedestal
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.70, radius2=0.52, depth=0.46,
                          matrix=Matrix.Translation((0, 0, 0.44)))
    o = create_mesh_obj("SpireLotus", bm, mat_porc)
    add_bevel(o, 0.03, 2)
    porc_parts.append(o)

    # 4 Sculpted Porcelain & Gold Buttress Petals curving upward around energy core
    for i in range(4):
        ang = i * math.pi * 0.5 + math.pi * 0.25
        ca, sa = math.cos(ang), math.sin(ang)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.24, 0.22, 1.32), verts=bm.verts)
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x -= 0.14
                v.co.y *= 0.68
        o = create_mesh_obj(f"SpireRibPorc_{i}", bm, mat_porc, location=(ca * 0.50, sa * 0.50, 1.18), rotation=(0, 0, ang))
        add_bevel(o, 0.025, 2)
        porc_parts.append(o)

        bm2 = bmesh.new()
        bmesh.ops.create_cube(bm2, size=1.0)
        bmesh.ops.scale(bm2, vec=(0.08, 0.26, 1.24), verts=bm2.verts)
        g = create_mesh_obj(f"SpireRibGold_{i}", bm2, mat_gold, location=(ca * 0.58, sa * 0.58, 1.16), rotation=(0, 0, ang))
        add_bevel(g, 0.014, 2)
        gold_parts.append(g)

    # Upper floating gilded crown ring
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.46, radius2=0.38, depth=0.16,
                          matrix=Matrix.Translation((0, 0, 1.92)))
    g = create_mesh_obj("SpireCrown", bm, mat_gold)
    add_bevel(g, 0.02, 2)
    gold_parts.append(g)

    # Central Levitating Faceted Golden Energy Crystal Column
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.28, radius2=0.04, depth=0.84,
                          matrix=Matrix.Translation((0, 0, 1.64)))
    glow_parts.append(create_mesh_obj("EnergyCrystalTop", bm, mat_energy))

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.04, radius2=0.28, depth=0.56,
                          matrix=Matrix.Translation((0, 0, 0.94)))
    glow_parts.append(create_mesh_obj("EnergyCrystalBot", bm, mat_energy))

    # Top levitating 24K finial gem & twin orbiting gilded ring segments
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.14)
    glow_parts.append(create_mesh_obj("SpireApexGem", bm, mat_energy, location=(0, 0, 2.38)))

    for rz, tilt_x in [(2.16, 0.22), (2.24, -0.26)]:
        segs = 16
        rad = 0.44
        for si in range(segs):
            a0 = si * (math.tau / segs)
            a1 = (si + 1) * (math.tau / segs)
            p0 = Vector((math.cos(a0) * rad, math.sin(a0) * rad, 0))
            p1 = Vector((math.cos(a1) * rad, math.sin(a1) * rad, 0))
            rot_m = Euler((tilt_x, tilt_x * 0.5, 0)).to_matrix()
            p0, p1 = rot_m @ p0, rot_m @ p1
            mid = Vector((0, 0, rz)) + (p0 + p1) * 0.5
            d = p1 - p0
            q = Vector((0, 0, 1)).rotation_difference(d.normalized())
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(0.048, 0.048, d.length * 1.15), verts=bm.verts)
            gold_parts.append(create_mesh_obj(f"CrownOrbit_{rz}_{si}", bm, mat_gold, location=mid, rotation=q.to_euler()))

    obj_porc = join_parts(porc_parts, "Spire_Porcelain")
    obj_gold = join_parts(gold_parts, "Spire_Gold")
    obj_bas = join_parts(basalt_parts, "Spire_Base")
    obj_glow = join_parts(glow_parts, "Spire_EnergyGlow")
    for o in (obj_porc, obj_gold, obj_bas, obj_glow):
        o.parent = root

    bake_material_group(obj_porc, "spire_porc", 512, 512, ao_strength=0.34, out_metallic=0.0, out_roughness=0.20, norm_strength=0.35, lift_bias=0.02)
    bake_material_group(obj_gold, "spire_gold", 512, 512, ao_strength=0.32, out_metallic=0.86, out_roughness=0.23, norm_strength=0.55, lift_bias=0.015)
    bake_material_group(obj_bas, "spire_base", 256, 256, ao_strength=0.40, out_metallic=0.0, out_roughness=0.52, norm_strength=0.55, lift_bias=0.008)
    ensure_smart_uv(obj_glow)

    return export_glb(GLB_DIR / "energy_spire.glb")


# ==============================================================================
# 8. STUDIO HERO BEAUTY RENDER (Imports Actual Exported GLBs for True Inspection!)
# ==============================================================================

def render_studio_hero():
    print("\n=== [Studio] Rendering 800x600 Cycles METAL Showcase (studio_hero.png) ===")
    scene = reset_scene(samples=24)
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.view_settings.view_transform = "AgX"

    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.018, 0.024, 0.036, 1.0)
    bg.inputs["Strength"].default_value = 0.42

    def import_at(glb_name, col=None, row=None, yaw_deg=0.0):
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(GLB_DIR / glb_name))
        after = set(bpy.context.scene.objects)
        new_objs = list(after - before)
        roots = [o for o in new_objs if o.parent is None]
        if col is not None and row is not None:
            bx, by = grid_to_blender_xy(col, row)
            for r in roots:
                r.location = (bx, by, 0.0)
                r.rotation_euler = (0.0, 0.0, math.radians(yaw_deg))
        return roots

    # Import board + full Turn 1 tactical lineup on actual grid coordinates!
    import_at("tactics_board.glb")
    # Friendly Kintsugi trio (facing enemies toward +Y / North, yaw=180 deg from -Y)
    import_at("kintsugi_warden.glb", 4, 0, yaw_deg=-90)
    import_at("kintsugi_archer.glb", 0, 3, yaw_deg=180)
    import_at("kintsugi_pulse.glb", 3, 3, yaw_deg=180)
    # 3 Energy Spires
    import_at("energy_spire.glb", 1, 5, yaw_deg=0)
    import_at("energy_spire.glb", 4, 5, yaw_deg=0)
    import_at("energy_spire.glb", 3, 2, yaw_deg=0)
    # 3 Obsidian Enemies facing their targets
    import_at("obsidian_beetle.glb", 3, 1, yaw_deg=0)
    import_at("obsidian_beetle.glb", 2, 2, yaw_deg=90)
    import_at("obsidian_artillery.glb", 1, 0, yaw_deg=0)

    def add_area(name, loc, rot_deg, energy, size, col):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    # Warm gold museum key + cool cyan rim + gentle fill to showcase porcelain glaze & basalt bevels
    add_area("KeyLight", (9.5, -10.5, 12.5), (46, 0, 42), 2600, 7.0, (1.0, 0.92, 0.80))
    add_area("RimLight", (-11.0, 9.5, 9.5), (54, 0, -138), 1800, 6.0, (0.58, 0.88, 1.0))
    add_area("FillLight", (-7.5, -11.0, 6.0), (66, 0, -32), 720, 8.5, (0.90, 0.94, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 48
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    # Hero 3/4 view looking across the board from front-right (-Y, +X)
    cam_obj.location = (9.8, -14.8, 11.2)
    direction = Vector((0.2, 0.0, 0.45)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    scene.render.filepath = str(STUDIO_HERO_PNG)
    bpy.ops.render.render(write_still=True)
    print(f"  -> Studio hero render saved: {STUDIO_HERO_PNG}")


def main():
    t0 = time.time()
    print(f"Acquiring GPU bake mutex lock: {LOCK_FILE} ...")
    lock_fh = open(LOCK_FILE, "w")
    fcntl.flock(lock_fh, fcntl.LOCK_EX)
    try:
        print("Lock acquired. Starting Kintsugi Tactics 7-GLB Cycles METAL Bake...")
        stats = []
        stats.append(("tactics_board.glb", *build_tactics_board()))
        stats.append(("kintsugi_warden.glb", *build_kintsugi_warden()))
        stats.append(("kintsugi_archer.glb", *build_kintsugi_archer()))
        stats.append(("kintsugi_pulse.glb", *build_kintsugi_pulse()))
        stats.append(("obsidian_beetle.glb", *build_obsidian_beetle()))
        stats.append(("obsidian_artillery.glb", *build_obsidian_artillery()))
        stats.append(("energy_spire.glb", *build_energy_spire()))

        render_studio_hero()

        total_kb = sum(s[2] for s in stats)
        print(f"\n=== ALL 7 GLBS + STUDIO RENDER COMPLETE in {time.time() - t0:.1f}s | Total {total_kb:.1f} KB ===")
    finally:
        fcntl.flock(lock_fh, fcntl.LOCK_UN)
        lock_fh.close()
        print("Released GPU bake mutex lock.")


if __name__ == "__main__":
    main()
