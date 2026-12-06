"""
Gilded Scales V2 Flagship (金秤密牌 V2 · 炼金小丑牌旗舰版) — V2.1 Polished Asset Pipeline
Blender 5.2.0 LTS Cycles METAL 3A PBR Asset Pipeline (vibeXR Rule 66a Flagship Spec)

Fixes all V2.0 studio audit findings:
  - Every mesh receives smart UVs before export (15/15 TEXCOORD_0 guaranteed)
  - All rotated sub-parts built at local origin (0,0,0) + explicit world location (zero flung parts!)
  - Re-sculpted Venetian Baroque Arbiter Mask with wide majestic brow, pierced almond eye sockets,
    exposed glowing crimson mechanical eyes (eye_left, eye_right) & counter-rotating astrolabe halos
  - Fixed Gilded Raven Skull beak & violet eyes seated flush on ivory cranium
  - Multi-tongue occult witchfire crystal flames in Brazier Urn
  - Deep AgX-calibrated blood-crimson emissives (rich ruby, never pastel pink!)
  - Optimized Curse Chain cleanly under 3,200 tris
"""
import fcntl
import math
import time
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


def reset_scene(samples=16):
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


def add_bevel(obj, width=0.018, segments=2, angle_deg=30):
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


def make_lathe_bm(profile_rz, segments=22, cap_bottom=True, cap_top=True):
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


def make_tube_bm(p0, p1, radius=0.015, segments=8):
    v0, v1 = Vector(p0), Vector(p1)
    diff = v1 - v0
    length = diff.length
    mid = (v0 + v1) * 0.5
    quat = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segments,
        radius1=radius, radius2=radius, depth=length, matrix=mat,
    )
    return bm


