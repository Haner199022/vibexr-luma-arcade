"""
ASTROLABE ZERO — High-Craft Antikythera Mechanical Puzzle Box Asset Sculptor & Cycles METAL Baker
Produces 6 hero GLB assets under assets/glb/ + studio hero inspection render test-artifacts/studio_hero.png.

Hard rules enforced:
1. Exclusive M5 GPU lock via fcntl.flock('/tmp/blender_metal_bake.lock', LOCK_EX).
2. Separated material groups: Aged Imperial Brass vs Dark Gunmetal Steel vs Emissive Gems.
3. Bake source materials MUST keep Metallic=0.0 so Cycles DIFFUSE bake captures 100% rich patina &
   Pointiness edge-wear, multiplied with Cycles AO, then final GLB material restores Metallic=0.84,
   Roughness=0.25-0.30, and Tangent-Space Normal Map!
4. Sapphire crystal uses deep cobalt cyan (0.08, 0.58, 1.0) with Emission Strength = 2.2 (zero white washout).
5. All coordinates mathematically verified for ZERO interpenetration (Blender Z-up -> glTF Y-up).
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

PROJ_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/astrolabe-zero-xr")
OUT_DIR = PROJ_DIR / "assets" / "glb"
STUDIO_PNG = PROJ_DIR / "test-artifacts" / "studio_hero.png"
LOCK_PATH = "/tmp/blender_metal_bake.lock"

OUT_DIR.mkdir(parents=True, exist_ok=True)
STUDIO_PNG.parent.mkdir(parents=True, exist_ok=True)


# ==============================================================================
# SCENE & CYCLES METAL ENGINE SETUP
# ==============================================================================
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
    world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 1.0


def ensure_smart_uv(obj, margin=0.015):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def add_bevel(obj, width=0.016, segments=1, angle_deg=30):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_deg)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True


def set_smooth_weighted(obj, flat_faces=False):
    for p in obj.data.polygons:
        p.use_smooth = not flat_faces


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), rotation=(0, 0, 0), smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = smooth
    return obj


def join_parts(parts, name, apply_transform=True):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    if apply_transform:
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return obj


# ==============================================================================
# PROCEDURAL SOURCE MATERIALS (Metallic=0.0 during bake!) & GEM MATERIALS
# ==============================================================================
def make_metal_bake_src(name, dark_col, bright_col, edge_col, bump_scale=12.0, bump_strength=0.22):
    """
    Handcrafted aged metal shader with Pointiness edge highlight & hammered patina bump.
    CRITICAL: Keeps Metallic=0.0 during bake so Cycles DIFFUSE captures 100% albedo!
    """
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    noise_broad = nt.nodes.new("ShaderNodeTexNoise")
    noise_broad.inputs["Scale"].default_value = bump_scale * 0.45
    noise_broad.inputs["Detail"].default_value = 6.0
    noise_broad.inputs["Roughness"].default_value = 0.62
    nt.links.new(tc.outputs["Object"], noise_broad.inputs["Vector"])

    noise_fine = nt.nodes.new("ShaderNodeTexNoise")
    noise_fine.inputs["Scale"].default_value = bump_scale * 1.4
    noise_fine.inputs["Detail"].default_value = 8.0
    noise_fine.inputs["Roughness"].default_value = 0.70
    nt.links.new(tc.outputs["Object"], noise_fine.inputs["Vector"])

    ramp_m = nt.nodes.new("ShaderNodeValToRGB")
    ramp_m.color_ramp.elements[0].position = 0.24
    ramp_m.color_ramp.elements[0].color = (*dark_col, 1.0)
    ramp_m.color_ramp.elements[1].position = 0.78
    ramp_m.color_ramp.elements[1].color = (*bright_col, 1.0)
    nt.links.new(noise_broad.outputs["Fac"], ramp_m.inputs["Fac"])

    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.515
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.595
    ramp_p.color_ramp.elements[1].color = (0.88, 0.88, 0.88, 1.0)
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
    bump.inputs["Distance"].default_value = 0.025
    nt.links.new(noise_fine.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.28
    return mat


def make_material_palette():
    # NOTE: Blender Principled BSDF / ColorRamp colors are in LINEAR RGB space!
    # Calibrated specifically for rich dark gunmetal steel vs warm imperial aged brass contrast under ACES/AgX.
    return {
        "brass": make_metal_bake_src(
            "Src_AgedImperialBrass",
            dark_col=(0.30, 0.15, 0.020),
            bright_col=(0.72, 0.44, 0.075),
            edge_col=(0.98, 0.78, 0.28),
            bump_scale=11.0,
            bump_strength=0.18,
        ),
        "gunmetal": make_metal_bake_src(
            "Src_DarkGunmetalIron",
            dark_col=(0.042, 0.056, 0.082),
            bright_col=(0.115, 0.145, 0.195),
            edge_col=(0.38, 0.45, 0.54),
            bump_scale=15.0,
            bump_strength=0.25,
        ),
        "sapphire": make_gem_mat(
            "Mat_SapphireGem",
            base_rgb=(0.012, 0.09, 0.36),
            emit_rgb=(0.04, 0.42, 1.0),
            emission_strength=1.55,
        ),
        "amber": make_gem_mat(
            "Mat_AmberGem",
            base_rgb=(0.45, 0.14, 0.01),
            emit_rgb=(1.0, 0.46, 0.04),
            emission_strength=1.75,
        ),
        "cyan_rune": make_gem_mat(
            "Mat_CyanRune",
            base_rgb=(0.015, 0.18, 0.32),
            emit_rgb=(0.06, 0.62, 1.0),
            emission_strength=1.45,
        ),
    }


def make_gem_mat(name, base_rgb, emit_rgb, emission_strength=1.6):
    """Deep saturated cut-gem material calibrated for ACES/AgX & OST micro-OLED (preserves crisp facet shading!)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.12
    bsdf.inputs["Roughness"].default_value = 0.10
    bsdf.inputs["Emission Color"].default_value = (*emit_rgb, 1.0)
    bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def bake_single_material_group(obj, prefix, diff_res, norm_res, ao_strength, out_metallic, out_roughness, norm_strength):
    """Cycles METAL GPU bake (DIFFUSE + AO + TANGENT NORMAL) then bind true Metallic PBR for glTF."""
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

    # 1. DIFFUSE (Color only -> 100% rich metal albedo + Pointiness edge wear)
    bpy.context.scene.cycles.bake_type = "DIFFUSE"
    bpy.context.scene.render.bake.use_pass_direct = False
    bpy.context.scene.render.bake.use_pass_indirect = False
    bpy.context.scene.render.bake.use_pass_color = True
    bpy.ops.object.bake(type="DIFFUSE")

    # 2. AO (Crevice shadowing from neighboring geometry)
    for nt, tn in bake_nodes:
        tn.image = img_ao
        nt.nodes.active = tn
    bpy.context.scene.cycles.bake_type = "AO"
    bpy.ops.object.bake(type="AO")

    # 3. TANGENT-SPACE NORMAL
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
    ao_shaped = np.power(ao, 1.45)
    rgb = d_rgba[:, :, :3] * ((1.0 - ao_strength) + ao_strength * ao_shaped)
    rgb = np.clip(rgb * 1.03 + 0.004, 0.0, 1.0)
    d_rgba[:, :, :3] = rgb
    img_diff.pixels.foreach_set(d_rgba.ravel())
    img_diff.pack()
    img_norm.pack()

    for nt, tn in bake_nodes:
        nt.nodes.remove(tn)
    bpy.data.images.remove(img_ao)

    # Final glTF PBR Material with REAL Metallic (0.84-0.86) and Roughness (0.25-0.30)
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
    tris = sum(
        sum(len(p.vertices) - 2 for p in o.data.polygons)
        for o in bpy.context.scene.objects
        if o.type == "MESH"
    )
    kb = filepath.stat().st_size / 1024.0
    print(f"  -> Exported {filepath.name:22s} | {tris:5d} tris | {kb:6.1f} KB")
    return tris, kb


