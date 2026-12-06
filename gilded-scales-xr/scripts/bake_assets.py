"""
Gilded Scales XR (金秤密牌) — Blender 5.2.0 LTS Cycles METAL 3A PBR Asset Pipeline
Produces 6 production GLB assets with strict multi-material separated baking (zero charcoal black),
Bevel(segments=2) + WeightedNormal hard-surface craft, OST-calibrated deep emissives (2.0-2.4),
and an articulated bronze scales rig (beam_arm -> pan_left, pan_right).

Acquires /tmp/blender_metal_bake.lock exclusively during GPU work.
"""
import fcntl
import math
import os
import random
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

PROJ_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/gilded-scales-xr")
GLB_DIR = PROJ_DIR / "assets" / "glb"
ART_DIR = PROJ_DIR / "test-artifacts"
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


def set_smooth_weighted(obj):
    for p in obj.data.polygons:
        p.use_smooth = True
    try:
        wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
        wn.keep_sharp = False
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=wn.name)
    except Exception:
        pass


def add_bevel(obj, width=0.02, segments=2, angle_deg=30):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_deg)
    mod.use_clamp_overlap = True
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    set_smooth_weighted(obj)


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


def make_lathe_bm(profile_rz, segments=20, cap_bottom=True, cap_top=True):
    """Creates a clean revolved surface from [(radius, z), ...] profile."""
    bm = bmesh.new()
    rings = []
    for r, z in profile_rz:
        ring = []
        r_safe = max(r, 0.002)
        for i in range(segments):
            a = i * (math.tau / segments)
            ring.append(bm.verts.new((math.cos(a) * r_safe, math.sin(a) * r_safe, z)))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for i in range(segments):
            inext = (i + 1) % segments
            bm.faces.new((r0[i], r0[inext], r1[inext], r1[i]))
    if cap_bottom:
        bm.faces.new(tuple(reversed(rings[0])))
    if cap_top:
        bm.faces.new(tuple(rings[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_tube_bm(p0, p1, radius=0.014, segments=8):
    """Creates a cylinder segment between 3D points p0 and p1."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    mid = (v0 + v1) * 0.5
    quat = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segments,
        radius1=radius, radius2=radius, depth=length, matrix=mat
    )
    return bm


def ensure_smart_uv(obj, margin=0.015):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def join_parts(parts, name, apply_transform=True):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    if apply_transform:
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


# ==============================================================================
# PROCEDURAL SOURCE MATERIALS (ALWAYS Metallic=0.0 FOR CYCLES DIFFUSE BAKE!)
# Linear RGB calibrated for AgX + ACES Filmic: rich dark Baroque walnut, deep royal
# burgundy velvet, antique forged brass & saturated deep gemstone emissives.
# ==============================================================================

def make_walnut_src(name="Src_Walnut"):
    """Rich Baroque dark European walnut wood (deep warm mahogany-walnut linear RGB, NEVER pale or charcoal)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.6, 5.5, 2.2)
    nt.links.new(tc.outputs["Object"], mapping.inputs["Vector"])

    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "RINGS"
    wave.rings_direction = "X"
    wave.inputs["Scale"].default_value = 3.2
    wave.inputs["Distortion"].default_value = 5.5
    wave.inputs["Detail"].default_value = 5.0
    nt.links.new(mapping.outputs["Vector"], wave.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.22
    ramp.color_ramp.elements[0].color = (0.048, 0.020, 0.008, 1.0)
    ramp.color_ramp.elements[1].position = 0.80
    ramp.color_ramp.elements[1].color = (0.145, 0.064, 0.026, 1.0)
    nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])

    ramp_e = nt.nodes.new("ShaderNodeValToRGB")
    ramp_e.color_ramp.elements[0].position = 0.50
    ramp_e.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_e.color_ramp.elements[1].position = 0.59
    ramp_e.color_ramp.elements[1].color = (0.50, 0.50, 0.50, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_e.inputs["Fac"])

    mix_e = nt.nodes.new("ShaderNodeMix")
    mix_e.data_type = "RGBA"
    mix_e.blend_type = "MIX"
    nt.links.new(ramp_e.outputs["Color"], mix_e.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix_e.inputs["A"])
    mix_e.inputs["B"].default_value = (0.26, 0.13, 0.055, 1.0)
    nt.links.new(mix_e.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.28
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(wave.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.68
    return mat


def make_velvet_src(name="Src_Velvet"):
    """Royal Baroque deep burgundy-crimson velvet table mat (rich claret wine linear RGB, zero pink washout)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 16.0
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.72
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 28.0
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.22
    ramp.color_ramp.elements[0].color = (0.095, 0.006, 0.015, 1.0)
    ramp.color_ramp.elements[1].position = 0.80
    ramp.color_ramp.elements[1].color = (0.225, 0.016, 0.032, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.24
    bump.inputs["Distance"].default_value = 0.015
    nt.links.new(vor.outputs["Distance"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.78
    return mat


def make_metal_src(name, dark_col, bright_col, edge_col=(1.0, 0.94, 0.65), bump_scale=14.0, bump_strength=0.18):
    """Artisan metal bake source (Metallic=0.0 during bake so Diffuse bake preserves 100% rich gold/brass albedo!)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = bump_scale
    noise.inputs["Detail"].default_value = 7.0
    noise.inputs["Roughness"].default_value = 0.60
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp_m = nt.nodes.new("ShaderNodeValToRGB")
    ramp_m.color_ramp.elements[0].position = 0.22
    ramp_m.color_ramp.elements[0].color = (*dark_col, 1.0)
    ramp_m.color_ramp.elements[1].position = 0.78
    ramp_m.color_ramp.elements[1].color = (*bright_col, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp_m.inputs["Fac"])

    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.51
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.59
    ramp_p.color_ramp.elements[1].color = (0.85, 0.85, 0.85, 1.0)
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

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.26
    return mat


def make_emissive_mat(name, base_col, em_col, strength=2.2):
    """Deep saturated OST-safe emissive gem / rune trim (strength 2.0-2.4, zero washed-out white)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_col, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.1
    bsdf.inputs["Roughness"].default_value = 0.18
    bsdf.inputs["Emission Color"].default_value = (*em_col, 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def bake_material_group(obj, prefix, diff_res, norm_res, ao_strength, out_metallic, out_roughness, norm_strength=0.75):
    """Cycles METAL GPU bake for a cleanly separated material class."""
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
    bpy.context.scene.render.bake.margin = 10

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

    # Composite AO cleanly into Diffuse without crushing shadows into black
    d_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    a_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    img_diff.pixels.foreach_get(d_px)
    img_ao.pixels.foreach_get(a_px)

    d_rgba = d_px.reshape((diff_res, diff_res, 4))
    ao = np.clip(a_px.reshape((diff_res, diff_res, 4))[:, :, :3], 0.0, 1.0)
    ao_shaped = np.power(ao, 1.35)
    rgb = d_rgba[:, :, :3] * ((1.0 - ao_strength) + ao_strength * ao_shaped)
    # Keep true deep rich saturation (NO milky additive offset!)
    rgb = np.clip(rgb * 1.03, 0.0, 1.0)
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


def export_glb(out_path: Path, jpeg_quality=85):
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
    print(f"  -> Exported {out_path.name:22s}: {tris:5d} tris, {kb:6.1f} KB")
    return tris, kb


# ==============================================================================
# ASSET 1: ALCHEMY TABLE (alchemy_table.glb)
# ==============================================================================

def build_alchemy_table():
    print("\n=== [1/6] Sculpting & Baking alchemy_table.glb ===")
    reset_scene(samples=24)

    mat_walnut = make_walnut_src("Src_TableWalnut")
    mat_velvet = make_velvet_src("Src_TableVelvet")
    mat_brass = make_metal_src("Src_TableBrass", (0.56, 0.34, 0.08), (0.92, 0.68, 0.22), edge_col=(1.0, 0.90, 0.56))
    mat_emerald = make_emissive_mat("Table_EmeraldRune", (0.01, 0.42, 0.22), (0.02, 0.88, 0.44), strength=2.2)
    mat_amber = make_emissive_mat("Table_AmberRune", (0.68, 0.28, 0.02), (1.0, 0.48, 0.05), strength=2.2)

    root = bpy.data.objects.new("alchemy_table", None)
    bpy.context.collection.objects.link(root)

    wood_parts = []
    velvet_parts = []
    brass_parts = []
    glow_parts = []

    # Main carved walnut table slab: width X=5.8, depth Y=3.4, top at Z=0.0
    # Upper stepped molding slab
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(5.80, 3.40, 0.24), verts=bm.verts)
    slab = create_mesh_obj("TableTopSlab", bm, mat_walnut, location=(0, 0, -0.13))
    add_bevel(slab, 0.038, 2)
    wood_parts.append(slab)

    # Recessed lower sculpted Baroque apron & floating chamfered under-hull
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(5.34, 2.98, 0.34), verts=bm.verts)
    for v in bm.verts:
        if v.co.z < 0:
            v.co.x *= 0.86
            v.co.y *= 0.84
    apron = create_mesh_obj("TableApron", bm, mat_walnut, location=(0, 0, -0.40))
    add_bevel(apron, 0.04, 2)
    wood_parts.append(apron)

    # Raised outer walnut frame rails (creates lush recessed tabletop tray)
    for (lx, ly, sx, sy) in [
        (0, -1.60, 5.76, 0.20),
        (0,  1.60, 5.76, 0.20),
        (-2.80, 0, 0.20, 3.04),
        ( 2.80, 0, 0.20, 3.04),
    ]:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, 0.11), verts=bm.verts)
        rail = create_mesh_obj(f"Rail_{lx}_{ly}", bm, mat_walnut, location=(lx, ly, 0.01))
        add_bevel(rail, 0.022, 2)
        wood_parts.append(rail)

    # Deep royal burgundy velvet inlay mat inside frame (top at Z=0.0)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(5.40, 3.02, 0.04), verts=bm.verts)
    mat_mesh = create_mesh_obj("VelvetInlay", bm, mat_velvet, location=(0, 0, -0.02))
    add_bevel(mat_mesh, 0.008, 1)
    velvet_parts.append(mat_mesh)

    # Forged brass inner trim molding framing the velvet mat
    for (lx, ly, sx, sy) in [
        (0, -1.49, 5.44, 0.055),
        (0,  1.49, 5.44, 0.055),
        (-2.69, 0, 0.055, 2.94),
        ( 2.69, 0, 0.055, 2.94),
    ]:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, 0.055), verts=bm.verts)
        tr = create_mesh_obj(f"BrassTrim_{lx}_{ly}", bm, mat_brass, location=(lx, ly, 0.022))
        add_bevel(tr, 0.012, 2)
        brass_parts.append(tr)

    # 4 Baroque forged brass corner brackets + scroll rivets + emerald corner cabochons
    for cx in (-1, 1):
        for cy in (-1, 1):
            bx, by = cx * 2.82, cy * 1.62
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(0.44, 0.44, 0.16), verts=bm.verts)
            brk = create_mesh_obj(f"Corner_{cx}_{cy}", bm, mat_brass, location=(bx - cx * 0.10, by - cy * 0.10, 0.02))
            add_bevel(brk, 0.025, 2)
            brass_parts.append(brk)

            # Sculpted emerald corner jewel
            bm_g = bmesh.new()
            bmesh.ops.create_cone(bm_g, cap_ends=True, cap_tris=False, segments=8, radius1=0.075, radius2=0.045, depth=0.05)
            glow_parts.append(create_mesh_obj(f"CornerGem_{cx}_{cy}", bm_g, mat_emerald, location=(bx - cx * 0.13, by - cy * 0.13, 0.105)))

    # Floating lower brass ceremonial keel ring & 4 Baroque corner pendant finials
    for (lx, ly, sx, sy) in [
        (0, -1.26, 4.72, 0.09),
        (0,  1.26, 4.72, 0.09),
        (-2.34, 0, 0.09, 2.52),
        ( 2.34, 0, 0.09, 2.52),
    ]:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, sy, 0.10), verts=bm.verts)
        k = create_mesh_obj(f"Keel_{lx}_{ly}", bm, mat_brass, location=(lx, ly, -0.56))
        add_bevel(k, 0.016, 2)
        brass_parts.append(k)

    # Center Baroque divider rail between player & enemy lanes + center astrolabe medallion
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(3.78, 0.055, 0.035), verts=bm.verts)
    div = create_mesh_obj("CenterDivider", bm, mat_brass, location=(0, 0.03, 0.015))
    add_bevel(div, 0.008, 1)
    brass_parts.append(div)

    # Left circular dais pad for Brass Scales (x = -2.22, y = +0.12 in Blender -> z = -0.12 in glTF)
    # Right circular dais pad for Alchemy Bell (x = +2.22, y = -0.26 in Blender -> z = +0.26 in glTF)
    for (px, py, rad, name_p, em_mat) in [
        (-2.22,  0.12, 0.56, "ScaleDais", mat_amber),
        ( 2.22, -0.26, 0.44, "BellDais",  mat_emerald),
    ]:
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16, radius1=rad, radius2=rad * 0.94, depth=0.045)
        dais = create_mesh_obj(name_p, bm, mat_brass, location=(px, py, 0.022))
        add_bevel(dais, 0.008, 1)
        brass_parts.append(dais)

        # Glowing inset ring around dais
        bm_r = bmesh.new()
        segs = 20
        r_in, r_out = rad * 0.80, rad * 0.86
        v_in, v_out = [], []
        for i in range(segs):
            a = i * math.tau / segs
            v_in.append(bm_r.verts.new((math.cos(a) * r_in, math.sin(a) * r_in, 0.047)))
            v_out.append(bm_r.verts.new((math.cos(a) * r_out, math.sin(a) * r_out, 0.047)))
        for i in range(segs):
            inext = (i + 1) % segs
            bm_r.faces.new((v_in[i], v_out[i], v_out[inext], v_in[inext]))
        bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
        glow_parts.append(create_mesh_obj(f"{name_p}Glow", bm_r, em_mat, location=(px, py, 0.0)))

    # 8 Card & Construct Inscription Slots:
    # Blender Y = -0.62 -> glTF Z = +0.62 (Player Front Row, 4 slots)
    # Blender Y = +0.68 -> glTF Z = -0.68 (Enemy Back Row, 4 slots)
    lane_xs = [-1.35, -0.45, 0.45, 1.35]
    for row_idx, (by, em_mat, tag) in enumerate([(-0.62, mat_emerald, "P"), (0.68, mat_amber, "E")]):
        sw, sh = 0.76, 1.00
        for li, bx in enumerate(lane_xs):
            # Forged brass border frame around each card inscription slot
            for (ox, oy, fx, fy) in [
                (0, -sh * 0.5, sw + 0.04, 0.036),
                (0,  sh * 0.5, sw + 0.04, 0.036),
                (-sw * 0.5, 0, 0.036, sh),
                ( sw * 0.5, 0, 0.036, sh),
            ]:
                bm = bmesh.new()
                bmesh.ops.create_cube(bm, size=1.0)
                bmesh.ops.scale(bm, vec=(fx, fy, 0.026), verts=bm.verts)
                fobj = create_mesh_obj(f"Slot_{tag}_{li}_{ox}_{oy}", bm, mat_brass, location=(bx + ox, by + oy, 0.012))
                add_bevel(fobj, 0.005, 1)
                brass_parts.append(fobj)

            # 4 crisp glowing alchemical corner rune pips inside each slot
            for sx in (-1, 1):
                for sy in (-1, 1):
                    bm_g = bmesh.new()
                    bmesh.ops.create_cube(bm_g, size=1.0)
                    bmesh.ops.scale(bm_g, vec=(0.08, 0.08, 0.014), verts=bm_g.verts)
                    glow_parts.append(create_mesh_obj(
                        f"SlotPip_{tag}_{li}_{sx}_{sy}", bm_g, em_mat,
                        location=(bx + sx * (sw * 0.40), by + sy * (sh * 0.41), 0.012),
                        rotation=(0, 0, math.pi * 0.25)
                    ))

    # Join by strict material separation and run Cycles METAL GPU bake
    obj_wood = join_parts(wood_parts, "Table_WalnutWood")
    obj_velvet = join_parts(velvet_parts, "Table_BurgundyVelvet")
    obj_brass = join_parts(brass_parts, "Table_ForgedBrass")
    obj_glow = join_parts(glow_parts, "Table_AlchemyRunes")
    for o in (obj_wood, obj_velvet, obj_brass, obj_glow):
        o.parent = root

    bake_material_group(obj_wood, "table_wood", 1024, 512, ao_strength=0.45, out_metallic=0.0, out_roughness=0.66, norm_strength=0.72)
    bake_material_group(obj_velvet, "table_velvet", 512, 512, ao_strength=0.35, out_metallic=0.0, out_roughness=0.76, norm_strength=0.65)
    bake_material_group(obj_brass, "table_brass", 1024, 512, ao_strength=0.38, out_metallic=0.86, out_roughness=0.25, norm_strength=0.68)
    ensure_smart_uv(obj_glow)

    return export_glb(GLB_DIR / "alchemy_table.glb", jpeg_quality=84)


# ==============================================================================
# ASSET 2: ARTICULATED BRONZE SCALES (brass_scales.glb)
# Required nodes: beam_arm, pan_left, pan_right
# ==============================================================================

def build_brass_scales():
    print("\n=== [2/6] Sculpting & Baking brass_scales.glb (with beam_arm, pan_left, pan_right) ===")
    reset_scene(samples=24)

    mat_brass = make_metal_src("Src_ScaleBrass", (0.58, 0.36, 0.08), (0.94, 0.72, 0.24), edge_col=(1.0, 0.92, 0.58))
    mat_gold = make_metal_src("Src_ScaleGold", (0.76, 0.50, 0.08), (1.0, 0.82, 0.26), edge_col=(1.0, 0.94, 0.62))
    mat_velvet = make_velvet_src("Src_ScaleVelvet")
    mat_emerald = make_emissive_mat("Scale_EmeraldGem", (0.01, 0.46, 0.24), (0.02, 0.90, 0.46), strength=2.2)
    mat_amber = make_emissive_mat("Scale_AmberGem", (0.70, 0.30, 0.02), (1.0, 0.52, 0.06), strength=2.2)

    root = bpy.data.objects.new("brass_scales", None)
    bpy.context.collection.objects.link(root)

    # --- A. Static Pedestal & Central Turned Column (total height ~2.25) ---
    base_metal = []
    base_glow = []

    # Turned Baroque pedestal base & fluted urn pillar (revolved cleanly)
    ped_profile = [
        (0.50, 0.00), (0.50, 0.08), (0.44, 0.13), (0.42, 0.22),
        (0.32, 0.28), (0.20, 0.36), (0.14, 0.52), (0.22, 0.76),
        (0.24, 0.92), (0.13, 1.12), (0.11, 1.48), (0.16, 1.64),
        (0.10, 1.76), (0.08, 1.84)
    ]
    bm = make_lathe_bm(ped_profile, segments=16)
    ped = create_mesh_obj("ScalePedestal", bm, mat_brass)
    set_smooth_weighted(ped)
    base_metal.append(ped)

    # 4 Baroque lion-paw corner feet around base
    for i in range(4):
        a = i * math.pi * 0.5 + math.pi * 0.25
        fx, fy = math.cos(a) * 0.46, math.sin(a) * 0.46
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.16, 0.12, 0.14), verts=bm.verts)
        ft = create_mesh_obj(f"Foot_{i}", bm, mat_gold, location=(fx, fy, 0.07), rotation=(0, 0, a))
        add_bevel(ft, 0.02, 2)
        base_metal.append(ft)

    # Mid-column Baroque astrolabe ring & glowing emerald balance orb
    bm = bmesh.new()
    segs_t = 20
    # Thin octagonal framing ring around pillar belly
    for side_y in (-0.23, 0.23):
        bm_g = bmesh.new()
        bmesh.ops.create_icosphere(bm_g, subdivisions=1, radius=0.075)
        base_glow.append(create_mesh_obj(f"PillarEmerald_{side_y}", bm_g, mat_emerald, location=(0, side_y, 0.86)))

    # Top yoke fork & ornate arch crown framing the pivot at Z = 1.84
    for sy in (-0.11, 0.11):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.14, 0.055, 0.36), verts=bm.verts)
        ear = create_mesh_obj(f"YokeEar_{sy}", bm, mat_brass, location=(0, sy, 1.88))
        add_bevel(ear, 0.012, 2)
        base_metal.append(ear)

    # Top crown finial finial & arched balance gauge above beam (Z = 2.04 .. 2.34)
    fin_profile = [(0.11, 2.02), (0.14, 2.08), (0.07, 2.16), (0.09, 2.22), (0.025, 2.34)]
    bm = make_lathe_bm(fin_profile, segments=12)
    fin = create_mesh_obj("CrownFinial", bm, mat_gold)
    set_smooth_weighted(fin)
    base_metal.append(fin)

    # --- B. Articulated `beam_arm` at pivot (0, 0, 1.84) in Blender -> (0, 1.84, 0) in glTF ---
    beam_pivot = bpy.data.objects.new("beam_arm", None)
    bpy.context.collection.objects.link(beam_pivot)
    beam_pivot.location = (0.0, 0.0, 1.84)
    beam_pivot.parent = root

    beam_metal = []
    beam_glow = []

    # Sculpted tapered Baroque balance cross-beam spanning X in [-0.72, +0.72]
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(1.44, 0.09, 0.13), verts=bm.verts)
    for v in bm.verts:
        if abs(v.co.x) > 0.3:
            v.co.z *= 0.62
            v.co.y *= 0.72
    bar = create_mesh_obj("BeamBar", bm, mat_gold)
    add_bevel(bar, 0.016, 2)
    beam_metal.append(bar)

    # Central pivot boss medallion + vertical needle indicator
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=14, radius1=0.14, radius2=0.14, depth=0.16, matrix=Matrix.Rotation(math.radians(90), 4, "X"))
    boss = create_mesh_obj("BeamBoss", bm, mat_brass)
    add_bevel(boss, 0.016, 2)
    beam_metal.append(boss)

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.045, radius2=0.008, depth=0.34, matrix=Matrix.Translation((0, 0, 0.22)))
    needle = create_mesh_obj("BeamNeedle", bm, mat_gold)
    set_smooth_weighted(needle)
    beam_metal.append(needle)

    # Glowing amber tip jewel on balance needle
    bm_g = bmesh.new()
    bmesh.ops.create_icosphere(bm_g, subdivisions=1, radius=0.04)
    beam_glow.append(create_mesh_obj("NeedleJewel", bm_g, mat_amber, location=(0, 0, 0.39)))

    # Ornate curved hook finials at beam ends (-0.68, +0.68)
    for sx in (-0.68, 0.68):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.068)
        end_orb = create_mesh_obj(f"BeamEnd_{sx}", bm, mat_gold, location=(sx, 0, 0))
        set_smooth_weighted(end_orb)
        beam_metal.append(end_orb)

    # --- C. Articulated Hanging Pans: `pan_left` (Player side, -X) & `pan_right` (Enemy side, +X) ---
    def build_pan(pan_name, x_offset, glow_mat, has_velvet=True):
        pan_pivot = bpy.data.objects.new(pan_name, None)
        bpy.context.collection.objects.link(pan_pivot)
        pan_pivot.location = (x_offset, 0.0, 0.0)
        pan_pivot.parent = beam_pivot

        p_metal = []
        p_velvet = []
        p_glow = []

        # Top hanging eyelet ring at local (0, 0, -0.05)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.045, radius2=0.045, depth=0.05, matrix=Matrix.Translation((0, 0, -0.05)))
        eye = create_mesh_obj(f"{pan_name}_Eye", bm, mat_gold)
        p_metal.append(eye)

        # 3 crisp brass suspension rods/chains from (0, 0, -0.06) down to dish rim (r=0.40, z=-0.86)
        pan_z = -0.88
        rim_r = 0.40
        for ci in range(3):
            a = ci * (math.tau / 3.0) + math.pi / 6.0
            p0 = (0.0, 0.0, -0.06)
            p1 = (math.cos(a) * rim_r, math.sin(a) * rim_r, pan_z + 0.05)
            bm_c = make_tube_bm(p0, p1, radius=0.015, segments=6)
            chain = create_mesh_obj(f"{pan_name}_Chain_{ci}", bm_c, mat_brass)
            set_smooth_weighted(chain)
            p_metal.append(chain)

            # Small brass bead at chain midpoint for tactile jewelry silhouette
            mid = ((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5)
            bm_b = bmesh.new()
            bmesh.ops.create_icosphere(bm_b, subdivisions=1, radius=0.028)
            p_metal.append(create_mesh_obj(f"{pan_name}_Bead_{ci}", bm_b, mat_gold, location=mid))

        # Sculpted Baroque shallow dish bowl (bottom at local z = -0.96, inner floor at z = -0.88, rim at z = -0.80)
        dish_profile = [
            (0.06, -0.98), (0.24, -0.95), (0.39, -0.89), (0.44, -0.81),
            (0.41, -0.79), (0.37, -0.85), (0.22, -0.88), (0.04, -0.88)
        ]
        bm_d = make_lathe_bm(dish_profile, segments=20, cap_bottom=True, cap_top=True)
        dish = create_mesh_obj(f"{pan_name}_Dish", bm_d, mat_gold)
        set_smooth_weighted(dish)
        p_metal.append(dish)

        # Inner burgundy velvet liner inside pan (subtle warm richness)
        if has_velvet:
            bm_v = bmesh.new()
            bmesh.ops.create_cone(bm_v, cap_ends=True, cap_tris=False, segments=18, radius1=0.33, radius2=0.34, depth=0.02, matrix=Matrix.Translation((0, 0, -0.87)))
            p_velvet.append(create_mesh_obj(f"{pan_name}_Liner", bm_v, mat_velvet))

        # Glowing indicator rim pips (3 evenly spaced gems on bowl lip)
        for ci in range(3):
            a = ci * (math.tau / 3.0) + math.pi / 2.0
            bm_g = bmesh.new()
            bmesh.ops.create_icosphere(bm_g, subdivisions=1, radius=0.032)
            p_glow.append(create_mesh_obj(f"{pan_name}_Gem_{ci}", bm_g, glow_mat, location=(math.cos(a) * 0.42, math.sin(a) * 0.42, -0.81)))

        obj_pm = join_parts(p_metal, f"{pan_name}_Metal", apply_transform=True)
        obj_pm.parent = pan_pivot
        obj_pg = join_parts(p_glow, f"{pan_name}_Glow", apply_transform=True)
        obj_pg.parent = pan_pivot
        obj_pv = None
        if p_velvet:
            obj_pv = join_parts(p_velvet, f"{pan_name}_Velvet", apply_transform=True)
            obj_pv.parent = pan_pivot
        return obj_pm, obj_pv, obj_pg

    obj_base_m = join_parts(base_metal, "Scale_BaseMetal")
    obj_base_g = join_parts(base_glow, "Scale_BaseGlow")
    obj_base_m.parent = root
    obj_base_g.parent = root

    obj_beam_m = join_parts(beam_metal, "Scale_BeamMetal")
    obj_beam_g = join_parts(beam_glow, "Scale_BeamGlow")
    obj_beam_m.parent = beam_pivot
    obj_beam_g.parent = beam_pivot

    pl_m, pl_v, pl_g = build_pan("pan_left", -0.68, mat_emerald, has_velvet=True)
    pr_m, pr_v, pr_g = build_pan("pan_right", 0.68, mat_amber, has_velvet=True)

    # Bake separated materials
    bake_material_group(obj_base_m, "scale_base", 512, 512, ao_strength=0.36, out_metallic=0.86, out_roughness=0.24, norm_strength=0.65)
    bake_material_group(obj_beam_m, "scale_beam", 512, 256, ao_strength=0.30, out_metallic=0.88, out_roughness=0.22, norm_strength=0.60)
    bake_material_group(pl_m, "scale_panL", 512, 256, ao_strength=0.32, out_metallic=0.86, out_roughness=0.23, norm_strength=0.60)
    bake_material_group(pr_m, "scale_panR", 512, 256, ao_strength=0.32, out_metallic=0.86, out_roughness=0.23, norm_strength=0.60)
    bake_material_group(pl_v, "scale_velL", 256, 256, ao_strength=0.30, out_metallic=0.0, out_roughness=0.76, norm_strength=0.50)
    bake_material_group(pr_v, "scale_velR", 256, 256, ao_strength=0.30, out_metallic=0.0, out_roughness=0.76, norm_strength=0.50)
    for g in (obj_base_g, obj_beam_g, pl_g, pr_g):
        ensure_smart_uv(g)

    return export_glb(GLB_DIR / "brass_scales.glb", jpeg_quality=85)


# ==============================================================================
# ASSET 3: ALCHEMY SETTLEMENT BELL (alchemy_bell.glb)
# ==============================================================================

def build_alchemy_bell():
    print("\n=== [3/6] Sculpting & Baking alchemy_bell.glb ===")
    reset_scene(samples=24)

    mat_walnut = make_walnut_src("Src_BellWood")
    mat_brass = make_metal_src("Src_BellBrass", (0.62, 0.40, 0.08), (0.98, 0.78, 0.26), edge_col=(1.0, 0.94, 0.62))
    mat_amber = make_emissive_mat("Bell_AmberGem", (0.72, 0.30, 0.02), (1.0, 0.50, 0.05), strength=2.2)

    root = bpy.data.objects.new("alchemy_bell", None)
    bpy.context.collection.objects.link(root)

    wood_parts = []
    brass_parts = []
    glow_parts = []

    # Carved dark walnut ceremonial bell plinth
    plinth_prof = [(0.42, 0.00), (0.42, 0.07), (0.38, 0.11), (0.35, 0.16), (0.30, 0.18)]
    bm = make_lathe_bm(plinth_prof, segments=16)
    plinth = create_mesh_obj("BellPlinth", bm, mat_walnut)
    set_smooth_weighted(plinth)
    wood_parts.append(plinth)

    # Classic Baroque domed service/hand bell body + ornate finial handle (height ~1.12)
    bell_prof = [
        (0.36, 0.18), (0.38, 0.22), (0.33, 0.28), (0.31, 0.42),
        (0.28, 0.54), (0.21, 0.64), (0.12, 0.72), (0.08, 0.78),
        (0.11, 0.84), (0.06, 0.92), (0.09, 0.98), (0.06, 1.04)
    ]
    bm = make_lathe_bm(bell_prof, segments=22)
    bell_body = create_mesh_obj("BellDome", bm, mat_brass)
    set_smooth_weighted(bell_body)
    brass_parts.append(bell_body)

    # 8 radial ornamental embossed ribs around bell waist
    for i in range(8):
        a = i * (math.tau / 8.0)
        rx, ry = math.cos(a) * 0.31, math.sin(a) * 0.31
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.045, 0.045, 0.26), verts=bm.verts)
        rib = create_mesh_obj(f"BellRib_{i}", bm, mat_brass, location=(rx, ry, 0.44), rotation=(0, 0, a))
        add_bevel(rib, 0.01, 1)
        brass_parts.append(rib)

    # Glowing top strike-cap amber crystal (clearly invites player poke/click!)
    bm_g = bmesh.new()
    bmesh.ops.create_cone(bm_g, cap_ends=True, cap_tris=False, segments=10, radius1=0.10, radius2=0.055, depth=0.13, matrix=Matrix.Translation((0, 0, 1.09)))
    glow_parts.append(create_mesh_obj("BellStrikeGem", bm_g, mat_amber))

    # Glowing rune ring around bell waist
    bm_r = bmesh.new()
    bmesh.ops.create_cone(bm_r, cap_ends=True, cap_tris=False, segments=20, radius1=0.328, radius2=0.322, depth=0.032, matrix=Matrix.Translation((0, 0, 0.34)))
    glow_parts.append(create_mesh_obj("BellRuneBand", bm_r, mat_amber))

    obj_w = join_parts(wood_parts, "Bell_Wood")
    obj_b = join_parts(brass_parts, "Bell_Brass")
    obj_g = join_parts(glow_parts, "Bell_Glow")
    for o in (obj_w, obj_b, obj_g):
        o.parent = root

    bake_material_group(obj_w, "bell_wood", 512, 256, ao_strength=0.40, out_metallic=0.0, out_roughness=0.66, norm_strength=0.65)
    bake_material_group(obj_b, "bell_brass", 512, 512, ao_strength=0.35, out_metallic=0.88, out_roughness=0.22, norm_strength=0.65)
    ensure_smart_uv(obj_g)

    return export_glb(GLB_DIR / "alchemy_bell.glb", jpeg_quality=85)


# ==============================================================================
# ASSET 4: 24K GOLD COUNTERWEIGHT (gold_weight.glb)
# ==============================================================================

def build_gold_weight():
    print("\n=== [4/6] Sculpting & Baking gold_weight.glb ===")
    reset_scene(samples=24)

    mat_gold = make_metal_src("Src_PureGold", (0.82, 0.56, 0.06), (1.0, 0.84, 0.24), edge_col=(1.0, 0.96, 0.68), bump_scale=18.0, bump_strength=0.14)
    mat_amber = make_emissive_mat("Weight_GoldStar", (0.76, 0.38, 0.02), (1.0, 0.58, 0.08), strength=2.1)

    root = bpy.data.objects.new("gold_weight", None)
    bpy.context.collection.objects.link(root)

    gold_parts = []
    glow_parts = []

    # Sculpted hexagonal Baroque calibration weight (height ~0.28)
    prof = [
        (0.135, 0.00), (0.145, 0.03), (0.125, 0.05), (0.112, 0.15),
        (0.092, 0.19), (0.045, 0.21), (0.068, 0.245), (0.052, 0.275)
    ]
    bm = make_lathe_bm(prof, segments=8)
    body = create_mesh_obj("WeightBody", bm, mat_gold)
    add_bevel(body, 0.008, 2)
    gold_parts.append(body)

    # Subtle glowing gold star cap on top knob (ensures instant OST visibility inside pan!)
    bm_g = bmesh.new()
    bmesh.ops.create_cone(bm_g, cap_ends=True, cap_tris=False, segments=8, radius1=0.058, radius2=0.032, depth=0.024, matrix=Matrix.Translation((0, 0, 0.278)))
    glow_parts.append(create_mesh_obj("WeightStarPip", bm_g, mat_amber))

    obj_g = join_parts(gold_parts, "Weight_24KGold")
    obj_em = join_parts(glow_parts, "Weight_Emissive")
    obj_g.parent = root
    obj_em.parent = root

    bake_material_group(obj_g, "gold_weight", 512, 256, ao_strength=0.30, out_metallic=0.88, out_roughness=0.22, norm_strength=0.55)
    ensure_smart_uv(obj_em)

    return export_glb(GLB_DIR / "gold_weight.glb", jpeg_quality=86)


# ==============================================================================
# ASSET 5: PLAYER ALCHEMY CONSTRUCT FIGURINE (token_golem.glb)
# Baroque Chess-Sculpted Gilded Paladin Sentinel (Lathe-turned armor + arched crest + solar halo)
# ==============================================================================

def build_token_golem():
    print("\n=== [5/6] Sculpting & Baking token_golem.glb (Baroque Chess Paladin) ===")
    reset_scene(samples=24)

    mat_brass = make_metal_src("Src_GolemBrass", (0.60, 0.38, 0.08), (0.96, 0.74, 0.24), edge_col=(1.0, 0.94, 0.62))
    mat_ivory = make_metal_src("Src_GolemMarble", (0.38, 0.34, 0.29), (0.66, 0.61, 0.52), edge_col=(0.88, 0.84, 0.76), bump_scale=12.0, bump_strength=0.14)
    mat_emerald = make_emissive_mat("Golem_EmeraldCore", (0.01, 0.44, 0.22), (0.02, 0.92, 0.48), strength=2.3)

    root = bpy.data.objects.new("token_golem", None)
    bpy.context.collection.objects.link(root)

    metal_parts = []
    porc_parts = []
    glow_parts = []

    # Baroque turned chess pedestal (rich stepped bronze molding)
    base_prof = [
        (0.32, 0.00), (0.32, 0.05), (0.28, 0.08), (0.29, 0.12),
        (0.22, 0.16), (0.16, 0.22), (0.20, 0.26)
    ]
    bm = make_lathe_bm(base_prof, segments=16)
    ped = create_mesh_obj("GolemBase", bm, mat_brass)
    set_smooth_weighted(ped)
    metal_parts.append(ped)

    # Sculpted curved chess-knight alabaster cuirass (turned tapered bust, NO boxy cube!)
    torso_prof = [
        (0.16, 0.24), (0.14, 0.32), (0.21, 0.44), (0.24, 0.56),
        (0.20, 0.64), (0.13, 0.68)
    ]
    bm = make_lathe_bm(torso_prof, segments=12)
    bmesh.ops.scale(bm, vec=(1.06, 0.84, 1.0), verts=bm.verts)
    torso = create_mesh_obj("GolemTorso", bm, mat_ivory)
    set_smooth_weighted(torso)
    porc_parts.append(torso)

    # Gilded curved shoulder pauldrons + spear-vane pauldrons
    for sx in (-1, 1):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.14)
        bmesh.ops.scale(bm, vec=(1.15, 0.92, 0.85), verts=bm.verts)
        sh = create_mesh_obj(f"Pauldron_{sx}", bm, mat_brass, location=(sx * 0.24, 0.0, 0.56), rotation=(0, math.radians(-22 * sx), 0))
        set_smooth_weighted(sh)
        metal_parts.append(sh)

        # Curved knightly shield-blade forearms angled inward like a royal guardian
        bm2 = bmesh.new()
        bmesh.ops.create_cone(bm2, cap_ends=True, cap_tris=False, segments=8, radius1=0.075, radius2=0.048, depth=0.28)
        arm = create_mesh_obj(f"Arm_{sx}", bm2, mat_brass, location=(sx * 0.25, 0.11, 0.39), rotation=(math.radians(-38), math.radians(14 * sx), 0))
        add_bevel(arm, 0.012, 1)
        metal_parts.append(arm)

    # Sculpted pointed Baroque gothic sallet helmet + crown spire finial!
    helm_prof = [
        (0.12, 0.66), (0.145, 0.72), (0.15, 0.80), (0.12, 0.88),
        (0.065, 0.95), (0.02, 1.03)
    ]
    bm = make_lathe_bm(helm_prof, segments=12)
    bmesh.ops.scale(bm, vec=(0.94, 1.08, 1.0), verts=bm.verts)
    helm = create_mesh_obj("GolemHelm", bm, mat_brass)
    set_smooth_weighted(helm)
    metal_parts.append(helm)

    # Ornate arched helmet crest ridge
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.045, 0.22, 0.16), verts=bm.verts)
    crest = create_mesh_obj("HelmCrest", bm, mat_brass, location=(0, -0.02, 0.92), rotation=(math.radians(-18), 0, 0))
    add_bevel(crest, 0.012, 2)
    metal_parts.append(crest)

    # Radiant Baroque dorsal alchemy solar-halo ring + 8 golden sunburst rays!
    segs_h = 18
    r_h = 0.30
    for i in range(segs_h):
        a0 = i * math.tau / segs_h
        a1 = (i + 1) * math.tau / segs_h
        p0 = (math.cos(a0) * r_h, -0.17, 0.66 + math.sin(a0) * r_h)
        p1 = (math.cos(a1) * r_h, -0.17, 0.66 + math.sin(a1) * r_h)
        metal_parts.append(create_mesh_obj(f"HaloSeg_{i}", make_tube_bm(p0, p1, radius=0.020, segments=6), mat_brass))
    for i in range(8):
        a = i * math.tau / 8.0
        p0 = (math.cos(a) * r_h, -0.17, 0.66 + math.sin(a) * r_h)
        p1 = (math.cos(a) * (r_h + 0.095), -0.17, 0.66 + math.sin(a) * (r_h + 0.095))
        metal_parts.append(create_mesh_obj(f"HaloRay_{i}", make_tube_bm(p0, p1, radius=0.012, segments=5), mat_brass))

    # Glowing faceted emerald diamond crystal heart + visor slit
    bm_c = bmesh.new()
    bmesh.ops.create_cone(bm_c, cap_ends=True, cap_tris=False, segments=6, radius1=0.09, radius2=0.01, depth=0.14, matrix=Matrix.Translation((0, 0, 0.07)))
    bmesh.ops.create_cone(bm_c, cap_ends=True, cap_tris=False, segments=6, radius1=0.01, radius2=0.09, depth=0.14, matrix=Matrix.Translation((0, 0, -0.07)))
    glow_parts.append(create_mesh_obj("EmeraldHeart", bm_c, mat_emerald, location=(0, 0.19, 0.49), scale=(0.95, 0.55, 1.0)))

    bm_v = bmesh.new()
    bmesh.ops.create_cube(bm_v, size=1.0)
    bmesh.ops.scale(bm_v, vec=(0.14, 0.04, 0.036), verts=bm_v.verts)
    glow_parts.append(create_mesh_obj("VisorGlow", bm_v, mat_emerald, location=(0, 0.145, 0.78)))

    obj_m = join_parts(metal_parts, "Golem_BrassArmor")
    obj_p = join_parts(porc_parts, "Golem_IvoryBody")
    obj_g = join_parts(glow_parts, "Golem_EmeraldGlow")
    for o in (obj_m, obj_p, obj_g):
        o.parent = root

    bake_material_group(obj_m, "golem_brass", 512, 256, ao_strength=0.38, out_metallic=0.88, out_roughness=0.23, norm_strength=0.65)
    bake_material_group(obj_p, "golem_ivory", 512, 256, ao_strength=0.40, out_metallic=0.0, out_roughness=0.42, norm_strength=0.55)
    ensure_smart_uv(obj_g)

    return export_glb(GLB_DIR / "token_golem.glb", jpeg_quality=85)


# ==============================================================================
# ASSET 6: ENEMY CLOCKWORK AUTOMATON (token_enemy.glb)
# Gothic Dark-Iron Clockwork Bishop/King Piece (Tapered armor + Crown Mask + Large Brass Gear Wings)
# ==============================================================================

def build_token_enemy():
    print("\n=== [6/6] Sculpting & Baking token_enemy.glb (Gothic Clockwork Automaton) ===")
    reset_scene(samples=24)

    mat_steel = make_metal_src("Src_EnemySteel", (0.14, 0.16, 0.22), (0.34, 0.38, 0.48), edge_col=(0.74, 0.80, 0.92), bump_scale=16.0, bump_strength=0.22)
    mat_copper = make_metal_src("Src_EnemyCopper", (0.56, 0.24, 0.08), (0.88, 0.44, 0.16), edge_col=(1.0, 0.78, 0.44), bump_scale=14.0, bump_strength=0.18)
    mat_crimson = make_emissive_mat("Enemy_RubyCore", (0.55, 0.01, 0.03), (0.98, 0.05, 0.10), strength=2.3)

    root = bpy.data.objects.new("token_enemy", None)
    bpy.context.collection.objects.link(root)

    steel_parts = []
    copper_parts = []
    glow_parts = []

    # Heavy gothic turned dark-iron chess plinth
    base_prof = [
        (0.33, 0.00), (0.33, 0.05), (0.28, 0.09), (0.30, 0.13),
        (0.22, 0.18), (0.16, 0.24), (0.19, 0.28)
    ]
    bm = make_lathe_bm(base_prof, segments=12)
    ped = create_mesh_obj("EnemyBase", bm, mat_steel)
    set_smooth_weighted(ped)
    steel_parts.append(ped)

    # Tapered Gothic breastplate torso (sculpted inverted chalice armor, faces -Y -> +Z toward player!)
    body_prof = [
        (0.15, 0.26), (0.13, 0.34), (0.22, 0.48), (0.27, 0.62),
        (0.22, 0.70), (0.13, 0.74)
    ]
    bm = make_lathe_bm(body_prof, segments=10)
    bmesh.ops.scale(bm, vec=(1.12, 0.86, 1.0), verts=bm.verts)
    body = create_mesh_obj("EnemyThorax", bm, mat_steel)
    set_smooth_weighted(body)
    steel_parts.append(body)

    # Swept gothic copper pauldrons + jagged war-scythe arms
    for sx in (-1, 1):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.145, radius2=0.025, depth=0.32)
        sp = create_mesh_obj(f"EnemyShoulder_{sx}", bm, mat_copper, location=(sx * 0.27, 0, 0.70), rotation=(0, math.radians(32 * sx), 0))
        set_smooth_weighted(sp)
        copper_parts.append(sp)

        bm2 = bmesh.new()
        bmesh.ops.create_cone(bm2, cap_ends=True, cap_tris=False, segments=8, radius1=0.08, radius2=0.035, depth=0.34)
        claw = create_mesh_obj(f"EnemyClaw_{sx}", bm2, mat_steel, location=(sx * 0.27, -0.14, 0.42), rotation=(math.radians(34), math.radians(-12 * sx), 0))
        add_bevel(claw, 0.012, 1)
        steel_parts.append(claw)

    # Tapered Gothic Mask Helm + 3-point Crown Horns (facing -Y -> +Z!)
    helm_prof = [(0.11, 0.72), (0.145, 0.78), (0.14, 0.88), (0.10, 0.95), (0.04, 1.00)]
    bm = make_lathe_bm(helm_prof, segments=10)
    bmesh.ops.scale(bm, vec=(0.96, 1.06, 1.0), verts=bm.verts)
    helm = create_mesh_obj("EnemyHelm", bm, mat_steel)
    set_smooth_weighted(helm)
    steel_parts.append(helm)

    for (hx, hz, ang_y, h_len) in [(-0.12, 0.98, -22, 0.24), (0.12, 0.98, 22, 0.24), (0.0, 1.04, 0, 0.18)]:
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.045, radius2=0.008, depth=h_len)
        copper_parts.append(create_mesh_obj(f"Horn_{hx}_{hz}", bm, mat_copper, location=(hx, -0.02, hz), rotation=(0, math.radians(ang_y), 0)))

    # Large ornate dorsal clockwork gear halo (10-tooth burnished copper gear)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16, radius1=0.28, radius2=0.28, depth=0.055, matrix=Matrix.Rotation(math.radians(90), 4, "X"))
    cog = create_mesh_obj("DorsalCog", bm, mat_copper, location=(0, 0.20, 0.60))
    add_bevel(cog, 0.008, 1)
    copper_parts.append(cog)
    for ti in range(10):
        a = ti * (math.tau / 10.0)
        bm_t = bmesh.new()
        bmesh.ops.create_cube(bm_t, size=1.0)
        bmesh.ops.scale(bm_t, vec=(0.065, 0.055, 0.085), verts=bm_t.verts)
        copper_parts.append(create_mesh_obj(f"CogTooth_{ti}", bm_t, mat_copper, location=(math.cos(a) * 0.30, 0.20, 0.60 + math.sin(a) * 0.30), rotation=(0, a, 0)))

    # Faceted deep crimson furnace ruby core (facing -Y -> +Z toward player) + sinister slit eyes
    bm_r = bmesh.new()
    bmesh.ops.create_cone(bm_r, cap_ends=True, cap_tris=False, segments=6, radius1=0.095, radius2=0.01, depth=0.14, matrix=Matrix.Translation((0, 0, 0.07)))
    bmesh.ops.create_cone(bm_r, cap_ends=True, cap_tris=False, segments=6, radius1=0.01, radius2=0.095, depth=0.14, matrix=Matrix.Translation((0, 0, -0.07)))
    glow_parts.append(create_mesh_obj("RubyCore", bm_r, mat_crimson, location=(0, -0.21, 0.52), scale=(0.95, 0.55, 1.0)))

    for ex in (-0.055, 0.055):
        bm_e = bmesh.new()
        bmesh.ops.create_cube(bm_e, size=1.0)
        bmesh.ops.scale(bm_e, vec=(0.056, 0.036, 0.028), verts=bm_e.verts)
        glow_parts.append(create_mesh_obj(f"EnemyEye_{ex}", bm_e, mat_crimson, location=(ex, -0.145, 0.84), rotation=(0, math.radians(-14 if ex > 0 else 14), 0)))

    obj_s = join_parts(steel_parts, "Enemy_SteelArmor")
    obj_c = join_parts(copper_parts, "Enemy_CopperGears")
    obj_g = join_parts(glow_parts, "Enemy_RubyGlow")
    for o in (obj_s, obj_c, obj_g):
        o.parent = root

    bake_material_group(obj_s, "enemy_steel", 512, 256, ao_strength=0.40, out_metallic=0.86, out_roughness=0.25, norm_strength=0.68)
    bake_material_group(obj_c, "enemy_copper", 512, 256, ao_strength=0.36, out_metallic=0.88, out_roughness=0.24, norm_strength=0.62)
    ensure_smart_uv(obj_g)

    return export_glb(GLB_DIR / "token_enemy.glb", jpeg_quality=85)


# ==============================================================================
# STUDIO HERO BEAUTY SHOT (re-imports all 6 real exported GLBs!)
# ==============================================================================

def render_studio_hero():
    print("\n=== [STUDIO] Rendering 6-Asset Hero Table Beauty Shot (800x600, 24 samples) ===")
    reset_scene(samples=24)
    scene = bpy.context.scene
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.view_settings.view_transform = "AgX"

    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.045, 0.032, 0.042, 1.0)
    bg.inputs["Strength"].default_value = 0.75

    def import_glb_as_group(fname, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(GLB_DIR / fname))
        added = [o for o in bpy.context.scene.objects if o not in before]
        top = [o for o in added if o.parent is None]
        holder = bpy.data.objects.new(f"Holder_{fname}", None)
        bpy.context.collection.objects.link(holder)
        holder.location = loc
        holder.rotation_euler = rot
        holder.scale = (scale, scale, scale)
        for o in top:
            o.parent = holder
        return holder, added

    # 1. Alchemy Table centered at origin (top at Z=0)
    import_glb_as_group("alchemy_table.glb", loc=(0, 0, 0))

    # 2. Articulated Brass Scales on left dais, tilted 14 deg to showcase articulated beam_arm + level hanging pans!
    _, scale_objs = import_glb_as_group("brass_scales.glb", loc=(-2.22, 0.12, 0.04), rot=(0, 0, math.radians(-16)))
    beam_obj = next((o for o in scale_objs if o.name.startswith("beam_arm")), None)
    pan_l = next((o for o in scale_objs if o.name.startswith("pan_left")), None)
    pan_r = next((o for o in scale_objs if o.name.startswith("pan_right")), None)
    tilt = math.radians(-14.0)
    if beam_obj:
        # In Blender Z-up, beam runs along X, so tipping happens around Y axis
        beam_obj.rotation_mode = "XYZ"
        beam_obj.rotation_euler = (0.0, tilt, 0.0)
    if pan_l:
        pan_l.rotation_mode = "XYZ"
        pan_l.rotation_euler = (0.0, -tilt, 0.0)
    if pan_r:
        pan_r.rotation_mode = "XYZ"
        pan_r.rotation_euler = (0.0, -tilt, 0.0)

    # Put 3 gold weights into the heavier right pan & 1 into left pan
    bpy.context.view_layer.update()
    if pan_r:
        for wx, wy in [(-0.12, -0.06), (0.12, -0.06), (0.0, 0.11)]:
            h, _ = import_glb_as_group("gold_weight.glb", loc=(wx, wy, -0.87))
            h.parent = pan_r
    if pan_l:
        h, _ = import_glb_as_group("gold_weight.glb", loc=(0.0, 0.0, -0.87))
        h.parent = pan_l

    # 3. Alchemy Bell on right dais
    import_glb_as_group("alchemy_bell.glb", loc=(2.22, -0.26, 0.04))

    # 4. Player Alchemy Construct Figurines on front slots
    import_glb_as_group("token_golem.glb", loc=(-0.45, -0.62, 0.02))
    import_glb_as_group("token_golem.glb", loc=(0.45, -0.62, 0.02))

    # 5. Enemy Clockwork Automatons on back slots
    import_glb_as_group("token_enemy.glb", loc=(-0.45, 0.68, 0.02))
    import_glb_as_group("token_enemy.glb", loc=(1.35, 0.68, 0.02))

    # 6. Extra gold weights near bell for close-up inspection
    import_glb_as_group("gold_weight.glb", loc=(1.75, -0.78, 0.01))
    import_glb_as_group("gold_weight.glb", loc=(2.02, -0.86, 0.01))

    # Cinematic 3-point warm baroque candlelight + emerald rim studio lighting
    def add_area(name, loc, rot_deg, energy, size, col):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    add_area("WarmKey", (3.8, -4.6, 5.4), (48, 0, 36), 680, 3.2, (1.0, 0.86, 0.66))
    add_area("EmeraldRim", (-5.2, 3.8, 4.2), (56, 0, -130), 420, 3.0, (0.45, 0.95, 0.80))
    add_area("GoldFill", (-3.0, -4.2, 2.8), (64, 0, -34), 240, 4.0, (1.0, 0.88, 0.72))

    cam_data = bpy.data.cameras.new("HeroCam")
    cam_data.lens = 42
    cam_obj = bpy.data.objects.new("HeroCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.12, -7.15, 4.45)
    direction = Vector((-0.18, 0.05, 0.58)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    out_png = ART_DIR / "studio_hero.png"
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    print(f"  -> Studio hero render saved: {out_png}")


def main():
    lock_file = open("/tmp/blender_metal_bake.lock", "w")
    try:
        print("Acquiring /tmp/blender_metal_bake.lock...")
        fcntl.flock(lock_file, fcntl.LOCK_EX)
        print("GPU Lock acquired. Starting Cycles METAL 6-Asset Pipeline...")
        build_alchemy_table()
        build_brass_scales()
        build_alchemy_bell()
        build_gold_weight()
        build_token_golem()
        build_token_enemy()
        render_studio_hero()
        print("\nALL 6 ASSETS BAKED & STUDIO HERO RENDERED SUCCESSFULLY.")
    finally:
        fcntl.flock(lock_file, fcntl.LOCK_UN)
        lock_file.close()
        print("Released /tmp/blender_metal_bake.lock.")


if __name__ == "__main__":
    main()