def make_torus_bm(major_r, minor_r, seg_maj=28, seg_min=10, axis="Z"):
    bm = bmesh.new()
    rings = []
    for i in range(seg_maj):
        u = i * (math.tau / seg_maj)
        cu, su = math.cos(u), math.sin(u)
        ring = []
        for j in range(seg_min):
            v = j * (math.tau / seg_min)
            cv, sv = math.cos(v), math.sin(v)
            rr = major_r + minor_r * cv
            if axis == "Z":
                p = (rr * cu, rr * su, minor_r * sv)
            elif axis == "Y":
                p = (rr * cu, minor_r * sv, rr * su)
            else:
                p = (minor_r * sv, rr * cu, rr * su)
            ring.append(bm.verts.new(p))
        rings.append(ring)
    for i in range(seg_maj):
        inext = (i + 1) % seg_maj
        for j in range(seg_min):
            jnext = (j + 1) % seg_min
            bm.faces.new((rings[i][j], rings[inext][j], rings[inext][jnext], rings[i][jnext]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_box_bm(sx, sy, sz, center=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return bm


def make_cyl_bm(r1, r2, depth, seg=18, center=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=depth)
    bmesh.ops.translate(bm, vec=center, verts=bm.verts)
    return bm


def ensure_smart_uv(obj, margin=0.016):
    if obj.type != "MESH" or len(obj.data.polygons) == 0:
        return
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
# PROCEDURAL SOURCE MATERIALS (Linear RGB calibrated; ALL bake sources Metallic=0.0!)
# ==============================================================================

def make_metal_src(name, dark_col, bright_col, edge_col, bump_scale=12.0, bump_strength=0.22):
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

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.24
    ramp.color_ramp.elements[0].color = (*dark_col, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (*bright_col, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])

    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.515
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.60
    ramp_p.color_ramp.elements[1].color = (0.85, 0.85, 0.85, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MIX"
    nt.links.new(ramp_p.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = (*edge_col, 1.0)
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.025
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.28
    return mat


def make_organic_src(name, dark_col, bright_col, scale=8.0, bump_strength=0.35, stretch=(1.0, 1.0, 1.0)):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = stretch
    nt.links.new(tc.outputs["Object"], mapping.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.66
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = scale * 1.4
    nt.links.new(mapping.outputs["Vector"], vor.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.22
    ramp.color_ramp.elements[0].color = (*dark_col, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (*bright_col, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])

    math_b = nt.nodes.new("ShaderNodeMath")
    math_b.operation = "MULTIPLY_ADD"
    math_b.inputs[1].default_value = 0.75
    nt.links.new(noise.outputs["Fac"], math_b.inputs[0])
    nt.links.new(vor.outputs["Distance"], math_b.inputs[2])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(math_b.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.72
    return mat


def make_emissive_mat(name, base_col, em_col, em_strength=1.9, metallic=0.05, roughness=0.18):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_col, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Emission Color"].default_value = (*em_col, 1.0)
    bsdf.inputs["Emission Strength"].default_value = em_strength
    return mat


def mat_aged_brass(name="Src_Brass"):
    return make_metal_src(name, (0.34, 0.21, 0.05), (0.76, 0.54, 0.16), (0.96, 0.80, 0.34), 11.0, 0.20)

def mat_24k_gold(name="Src_Gold24K"):
    return make_metal_src(name, (0.48, 0.31, 0.05), (0.92, 0.68, 0.16), (1.0, 0.88, 0.42), 14.0, 0.14)

def mat_cold_silver(name="Src_ColdSilver"):
    return make_metal_src(name, (0.20, 0.24, 0.30), (0.58, 0.64, 0.72), (0.90, 0.94, 1.0), 13.0, 0.16)

def mat_dark_iron(name="Src_DarkIron"):
    return make_metal_src(name, (0.045, 0.052, 0.068), (0.14, 0.16, 0.21), (0.42, 0.46, 0.56), 15.0, 0.30)

def mat_walnut(name="Src_Walnut"):
    return make_organic_src(name, (0.042, 0.018, 0.008), (0.115, 0.054, 0.022), 9.0, 0.32, (0.7, 3.4, 1.0))

def mat_velvet(name="Src_Velvet"):
    return make_organic_src(name, (0.12, 0.012, 0.024), (0.26, 0.028, 0.048), 22.0, 0.22, (1.0, 1.0, 1.0))

def mat_obsidian(name="Src_Obsidian"):
    return make_organic_src(name, (0.014, 0.012, 0.022), (0.055, 0.048, 0.075), 11.0, 0.40, (1.0, 1.0, 1.0))

def mat_ivory_bone(name="Src_IvoryBone"):
    return make_organic_src(name, (0.44, 0.38, 0.28), (0.78, 0.72, 0.58), 10.0, 0.24, (1.0, 1.0, 1.0))

# Rich deep AgX-safe crimson (never turns pastel pink!)
def mat_blood_ruby(name="Em_BloodRuby", strength=1.85):
    return make_emissive_mat(name, (0.36, 0.008, 0.02), (0.95, 0.012, 0.025), strength, 0.08, 0.16)


def bake_obj_pbr(obj, prefix, diff_res=1024, norm_res=512, ao_strength=0.45, out_metallic=0.85, out_roughness=0.25, norm_strength=0.85):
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

    bpy.context.scene.cycles.bake_type = "DIFFUSE"
    bpy.context.scene.render.bake.use_pass_direct = False
    bpy.context.scene.render.bake.use_pass_indirect = False
    bpy.context.scene.render.bake.use_pass_color = True
    bpy.ops.object.bake(type="DIFFUSE")

    for _, tn in bake_nodes:
        tn.image = img_ao
    bpy.context.scene.cycles.bake_type = "AO"
    bpy.ops.object.bake(type="AO")

    for _, tn in bake_nodes:
        tn.image = img_norm
    bpy.context.scene.cycles.bake_type = "NORMAL"
    bpy.context.scene.render.bake.normal_space = "TANGENT"
    bpy.ops.object.bake(type="NORMAL")

    d_arr = np.array(img_diff.pixels[:], dtype=np.float32).reshape((-1, 4))
    a_arr = np.array(img_ao.pixels[:], dtype=np.float32).reshape((-1, 4))
    ao_factor = (1.0 - ao_strength) + ao_strength * a_arr[:, :3]
    d_arr[:, :3] = np.clip(d_arr[:, :3] * ao_factor, 0.0, 1.0)

    img_albedo = bpy.data.images.new(f"{prefix}_albedo", width=diff_res, height=diff_res, alpha=False)
    img_albedo.pixels[:] = d_arr.ravel().tolist()
    img_albedo.pack()
    img_norm.pack()

    final_mat = bpy.data.materials.new(f"Mat_{prefix}")
    nt = final_mat.node_tree
    nt.nodes.clear()
    out_n = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    tex_c = nt.nodes.new("ShaderNodeTexImage")
    tex_c.image = img_albedo
    tex_n = nt.nodes.new("ShaderNodeTexImage")
    tex_n.image = img_norm
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = norm_strength

    bsdf.inputs["Metallic"].default_value = out_metallic
    bsdf.inputs["Roughness"].default_value = out_roughness

    nt.links.new(tex_c.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out_n.inputs["Surface"])

    obj.data.materials.clear()
    obj.data.materials.append(final_mat)

    bpy.data.images.remove(img_diff)
    bpy.data.images.remove(img_ao)
    return final_mat


def export_glb(objs, path: Path):
    # Guarantee every exported mesh has valid TEXCOORD_0 (fixes emissive gem UV audit!)
    for o in objs:
        if o.type == "MESH" and len(o.data.uv_layers) == 0:
            ensure_smart_uv(o, margin=0.02)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=86,
        export_yup=True,
    )
    kb = path.stat().st_size / 1024.0
    print(f"  [EXPORT] {path.name:24s} -> {kb:6.1f} KB")


# ==============================================================================
# 1. ALCHEMY TABLE V2
# ==============================================================================
def build_alchemy_table():
    reset_scene(samples=16)
    m_wood = mat_walnut()
    m_velvet = mat_velvet()
    m_brass = mat_aged_brass()
    m_em_emerald = make_emissive_mat("Table_EmeraldRune", (0.04, 0.55, 0.36), (0.06, 0.85, 0.52), 1.9)
    m_em_amber = make_emissive_mat("Table_AmberRune", (0.78, 0.42, 0.06), (1.0, 0.52, 0.08), 1.95)

    wood_parts, velvet_parts, brass_parts, em_parts = [], [], [], []

    deck = create_mesh_obj("W_Deck", make_box_bm(6.40, 3.80, 0.34, (0, 0, -0.17)), m_wood)
    add_bevel(deck, 0.04, 2)
    wood_parts.append(deck)

    skirt = create_mesh_obj("W_Skirt", make_box_bm(5.86, 3.26, 0.24, (0, 0, -0.44)), m_wood)
    add_bevel(skirt, 0.03, 2)
    wood_parts.append(skirt)

    shelf_base = create_mesh_obj("W_Shelf", make_box_bm(4.06, 0.86, 0.26, (0, 1.38, 0.13)), m_wood)
    add_bevel(shelf_base, 0.025, 2)
    wood_parts.append(shelf_base)

    velvet = create_mesh_obj("V_Mat", make_box_bm(5.96, 3.36, 0.04, (0, -0.02, 0.002)), m_velvet)
    velvet_parts.append(velvet)

    for bx, by, sx, sy in [
        (0, 1.84, 6.46, 0.12), (0, -1.84, 6.46, 0.12),
        (-3.16, 0, 0.12, 3.80), (3.16, 0, 0.12, 3.80),
    ]:
        rail = create_mesh_obj("B_Rail", make_box_bm(sx, sy, 0.12, (bx, by, 0.03)), m_brass)
        add_bevel(rail, 0.015, 2)
        brass_parts.append(rail)

    for cx in (-3.14, 3.14):
        for cy in (-1.82, 1.82):
            cap = create_mesh_obj("B_Cap", make_box_bm(0.32, 0.32, 0.16, (cx, cy, 0.04)), m_brass)
            add_bevel(cap, 0.02, 2)
            brass_parts.append(cap)
            gem = create_mesh_obj("E_CapGem", make_cyl_bm(0.055, 0.04, 0.04, 8), m_em_emerald, location=(cx, cy, 0.125))
            em_parts.append(gem)

    for rx in (-1.44, -0.48, 0.48, 1.44):
        ped = create_mesh_obj("B_RelicPed", make_cyl_bm(0.34, 0.30, 0.08, 20), m_brass, location=(rx, 1.38, 0.28))
        add_bevel(ped, 0.01, 2)
        brass_parts.append(ped)
        ring = create_mesh_obj("E_RelicRing", make_torus_bm(0.27, 0.016, 24, 8), m_em_amber, location=(rx, 1.38, 0.325))
        em_parts.append(ring)

    for sx in (-1.38, -0.46, 0.46, 1.38):
        sy = -0.34
        for fx, fy, wx, wy in [
            (sx, sy + 0.56, 0.80, 0.045), (sx, sy - 0.56, 0.80, 0.045),
            (sx - 0.38, sy, 0.045, 1.14), (sx + 0.38, sy, 0.045, 1.14),
        ]:
            bar = create_mesh_obj("B_Slot", make_box_bm(wx, wy, 0.032), m_brass, location=(fx, fy, 0.026))
            brass_parts.append(bar)
        for dx in (-0.34, 0.34):
            for dy in (-0.52, 0.52):
                pip = create_mesh_obj("E_SlotPip", make_cyl_bm(0.034, 0.024, 0.02, 4), m_em_emerald, location=(sx + dx, sy + dy, 0.044))
                em_parts.append(pip)

    s_dais = create_mesh_obj("B_ScalesDais", make_cyl_bm(0.62, 0.54, 0.08, 8), m_brass, location=(-2.42, 0.18, 0.04))
    add_bevel(s_dais, 0.015, 2)
    brass_parts.append(s_dais)

    for dy, rad in [(0.86, 0.46), (-0.05, 0.30), (-0.96, 0.42)]:
        rd = create_mesh_obj("B_RightDais", make_cyl_bm(rad, rad * 0.88, 0.07, 12), m_brass, location=(2.42, dy, 0.035))
        add_bevel(rd, 0.012, 2)
        brass_parts.append(rd)

    w_obj = join_parts(wood_parts, "Table_Wood")
    v_obj = join_parts(velvet_parts, "Table_Velvet")
    b_obj = join_parts(brass_parts, "Table_Brass")
    e_obj = join_parts(em_parts, "Table_Emissive")

    bake_obj_pbr(w_obj, "table_wood", 1024, 512, 0.52, 0.0, 0.68, 0.85)
    bake_obj_pbr(v_obj, "table_velvet", 1024, 512, 0.45, 0.0, 0.88, 0.70)
    bake_obj_pbr(b_obj, "table_brass", 1024, 512, 0.42, 0.86, 0.24, 0.85)

    export_glb([w_obj, v_obj, b_obj, e_obj], GLB_DIR / "alchemy_table.glb")


# ==============================================================================
# 2. ARTICULATED BRASS SCALES (FIXED: gem & endcaps built at origin + location!)
# ==============================================================================
def build_brass_scales():
    reset_scene(samples=16)
    m_brass = mat_aged_brass()
    m_velvet = mat_velvet()
    m_em_gem = make_emissive_mat("Scales_Gem", (0.04, 0.62, 0.44), (0.08, 0.92, 0.64), 2.0)

    pillar_prof = [
        (0.50, 0.0), (0.50, 0.08), (0.44, 0.14), (0.36, 0.22), (0.20, 0.46),
        (0.11, 0.88), (0.16, 1.04), (0.10, 1.24), (0.14, 1.72), (0.11, 2.02),
        (0.16, 2.18), (0.07, 2.38), (0.02, 2.50),
    ]
    pillar = create_mesh_obj("Scales_Pillar", make_lathe_bm(pillar_prof, 24), m_brass)
    set_smooth_weighted(pillar)
    # Gem seated cleanly inside the pillar collar at Z=1.04!
    gem = create_mesh_obj("Scales_Gem", make_cyl_bm(0.075, 0.075, 0.24, 8), m_em_gem, location=(0, 0, 1.04), rotation=(math.pi * 0.5, 0, 0))

    beam_parts = []
    bar = create_mesh_obj("B_Bar", make_box_bm(1.66, 0.09, 0.10), m_brass)
    add_bevel(bar, 0.015, 2)
    beam_parts.append(bar)
    hub = create_mesh_obj("B_Hub", make_cyl_bm(0.13, 0.13, 0.15, 16), m_brass, rotation=(math.pi * 0.5, 0, 0))
    beam_parts.append(hub)
    pointer = create_mesh_obj("B_Pointer", make_cyl_bm(0.04, 0.008, 0.34, 8), m_brass, location=(0, 0, 0.20))
    beam_parts.append(pointer)
    for sx, rot_y in [(-0.82, -math.pi * 0.5), (0.82, math.pi * 0.5)]:
        cap = create_mesh_obj("B_EndCap", make_cyl_bm(0.068, 0.036, 0.11, 12), m_brass, location=(sx, 0, 0), rotation=(0, rot_y, 0))
        beam_parts.append(cap)
    beam_arm = join_parts(beam_parts, "beam_arm")
    beam_arm.location = (0, 0, 2.00)

    def make_pan(name, x_off):
        metal_p = []
        dish_prof = [(0.02, -0.94), (0.32, -0.92), (0.42, -0.84), (0.44, -0.78), (0.39, -0.78), (0.34, -0.86), (0.02, -0.88)]
        dish = create_mesh_obj(f"{name}_Dish", make_lathe_bm(dish_prof, 24), m_brass)
        set_smooth_weighted(dish)
        metal_p.append(dish)
        hook = create_mesh_obj(f"{name}_Hook", make_torus_bm(0.055, 0.014, 14, 6, axis="Y"), m_brass, location=(0, 0, -0.04))
        metal_p.append(hook)
        for k in range(3):
            a = k * (math.tau / 3.0) + 0.35
            rod = create_mesh_obj(f"{name}_Rod{k}", make_tube_bm((0, 0, -0.06), (math.cos(a) * 0.39, math.sin(a) * 0.39, -0.80), 0.013, 6), m_brass)
            metal_p.append(rod)
        pan_metal = join_parts(metal_p, name)
        pan_velvet = create_mesh_obj(f"{name}_Pad", make_cyl_bm(0.32, 0.32, 0.02, 20), m_velvet, location=(0, 0, -0.87))
        pan_velvet.parent = pan_metal
        pan_metal.parent = beam_arm
        pan_metal.location = (x_off, 0, -0.02)
        return pan_metal, pan_velvet

    pan_left, pad_l = make_pan("pan_left", -0.82)
    pan_right, pad_r = make_pan("pan_right", 0.82)

    bake_obj_pbr(pillar, "scales_pillar", 1024, 512, 0.45, 0.88, 0.22, 0.85)
    bake_obj_pbr(beam_arm, "scales_beam", 512, 256, 0.40, 0.88, 0.22, 0.80)
    bake_obj_pbr(pan_left, "scales_pan_l", 512, 256, 0.42, 0.88, 0.22, 0.80)
    bake_obj_pbr(pan_right, "scales_pan_r", 512, 256, 0.42, 0.88, 0.22, 0.80)
    bake_obj_pbr(pad_l, "scales_pad_l", 256, 256, 0.35, 0.0, 0.86, 0.50)
    bake_obj_pbr(pad_r, "scales_pad_r", 256, 256, 0.35, 0.0, 0.86, 0.50)

    export_glb([pillar, gem, beam_arm, pan_left, pad_l, pan_right, pad_r], GLB_DIR / "brass_scales.glb")


# ==============================================================================
# 3. THE ARBITER — RE-SCULPTED VENETIAN BAROQUE MASK (PIERCED EYES + GLOWING RUBY PUPILS!)
# ==============================================================================
def build_arbiter_mask():
    reset_scene(samples=18)
    m_silver = mat_cold_silver()
    m_gold = mat_24k_gold()
    m_iron = mat_dark_iron()
    m_em_ruby = mat_blood_ruby("Mask_RubyEye", strength=2.4)
    m_em_gold = make_emissive_mat("Mask_GoldSigil", (0.95, 0.62, 0.12), (1.0, 0.65, 0.12), 2.0)

    # Classic majestic Venetian/Baroque oval face silhouette (broad noble forehead, high cheekbones, tapered chin)
    # With PIERCED almond eye holes so the glowing crimson mechanical eyeballs stare directly through!
    bm = bmesh.new()
    rows, cols = 20, 24
    grid = []
    for r in range(rows + 1):
        v = r / rows  # 0 = chin, 1 = forehead crown
        z = -0.78 + v * 1.62
        # Broad forehead (v=0.72 -> w=0.66), sculpted cheeks, noble chin
        if v >= 0.52:
            t = (v - 0.52) / 0.48
            w = 0.64 * math.sqrt(max(0.02, 1.0 - (t * 0.96) ** 2))
        else:
            t = v / 0.52
            w = 0.10 + 0.54 * (t ** 0.70)
        row_v = []
        for c in range(cols + 1):
            u = (c / cols) * 2.0 - 1.0  # -1..1
            x = u * w
            arch = math.cos(u * math.pi * 0.46)
            brow = 0.08 * math.exp(-(((v - 0.72) / 0.12) ** 2)) * (1.0 - 0.4 * u * u)
            cheek = 0.06 * math.exp(-(((abs(u) - 0.52) / 0.22) ** 2 + ((v - 0.46) / 0.14) ** 2))
            nose = 0.13 * math.exp(-((u * 6.0) ** 2)) * math.exp(-(((v - 0.52) / 0.24) ** 2))
            y = -(0.32 * arch + brow + cheek + nose)
            row_v.append(bm.verts.new((x, y, z)))
        grid.append(row_v)

    for r in range(rows):
        v_mid = (r + 0.5) / rows
        for c in range(cols):
            u_mid = ((c + 0.5) / cols) * 2.0 - 1.0
            # Pierce clean symmetric almond eye openings around u = +/-0.42, v = 0.58
            in_left_eye = (((u_mid + 0.42) / 0.20) ** 2 + ((v_mid - 0.58) / 0.085) ** 2) < 1.0
            in_right_eye = (((u_mid - 0.42) / 0.20) ** 2 + ((v_mid - 0.58) / 0.085) ** 2) < 1.0
            if in_left_eye or in_right_eye:
                continue
            bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mask_face = create_mesh_obj("Mask_FaceSilver", bm, m_silver)
    sol = mask_face.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.075
    sol.offset = 1.0
    bpy.ops.object.select_all(action="DESELECT")
    mask_face.select_set(True)
    bpy.context.view_layer.objects.active = mask_face
    bpy.ops.object.modifier_apply(modifier=sol.name)
    set_smooth_weighted(mask_face)

    # Ornate 24K Sunburst Crown, Eye Socket Gold Bezels, Cheek Filigree & Nose Crest
    gold_parts = []
    # 7 royal sunburst crown rays along top brow arch
    for k in range(-3, 4):
        ang = k * 0.24
        h = 0.56 - abs(k) * 0.065
        spike = create_mesh_obj(
            f"Crown_{k}",
            make_cyl_bm(0.050, 0.008, h, 6, (0, 0, h * 0.5)),
            m_gold,
            location=(math.sin(ang) * 0.48, -0.14 + abs(k) * 0.03, 0.62 + math.cos(ang) * 0.16),
            rotation=(0.12, ang, 0),
        )
        gold_parts.append(spike)

    # Almond gilded eye rims framing the pierced sockets cleanly
    for ex, yaw in [(-0.25, -0.22), (0.25, 0.22)]:
        bezel = create_mesh_obj(
            "EyeBezel",
            make_torus_bm(0.128, 0.022, 22, 8, axis="Y"),
            m_gold,
            location=(ex, -0.28, 0.16),
            rotation=(0, 0, yaw),
            scale=(1.22, 1.0, 0.72),
        )
        gold_parts.append(bezel)

    # Sculpted nose bridge crest & chin filigree arrow
    nose_bar = create_mesh_obj("NoseBar", make_box_bm(0.045, 0.065, 0.52), m_gold, location=(0, -0.43, 0.12))
    add_bevel(nose_bar, 0.01, 2)
    gold_parts.append(nose_bar)
    chin_orn = create_mesh_obj("ChinOrn", make_cyl_bm(0.085, 0.012, 0.24, 6), m_gold, location=(0, -0.32, -0.82), rotation=(math.pi, 0, 0))
    gold_parts.append(chin_orn)
    # Cheekbone radial gold filigree arcs
    for sx in (-1, 1):
        arc = create_mesh_obj("CheekRib", make_tube_bm((sx * 0.14, -0.36, -0.34), (sx * 0.50, -0.22, -0.08), 0.022, 8), m_gold)
        gold_parts.append(arc)
        arc2 = create_mesh_obj("BrowRib", make_tube_bm((sx * 0.10, -0.40, 0.42), (sx * 0.48, -0.24, 0.34), 0.022, 8), m_gold)
        gold_parts.append(arc2)
    mask_gold = join_parts(gold_parts, "Mask_GoldTrim")

    # Forehead diamond sigil gem (built at origin + placed on forehead!)
    forehead_gem = create_mesh_obj("Mask_ForeheadGem", make_cyl_bm(0.085, 0.025, 0.06, 4), m_em_gold, location=(0, -0.39, 0.52), rotation=(math.pi * 0.5, 0, 0))

    # Independent Articulated Mechanical Eyes seated right behind the pierced sockets!
    def make_mech_eye(name, x_pos):
        bm_s = bmesh.new()
        bmesh.ops.create_icosphere(bm_s, subdivisions=2, radius=0.105)
        iris_shell = create_mesh_obj(f"{name}_Shell", bm_s, m_iron)
        iris_ring = create_mesh_obj(f"{name}_Ring", make_torus_bm(0.072, 0.014, 18, 6, axis="Y"), m_gold, location=(0, -0.086, 0))
        eye_metal = join_parts([iris_shell, iris_ring], name)
        pupil = create_mesh_obj(f"{name}_Pupil", make_cyl_bm(0.056, 0.042, 0.045, 14), m_em_ruby, location=(0, -0.095, 0), rotation=(math.pi * 0.5, 0, 0))
        pupil.parent = eye_metal
        eye_metal.location = (x_pos, -0.19, 0.16)
        return eye_metal, pupil

    eye_l, pup_l = make_mech_eye("eye_left", -0.25)
    eye_r, pup_r = make_mech_eye("eye_right", 0.25)

    # Counter-rotating Astrologer Halos behind mask (halo_outer, halo_inner)
    outer_p = [create_mesh_obj("HO_Ring", make_torus_bm(1.18, 0.036, 36, 8, axis="Y"), m_gold)]
    for k in range(12):
        a = k * (math.tau / 12.0)
        tick = create_mesh_obj(f"HO_T{k}", make_box_bm(0.042, 0.048, 0.16), m_gold, location=(math.cos(a) * 1.18, 0, math.sin(a) * 1.18), rotation=(0, -a + math.pi * 0.5, 0))
        outer_p.append(tick)
    halo_outer = join_parts(outer_p, "halo_outer")
    halo_outer.location = (0, 0.28, 0.12)

    inner_p = [create_mesh_obj("HI_Ring", make_torus_bm(0.88, 0.026, 32, 8, axis="Y"), m_iron)]
    for k in range(6):
        a = k * (math.tau / 6.0)
        pip = create_mesh_obj(f"HI_P{k}", make_cyl_bm(0.048, 0.048, 0.05, 6), m_gold, location=(math.cos(a) * 0.88, 0, math.sin(a) * 0.88), rotation=(math.pi * 0.5, 0, 0))
        inner_p.append(pip)
    halo_inner = join_parts(inner_p, "halo_inner")
    halo_inner.location = (0, 0.18, 0.12)

    bake_obj_pbr(mask_face, "mask_silver", 1024, 512, 0.50, 0.86, 0.24, 0.90)
    bake_obj_pbr(mask_gold, "mask_gold", 1024, 512, 0.42, 0.88, 0.22, 0.85)
    bake_obj_pbr(eye_l, "mask_eyel", 256, 256, 0.35, 0.85, 0.24, 0.70)
    bake_obj_pbr(eye_r, "mask_eyer", 256, 256, 0.35, 0.85, 0.24, 0.70)
    bake_obj_pbr(halo_outer, "mask_haloo", 512, 256, 0.38, 0.88, 0.22, 0.80)
    bake_obj_pbr(halo_inner, "mask_haloi", 512, 256, 0.40, 0.84, 0.28, 0.80)

    export_glb([mask_face, mask_gold, forehead_gem, eye_l, pup_l, eye_r, pup_r, halo_outer, halo_inner], GLB_DIR / "arbiter_mask.glb")


# ==============================================================================
# 4. OCCULT DISCARD BRAZIER URN (multi-tongue violet-cyan crystal witchfire!)
# ==============================================================================
def build_brazier_urn():
    reset_scene(samples=16)
    m_iron = mat_dark_iron()
    m_brass = mat_aged_brass()
    m_em_fire = make_emissive_mat("Brazier_Witchfire", (0.36, 0.08, 0.88), (0.52, 0.12, 1.0), 2.1)
    m_em_cyan = make_emissive_mat("Brazier_CoreFlame", (0.04, 0.72, 0.92), (0.08, 0.92, 1.0), 2.1)

    bowl_prof = [
        (0.02, 0.22), (0.24, 0.24), (0.36, 0.38), (0.42, 0.56), (0.46, 0.68),
        (0.39, 0.70), (0.33, 0.52), (0.22, 0.36), (0.02, 0.34),
    ]
    bowl = create_mesh_obj("Urn_Bowl", make_lathe_bm(bowl_prof, 24), m_iron)
    set_smooth_weighted(bowl)

    brass_p = [create_mesh_obj("Urn_Rim", make_torus_bm(0.43, 0.032, 24, 8), m_brass, location=(0, 0, 0.67))]
    for k in range(3):
        a = k * (math.tau / 3.0) + 0.5
        leg = create_mesh_obj(f"Urn_Leg{k}", make_tube_bm((math.cos(a) * 0.34, math.sin(a) * 0.34, 0.42), (math.cos(a) * 0.40, math.sin(a) * 0.40, 0.03), 0.042, 8), m_brass)
        foot = create_mesh_obj(f"Urn_Foot{k}", make_cyl_bm(0.068, 0.045, 0.06, 8), m_brass, location=(math.cos(a) * 0.40, math.sin(a) * 0.40, 0.03))
        ring = create_mesh_obj(f"Urn_Ring{k}", make_torus_bm(0.075, 0.016, 14, 6, axis="Y"), m_brass, location=(math.cos(a) * 0.44, math.sin(a) * 0.44, 0.52), rotation=(0, 0, a + math.pi * 0.5))
        brass_p.extend([leg, foot, ring])
    trim = join_parts(brass_p, "Urn_Brass")

    # Sculpted violet ember bed + 4 dancing witchfire tongues
    ember_p = [create_mesh_obj("Urn_Embers", make_cyl_bm(0.31, 0.25, 0.14, 14), m_em_fire, location=(0, 0, 0.44))]
    for k in range(3):
        a = k * (math.tau / 3.0) + 0.4
        ember_p.append(create_mesh_obj(f"Urn_SideFlame{k}", make_cyl_bm(0.09, 0.01, 0.34, 6), m_em_fire, location=(math.cos(a) * 0.13, math.sin(a) * 0.13, 0.64), rotation=(math.sin(a) * 0.22, -math.cos(a) * 0.22, 0)))
    embers = join_parts(ember_p, "Urn_VioletFire")
    flame_c = create_mesh_obj("Urn_FlameCore", make_cyl_bm(0.10, 0.012, 0.44, 6), m_em_cyan, location=(0, 0, 0.68))

    bake_obj_pbr(bowl, "brazier_iron", 512, 256, 0.48, 0.84, 0.30, 0.85)
    bake_obj_pbr(trim, "brazier_brass", 512, 256, 0.42, 0.88, 0.24, 0.80)
    export_glb([bowl, trim, embers, flame_c], GLB_DIR / "brazier_urn.glb")


# ==============================================================================
# 5. SETTLEMENT BRASS BELL
# ==============================================================================
def build_alchemy_bell():
    reset_scene(samples=16)
    m_brass = mat_aged_brass()
    m_wood = mat_walnut()
    m_em = make_emissive_mat("Bell_AmberTop", (0.95, 0.52, 0.06), (1.0, 0.56, 0.08), 2.1)

    base = create_mesh_obj("Bell_WoodBase", make_cyl_bm(0.38, 0.34, 0.18, 22), m_wood, location=(0, 0, 0.09))
    add_bevel(base, 0.015, 2)

    bell_prof = [
        (0.35, 0.18), (0.37, 0.22), (0.32, 0.34), (0.28, 0.52),
        (0.24, 0.68), (0.14, 0.80), (0.07, 0.88), (0.08, 0.98), (0.04, 1.02),
    ]
    bell = create_mesh_obj("Bell_Body", make_lathe_bm(bell_prof, 26), m_brass)
    set_smooth_weighted(bell)
    ribs = [bell]
    for k in range(8):
        a = k * (math.tau / 8.0)
        ribs.append(create_mesh_obj(f"Bell_Rib{k}", make_box_bm(0.025, 0.035, 0.36), m_brass, location=(math.cos(a) * 0.30, math.sin(a) * 0.30, 0.44), rotation=(0, 0, a)))
    bell_all = join_parts(ribs, "Bell_Brass")
    top_gem = create_mesh_obj("Bell_Gem", make_cyl_bm(0.085, 0.032, 0.16, 8), m_em, location=(0, 0, 1.09))

    bake_obj_pbr(base, "bell_wood", 512, 256, 0.45, 0.0, 0.65, 0.75)
    bake_obj_pbr(bell_all, "bell_brass", 512, 256, 0.42, 0.88, 0.22, 0.85)
    export_glb([base, bell_all, top_gem], GLB_DIR / "alchemy_bell.glb")


# ==============================================================================
# 6. OBSIDIAN BOSS COUNTERWEIGHT MONOLITH (deep ruby veins, never pastel pink!)
# ==============================================================================
def build_obsidian_target():
    reset_scene(samples=16)
    m_obs = mat_obsidian()
    m_iron = mat_dark_iron()
    m_em_crim = mat_blood_ruby("Obs_CrimsonVein", strength=2.0)

    body = create_mesh_obj("Obs_Core", make_cyl_bm(0.30, 0.20, 0.62, 6), m_obs, location=(0, 0, 0.31))
    add_bevel(body, 0.02, 2)

    iron_p = [
        create_mesh_obj("Obs_Base", make_cyl_bm(0.33, 0.31, 0.08, 6), m_iron, location=(0, 0, 0.04)),
        create_mesh_obj("Obs_Cap", make_cyl_bm(0.22, 0.16, 0.08, 6), m_iron, location=(0, 0, 0.64)),
        create_mesh_obj("Obs_Loop", make_torus_bm(0.11, 0.026, 16, 6, axis="Y"), m_iron, location=(0, 0, 0.76)),
    ]
    collar = join_parts(iron_p, "Obs_IronCollar")

    vein_p = [
        create_mesh_obj("Obs_Ring", make_torus_bm(0.255, 0.018, 12, 6), m_em_crim, location=(0, 0, 0.34)),
        create_mesh_obj("Obs_RuneF", make_box_bm(0.055, 0.04, 0.34), m_em_crim, location=(0, -0.25, 0.34)),
        create_mesh_obj("Obs_RuneB", make_box_bm(0.055, 0.04, 0.34), m_em_crim, location=(0, 0.25, 0.34)),
    ]
    veins = join_parts(vein_p, "Obs_Emissive")

    bake_obj_pbr(body, "obs_stone", 512, 256, 0.50, 0.12, 0.36, 0.90)
    bake_obj_pbr(collar, "obs_iron", 512, 256, 0.45, 0.86, 0.26, 0.80)
    export_glb([body, collar, veins], GLB_DIR / "obsidian_target.glb")


# ==============================================================================
# 7. 24K GOLD INGOT WEIGHT
# ==============================================================================
def build_gold_weight():
    reset_scene(samples=16)
    m_gold = mat_24k_gold()
    m_em = make_emissive_mat("Weight_StarGlow", (0.95, 0.68, 0.14), (1.0, 0.74, 0.18), 1.9)

    parts = [
        create_mesh_obj("GW_Body", make_cyl_bm(0.125, 0.090, 0.20, 6), m_gold, location=(0, 0, 0.10)),
        create_mesh_obj("GW_Neck", make_cyl_bm(0.046, 0.046, 0.05, 10), m_gold, location=(0, 0, 0.22)),
        create_mesh_obj("GW_Knob", make_cyl_bm(0.066, 0.050, 0.06, 10), m_gold, location=(0, 0, 0.27)),
    ]
    body = join_parts(parts, "GoldWeight_Body")
    add_bevel(body, 0.008, 2)
    glow = create_mesh_obj("GoldWeight_Glow", make_torus_bm(0.094, 0.011, 12, 6), m_em, location=(0, 0, 0.195))

    bake_obj_pbr(body, "gold_weight", 512, 256, 0.38, 0.90, 0.20, 0.75)
    export_glb([body, glow], GLB_DIR / "gold_weight.glb")


# ==============================================================================
# 8. CRIMSON BLOOD-AMBER WAGER GEM (rich ruby crystal!)
# ==============================================================================
def build_blood_amber():
    reset_scene(samples=16)
    m_gold = mat_24k_gold()
    m_em_blood = mat_blood_ruby("BloodAmber_Gem", strength=2.1)

    claw_p = [create_mesh_obj("BA_Base", make_cyl_bm(0.22, 0.16, 0.12, 8), m_gold, location=(0, 0, 0.06))]
    for k in range(4):
        a = k * (math.tau / 4.0) + math.pi * 0.25
        claw_p.append(create_mesh_obj(f"BA_Claw{k}", make_tube_bm((math.cos(a) * 0.14, math.sin(a) * 0.14, 0.10), (math.cos(a) * 0.18, math.sin(a) * 0.18, 0.42), 0.022, 6), m_gold))
    mount = join_parts(claw_p, "BloodAmber_Mount")
    add_bevel(mount, 0.008, 2)

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.19)
    bmesh.ops.scale(bm, vec=(0.88, 0.88, 1.38), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0, 0.36), verts=bm.verts)
    gem = create_mesh_obj("BloodAmber_Crystal", bm, m_em_blood)

    bake_obj_pbr(mount, "blood_mount", 512, 256, 0.40, 0.88, 0.22, 0.80)
    export_glb([mount, gem], GLB_DIR / "blood_amber.glb")


# ==============================================================================
# 9. CURSE LOCK CHAINS (crisp, cleanly < 3,000 tris!)
# ==============================================================================
def build_curse_chain():
    reset_scene(samples=16)
    m_iron = mat_dark_iron()
    m_em = mat_blood_ruby("Chain_Seal", strength=2.1)

    links = []
    for diag in (-1, 1):
        for i in range(7):
            t = (i / 6.0) * 2.0 - 1.0
            x = t * 0.36
            y = diag * t * 0.48
            rot_z = math.atan2(diag * 0.48, 0.36)
            rot_x = (math.pi * 0.5) if (i % 2 == 0) else 0.22
            lnk = create_mesh_obj(f"Link_{diag}_{i}", make_torus_bm(0.075, 0.022, 12, 6, axis="Z"), m_iron, location=(x, y, 0.12), rotation=(rot_x, 0, rot_z), scale=(1.3, 0.85, 1.0))
            links.append(lnk)
    lock_box = create_mesh_obj("LockBody", make_box_bm(0.24, 0.28, 0.14), m_iron, location=(0, 0, 0.18))
    add_bevel(lock_box, 0.015, 2)
    links.append(lock_box)
    chains = join_parts(links, "CurseChain_Iron")
    set_smooth_weighted(chains)

    seal = create_mesh_obj("CurseChain_Seal", make_cyl_bm(0.08, 0.08, 0.04, 6), m_em, location=(0, 0, 0.26))

    bake_obj_pbr(chains, "curse_chain", 512, 256, 0.48, 0.86, 0.28, 0.85)
    export_glb([chains, seal], GLB_DIR / "curse_chain.glb")


# ==============================================================================
# 10-15. SIX DISTINCT 3D ALCHEMY RELIC STATUETTES
# ==============================================================================

def build_relic_hourglass():
    reset_scene(samples=16)
    m_brass = mat_aged_brass()
    m_em = make_emissive_mat("HG_MercurySand", (0.04, 0.72, 0.56), (0.08, 0.94, 0.74), 2.0)

    p = [
        create_mesh_obj("HG_Bot", make_cyl_bm(0.24, 0.20, 0.08, 16), m_brass, location=(0, 0, 0.04)),
        create_mesh_obj("HG_Top", make_cyl_bm(0.20, 0.24, 0.08, 16), m_brass, location=(0, 0, 0.80)),
        create_mesh_obj("HG_Finial", make_cyl_bm(0.06, 0.01, 0.14, 8), m_brass, location=(0, 0, 0.90)),
    ]
    for k in range(3):
        a = k * (math.tau / 3.0)
        p.append(create_mesh_obj(f"HG_Col{k}", make_tube_bm((math.cos(a) * 0.18, math.sin(a) * 0.18, 0.07), (math.cos(a) * 0.18, math.sin(a) * 0.18, 0.77), 0.022, 8), m_brass))
    frame = join_parts(p, "Hourglass_Brass")
    add_bevel(frame, 0.008, 2)

    bulb_prof = [
        (0.01, 0.09), (0.15, 0.11), (0.16, 0.26), (0.03, 0.42),
        (0.16, 0.58), (0.15, 0.73), (0.01, 0.75),
    ]
    sand = create_mesh_obj("Hourglass_Mercury", make_lathe_bm(bulb_prof, 18), m_em)
    set_smooth_weighted(sand)

    bake_obj_pbr(frame, "relic_hg", 512, 256, 0.42, 0.88, 0.22, 0.80)
    export_glb([frame, sand], GLB_DIR / "relic_hourglass.glb")


def build_relic_astrolabe():
    reset_scene(samples=16)
    m_gold = mat_24k_gold()
    m_em = make_emissive_mat("Astro_SunCore", (0.96, 0.54, 0.06), (1.0, 0.60, 0.08), 2.2)

    p = [
        create_mesh_obj("AS_Base", make_cyl_bm(0.24, 0.14, 0.16, 14), m_gold, location=(0, 0, 0.08)),
        create_mesh_obj("AS_Stem", make_cyl_bm(0.045, 0.045, 0.24, 10), m_gold, location=(0, 0, 0.24)),
        create_mesh_obj("AS_R1", make_torus_bm(0.28, 0.026, 26, 8, axis="Y"), m_gold, location=(0, 0, 0.58)),
        create_mesh_obj("AS_R2", make_torus_bm(0.22, 0.022, 24, 8, axis="X"), m_gold, location=(0, 0, 0.58), rotation=(0, 0, 0.55)),
        create_mesh_obj("AS_R3", make_torus_bm(0.17, 0.018, 20, 8, axis="Z"), m_gold, location=(0, 0, 0.58), rotation=(0.45, 0.3, 0)),
    ]
    body = join_parts(p, "Astrolabe_Gold")
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.095)
    bmesh.ops.translate(bm, vec=(0, 0, 0.58), verts=bm.verts)
    sun = create_mesh_obj("Astrolabe_Sun", bm, m_em)

    bake_obj_pbr(body, "relic_astro", 512, 256, 0.40, 0.90, 0.20, 0.80)
    export_glb([body, sun], GLB_DIR / "relic_astrolabe.glb")


def build_relic_flask():
    reset_scene(samples=16)
    m_brass = mat_aged_brass()
    m_em = make_emissive_mat("Flask_MercuryLiquid", (0.04, 0.52, 0.92), (0.08, 0.72, 1.0), 2.1)

    p = [
        create_mesh_obj("FL_Base", make_cyl_bm(0.23, 0.19, 0.10, 16), m_brass, location=(0, 0, 0.05)),
        create_mesh_obj("FL_Collar", make_torus_bm(0.22, 0.024, 20, 8), m_brass, location=(0, 0, 0.34)),
        create_mesh_obj("FL_NeckRim", make_torus_bm(0.085, 0.022, 16, 8), m_brass, location=(0, 0, 0.78)),
        create_mesh_obj("FL_Stopper", make_cyl_bm(0.06, 0.085, 0.12, 10), m_brass, location=(0, 0, 0.86)),
    ]
    for k in range(3):
        a = k * (math.tau / 3.0)
        p.append(create_mesh_obj(f"FL_Strut{k}", make_tube_bm((math.cos(a) * 0.19, math.sin(a) * 0.19, 0.08), (math.cos(a) * 0.21, math.sin(a) * 0.21, 0.34), 0.020, 6), m_brass))
    cage = join_parts(p, "Flask_Brass")

    flask_prof = [
        (0.01, 0.11), (0.18, 0.16), (0.21, 0.32), (0.15, 0.48),
        (0.07, 0.60), (0.07, 0.78), (0.01, 0.79),
    ]
    bulb = create_mesh_obj("Flask_Liquid", make_lathe_bm(flask_prof, 22), m_em)
    set_smooth_weighted(bulb)

    bake_obj_pbr(cage, "relic_flask", 512, 256, 0.42, 0.88, 0.22, 0.80)
    export_glb([cage, bulb], GLB_DIR / "relic_flask.glb")


def build_relic_raven():
    """FIXED: Gilded beak & violet eyes built at local origin + seated flush on ivory skull!"""
    reset_scene(samples=16)
    m_bone = mat_ivory_bone()
    m_gold = mat_24k_gold()
    m_em_eye = make_emissive_mat("Raven_VioletEye", (0.58, 0.08, 0.92), (0.76, 0.14, 1.0), 2.2)

    gold_p = [
        create_mesh_obj("RV_Base", make_cyl_bm(0.24, 0.18, 0.14, 14), m_gold, location=(0, 0, 0.07)),
        create_mesh_obj("RV_Post", make_cyl_bm(0.055, 0.045, 0.22, 10), m_gold, location=(0, 0, 0.24)),
        # Tapered curved-angle gilded raven beak projecting cleanly forward along -Y (glTF +Z)!
        create_mesh_obj("RV_Beak", make_cyl_bm(0.082, 0.010, 0.38, 6), m_gold, location=(0, -0.32, 0.48), rotation=(math.pi * 0.56, 0, 0)),
        create_mesh_obj("RV_Crown", make_torus_bm(0.13, 0.018, 16, 6), m_gold, location=(0, 0.02, 0.70)),
    ]
    gilded = join_parts(gold_p, "Raven_Gold")

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.195)
    bmesh.ops.scale(bm, vec=(0.84, 1.18, 0.92), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(0, 0.04, 0.52), verts=bm.verts)
    skull = create_mesh_obj("Raven_Skull", bm, m_bone)
    set_smooth_weighted(skull)

    # Violet glowing eyes seated cleanly in the skull's front-side eye sockets!
    eyes_p = [
        create_mesh_obj("RV_EL", make_cyl_bm(0.044, 0.044, 0.05, 10), m_em_eye, location=(-0.13, -0.09, 0.55), rotation=(0.2, math.pi * 0.36, 0)),
        create_mesh_obj("RV_ER", make_cyl_bm(0.044, 0.044, 0.05, 10), m_em_eye, location=(0.13, -0.09, 0.55), rotation=(0.2, -math.pi * 0.36, 0)),
    ]
    eyes = join_parts(eyes_p, "Raven_Eyes")

    bake_obj_pbr(gilded, "relic_rv_gold", 512, 256, 0.40, 0.90, 0.20, 0.80)
    bake_obj_pbr(skull, "relic_rv_bone", 512, 256, 0.48, 0.0, 0.62, 0.85)
    export_glb([gilded, skull, eyes], GLB_DIR / "relic_raven.glb")


def build_relic_prism():
    reset_scene(samples=16)
    m_obs = mat_obsidian()
    m_gold = mat_24k_gold()
    m_em = make_emissive_mat("Prism_AetherBeam", (0.58, 0.14, 0.95), (0.78, 0.22, 1.0), 2.1)

    prism = create_mesh_obj("PR_Obs", make_cyl_bm(0.20, 0.04, 0.68, 3), m_obs, location=(0, 0, 0.48))
    add_bevel(prism, 0.012, 2)

    gold_p = [
        create_mesh_obj("PR_Base", make_cyl_bm(0.24, 0.21, 0.14, 6), m_gold, location=(0, 0, 0.07)),
        create_mesh_obj("PR_Ring", make_torus_bm(0.22, 0.022, 18, 6), m_gold, location=(0, 0, 0.42), rotation=(0.35, 0.25, 0)),
        create_mesh_obj("PR_Tip", make_cyl_bm(0.055, 0.01, 0.14, 3), m_gold, location=(0, 0, 0.86)),
    ]
    mount = join_parts(gold_p, "Prism_Gold")
    beam = create_mesh_obj("Prism_Core", make_cyl_bm(0.055, 0.018, 0.54, 6), m_em, location=(0, -0.075, 0.46))

    bake_obj_pbr(prism, "relic_pr_obs", 512, 256, 0.48, 0.14, 0.34, 0.85)
    bake_obj_pbr(mount, "relic_pr_gold", 512, 256, 0.40, 0.90, 0.20, 0.80)
    export_glb([prism, mount, beam], GLB_DIR / "relic_prism.glb")


def build_relic_chalice():
    reset_scene(samples=16)
    m_gold = mat_24k_gold()
    m_em = mat_blood_ruby("Chalice_Elixir", strength=2.0)

    cup_prof = [
        (0.24, 0.0), (0.24, 0.06), (0.16, 0.12), (0.06, 0.22),
        (0.11, 0.34), (0.06, 0.44), (0.20, 0.56), (0.25, 0.78),
        (0.27, 0.84), (0.22, 0.84), (0.19, 0.62), (0.02, 0.54),
    ]
    cup = create_mesh_obj("Chalice_Gold", make_lathe_bm(cup_prof, 24), m_gold)
    set_smooth_weighted(cup)
    elixir = create_mesh_obj("Chalice_Elixir", make_cyl_bm(0.20, 0.22, 0.14, 20), m_em, location=(0, 0, 0.72))

    bake_obj_pbr(cup, "relic_chalice", 512, 256, 0.42, 0.90, 0.20, 0.85)
    export_glb([cup, elixir], GLB_DIR / "relic_chalice.glb")


# ==============================================================================
# STUDIO RENDER VERIFICATION
# ==============================================================================
def render_studio_shots():
    reset_scene(samples=24)
    scene = bpy.context.scene
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.view_settings.view_transform = "AgX"

    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.014, 0.010, 0.020, 1.0)
    bg.inputs["Strength"].default_value = 0.45

    def imp(name, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(GLB_DIR / name))
        added = [o for o in bpy.data.objects if o not in before]
        roots = [o for o in added if o.parent is None]
        parent = bpy.data.objects.new(f"Wrap_{name}", None)
        bpy.context.collection.objects.link(parent)
        for r in roots:
            r.parent = parent
        parent.location = loc
        parent.rotation_euler = rot
        parent.scale = (scale, scale, scale)
        return parent, added

    imp("alchemy_table.glb", (0, 0, 0))
    imp("brass_scales.glb", (-2.42, 0.18, 0.06), (0, 0, 0.26))
    imp("obsidian_target.glb", (-1.62, 0.40, 1.24), scale=0.88)
    imp("gold_weight.glb", (-3.22, -0.02, 1.24), scale=1.15)
    imp("gold_weight.glb", (-3.10, 0.12, 1.24), scale=1.15)
    imp("arbiter_mask.glb", (0, 2.35, 1.72), scale=1.05)
    imp("brazier_urn.glb", (2.42, 0.86, 0.06), scale=0.92)
    imp("blood_amber.glb", (2.42, -0.05, 0.06), scale=1.05)
    imp("alchemy_bell.glb", (2.42, -0.96, 0.06), scale=0.95)
    imp("curse_chain.glb", (1.38, -0.34, 0.04), scale=0.96)
    imp("relic_hourglass.glb", (-1.44, 1.38, 0.32), scale=0.90)
    imp("relic_astrolabe.glb", (-0.48, 1.38, 0.32), scale=0.90)
    imp("relic_raven.glb", (0.48, 1.38, 0.32), scale=0.90)
    imp("relic_chalice.glb", (1.44, 1.38, 0.32), scale=0.90)

    def add_light(name, ltype, loc, energy, color, size=2.0):
        ld = bpy.data.lights.new(name, type=ltype)
        ld.energy = energy
        ld.color = color
        if ltype == "AREA":
            ld.size = size
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = (Vector((0, 0.2, 0.7)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        return lo

    add_light("KeyCandle", "AREA", (3.8, -5.2, 5.2), 520, (1.0, 0.85, 0.62), 3.6)
    add_light("OccultRim", "AREA", (-4.8, 3.8, 3.6), 360, (0.34, 0.92, 0.84), 3.0)
    add_light("CrimsonFill", "AREA", (-3.0, -4.4, 2.2), 160, (1.0, 0.45, 0.42), 2.5)

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 36
    cam = bpy.data.objects.new("Cam", cam_d)
    bpy.context.collection.objects.link(cam)
    cam.location = (0.15, -6.55, 3.70)
    cam.rotation_euler = (Vector((0, 0.45, 0.72)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    scene.render.filepath = str(ART_DIR / "studio_hero.png")
    bpy.ops.render.render(write_still=True)

    # Shot 2: Close-up Gallery of The Arbiter Mask + All 6 Relics (wider lens so all 6 fit cleanly!)
    reset_scene(samples=24)
    scene = bpy.context.scene
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.view_settings.view_transform = "AgX"
    scene.world.node_tree.nodes.get("Background").inputs["Color"].default_value = (0.018, 0.014, 0.028, 1.0)
    scene.world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.55

    imp("arbiter_mask.glb", (0, 0.95, 1.40), scale=0.88)
    relics = [
        "relic_hourglass.glb", "relic_astrolabe.glb", "relic_flask.glb",
        "relic_raven.glb", "relic_prism.glb", "relic_chalice.glb",
    ]
    for idx, rf in enumerate(relics):
        x = -2.0 + idx * 0.80
        imp(rf, (x, -0.35, 0.0), scale=1.02)

    add_light("Key2", "AREA", (2.8, -4.5, 4.2), 450, (1.0, 0.88, 0.68), 3.0)
    add_light("Rim2", "AREA", (-3.8, 3.0, 3.2), 340, (0.40, 0.90, 1.0), 2.8)
    add_light("Fill2", "AREA", (-2.6, -3.5, 1.8), 160, (1.0, 0.52, 0.62), 2.2)

    cam_d2 = bpy.data.cameras.new("Cam2")
    cam_d2.lens = 34
    cam2 = bpy.data.objects.new("Cam2", cam_d2)
    bpy.context.collection.objects.link(cam2)
    cam2.location = (0.0, -5.25, 1.72)
    cam2.rotation_euler = (Vector((0, 0.1, 0.82)) - cam2.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam2

    scene.render.filepath = str(ART_DIR / "studio_relics.png")
    bpy.ops.render.render(write_still=True)


def main():
    t0 = time.time()
    lock_f = open("/tmp/blender_metal_bake.lock", "w")
    fcntl.flock(lock_f, fcntl.LOCK_EX)
    try:
        print("=== GILDED SCALES V2.1 POLISHED — CYCLES METAL 15-GLB PIPELINE ===")
        build_alchemy_table()
        build_brass_scales()
        build_arbiter_mask()
        build_brazier_urn()
        build_alchemy_bell()
        build_obsidian_target()
        build_gold_weight()
        build_blood_amber()
        build_curse_chain()
        build_relic_hourglass()
        build_relic_astrolabe()
        build_relic_flask()
        build_relic_raven()
        build_relic_prism()
        build_relic_chalice()
        render_studio_shots()
    finally:
        fcntl.flock(lock_f, fcntl.LOCK_UN)
        lock_f.close()
    print(f"=== V2.1 ALL 15 GLBs & 2 STUDIO RENDERS DONE IN {time.time() - t0:.1f}s ===")


if __name__ == "__main__":
    main()