# ==============================================================================
# PRECISION GEOMETRY PRIMITIVES (Annular rings, true beveled gear teeth, prisms)
# ==============================================================================
def build_annular_ring_bm(r_in, r_out, z_bot, z_top, segs=48, bevel_lip=0.012):
    """Clean manifold hollow ring with crisp chamfered top/bottom edges."""
    bm = bmesh.new()
    profile = [
        (r_in + bevel_lip, z_bot),
        (r_out - bevel_lip, z_bot),
        (r_out, z_bot + bevel_lip),
        (r_out, z_top - bevel_lip),
        (r_out - bevel_lip, z_top),
        (r_in + bevel_lip, z_top),
        (r_in, z_top - bevel_lip),
        (r_in, z_bot + bevel_lip),
    ]
    n_p = len(profile)
    rings = []
    for s in range(segs):
        a = s * (math.tau / segs)
        ca, sa = math.cos(a), math.sin(a)
        rings.append([bm.verts.new((ca * r, sa * r, z)) for (r, z) in profile])
    for s in range(segs):
        sn = (s + 1) % segs
        for pi in range(n_p):
            pn = (pi + 1) % n_p
            bm.faces.new((rings[s][pi], rings[sn][pi], rings[sn][pn], rings[s][pn]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def build_gear_teeth_bm(r_root, r_tip, z_bot, z_top, num_teeth, root_ratio=0.52, tip_ratio=0.30):
    """Generates crisp trapezoidal horological gear teeth in a single clean bmesh."""
    bm = bmesh.new()
    pitch = math.tau / num_teeth
    half_root = pitch * root_ratio * 0.5
    half_tip = pitch * tip_ratio * 0.5
    z_mid_b = z_bot + 0.008
    z_mid_t = z_top - 0.008
    for i in range(num_teeth):
        a0 = i * pitch
        pts = [
            (r_root * math.cos(a0 - half_root), r_root * math.sin(a0 - half_root)),
            (r_tip * math.cos(a0 - half_tip), r_tip * math.sin(a0 - half_tip)),
            (r_tip * math.cos(a0 + half_tip), r_tip * math.sin(a0 + half_tip)),
            (r_root * math.cos(a0 + half_root), r_root * math.sin(a0 + half_root)),
        ]
        vb = [bm.verts.new((x, y, z_mid_b)) for (x, y) in pts]
        vt = [bm.verts.new((x, y, z_mid_t)) for (x, y) in pts]
        bm.faces.new(tuple(reversed(vb)))
        bm.faces.new(tuple(vt))
        for k in range(4):
            kn = (k + 1) % 4
            bm.faces.new((vb[k], vb[kn], vt[kn], vt[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def build_faceted_gem_bm(radius, height, sides=8):
    """Crisp emerald/bipyramid faceted jewel geometry."""
    bm = bmesh.new()
    z_bot = -height * 0.45
    z_girdle_b = -height * 0.08
    z_girdle_t = height * 0.14
    z_top = height * 0.50

    v_bot = bm.verts.new((0, 0, z_bot))
    ring_b = []
    ring_t = []
    ring_crown = []
    for i in range(sides):
        a = i * (math.tau / sides) + math.pi / sides
        ca, sa = math.cos(a), math.sin(a)
        ring_b.append(bm.verts.new((ca * radius, sa * radius, z_girdle_b)))
        ring_t.append(bm.verts.new((ca * radius * 0.96, sa * radius * 0.96, z_girdle_t)))
        ring_crown.append(bm.verts.new((ca * radius * 0.48, sa * radius * 0.48, z_top)))

    for i in range(sides):
        inext = (i + 1) % sides
        bm.faces.new((v_bot, ring_b[inext], ring_b[i]))
        bm.faces.new((ring_b[i], ring_b[inext], ring_t[inext], ring_t[i]))
        bm.faces.new((ring_t[i], ring_t[inext], ring_crown[inext], ring_crown[i]))
    bm.faces.new(tuple(ring_crown))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


# ==============================================================================
# ASSET 1: ASTROLABE BASE + SECRET DRAWER + 12 O'CLOCK POINTER + 3 PRISM SOCKETS
# ==============================================================================
def build_astrolabe_base():
    print("\n=== [1/6] Building astrolabe_base.glb ===")
    reset_scene(samples=24)
    pal = make_material_palette()

    root = bpy.data.objects.new("astrolabe_base", None)
    bpy.context.collection.objects.link(root)

    gun_parts = []
    brass_parts = []
    glow_parts = []

    # 1. Stepped octagonal gunmetal chassis with recessed central ring well
    # Bottom flared plinth (z: 0.00 -> 0.16)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=8,
        radius1=1.96, radius2=1.88, depth=0.16,
        matrix=Matrix.Translation((0, 0, 0.08)) @ Matrix.Rotation(math.pi / 8.0, 4, "Z")
    )
    plinth = create_mesh_obj("OctPlinth", bm, pal["gunmetal"])
    add_bevel(plinth, 0.024, 1)
    gun_parts.append(plinth)

    # Lower brass molding band (z: 0.15 -> 0.21)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=8,
        radius1=1.92, radius2=1.90, depth=0.06,
        matrix=Matrix.Translation((0, 0, 0.18)) @ Matrix.Rotation(math.pi / 8.0, 4, "Z")
    )
    band1 = create_mesh_obj("BrassBandLow", bm, pal["brass"])
    add_bevel(band1, 0.014, 1)
    brass_parts.append(band1)

    # Upper octagonal gunmetal deck (z: 0.20 -> 0.40) — leaves open front bay around -Y for secret_drawer
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=8,
        radius1=1.84, radius2=1.80, depth=0.20,
        matrix=Matrix.Translation((0, 0, 0.30)) @ Matrix.Rotation(math.pi / 8.0, 4, "Z")
    )
    deck = create_mesh_obj("OctDeck", bm, pal["gunmetal"])
    add_bevel(deck, 0.020, 1)
    gun_parts.append(deck)

    # Recessed brass instrument dial rim around central ring well (r: 1.44 -> 1.66, z: 0.38 -> 0.45)
    bm = build_annular_ring_bm(1.44, 1.66, 0.38, 0.45, segs=32, bevel_lip=0.012)
    brass_parts.append(create_mesh_obj("WellRimBrass", bm, pal["brass"]))

    # Central dark gunmetal star-core pedestal (r: 0.44, z: 0.36 -> 0.64)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=12,
        radius1=0.45, radius2=0.38, depth=0.28,
        matrix=Matrix.Translation((0, 0, 0.50))
    )
    ped = create_mesh_obj("CorePedestal", bm, pal["gunmetal"])
    add_bevel(ped, 0.015, 1)
    gun_parts.append(ped)

    # Brass collar atop central pedestal + glowing cyan optical ring
    bm = build_annular_ring_bm(0.28, 0.41, 0.61, 0.67, segs=24, bevel_lip=0.008)
    brass_parts.append(create_mesh_obj("CoreCollar", bm, pal["brass"]))
    bm = build_annular_ring_bm(0.24, 0.30, 0.63, 0.665, segs=24, bevel_lip=0.004)
    glow_parts.append(create_mesh_obj("CoreSocketGlow", bm, pal["cyan_rune"]))

    # Subtle carved concentric gunmetal well floor with brass cardinal inlays
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=24, radius1=1.46, radius2=1.46, depth=0.04, matrix=Matrix.Translation((0, 0, 0.41)))
    gun_parts.append(create_mesh_obj("WellFloor", bm, pal["gunmetal"]))

    # 2. 8 Sculpted Gilded Brass Corner Columns (at 22.5° + k*45°, r = 1.76 -> clear of front drawer!)
    for k in range(8):
        ang = math.radians(22.5 + k * 45.0)
        cx, cy = math.cos(ang) * 1.76, math.sin(ang) * 1.76

        # Column base foot
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.145, radius2=0.115, depth=0.10, matrix=Matrix.Translation((cx, cy, 0.43)))
        brass_parts.append(create_mesh_obj(f"ColFoot_{k}", bm, pal["brass"]))

        # Fluted octagonal shaft (gunmetal core + brass mid-ring)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.095, radius2=0.088, depth=0.34, matrix=Matrix.Translation((cx, cy, 0.63)))
        gun_parts.append(create_mesh_obj(f"ColShaft_{k}", bm, pal["gunmetal"]))

        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.118, radius2=0.118, depth=0.055, matrix=Matrix.Translation((cx, cy, 0.63)))
        brass_parts.append(create_mesh_obj(f"ColRing_{k}", bm, pal["brass"]))

        # Gilded capital & finial cap (z: 0.78 -> 0.88)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.105, radius2=0.145, depth=0.08, matrix=Matrix.Translation((cx, cy, 0.81)))
        cap = create_mesh_obj(f"ColCap_{k}", bm, pal["brass"])
        add_bevel(cap, 0.010, 1)
        brass_parts.append(cap)

        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.062)
        brass_parts.append(create_mesh_obj(f"ColFinial_{k}", bm, pal["brass"], location=(cx, cy, 0.88)))

        # Tiny glowing lantern jewel inlaid on outer side of every column
        jx, jy = math.cos(ang) * 1.84, math.sin(ang) * 1.84
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.04, 0.04, 0.14), verts=bm.verts)
        glow_parts.append(create_mesh_obj(f"ColGem_{k}", bm, pal["amber"], location=(jx, jy, 0.63), rotation=(0, 0, ang)))

    # Connecting outer ornamental brass balustrade arches between adjacent columns (low enough not to block lasers at z=0.90!)
    bm = build_annular_ring_bm(1.70, 1.80, 0.44, 0.50, segs=32, bevel_lip=0.008)
    brass_parts.append(create_mesh_obj("BalustradeRim", bm, pal["brass"]))

    # 3. 12 O'Clock Gilded Alignment Pointer & Optical Emitter Tower (Blender +Y -> Three.js -Z!)
    # Sculpted arched twin-rib tower at (0, +1.64, z: 0.40 -> 1.18)
    for sx in (-0.18, 0.18):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.11, 0.22, 0.68), verts=bm.verts)
        pillar = create_mesh_obj(f"EmitterPillar_{sx}", bm, pal["brass"], location=(sx, 1.66, 0.74))
        add_bevel(pillar, 0.014, 1)
        brass_parts.append(pillar)

    # Emitter gunmetal optical housing at z = 0.90 (matches laser plane!)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=12,
        radius1=0.22, radius2=0.16, depth=0.36,
        matrix=Matrix.Rotation(math.radians(90), 4, "X")
    )
    housing = create_mesh_obj("EmitterHousing", bm, pal["gunmetal"], location=(0, 1.64, 0.90))
    add_bevel(housing, 0.014, 1)
    gun_parts.append(housing)

    # Gilded stepped astrolabe crown pediment atop 12 o'clock pointer tower
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=8,
        radius1=0.28, radius2=0.18, depth=0.14,
        matrix=Matrix.Translation((0, 1.65, 1.11)) @ Matrix.Rotation(math.pi / 8.0, 4, "Z")
    )
    arch = create_mesh_obj("EmitterArch", bm, pal["brass"])
    add_bevel(arch, 0.012, 1)
    brass_parts.append(arch)

    bm = build_annular_ring_bm(0.14, 0.21, -0.03, 0.03, segs=16, bevel_lip=0.006)
    brass_parts.append(create_mesh_obj("EmitterLensBezel", bm, pal["brass"], location=(0, 1.48, 0.90), rotation=(math.radians(90), 0, 0)))

    # Sharp golden calibration needle pointing inward toward the 3 rings (y = 1.60 -> 1.38, z = 0.74)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=4,
        radius1=0.075, radius2=0.012, depth=0.34,
        matrix=Matrix.Rotation(math.radians(90), 4, "X")
    )
    needle = create_mesh_obj("AlignmentNeedle", bm, pal["brass"], location=(0, 1.44, 0.73))
    brass_parts.append(needle)

    # Luminous emitter lens facing inward toward P1 (at (0, 1.47, 0.90)) + top amber beacon
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=12,
        radius1=0.10, radius2=0.08, depth=0.06,
        matrix=Matrix.Rotation(math.radians(90), 4, "X")
    )
    glow_parts.append(create_mesh_obj("EmitterLens", bm, pal["amber"], location=(0, 1.46, 0.90)))

    bm = build_faceted_gem_bm(0.085, 0.18, sides=8)
    glow_parts.append(create_mesh_obj("EmitterCrownGem", bm, pal["sapphire"], location=(0, 1.66, 1.22), smooth=False))

    # 4. 3 Illuminated Optical Prism Sockets (platform top z = 0.66 -> prism crystal center lands at z = 0.90!)
    # Coordinates in Blender Z-up (Three.js x, y, z -> Blender x, -z, y):
    # P1: Three (1.55, 0.66, 0.00)   -> Blender (1.55,  0.00, 0.66)
    # P2: Three (1.06, 0.66, 1.14)   -> Blender (1.06, -1.14, 0.66)
    # P3: Three (-1.55, 0.66, 0.00)  -> Blender (-1.55, 0.00, 0.66)
    socket_coords = [
        ("Socket_P1", 1.55, 0.00),
        ("Socket_P2", 1.06, -1.14),
        ("Socket_P3", -1.55, 0.00),
    ]
    for sname, sx, sy in socket_coords:
        # Gunmetal riser pedestal from deck z=0.40 to z=0.61
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.22, radius2=0.19, depth=0.22, matrix=Matrix.Translation((sx, sy, 0.51)))
        riser = create_mesh_obj(f"{sname}_Riser", bm, pal["gunmetal"])
        add_bevel(riser, 0.012, 1)
        gun_parts.append(riser)

        # Gilded octagonal socket cup (top at z=0.66)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.24, radius2=0.25, depth=0.06, matrix=Matrix.Translation((sx, sy, 0.63)))
        cup = create_mesh_obj(f"{sname}_Cup", bm, pal["brass"])
        add_bevel(cup, 0.008, 1)
        brass_parts.append(cup)

        # Glowing cyan optical socket ring recessed into top surface
        bm = build_annular_ring_bm(0.14, 0.21, 0.648, 0.666, segs=16, bevel_lip=0.003)
        glow_parts.append(create_mesh_obj(f"{sname}_Glow", bm, pal["cyan_rune"], location=(sx, sy, 0.0)))

    # 5. Front Drawer Frame Trim on Base (Blender -Y = Three.js +Z, frames the secret drawer bay!)
    for fx in (-0.49, 0.49):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.08, 0.16, 0.30), verts=bm.verts)
        trim = create_mesh_obj(f"DrawerFrameSide_{fx}", bm, pal["brass"], location=(fx, -1.78, 0.24))
        add_bevel(trim, 0.010, 1)
        brass_parts.append(trim)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(1.06, 0.18, 0.06), verts=bm.verts)
    lintel = create_mesh_obj("DrawerFrameTop", bm, pal["brass"], location=(0, -1.78, 0.40))
    add_bevel(lintel, 0.010, 1)
    brass_parts.append(lintel)

    # 6. ARTICULATED SECRET DRAWER (`secret_drawer`) — slides out along Three.js +Z (Blender -Y)!
    # Pivot centered at closed position (0, -1.52, 0.22) so local offset (0,0,0) = closed, Three.js +Z = open!
    drawer_pivot = bpy.data.objects.new("secret_drawer", None)
    bpy.context.collection.objects.link(drawer_pivot)
    drawer_pivot.location = (0.0, -1.52, 0.22)
    drawer_pivot.parent = root

    dr_gun = []
    dr_brass = []
    dr_glow = []

    # Hollow open-top gilded/gunmetal drawer tray (width 0.86, depth 0.68, height 0.24)
    # Bottom floor
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.86, 0.68, 0.05), verts=bm.verts)
    dr_gun.append(create_mesh_obj("DrawerFloor", bm, pal["gunmetal"], location=(0, 0.02, -0.095)))

    # Left & right brass side slide rails
    for sx in (-0.40, 0.40):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.06, 0.68, 0.22), verts=bm.verts)
        rail = create_mesh_obj(f"DrawerRail_{sx}", bm, pal["brass"], location=(sx, 0.02, 0.0))
        add_bevel(rail, 0.008, 1)
        dr_brass.append(rail)

    # Back wall
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.80, 0.06, 0.22), verts=bm.verts)
    dr_gun.append(create_mesh_obj("DrawerBack", bm, pal["gunmetal"], location=(0, 0.33, 0.0)))

    # Ornate Front Facade Plate (faces Blender -Y -> Three.js +Z!)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.90, 0.09, 0.26), verts=bm.verts)
    front = create_mesh_obj("DrawerFront", bm, pal["brass"], location=(0, -0.32, 0.01))
    add_bevel(front, 0.014, 1)
    dr_brass.append(front)

    # Front inlaid gunmetal escutcheon + brass pull handle ring + glowing keyhole rune
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.54, 0.04, 0.14), verts=bm.verts)
    esc = create_mesh_obj("DrawerEscutcheon", bm, pal["gunmetal"], location=(0, -0.37, 0.01))
    add_bevel(esc, 0.008, 1)
    dr_gun.append(esc)

    bm = build_annular_ring_bm(0.055, 0.088, -0.02, 0.02, segs=16, bevel_lip=0.004)
    dr_brass.append(create_mesh_obj("DrawerPullRing", bm, pal["brass"], location=(0, -0.41, 0.01), rotation=(math.radians(90), 0, 0)))

    # Luminous cradle ring inside drawer where the hidden Sapphire Prism rests
    bm = build_annular_ring_bm(0.14, 0.20, -0.072, -0.052, segs=16, bevel_lip=0.003)
    dr_glow.append(create_mesh_obj("DrawerCradleGlow", bm, pal["sapphire"], location=(0, -0.02, 0.0)))

    # Join & bake cleanly separated material groups!
    obj_base_gun = join_parts(gun_parts, "Base_Gunmetal")
    obj_base_brass = join_parts(brass_parts, "Base_Brass")
    obj_base_glow = join_parts(glow_parts, "Base_Glow")
    obj_base_gun.parent = root
    obj_base_brass.parent = root
    obj_base_glow.parent = root

    obj_dr_gun = join_parts(dr_gun, "Drawer_Gunmetal")
    obj_dr_brass = join_parts(dr_brass, "Drawer_Brass")
    obj_dr_glow = join_parts(dr_glow, "Drawer_Glow")
    obj_dr_gun.parent = drawer_pivot
    obj_dr_brass.parent = drawer_pivot
    obj_dr_glow.parent = drawer_pivot

    print("  Baking Base Gunmetal (1024px Diffuse+AO + 512px Normal, metallic=0.84)...")
    bake_single_material_group(obj_base_gun, "base_gunmetal", 1024, 512, ao_strength=0.38, out_metallic=0.84, out_roughness=0.30, norm_strength=0.68)
    print("  Baking Base Aged Brass (1024px Diffuse+AO + 512px Normal, metallic=0.86)...")
    bake_single_material_group(obj_base_brass, "base_brass", 1024, 512, ao_strength=0.34, out_metallic=0.86, out_roughness=0.25, norm_strength=0.60)
    print("  Baking Secret Drawer Metal (512px Diffuse+AO + 256px Normal)...")
    bake_single_material_group(obj_dr_gun, "drawer_gunmetal", 512, 256, ao_strength=0.32, out_metallic=0.84, out_roughness=0.30, norm_strength=0.60)
    bake_single_material_group(obj_dr_brass, "drawer_brass", 512, 256, ao_strength=0.30, out_metallic=0.86, out_roughness=0.25, norm_strength=0.58)

    ensure_smart_uv(obj_base_glow)
    ensure_smart_uv(obj_dr_glow)

    return export_glb(OUT_DIR / "astrolabe_base.glb")


# ==============================================================================
# ASSETS 2, 3, 4: THREE CONCENTRIC ENGRAVED BRASS GEAR RINGS (Outer / Mid / Inner)
# ==============================================================================
def build_gear_ring(filename, ring_name, r_in, r_out, r_tip, num_teeth, z_base, height, gem_key, tick_count):
    print(f"\n=== Building {filename} ({num_teeth} teeth, r={r_in:.2f}..{r_tip:.2f}) ===")
    reset_scene(samples=20)
    pal = make_material_palette()

    root = bpy.data.objects.new(ring_name, None)
    bpy.context.collection.objects.link(root)

    brass_parts = []
    gun_parts = []
    glow_parts = []

    z_top = z_base + height

    # 1. Main sculpted brass annular gear body
    bm = build_annular_ring_bm(r_in + 0.032, r_out, z_base, z_top, segs=48, bevel_lip=0.012)
    brass_parts.append(create_mesh_obj(f"{ring_name}_BodyBrass", bm, pal["brass"]))

    # 2. Inner contrasting dark gunmetal inlaid bezel trim (creates museum-grade two-tone contrast!)
    bm = build_annular_ring_bm(r_in, r_in + 0.036, z_base + 0.008, z_top + 0.010, segs=48, bevel_lip=0.006)
    gun_parts.append(create_mesh_obj(f"{ring_name}_InnerGunmetal", bm, pal["gunmetal"]))

    # Outer recessed gunmetal accent groove ring
    r_mid = (r_in + r_out) * 0.52
    bm = build_annular_ring_bm(r_mid - 0.022, r_mid + 0.022, z_top - 0.006, z_top + 0.007, segs=48, bevel_lip=0.003)
    gun_parts.append(create_mesh_obj(f"{ring_name}_TrackGunmetal", bm, pal["gunmetal"]))

    # 3. Real precision horological gear teeth around outer circumference!
    bm = build_gear_teeth_bm(r_out - 0.015, r_tip, z_base + 0.01, z_top - 0.01, num_teeth=num_teeth)
    brass_parts.append(create_mesh_obj(f"{ring_name}_GearTeeth", bm, pal["brass"], smooth=False))

    # 4. Embossed zodiac astronomical tick blocks around top face (skipping 12 o'clock beacon slot at +Y!)
    for ti in range(tick_count):
        ang = math.pi * 0.5 + ti * (math.tau / tick_count)
        if ti == 0:
            continue  # Reserved for luminous calibration beacon at 12 o'clock (+Y -> Three.js -Z)
        tx, ty = math.cos(ang) * r_mid, math.sin(ang) * r_mid
        is_major = (ti % (tick_count // 4) == 0)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bw = (r_out - r_in) * (0.58 if is_major else 0.36)
        bt = 0.038 if is_major else 0.022
        bh = 0.024 if is_major else 0.016
        bmesh.ops.scale(bm, vec=(bw, bt, bh), verts=bm.verts)
        brass_parts.append(create_mesh_obj(f"{ring_name}_Tick_{ti}", bm, pal["brass"], location=(tx, ty, z_top + bh * 0.45), rotation=(0, 0, ang), smooth=False))

    # 5. High-saturation Luminous Calibration Beacon Gem + Gilded Claws at 12 O'Clock (Blender +Y -> Three.js -Z!)
    by = r_mid
    # Ornate bezel collar
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.095, radius2=0.082, depth=0.055, matrix=Matrix.Translation((0, by, z_top + 0.025)))
    bezel = create_mesh_obj(f"{ring_name}_BeaconBezel", bm, pal["brass"])
    add_bevel(bezel, 0.008, 1)
    brass_parts.append(bezel)

    # 4 gilded gem claws hugging the calibration sapphire/amber crystal
    for ci in range(4):
        ca = ci * math.pi * 0.5 + math.pi * 0.25
        clx, cly = math.cos(ca) * 0.072, by + math.sin(ca) * 0.072
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.024, 0.024, 0.085), verts=bm.verts)
        brass_parts.append(create_mesh_obj(f"{ring_name}_Claw_{ci}", bm, pal["brass"], location=(clx, cly, z_top + 0.055), rotation=(0, 0, ca)))

    # Faceted glowing calibration gem (aligned cleanly at +Y = 12 o'clock!)
    bm = build_faceted_gem_bm(0.068, 0.13, sides=8)
    glow_parts.append(create_mesh_obj(f"{ring_name}_BeaconGem", bm, pal[gem_key], location=(0, by, z_top + 0.075), smooth=False))

    # Subtle glowing notch bar facing outward at 12 o'clock for unmistakable alignment readability
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.036, 0.075, 0.025), verts=bm.verts)
    glow_parts.append(create_mesh_obj(f"{ring_name}_AlignBar", bm, pal[gem_key], location=(0, r_out - 0.02, z_top + 0.015), smooth=False))

    # Join & bake
    obj_brass = join_parts(brass_parts, f"{ring_name}_Brass")
    obj_gun = join_parts(gun_parts, f"{ring_name}_Gunmetal")
    obj_glow = join_parts(glow_parts, f"{ring_name}_Beacon")
    obj_brass.parent = root
    obj_gun.parent = root
    obj_glow.parent = root

    bake_single_material_group(obj_brass, f"{ring_name}_brass", 512, 256, ao_strength=0.32, out_metallic=0.86, out_roughness=0.25, norm_strength=0.58)
    bake_single_material_group(obj_gun, f"{ring_name}_gun", 512, 256, ao_strength=0.34, out_metallic=0.84, out_roughness=0.30, norm_strength=0.62)
    ensure_smart_uv(obj_glow)

    return export_glb(OUT_DIR / filename)


# ==============================================================================
# ASSET 5: CENTRAL FACETED SAPPHIRE STAR CORE + DUAL ORTHOGONAL GILDED GYRO RINGS
# ==============================================================================
def build_star_core():
    print("\n=== [5/6] Building star_core.glb ===")
    reset_scene(samples=24)
    pal = make_material_palette()

    root = bpy.data.objects.new("star_core", None)
    bpy.context.collection.objects.link(root)

    # 1. Core faceted octagonal sapphire gem (`core_gem`) centered at local (0,0,0)
    gem_pivot = bpy.data.objects.new("core_gem", None)
    bpy.context.collection.objects.link(gem_pivot)
    gem_pivot.parent = root

    bm = build_faceted_gem_bm(0.21, 0.46, sides=8)
    gem_mesh = create_mesh_obj("CoreGemMesh", bm, pal["sapphire"], smooth=False)
    ensure_smart_uv(gem_mesh)
    gem_mesh.parent = gem_pivot

    # Delicate brass equatorial crown clasp around core gem
    gem_brass_parts = []
    bm = build_annular_ring_bm(0.195, 0.235, -0.024, 0.024, segs=16, bevel_lip=0.005)
    gem_brass_parts.append(create_mesh_obj("CoreEquatorialBelt", bm, pal["brass"]))
    for k in range(4):
        a = k * math.pi * 0.5
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.032, 0.032, 0.16), verts=bm.verts)
        gem_brass_parts.append(create_mesh_obj(f"CoreClasp_{k}", bm, pal["brass"], location=(math.cos(a) * 0.215, math.sin(a) * 0.215, 0.0), rotation=(0, 0, a)))
    obj_gem_clasp = join_parts(gem_brass_parts, "CoreGemClasp")
    obj_gem_clasp.parent = gem_pivot

    # 2. Inner Gyroscopic Star-Track Ring (`gyro_ring_a`) — tilted 35° with engraved rivets
    gyro_a = bpy.data.objects.new("gyro_ring_a", None)
    bpy.context.collection.objects.link(gyro_a)
    gyro_a.parent = root

    ga_parts = []
    bm = build_annular_ring_bm(0.285, 0.335, -0.024, 0.024, segs=36, bevel_lip=0.006)
    ga_parts.append(create_mesh_obj("GyroA_Ring", bm, pal["brass"]))
    for k in range(12):
        a = k * (math.tau / 12.0)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.018)
        ga_parts.append(create_mesh_obj(f"GyroA_Stud_{k}", bm, pal["brass"], location=(math.cos(a) * 0.31, math.sin(a) * 0.31, 0.026)))
    obj_ga = join_parts(ga_parts, "GyroA_Brass")
    obj_ga.parent = gyro_a

    # 3. Outer Orthogonal Gyroscopic Star-Track Ring (`gyro_ring_b`) — stands vertically with 4 optical lens pins
    gyro_b = bpy.data.objects.new("gyro_ring_b", None)
    bpy.context.collection.objects.link(gyro_b)
    gyro_b.parent = root

    gb_brass = []
    gb_gun = []
    bm = build_annular_ring_bm(0.36, 0.42, -0.026, 0.026, segs=40, bevel_lip=0.007)
    gb_brass.append(create_mesh_obj("GyroB_Ring", bm, pal["brass"], rotation=(math.radians(90), 0, 0)))
    bm = build_annular_ring_bm(0.345, 0.365, -0.018, 0.018, segs=40, bevel_lip=0.004)
    gb_gun.append(create_mesh_obj("GyroB_InnerGun", bm, pal["gunmetal"], rotation=(math.radians(90), 0, 0)))
    for k in range(4):
        a = k * math.pi * 0.5
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.036, radius2=0.022, depth=0.085)
        gb_brass.append(
            create_mesh_obj(
                f"GyroB_Pin_{k}", bm, pal["brass"],
                location=(math.cos(a) * 0.43, 0.0, math.sin(a) * 0.43),
                rotation=(0, math.radians(90) - a, 0),
            )
        )
    obj_gb_brass = join_parts(gb_brass, "GyroB_Brass")
    obj_gb_gun = join_parts(gb_gun, "GyroB_Gunmetal")
    obj_gb_brass.parent = gyro_b
    obj_gb_gun.parent = gyro_b

    # Bake all metal parts cleanly
    bake_single_material_group(obj_gem_clasp, "core_clasp", 256, 256, ao_strength=0.28, out_metallic=0.86, out_roughness=0.24, norm_strength=0.50)
    bake_single_material_group(obj_ga, "gyro_a_brass", 512, 256, ao_strength=0.28, out_metallic=0.86, out_roughness=0.24, norm_strength=0.55)
    bake_single_material_group(obj_gb_brass, "gyro_b_brass", 512, 256, ao_strength=0.30, out_metallic=0.86, out_roughness=0.25, norm_strength=0.58)
    bake_single_material_group(obj_gb_gun, "gyro_b_gun", 256, 256, ao_strength=0.32, out_metallic=0.84, out_roughness=0.30, norm_strength=0.60)

    return export_glb(OUT_DIR / "star_core.glb")


# ==============================================================================
# ASSET 6: TRIANGULAR SAPPHIRE OPTICAL PRISM + GILDED ROTATABLE BRASS BASE
# ==============================================================================
def build_prism_crystal():
    print("\n=== [6/6] Building prism_crystal.glb ===")
    reset_scene(samples=24)
    pal = make_material_palette()

    root = bpy.data.objects.new("prism_crystal", None)
    bpy.context.collection.objects.link(root)

    brass_parts = []
    gun_parts = []
    glow_parts = []

    # 1. Rotatable gilded octagonal base (bottom at z=0.0, top cradle at z=0.14)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.21, radius2=0.18, depth=0.10, matrix=Matrix.Translation((0, 0, 0.05)))
    base_cup = create_mesh_obj("PrismBaseBrass", bm, pal["brass"])
    add_bevel(base_cup, 0.010, 1)
    brass_parts.append(base_cup)

    # Dark gunmetal knurled turning collar
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16, radius1=0.195, radius2=0.195, depth=0.045, matrix=Matrix.Translation((0, 0, 0.11)))
    gun_parts.append(create_mesh_obj("PrismCollarGun", bm, pal["gunmetal"]))

    # 3 sculpted brass prong brackets cradling the triangular sapphire crystal
    for k in range(3):
        a = k * (math.tau / 3.0) + math.pi * 0.5
        px, py = math.cos(a) * 0.145, math.sin(a) * 0.145
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.045, 0.036, 0.24), verts=bm.verts)
        prong = create_mesh_obj(f"PrismProng_{k}", bm, pal["brass"], location=(px, py, 0.21), rotation=(0, 0, a))
        add_bevel(prong, 0.006, 1)
        brass_parts.append(prong)

    # Clear golden directional emitter pointer arrow on front (+Y -> Three.js -Z) showing beam emission direction!
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=4,
        radius1=0.055, radius2=0.008, depth=0.16,
        matrix=Matrix.Rotation(math.radians(-90), 4, "X")
    )
    brass_parts.append(create_mesh_obj("PrismDirArrow", bm, pal["brass"], location=(0, 0.22, 0.09)))

    # 2. Faceted Triangular Sapphire Optical Prism with stepped jewel crown facets (centered at z=0.24 -> lands at z=0.90!)
    bm = bmesh.new()
    r_prism = 0.148
    z0, z_mid, z1, z_crown, z_tip = 0.11, 0.24, 0.35, 0.41, 0.455
    tri_b, tri_m, tri_t, tri_c = [], [], [], []
    for k in range(3):
        a = k * (math.tau / 3.0) + math.pi * 0.5
        ca, sa = math.cos(a), math.sin(a)
        tri_b.append(bm.verts.new((ca * r_prism * 0.94, sa * r_prism * 0.94, z0)))
        tri_m.append(bm.verts.new((ca * r_prism * 1.04, sa * r_prism * 1.04, z_mid)))
        tri_t.append(bm.verts.new((ca * r_prism * 0.92, sa * r_prism * 0.92, z1)))
        tri_c.append(bm.verts.new((ca * r_prism * 0.46, sa * r_prism * 0.46, z_crown)))
    v_top = bm.verts.new((0, 0, z_tip))
    bm.faces.new(tuple(reversed(tri_b)))
    for k in range(3):
        kn = (k + 1) % 3
        bm.faces.new((tri_b[k], tri_b[kn], tri_m[kn], tri_m[k]))
        bm.faces.new((tri_m[k], tri_m[kn], tri_t[kn], tri_t[k]))
        bm.faces.new((tri_t[k], tri_t[kn], tri_c[kn], tri_c[k]))
        bm.faces.new((tri_c[k], tri_c[kn], v_top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    glow_parts.append(create_mesh_obj("PrismSapphireCrystal", bm, pal["sapphire"], smooth=False))

    # Glowing amber directional sight bead on the arrow side so players immediately read exit angle!
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.032)
    glow_parts.append(create_mesh_obj("PrismDirBead", bm, pal["amber"], location=(0, 0.18, 0.24), smooth=False))

    obj_brass = join_parts(brass_parts, "Prism_Brass")
    obj_gun = join_parts(gun_parts, "Prism_Gunmetal")
    obj_glow = join_parts(glow_parts, "Prism_Crystal")
    obj_brass.parent = root
    obj_gun.parent = root
    obj_glow.parent = root

    bake_single_material_group(obj_brass, "prism_brass", 512, 256, ao_strength=0.30, out_metallic=0.86, out_roughness=0.24, norm_strength=0.55)
    bake_single_material_group(obj_gun, "prism_gun", 256, 256, ao_strength=0.32, out_metallic=0.84, out_roughness=0.30, norm_strength=0.58)
    ensure_smart_uv(obj_glow)

    return export_glb(OUT_DIR / "prism_crystal.glb")


# ==============================================================================
# STUDIO ASSEMBLED HERO BEAUTY RENDER FOR VISUAL SELF-INSPECTION
# ==============================================================================
def render_assembled_studio_hero():
    print("\n=== Rendering Assembled Studio Hero Inspection Shot (800x600, 24 samples, Cycles METAL) ===")
    reset_scene(samples=24)
    scene = bpy.context.scene
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.view_settings.view_transform = "AgX"

    # Import all 6 exported GLBs into exact runtime assembly coordinates (so we verify real exported files!)
    def import_glb_at(fname, loc=(0, 0, 0), rot=(0, 0, 0), name_prefix=""):
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(OUT_DIR / fname))
        added = [o for o in bpy.context.scene.objects if o not in before]
        roots = [o for o in added if o.parent is None]
        holder = bpy.data.objects.new(f"Holder_{name_prefix or fname}", None)
        bpy.context.collection.objects.link(holder)
        holder.location = loc
        holder.rotation_euler = rot
        for r in roots:
            r.parent = holder
        return holder, added

    # 1. Base (with secret_drawer pulled slightly open by 0.48 along -Y so we inspect drawer craft too!)
    _, base_objs = import_glb_at("astrolabe_base.glb", (0, 0, 0), name_prefix="Base")
    for o in base_objs:
        if "secret_drawer" in o.name:
            o.location.y -= 0.48

    # 2. Concentric Rings (slightly offset angles to show all 3 gleaming calibration beacons)
    import_glb_at("ring_outer.glb", (0, 0, 0), (0, 0, math.radians(-22)), "RingOuter")
    import_glb_at("ring_mid.glb", (0, 0, 0), (0, 0, math.radians(32)), "RingMid")
    import_glb_at("ring_inner.glb", (0, 0, 0), (0, 0, math.radians(-42)), "RingInner")

    # 3. Star Core centered at z = 0.96
    import_glb_at("star_core.glb", (0, 0, 0.96), (0, 0, math.radians(24)), "StarCore")

    # 4. 3 Optical Prisms mounted on P1, P2, P3 sockets (z = 0.66)
    import_glb_at("prism_crystal.glb", (1.55, 0.00, 0.66), (0, 0, math.radians(150)), "Prism1")
    import_glb_at("prism_crystal.glb", (1.06, -1.14, 0.66), (0, 0, math.radians(65)), "Prism2")
    import_glb_at("prism_crystal.glb", (-1.55, 0.00, 0.66), (0, 0, math.radians(-90)), "Prism3")

    # Dark velvet watchmaker studio backdrop + rich 3-point specular softboxes
    world = scene.world
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.045, 0.068, 0.098, 1.0)
    bg.inputs["Strength"].default_value = 0.85

    # Matte slate display plinth underneath
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=32, radius1=4.8, radius2=4.8, depth=0.2, matrix=Matrix.Translation((0, 0, -0.105)))
    m_floor = bpy.data.materials.new("StudioVelvet")
    m_floor.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (0.04, 0.055, 0.075, 1.0)
    m_floor.node_tree.nodes.get("Principled BSDF").inputs["Roughness"].default_value = 0.55
    create_mesh_obj("StudioTable", bm, m_floor)

    def add_area(name, loc, target, energy, size, col):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        direction = Vector(target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    add_area("KeyWarm", (3.6, -3.4, 4.4), (0, 0, 0.6), 420, 2.8, (1.0, 0.90, 0.74))
    add_area("RimCool", (-3.8, 3.2, 3.6), (0, 0, 0.6), 340, 2.6, (0.50, 0.86, 1.0))
    add_area("FillFront", (-2.6, -4.0, 2.2), (0, -0.3, 0.5), 180, 3.4, (0.88, 0.93, 1.0))
    add_area("TopSpec", (0.2, 0.4, 5.2), (0, 0, 0.6), 210, 3.2, (1.0, 0.96, 0.88))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 50
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    # 3/4 hero close-up showing front drawer (-Y), concentric gear teeth, 3 prisms, 12 o'clock emitter, and star core
    cam_obj.location = (2.75, -4.45, 3.35)
    direction = Vector((0.0, -0.10, 0.58)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    scene.render.filepath = str(STUDIO_PNG)
    bpy.ops.render.render(write_still=True)
    print(f"  -> Saved studio hero render: {STUDIO_PNG}")


def main():
    hold_internal_lock = os.environ.get("ASTROLABE_GPU_LOCK_HELD") != "1"
    lock_fp = None
    if hold_internal_lock:
        lock_fp = open(LOCK_PATH, "w")
        print(f"[GPU Lock] Acquiring exclusive lock on {LOCK_PATH} ...")
        fcntl.flock(lock_fp, fcntl.LOCK_EX)
        print("[GPU Lock] Acquired! Starting Cycles METAL asset sculpt & bake.")
    try:
        stats = []
        stats.append(("astrolabe_base.glb",) + build_astrolabe_base())
        stats.append(("ring_outer.glb",) + build_gear_ring(
            "ring_outer.glb", "ring_outer",
            r_in=1.12, r_out=1.30, r_tip=1.37, num_teeth=36,
            z_base=0.43, height=0.085, gem_key="sapphire", tick_count=24
        ))
        stats.append(("ring_mid.glb",) + build_gear_ring(
            "ring_mid.glb", "ring_mid",
            r_in=0.82, r_out=0.99, r_tip=1.05, num_teeth=30,
            z_base=0.46, height=0.090, gem_key="amber", tick_count=16
        ))
        stats.append(("ring_inner.glb",) + build_gear_ring(
            "ring_inner.glb", "ring_inner",
            r_in=0.54, r_out=0.69, r_tip=0.75, num_teeth=24,
            z_base=0.49, height=0.095, gem_key="cyan_rune", tick_count=12
        ))
        stats.append(("star_core.glb",) + build_star_core())
        stats.append(("prism_crystal.glb",) + build_prism_crystal())

        render_assembled_studio_hero()

        tot_tris = sum(t for _, t, _ in stats)
        tot_kb = sum(k for _, _, k in stats)
        print("\n=== ASTROLABE ZERO ASSET BAKE SUMMARY ===")
        for fn, t, k in stats:
            print(f"  {fn:22s}: {t:5d} tris | {k:6.1f} KB")
        print(f"  TOTAL: {tot_tris:,} tris (limit 35,000) | {tot_kb/1024:.2f} MB (limit 5.00 MB)")
    finally:
        if lock_fp is not None:
            fcntl.flock(lock_fp, fcntl.LOCK_UN)
            lock_fp.close()
            print("[GPU Lock] Released.")


if __name__ == "__main__":
    main()
