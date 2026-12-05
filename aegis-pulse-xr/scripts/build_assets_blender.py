"""
AEGIS PULSE XR — High-Craft Blender 5.2.0 LTS Cycles METAL Asset Pipeline (V2 Hard-Surface Obsidian & Imperial Gold)
Sculpts, bakes (Diffuse+AO+Tangent Normal with Metallic=0.0 source rule), and exports 5 hero GLBs:
  1. aegis_shield.glb  — Hex-faceted obsidian-steel & imperial-gold kinetic parry shield + crystal hex face
  2. arena_gate.glb    — Hollow floating star-gate frame (86%+ open center for VITURE OST passthrough)
  3. drone_striker.glb — Swept-wing obsidian diamond striker drone with molten-orange core
  4. drone_sniper.glb  — Dual concentric gyro-ring sniper drone (outer_ring, inner_ring) + violet-cyan lens
  5. boss_seraph.glb   — Multi-wing gilded obsidian Seraph Boss (seraph_wings, armor_plate_0..2)

V2 Hard-Surface & Color Calibration Upgrades:
- Razor-crisp hard-surface normals via Bevel (segments=2) + WeightedNormal / flat-face planar crispness (zero pillowy inflation!)
- True deep Obsidian Steel linear albedo (0.032..0.145) + battle-worn steel bevel edge highlights via Pointiness
- Rich 24K Imperial Gold linear albedo (0.50..0.95) for dramatic black-and-gold mecha contrast
- Deep high-saturation energy cores that stay vibrant (never pastel/white-washed under AgX / ACES)
- Boss armor plates positioned at 30° / 150° / 270° so the Seraph's crowned head & crimson visor stay heroically exposed!
"""
import fcntl
import math
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

PROJ_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/aegis-pulse-xr")
GLB_DIR = PROJ_DIR / "assets" / "glb"
ART_DIR = PROJ_DIR / "test-artifacts"
LOCK_PATH = "/tmp/blender_metal_bake.lock"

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


def create_mesh_obj(name, bm, mat=None, location=(0, 0, 0), rotation=(0, 0, 0), scale=(1, 1, 1)):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.scale = scale
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def add_bevel(obj, width=0.015, segments=2):
    """Crisp hard-surface bevel with weighted face normals so flat armor plates stay razor-planar!"""
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(28)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)

    for p in obj.data.polygons:
        p.use_smooth = True

    # Apply WeightedNormal modifier to lock flat armor plates planar while bevels catch razor specular rims!
    wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
    wn.keep_sharp = False
    wn.weight = 80
    bpy.ops.object.modifier_apply(modifier=wn.name)
    return obj


def ensure_smart_uv(obj, margin=0.018):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def join_parts(parts, name, parent=None, apply_xform=True):
    bpy.ops.object.select_all(action="DESELECT")
    if len(parts) == 1:
        obj = parts[0]
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
    else:
        for o in parts:
            o.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
    obj.name = name
    if apply_xform:
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if parent is not None:
        obj.parent = parent
    return obj


def make_metal_bake_source(
    name,
    dark_col,
    bright_col,
    edge_col,
    noise_scale=12.0,
    bump_strength=0.26,
    edge_lo=0.525,
    edge_hi=0.595,
):
    """
    Bake-source procedural shader with Pointiness sharp worn bevel highlights + micro-machined relief.
    CRITICAL RULE: Metallic=0.0 during bake so Cycles DIFFUSE captures 100% rich albedo without going black!
    """
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    n_macro = nt.nodes.new("ShaderNodeTexNoise")
    n_macro.inputs["Scale"].default_value = noise_scale * 0.50
    n_macro.inputs["Detail"].default_value = 6.0
    n_macro.inputs["Roughness"].default_value = 0.58
    nt.links.new(tc.outputs["Object"], n_macro.inputs["Vector"])

    n_micro = nt.nodes.new("ShaderNodeTexNoise")
    n_micro.inputs["Scale"].default_value = noise_scale * 2.6
    n_micro.inputs["Detail"].default_value = 8.0
    n_micro.inputs["Roughness"].default_value = 0.68
    nt.links.new(tc.outputs["Object"], n_micro.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = noise_scale * 0.65
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    ramp_base = nt.nodes.new("ShaderNodeValToRGB")
    ramp_base.color_ramp.elements[0].position = 0.25
    ramp_base.color_ramp.elements[0].color = (*dark_col, 1.0)
    ramp_base.color_ramp.elements[1].position = 0.78
    ramp_base.color_ramp.elements[1].color = (*bright_col, 1.0)
    nt.links.new(n_macro.outputs["Fac"], ramp_base.inputs["Fac"])

    # Tech-panel micro groove darkening
    ramp_seam = nt.nodes.new("ShaderNodeValToRGB")
    ramp_seam.color_ramp.elements[0].position = 0.008
    ramp_seam.color_ramp.elements[0].color = (0.56, 0.60, 0.66, 1.0)
    ramp_seam.color_ramp.elements[1].position = 0.055
    ramp_seam.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    nt.links.new(vor.outputs["Distance"], ramp_seam.inputs["Fac"])

    mix_seam = nt.nodes.new("ShaderNodeMix")
    mix_seam.data_type = "RGBA"
    mix_seam.blend_type = "MULTIPLY"
    mix_seam.inputs["Factor"].default_value = 0.42
    nt.links.new(ramp_base.outputs["Color"], mix_seam.inputs["A"])
    nt.links.new(ramp_seam.outputs["Color"], mix_seam.inputs["B"])

    # Pointiness crisp battle-worn edge wear along hard bevels
    ramp_edge = nt.nodes.new("ShaderNodeValToRGB")
    ramp_edge.color_ramp.elements[0].position = edge_lo
    ramp_edge.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_edge.color_ramp.elements[1].position = edge_hi
    ramp_edge.color_ramp.elements[1].color = (0.88, 0.88, 0.88, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_edge.inputs["Fac"])

    mix_edge = nt.nodes.new("ShaderNodeMix")
    mix_edge.data_type = "RGBA"
    mix_edge.blend_type = "MIX"
    nt.links.new(ramp_edge.outputs["Color"], mix_edge.inputs["Factor"])
    nt.links.new(mix_seam.outputs["Result"], mix_edge.inputs["A"])
    mix_edge.inputs["B"].default_value = (*edge_col, 1.0)
    nt.links.new(mix_edge.outputs["Result"], bsdf.inputs["Base Color"])

    math_b = nt.nodes.new("ShaderNodeMath")
    math_b.operation = "MULTIPLY_ADD"
    math_b.inputs[1].default_value = 0.68
    nt.links.new(n_micro.outputs["Fac"], math_b.inputs[0])
    nt.links.new(vor.outputs["Distance"], math_b.inputs[2])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.025
    nt.links.new(math_b.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.26
    return mat


def make_core_emissive_mat(name, base_col, emissive_col, strength=2.35):
    """Deep, pure high-saturation OST energy core that holds rich hue under AgX & ACESFilmic."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_col, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.05
    bsdf.inputs["Roughness"].default_value = 0.16
    bsdf.inputs["Emission Color"].default_value = (*emissive_col, 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def make_crystal_shield_mat(name="Aegis_CrystalHex"):
    """Translucent electric-cyan crystal shield face for studio preview (upgraded to Hex Ripple Shader in Three.js)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.01, 0.56, 0.85, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.05
    bsdf.inputs["Roughness"].default_value = 0.08
    bsdf.inputs["Alpha"].default_value = 0.24
    bsdf.inputs["Emission Color"].default_value = (0.0, 0.78, 1.0, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 1.15
    if hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND"
    return mat


def bake_pbr_group(
    obj,
    prefix: str,
    diff_res=1024,
    norm_res=512,
    ao_strength=0.44,
    out_metallic=0.86,
    out_roughness=0.24,
    norm_strength=0.76,
    lift_add=0.006,
):
    """Cycles METAL GPU bake: Diffuse + AO composite + Tangent Normal Map, then restore metallic PBR."""
    ensure_smart_uv(obj, margin=0.018)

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

    # 3. Tangent Normal Map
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
    rgb = np.clip(rgb * 1.03 + lift_add, 0.0, 1.0)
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
    return mat


def export_glb(filepath: Path, jpeg_quality=84):
    bpy.ops.export_scene.gltf(
        filepath=str(filepath),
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
    tris = sum(
        sum(len(p.vertices) - 2 for p in o.data.polygons)
        for o in bpy.context.scene.objects
        if o.type == "MESH"
    )
    kb = filepath.stat().st_size / 1024.0
    print(f"  -> Exported {filepath.name:20s} | {tris:5d} tris | {kb:6.1f} KB")
    return tris, kb


def make_shared_sources():
    # Deep Cold Obsidian Steel (rich gunmetal-blue-black linear albedo with razor silver-cyan edge wear)
    mat_obsidian = make_metal_bake_source(
        "Src_ObsidianSteel",
        dark_col=(0.032, 0.048, 0.075),
        bright_col=(0.078, 0.112, 0.162),
        edge_col=(0.38, 0.54, 0.68),
        noise_scale=11.5,
        bump_strength=0.28,
        edge_lo=0.525,
        edge_hi=0.595,
    )
    # Regal 24K Imperial Gold (warm saturated burnished gold with bright champagne-gold edges)
    mat_gold = make_metal_bake_source(
        "Src_ImperialGold",
        dark_col=(0.54, 0.30, 0.028),
        bright_col=(0.95, 0.64, 0.075),
        edge_col=(1.0, 0.88, 0.34),
        noise_scale=9.5,
        bump_strength=0.20,
        edge_lo=0.520,
        edge_hi=0.590,
    )
    return mat_obsidian, mat_gold


def make_hex_prism_ring(r_out, r_in, depth_y, segs=6, rot_offset=0.0):
    bm = bmesh.new()
    y0, y1 = -depth_y * 0.5, depth_y * 0.5
    vo_f, vo_b, vi_f, vi_b = [], [], [], []
    for i in range(segs):
        a = i * (math.tau / segs) + rot_offset
        ca, sa = math.cos(a), math.sin(a)
        vo_f.append(bm.verts.new((ca * r_out, y1, sa * r_out)))
        vo_b.append(bm.verts.new((ca * r_out, y0, sa * r_out)))
        vi_f.append(bm.verts.new((ca * r_in, y1, sa * r_in)))
        vi_b.append(bm.verts.new((ca * r_in, y0, sa * r_in)))
    for i in range(segs):
        n = (i + 1) % segs
        bm.faces.new((vo_f[i], vo_f[n], vi_f[n], vi_f[i]))
        bm.faces.new((vi_b[i], vi_b[n], vo_b[n], vo_b[i]))
        bm.faces.new((vo_b[i], vo_b[n], vo_f[n], vo_f[i]))
        bm.faces.new((vi_f[i], vi_f[n], vi_b[n], vi_b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def make_tapered_blade(length, width, thickness, tip_taper=0.20):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(length, thickness, width), verts=bm.verts)
    for v in bm.verts:
        if v.co.x > 0:
            v.co.z *= tip_taper
            v.co.y *= 0.42
            v.co.x += length * 0.08 * (1.0 - abs(v.co.z) / max(0.001, width))
        else:
            v.co.y *= 1.12
    return bm


# ==============================================================================
# ASSET 1: AEGIS SHIELD (aegis_shield.glb)
# ==============================================================================
def build_aegis_shield():
    print("\n=== [1/5] Building aegis_shield.glb ===")
    reset_scene(samples=24)
    mat_obs, mat_gold = make_shared_sources()
    mat_cyan = make_core_emissive_mat("Aegis_CyanCore", (0.0, 0.65, 0.92), (0.0, 0.82, 1.0), strength=2.35)
    mat_crystal = make_crystal_shield_mat("Aegis_CrystalHex")

    root = bpy.data.objects.new("aegis_shield", None)
    bpy.context.collection.objects.link(root)

    obs_parts, gold_parts, glow_parts = [], [], []

    # Outer Hexagonal Obsidian Frame
    bm = make_hex_prism_ring(r_out=0.52, r_in=0.415, depth_y=0.068, segs=6, rot_offset=math.pi / 6.0)
    outer_frame = create_mesh_obj("OuterHexFrame", bm, mat_obs)
    add_bevel(outer_frame, 0.011, 2)
    obs_parts.append(outer_frame)

    # Inner Imperial Gold Chamfer Bezel
    bm = make_hex_prism_ring(r_out=0.445, r_in=0.395, depth_y=0.038, segs=6, rot_offset=math.pi / 6.0)
    inner_bezel = create_mesh_obj("InnerHexBezel", bm, mat_gold, location=(0, 0.022, 0))
    add_bevel(inner_bezel, 0.007, 2)
    gold_parts.append(inner_bezel)

    # 6 Imperial Gold Corner Claws + Obsidian Locking Clamps + Electric Cyan Conduit Bars
    for i in range(6):
        ang = i * (math.tau / 6.0) + math.pi / 6.0
        ca, sa = math.cos(ang), math.sin(ang)

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.16, 0.088, 0.082), verts=bm.verts)
        for v in bm.verts:
            if v.co.x > 0:
                v.co.z *= 0.42
                v.co.y *= 0.62
                v.co.y += 0.015
        claw = create_mesh_obj(
            f"GoldClaw_{i}", bm, mat_gold,
            location=(ca * 0.51, 0.012, sa * 0.51),
            rotation=(0, -ang, 0),
        )
        add_bevel(claw, 0.007, 2)
        gold_parts.append(claw)

        # Slim radial structural spoke on player side
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.24, 0.026, 0.022), verts=bm.verts)
        rib = create_mesh_obj(
            f"ObsRib_{i}", bm, mat_obs,
            location=(ca * 0.275, -0.018, sa * 0.275),
            rotation=(0, -ang, 0),
        )
        add_bevel(rib, 0.004, 1)
        obs_parts.append(rib)

        mid_a = ang + math.pi / 6.0
        mca, msa = math.cos(mid_a), math.sin(mid_a)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.056, 0.082, 0.15), verts=bm.verts)
        clamp = create_mesh_obj(
            f"EdgeClamp_{i}", bm, mat_obs,
            location=(mca * 0.448, 0.004, msa * 0.448),
            rotation=(0, -mid_a, 0),
        )
        add_bevel(clamp, 0.007, 2)
        obs_parts.append(clamp)

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.020, 0.090, 0.096), verts=bm.verts)
        glow_parts.append(
            create_mesh_obj(
                f"EdgeGlow_{i}", bm, mat_cyan,
                location=(mca * 0.460, 0.006, msa * 0.460),
                rotation=(0, -mid_a, 0),
            )
        )

    # Central Gilded Reactor Bezel + Faceted Cyan Crystal Core
    bm = make_hex_prism_ring(r_out=0.145, r_in=0.092, depth_y=0.058, segs=6, rot_offset=math.pi / 6.0)
    hub_gold = create_mesh_obj("CenterHubGold", bm, mat_gold, location=(0, 0.005, 0))
    add_bevel(hub_gold, 0.007, 2)
    gold_parts.append(hub_gold)

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=6,
        radius1=0.072, radius2=0.024, depth=0.068,
        matrix=Matrix.Rotation(math.radians(-90), 4, "X"),
    )
    glow_parts.append(create_mesh_obj("CenterCoreCrystal", bm, mat_cyan, location=(0, 0.018, 0)))

    # Rear Ergonomic Grip Arc
    bm = make_hex_prism_ring(r_out=0.165, r_in=0.135, depth_y=0.026, segs=12)
    rear_ring = create_mesh_obj("RearGripRing", bm, mat_obs, location=(0, -0.052, 0))
    add_bevel(rear_ring, 0.004, 1)
    obs_parts.append(rear_ring)

    for sx in (-0.11, 0.11):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.026, 0.065, 0.032), verts=bm.verts)
        strut = create_mesh_obj(f"GripStrut_{sx}", bm, mat_gold, location=(sx, -0.035, 0))
        add_bevel(strut, 0.004, 1)
        gold_parts.append(strut)

    # Dedicated Hex Crystal Energy Face with exact radial planar UV (0..1)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    v_center = bm.verts.new((0.0, 0.010, 0.0))
    ring_v = []
    face_r = 0.412
    for i in range(6):
        a = i * (math.tau / 6.0) + math.pi / 6.0
        ring_v.append(bm.verts.new((math.cos(a) * face_r, 0.004, math.sin(a) * face_r)))
    for i in range(6):
        n = (i + 1) % 6
        f = bm.faces.new((v_center, ring_v[i], ring_v[n]))
        for loop in f.loops:
            co = loop.vert.co
            loop[uv_layer].uv = (0.5 + co.x / (face_r * 2.0), 0.5 + co.z / (face_r * 2.0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    shield_face = create_mesh_obj("shield_energy_face", bm, mat_crystal)
    shield_face.parent = root

    obj_obs = join_parts(obs_parts, "Aegis_ObsidianFrame", parent=root)
    obj_gold = join_parts(gold_parts, "Aegis_GildedRibs", parent=root)
    obj_glow = join_parts(glow_parts, "Aegis_CoreGlow", parent=root)
    ensure_smart_uv(obj_glow)

    shield_face.hide_render = True
    bake_pbr_group(obj_obs, "aegis_obs", 1024, 512, ao_strength=0.44, out_metallic=0.86, out_roughness=0.24, norm_strength=0.76)
    bake_pbr_group(obj_gold, "aegis_gold", 1024, 512, ao_strength=0.36, out_metallic=0.88, out_roughness=0.21, norm_strength=0.64)
    shield_face.hide_render = False

    return export_glb(GLB_DIR / "aegis_shield.glb")


# ==============================================================================
# ASSET 2: ARENA GATE (arena_gate.glb)
# ==============================================================================
def build_arena_gate():
    print("\n=== [2/5] Building arena_gate.glb ===")
    reset_scene(samples=24)
    mat_obs, mat_gold = make_shared_sources()
    mat_cyan = make_core_emissive_mat("Gate_NavCyan", (0.0, 0.65, 0.92), (0.0, 0.84, 1.0), strength=2.3)
    mat_amber = make_core_emissive_mat("Gate_NavAmber", (0.92, 0.42, 0.02), (1.0, 0.48, 0.02), strength=2.25)

    root = bpy.data.objects.new("arena_gate", None)
    bpy.context.collection.objects.link(root)

    obs_parts, gold_parts, glow_parts = [], [], []

    pts = [
        (-1.62, -0.58),
        (-1.24, -1.08),
        (1.24, -1.08),
        (1.62, -0.58),
        (1.62, 0.58),
        (1.24, 1.08),
        (-1.24, 1.08),
        (-1.62, 0.58),
    ]
    n_pts = len(pts)

    for i in range(n_pts):
        p0 = Vector((pts[i][0], 0.0, pts[i][1]))
        p1 = Vector((pts[(i + 1) % n_pts][0], 0.0, pts[(i + 1) % n_pts][1]))
        mid = (p0 + p1) * 0.5
        seg = p1 - p0
        length = seg.length
        ang = math.atan2(seg.z, seg.x)

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        thick = 0.11 if (i == 1) else 0.145
        bmesh.ops.scale(bm, vec=(length * 0.96, 0.19, thick), verts=bm.verts)
        beam = create_mesh_obj(f"GateBeam_{i}", bm, mat_obs, location=mid, rotation=(0, -ang, 0))
        add_bevel(beam, 0.018, 2)
        obs_parts.append(beam)

        normal_in = Vector((-mid.x, 0, -mid.z)).normalized()
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(length * 0.74, 0.125, 0.044), verts=bm.verts)
        flange = create_mesh_obj(
            f"GateFlange_{i}", bm, mat_gold,
            location=mid + normal_in * 0.075,
            rotation=(0, -ang, 0),
        )
        add_bevel(flange, 0.008, 2)
        gold_parts.append(flange)

        # Sharp octagonal armored corner junction block
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.24, 0.28, 0.24), verts=bm.verts)
        joint = create_mesh_obj(f"GateJoint_{i}", bm, mat_obs, location=p0, rotation=(0, math.pi / 4.0, 0))
        add_bevel(joint, 0.020, 2)
        obs_parts.append(joint)

        out_dir = Vector((p0.x, 0, p0.z)).normalized()
        fin_ang = math.atan2(out_dir.z, out_dir.x)
        bm = make_tapered_blade(0.38, 0.13, 0.07, tip_taper=0.22)
        fin = create_mesh_obj(
            f"GateFin_{i}", bm, mat_gold,
            location=p0 + out_dir * 0.24,
            rotation=(0, -fin_ang, 0),
        )
        add_bevel(fin, 0.009, 2)
        gold_parts.append(fin)

        if i in (0, 2, 3, 4, 6, 7):
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(length * 0.56, 0.036, 0.032), verts=bm.verts)
            mat_g = mat_cyan if (i % 2 == 0) else mat_amber
            glow_parts.append(
                create_mesh_obj(
                    f"GateStrip_{i}", bm, mat_g,
                    location=mid + Vector((0, -0.098, 0)) + normal_in * 0.03,
                    rotation=(0, -ang, 0),
                )
            )

    for sx in (-0.42, 0.42):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.68, 0.14, 0.09), verts=bm.verts)
        crest = create_mesh_obj(
            f"TopCrest_{sx}", bm, mat_gold,
            location=(sx, 0, 1.24),
            rotation=(0, math.radians(-14 if sx > 0 else 14), 0),
        )
        add_bevel(crest, 0.012, 2)
        gold_parts.append(crest)

    obj_obs = join_parts(obs_parts, "Gate_ObsidianFrame", parent=root)
    obj_gold = join_parts(gold_parts, "Gate_GildedFins", parent=root)
    obj_glow = join_parts(glow_parts, "Gate_NavGlow", parent=root)
    ensure_smart_uv(obj_glow)

    bake_pbr_group(obj_obs, "gate_obs", 1024, 512, ao_strength=0.45, out_metallic=0.86, out_roughness=0.25, norm_strength=0.76)
    bake_pbr_group(obj_gold, "gate_gold", 1024, 512, ao_strength=0.36, out_metallic=0.88, out_roughness=0.21, norm_strength=0.64)

    return export_glb(GLB_DIR / "arena_gate.glb")


# ==============================================================================
# ASSET 3: DRONE STRIKER (drone_striker.glb)
# ==============================================================================
def build_drone_striker():
    print("\n=== [3/5] Building drone_striker.glb ===")
    reset_scene(samples=24)
    mat_obs, mat_gold = make_shared_sources()
    mat_molten = make_core_emissive_mat("Striker_MoltenCore", (0.88, 0.16, 0.0), (1.0, 0.24, 0.0), strength=2.4)

    root = bpy.data.objects.new("drone_striker", None)
    bpy.context.collection.objects.link(root)

    obs_parts, gold_parts, glow_parts = [], [], []

    for sz in (-1, 1):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.44, 0.56, 0.16), verts=bm.verts)
        for v in bm.verts:
            if v.co.y < 0:
                v.co.x *= 0.58
                v.co.z *= 0.65
            if v.co.z * sz > 0:
                v.co.x *= 0.72
                v.co.y *= 0.80
        hull = create_mesh_obj(f"HullShell_{sz}", bm, mat_obs, location=(0, 0.04, sz * 0.22))
        add_bevel(hull, 0.015, 2)
        obs_parts.append(hull)

        bm = make_tapered_blade(0.32, 0.08, 0.055, tip_taper=0.20)
        spine = create_mesh_obj(
            f"HullSpine_{sz}", bm, mat_gold,
            location=(0, 0.12, sz * 0.34),
            rotation=(0, math.radians(-90 * sz), math.radians(90)),
        )
        add_bevel(spine, 0.007, 2)
        gold_parts.append(spine)

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=6,
        radius1=0.22, radius2=0.14, depth=0.34,
        matrix=Matrix.Rotation(math.radians(90), 4, "X"),
    )
    cowl = create_mesh_obj("RearCowl", bm, mat_obs, location=(0, 0.34, 0))
    add_bevel(cowl, 0.012, 2)
    obs_parts.append(cowl)

    for sx in (-1, 1):
        for sz in (-1, 1):
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(0.068, 0.42, 0.068), verts=bm.verts)
            for v in bm.verts:
                if v.co.y < 0:
                    v.co.x *= 0.55
                    v.co.z *= 0.55
            claw = create_mesh_obj(
                f"CoreClaw_{sx}_{sz}", bm, mat_gold,
                location=(sx * 0.20, -0.14, sz * 0.15),
                rotation=(math.radians(12 * sz), 0, math.radians(-16 * sx)),
            )
            add_bevel(claw, 0.008, 2)
            gold_parts.append(claw)

    for sx in (-1, 1):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.24, 0.28, 0.16), verts=bm.verts)
        pylon = create_mesh_obj(f"WingPylon_{sx}", bm, mat_gold, location=(sx * 0.30, 0.02, 0))
        add_bevel(pylon, 0.012, 2)
        gold_parts.append(pylon)

        bm = make_tapered_blade(0.68, 0.22, 0.062, tip_taper=0.20)
        if sx < 0:
            bmesh.ops.scale(bm, vec=(-1, 1, 1), verts=bm.verts)
        w_up = create_mesh_obj(
            f"WingMain_{sx}", bm, mat_obs,
            location=(sx * 0.54, -0.06, 0.10),
            rotation=(math.radians(16), math.radians(-18 * sx), math.radians(24 * sx)),
        )
        add_bevel(w_up, 0.010, 2)
        obs_parts.append(w_up)

        bm = make_tapered_blade(0.50, 0.15, 0.048, tip_taper=0.18)
        if sx < 0:
            bmesh.ops.scale(bm, vec=(-1, 1, 1), verts=bm.verts)
        w_lo = create_mesh_obj(
            f"WingLower_{sx}", bm, mat_obs,
            location=(sx * 0.46, -0.02, -0.13),
            rotation=(math.radians(-14), math.radians(22 * sx), math.radians(20 * sx)),
        )
        add_bevel(w_lo, 0.009, 2)
        obs_parts.append(w_lo)

        bm = make_tapered_blade(0.52, 0.055, 0.045, tip_taper=0.22)
        if sx < 0:
            bmesh.ops.scale(bm, vec=(-1, 1, 1), verts=bm.verts)
        trim = create_mesh_obj(
            f"WingGoldTrim_{sx}", bm, mat_gold,
            location=(sx * 0.52, -0.14, 0.12),
            rotation=(math.radians(16), math.radians(-18 * sx), math.radians(24 * sx)),
        )
        add_bevel(trim, 0.006, 2)
        gold_parts.append(trim)

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.30, 0.05, 0.038), verts=bm.verts)
        glow_parts.append(
            create_mesh_obj(
                f"WingGlow_{sx}", bm, mat_molten,
                location=(sx * 0.48, -0.08, 0.02),
                rotation=(0, math.radians(-8 * sx), math.radians(22 * sx)),
            )
        )

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.175)
    bmesh.ops.scale(bm, vec=(1.05, 1.38, 1.05), verts=bm.verts)
    glow_parts.append(create_mesh_obj("MoltenDiamondCore", bm, mat_molten, location=(0, -0.04, 0)))

    bm = make_hex_prism_ring(r_out=0.135, r_in=0.102, depth_y=0.04, segs=6)
    glow_parts.append(create_mesh_obj("MuzzleRingGlow", bm, mat_molten, location=(0, -0.32, 0)))

    obj_obs = join_parts(obs_parts, "Striker_ObsidianArmor", parent=root)
    obj_gold = join_parts(gold_parts, "Striker_GildedTrim", parent=root)
    obj_glow = join_parts(glow_parts, "Striker_MoltenCore", parent=root)
    ensure_smart_uv(obj_glow)

    bake_pbr_group(obj_obs, "striker_obs", 1024, 512, ao_strength=0.44, out_metallic=0.86, out_roughness=0.24, norm_strength=0.76)
    bake_pbr_group(obj_gold, "striker_gold", 1024, 512, ao_strength=0.36, out_metallic=0.88, out_roughness=0.21, norm_strength=0.64)

    return export_glb(GLB_DIR / "drone_striker.glb")


# ==============================================================================
# ASSET 4: DRONE SNIPER (drone_sniper.glb)
# ==============================================================================
def build_drone_sniper():
    print("\n=== [4/5] Building drone_sniper.glb ===")
    reset_scene(samples=24)
    mat_obs, mat_gold = make_shared_sources()
    mat_violet = make_core_emissive_mat("Sniper_VioletLens", (0.42, 0.02, 0.92), (0.52, 0.04, 1.0), strength=2.45)
    mat_cyan = make_core_emissive_mat("Sniper_CyanBeam", (0.0, 0.68, 0.95), (0.0, 0.85, 1.0), strength=2.35)

    root = bpy.data.objects.new("drone_sniper", None)
    bpy.context.collection.objects.link(root)

    body_obs, body_gold, body_glow = [], [], []

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=8,
        radius1=0.22, radius2=0.14, depth=0.68,
        matrix=Matrix.Rotation(math.radians(90), 4, "X"),
    )
    chassis = create_mesh_obj("SniperChassis", bm, mat_obs, location=(0, 0.18, 0))
    add_bevel(chassis, 0.012, 2)
    body_obs.append(chassis)

    for sz in (-0.115, 0.115):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.075, 0.88, 0.056), verts=bm.verts)
        for v in bm.verts:
            if v.co.y < 0:
                v.co.x *= 0.62
                v.co.z *= 0.72
        rail = create_mesh_obj(f"RailProng_{sz}", bm, mat_obs, location=(0, -0.44, sz))
        add_bevel(rail, 0.008, 2)
        body_obs.append(rail)

        for cy in (-0.28, -0.52, -0.74):
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(0.115, 0.065, 0.074), verts=bm.verts)
            coil = create_mesh_obj(f"RailCoil_{sz}_{cy}", bm, mat_gold, location=(0, cy, sz))
            add_bevel(coil, 0.006, 2)
            body_gold.append(coil)

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.175)
    body_glow.append(create_mesh_obj("VioletFocusOrb", bm, mat_violet, location=(0, -0.04, 0)))

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=8,
        radius1=0.042, radius2=0.028, depth=0.72,
        matrix=Matrix.Rotation(math.radians(90), 4, "X"),
    )
    body_glow.append(create_mesh_obj("CyanAcceleratorCore", bm, mat_cyan, location=(0, -0.42, 0)))

    outer_pivot = bpy.data.objects.new("outer_ring", None)
    bpy.context.collection.objects.link(outer_pivot)
    outer_pivot.parent = root

    out_obs, out_gold, out_glow = [], [], []
    bm = make_hex_prism_ring(r_out=0.66, r_in=0.56, depth_y=0.088, segs=12)
    o_ring = create_mesh_obj("OuterGyroSteel", bm, mat_obs)
    add_bevel(o_ring, 0.011, 2)
    out_obs.append(o_ring)

    for i in range(4):
        a = i * math.pi * 0.5 + math.pi * 0.25
        ca, sa = math.cos(a), math.sin(a)
        bm = make_tapered_blade(0.24, 0.11, 0.075, tip_taper=0.22)
        fin = create_mesh_obj(f"OuterFin_{i}", bm, mat_gold, location=(ca * 0.67, 0, sa * 0.67), rotation=(0, -a, 0))
        add_bevel(fin, 0.008, 2)
        out_gold.append(fin)

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.055, 0.095, 0.055), verts=bm.verts)
        out_glow.append(create_mesh_obj(f"OuterNode_{i}", bm, mat_cyan, location=(ca * 0.61, 0, sa * 0.61), rotation=(0, -a, 0)))

    inner_pivot = bpy.data.objects.new("inner_ring", None)
    bpy.context.collection.objects.link(inner_pivot)
    inner_pivot.parent = root

    in_obs, in_gold = [], []
    bm = make_hex_prism_ring(r_out=0.45, r_in=0.37, depth_y=0.076, segs=8)
    i_ring = create_mesh_obj("InnerGyroSteel", bm, mat_obs)
    add_bevel(i_ring, 0.009, 2)
    in_obs.append(i_ring)

    for i in range(4):
        a = i * math.pi * 0.5
        ca, sa = math.cos(a), math.sin(a)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.11, 0.095, 0.07), verts=bm.verts)
        cap = create_mesh_obj(f"InnerClamp_{i}", bm, mat_gold, location=(ca * 0.41, 0, sa * 0.41), rotation=(0, -a, 0))
        add_bevel(cap, 0.006, 2)
        in_gold.append(cap)

    obj_b_obs = join_parts(body_obs, "Sniper_BodyObsidian", parent=root)
    obj_b_gold = join_parts(body_gold, "Sniper_BodyGold", parent=root)
    obj_b_glow = join_parts(body_glow, "Sniper_FocusLens", parent=root)
    ensure_smart_uv(obj_b_glow)

    obj_o_obs = join_parts(out_obs, "Sniper_OuterRingObsidian", parent=outer_pivot)
    obj_o_gold = join_parts(out_gold, "Sniper_OuterRingGold", parent=outer_pivot)
    obj_o_glow = join_parts(out_glow, "Sniper_OuterRingGlow", parent=outer_pivot)
    ensure_smart_uv(obj_o_glow)

    obj_i_obs = join_parts(in_obs, "Sniper_InnerRingObsidian", parent=inner_pivot)
    obj_i_gold = join_parts(in_gold, "Sniper_InnerRingGold", parent=inner_pivot)

    bake_pbr_group(obj_b_obs, "sniper_b_obs", 512, 512, ao_strength=0.44, out_metallic=0.86, out_roughness=0.24, norm_strength=0.72)
    bake_pbr_group(obj_b_gold, "sniper_b_gold", 512, 512, ao_strength=0.35, out_metallic=0.88, out_roughness=0.21, norm_strength=0.60)
    bake_pbr_group(obj_o_obs, "sniper_o_obs", 512, 512, ao_strength=0.42, out_metallic=0.86, out_roughness=0.24, norm_strength=0.70)
    bake_pbr_group(obj_o_gold, "sniper_o_gold", 512, 512, ao_strength=0.34, out_metallic=0.88, out_roughness=0.21, norm_strength=0.58)
    bake_pbr_group(obj_i_obs, "sniper_i_obs", 512, 512, ao_strength=0.42, out_metallic=0.86, out_roughness=0.24, norm_strength=0.70)
    bake_pbr_group(obj_i_gold, "sniper_i_gold", 512, 512, ao_strength=0.34, out_metallic=0.88, out_roughness=0.21, norm_strength=0.58)

    return export_glb(GLB_DIR / "drone_sniper.glb")


# ==============================================================================
# ASSET 5: BOSS SERAPH (boss_seraph.glb)
# ==============================================================================
def build_boss_seraph():
    print("\n=== [5/5] Building boss_seraph.glb ===")
    reset_scene(samples=24)
    mat_obs, mat_gold = make_shared_sources()
    mat_crimson = make_core_emissive_mat("Seraph_CrimsonCore", (0.85, 0.04, 0.02), (1.0, 0.06, 0.02), strength=2.45)
    mat_solar = make_core_emissive_mat("Seraph_SolarFeather", (0.95, 0.44, 0.02), (1.0, 0.50, 0.02), strength=2.3)

    root = bpy.data.objects.new("boss_seraph", None)
    bpy.context.collection.objects.link(root)

    body_obs, body_gold, body_glow = [], [], []

    # Regal Armored Torso
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.74, 0.64, 0.92), verts=bm.verts)
    for v in bm.verts:
        if v.co.z < 0:
            v.co.x *= 0.52
            v.co.y *= 0.68
        if v.co.y < 0:
            v.co.x *= 0.78
    torso = create_mesh_obj("SeraphTorso", bm, mat_obs, location=(0, 0.08, 0.04))
    add_bevel(torso, 0.028, 2)
    body_obs.append(torso)

    # Crowned Seraph Head + Visor (fully unobstructed!)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.38, 0.42, 0.36), verts=bm.verts)
    for v in bm.verts:
        if v.co.z > 0:
            v.co.x *= 0.65
            v.co.y *= 0.75
        if v.co.y < 0:
            v.co.x *= 0.70
    head = create_mesh_obj("SeraphHead", bm, mat_obs, location=(0, -0.04, 0.70))
    add_bevel(head, 0.018, 2)
    body_obs.append(head)

    for sx in (-1, 1):
        bm = make_tapered_blade(0.42, 0.095, 0.055, tip_taper=0.16)
        if sx < 0:
            bmesh.ops.scale(bm, vec=(-1, 1, 1), verts=bm.verts)
        horn = create_mesh_obj(
            f"CrownHorn_{sx}", bm, mat_gold,
            location=(sx * 0.25, -0.08, 0.90),
            rotation=(math.radians(-12), math.radians(-42 * sx), math.radians(-15 * sx)),
        )
        add_bevel(horn, 0.007, 2)
        body_gold.append(horn)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.24, 0.06, 0.055), verts=bm.verts)
    body_glow.append(create_mesh_obj("SeraphVisor", bm, mat_crimson, location=(0, -0.25, 0.68)))

    bm = make_hex_prism_ring(r_out=0.31, r_in=0.22, depth_y=0.11, segs=6, rot_offset=math.pi / 6.0)
    chest_ring = create_mesh_obj("ChestReactorBezel", bm, mat_gold, location=(0, -0.24, 0.08))
    add_bevel(chest_ring, 0.011, 2)
    body_gold.append(chest_ring)

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.205)
    body_glow.append(create_mesh_obj("ChestReactorCore", bm, mat_crimson, location=(0, -0.20, 0.08)))

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.05, radius2=0.24, depth=0.58)
    keel = create_mesh_obj("LowerKeel", bm, mat_gold, location=(0, 0.06, -0.64))
    add_bevel(keel, 0.012, 2)
    body_gold.append(keel)

    cannon_locs = [(-0.56, -0.22, 0.24), (0.56, -0.22, 0.24), (0.0, -0.28, -0.32)]
    for ci, (cx, cy, cz) in enumerate(cannon_locs):
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=8,
            radius1=0.12, radius2=0.085, depth=0.46,
            matrix=Matrix.Rotation(math.radians(90), 4, "X"),
        )
        can = create_mesh_obj(f"VolleyCannon_{ci}", bm, mat_obs, location=(cx, cy, cz))
        add_bevel(can, 0.009, 2)
        body_obs.append(can)

        bm = make_hex_prism_ring(r_out=0.125, r_in=0.085, depth_y=0.075, segs=6)
        muzzle = create_mesh_obj(f"CannonCollar_{ci}", bm, mat_gold, location=(cx, cy - 0.20, cz))
        add_bevel(muzzle, 0.006, 2)
        body_gold.append(muzzle)

        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=6,
            radius1=0.062, radius2=0.062, depth=0.04,
            matrix=Matrix.Rotation(math.radians(90), 4, "X"),
        )
        body_glow.append(create_mesh_obj(f"CannonGlow_{ci}", bm, mat_solar, location=(cx, cy - 0.22, cz)))

    wings_pivot = bpy.data.objects.new("seraph_wings", None)
    bpy.context.collection.objects.link(wings_pivot)
    wings_pivot.parent = root

    w_obs, w_gold, w_glow = [], [], []
    bm = make_hex_prism_ring(r_out=0.92, r_in=0.83, depth_y=0.055, segs=16)
    halo = create_mesh_obj("SeraphHalo", bm, mat_gold, location=(0, 0.42, 0.34))
    add_bevel(halo, 0.008, 2)
    w_gold.append(halo)

    wing_specs = [
        (0.46, 26, -16, 1.18, 0.24),
        (0.10, 2, -12, 1.32, 0.26),
        (-0.26, -24, -10, 1.02, 0.21),
    ]
    for sx in (-1, 1):
        for wi, (z_off, roll_deg, sweep_deg, wlen, wwid) in enumerate(wing_specs):
            bm = make_tapered_blade(wlen, wwid, 0.065, tip_taper=0.16)
            if sx < 0:
                bmesh.ops.scale(bm, vec=(-1, 1, 1), verts=bm.verts)
            wx = sx * (0.44 + wlen * 0.44)
            w_o = create_mesh_obj(
                f"WingObs_{sx}_{wi}", bm, mat_obs,
                location=(wx, 0.28 + wi * 0.04, z_off),
                rotation=(math.radians(8), math.radians(-roll_deg * sx), math.radians(sweep_deg * sx)),
            )
            add_bevel(w_o, 0.010, 2)
            w_obs.append(w_o)

            bm = make_tapered_blade(wlen * 0.92, wwid * 0.38, 0.046, tip_taper=0.18)
            if sx < 0:
                bmesh.ops.scale(bm, vec=(-1, 1, 1), verts=bm.verts)
            w_g = create_mesh_obj(
                f"WingGold_{sx}_{wi}", bm, mat_gold,
                location=(wx, 0.23 + wi * 0.04, z_off + 0.09),
                rotation=(math.radians(8), math.radians(-roll_deg * sx), math.radians(sweep_deg * sx)),
            )
            add_bevel(w_g, 0.007, 2)
            w_gold.append(w_g)

            bm = make_tapered_blade(wlen * 0.80, wwid * 0.28, 0.028, tip_taper=0.12)
            if sx < 0:
                bmesh.ops.scale(bm, vec=(-1, 1, 1), verts=bm.verts)
            w_glow.append(
                create_mesh_obj(
                    f"WingGlow_{sx}_{wi}", bm, mat_solar,
                    location=(wx * 1.03, 0.26 + wi * 0.04, z_off - 0.08),
                    rotation=(math.radians(8), math.radians(-roll_deg * sx), math.radians(sweep_deg * sx)),
                )
            )

    # 3 Destructible Floating Armor Plates at 25° / 155° / 270° (leaves crowned head & visor 100% clear!)
    armor_positions = [
        (-0.78, -0.44, 0.44),
        (0.78, -0.44, 0.44),
        (0.00, -0.48, -0.68),
    ]
    armor_objs = []
    for ai, aloc in enumerate(armor_positions):
        ap = bpy.data.objects.new(f"armor_plate_{ai}", None)
        bpy.context.collection.objects.link(ap)
        ap.location = aloc
        ap.parent = root

        bm = make_hex_prism_ring(r_out=0.21, r_in=0.095, depth_y=0.055, segs=6, rot_offset=math.pi / 6.0)
        plate_obs = create_mesh_obj(f"ArmorObs_{ai}", bm, mat_obs)
        add_bevel(plate_obs, 0.009, 2)

        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=6,
            radius1=0.105, radius2=0.048, depth=0.05,
            matrix=Matrix.Rotation(math.radians(-90), 4, "X"),
        )
        plate_glow = create_mesh_obj(f"ArmorGlow_{ai}", bm, mat_solar, location=(0, -0.02, 0))
        ensure_smart_uv(plate_glow)

        plate_obs.parent = ap
        plate_glow.parent = ap
        armor_objs.append(plate_obs)

    obj_b_obs = join_parts(body_obs, "Seraph_BodyObsidian", parent=root)
    obj_b_gold = join_parts(body_gold, "Seraph_BodyGold", parent=root)
    obj_b_glow = join_parts(body_glow, "Seraph_CoreGlow", parent=root)
    ensure_smart_uv(obj_b_glow)

    obj_w_obs = join_parts(w_obs, "Seraph_WingsObsidian", parent=wings_pivot)
    obj_w_gold = join_parts(w_gold, "Seraph_WingsGold", parent=wings_pivot)
    obj_w_glow = join_parts(w_glow, "Seraph_WingsGlow", parent=wings_pivot)
    ensure_smart_uv(obj_w_glow)

    bake_pbr_group(obj_b_obs, "seraph_b_obs", 1024, 512, ao_strength=0.45, out_metallic=0.86, out_roughness=0.24, norm_strength=0.76)
    bake_pbr_group(obj_b_gold, "seraph_b_gold", 1024, 512, ao_strength=0.36, out_metallic=0.88, out_roughness=0.21, norm_strength=0.64)
    bake_pbr_group(obj_w_obs, "seraph_w_obs", 1024, 512, ao_strength=0.42, out_metallic=0.86, out_roughness=0.24, norm_strength=0.74)
    bake_pbr_group(obj_w_gold, "seraph_w_gold", 1024, 512, ao_strength=0.35, out_metallic=0.88, out_roughness=0.21, norm_strength=0.62)

    for ai, pobj in enumerate(armor_objs):
        bake_pbr_group(pobj, f"seraph_ap_{ai}", 256, 256, ao_strength=0.40, out_metallic=0.86, out_roughness=0.24, norm_strength=0.64)

    return export_glb(GLB_DIR / "boss_seraph.glb")


# ==============================================================================
# STUDIO HERO GROUP RENDER (800x600, 24 samples, Cycles METAL)
# ==============================================================================
def render_studio_hero():
    print("\n=== [Studio QA] Rendering 5-Asset Hero Formation (800x600, 24 samples, Cycles METAL) ===")
    scene = reset_scene(samples=24)
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.08

    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.025, 0.055, 0.095, 1.0)
    bg.inputs["Strength"].default_value = 0.55

    def import_at(fname, loc, rot_deg=(0, 0, 0), scale=1.0):
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(GLB_DIR / fname))
        added = [o for o in bpy.context.scene.objects if o not in before]
        top = [o for o in added if o.parent is None]
        holder = bpy.data.objects.new(f"Holder_{fname}", None)
        bpy.context.collection.objects.link(holder)
        for o in top:
            o.parent = holder
        holder.location = loc
        holder.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        holder.scale = (scale, scale, scale)
        return holder

    # Clean non-overlapping showcase formation:
    import_at("arena_gate.glb", (0.0, 2.35, 1.05), (0, 0, 0), 1.18)
    import_at("boss_seraph.glb", (0.0, 1.15, 1.38), (0, 0, 0), 0.72)
    import_at("drone_striker.glb", (-1.52, 0.30, 1.28), (0, 0, 18), 0.72)
    import_at("drone_sniper.glb", (1.56, 0.30, 0.92), (0, 0, -20), 0.74)
    import_at("aegis_shield.glb", (-0.98, -1.45, 0.36), (12, 0, 152), 0.74)

    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=14.0)
    floor_mat = bpy.data.materials.new("StudioFloor")
    fbsdf = floor_mat.node_tree.nodes.get("Principled BSDF")
    fbsdf.inputs["Base Color"].default_value = (0.015, 0.028, 0.048, 1.0)
    fbsdf.inputs["Metallic"].default_value = 0.72
    fbsdf.inputs["Roughness"].default_value = 0.30
    create_mesh_obj("StudioFloor", bm, floor_mat, location=(0, 0, -0.35))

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

    add_area("KeyWarm", (4.2, -4.6, 4.8), (0, 0.2, 0.9), 720, 3.0, (1.0, 0.88, 0.70))
    add_area("RimCyan", (-4.8, 3.8, 3.8), (0, 0.2, 0.9), 580, 2.8, (0.25, 0.86, 1.0))
    add_area("FillFront", (-2.4, -4.4, 2.0), (0, 0.2, 0.9), 210, 3.8, (0.72, 0.86, 1.0))
    add_area("ShieldKick", (-2.6, -2.8, 1.5), (-0.98, -1.45, 0.36), 190, 1.4, (1.0, 0.82, 0.48))

    cam_data = bpy.data.cameras.new("HeroCam")
    cam_data.lens = 40
    cam_obj = bpy.data.objects.new("HeroCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.28, -4.45, 1.28)
    direction = Vector((-0.05, 0.45, 0.96)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    out_png = ART_DIR / "studio_hero.png"
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    print(f"  -> Studio hero render saved: {out_png} ({out_png.stat().st_size/1024:.1f} KB)")


def main():
    lock_file = open(LOCK_PATH, "w")
    print(f"[GPU Lock] Acquiring exclusive lock on {LOCK_PATH} ...")
    fcntl.flock(lock_file, fcntl.LOCK_EX)
    print("[GPU Lock] Acquired! Running Cycles METAL bake pipeline (V2)...")
    try:
        stats = {}
        stats["aegis_shield.glb"] = build_aegis_shield()
        stats["arena_gate.glb"] = build_arena_gate()
        stats["drone_striker.glb"] = build_drone_striker()
        stats["drone_sniper.glb"] = build_drone_sniper()
        stats["boss_seraph.glb"] = build_boss_seraph()
        render_studio_hero()
        total_kb = sum(kb for _, kb in stats.values())
        print("\n=== ALL 5 GLB ASSETS BUILT & BAKED (V2) ===")
        for k, (t, kb) in stats.items():
            print(f"  {k:20s}: {t:5d} tris | {kb:6.1f} KB")
        print(f"  TOTAL BUNDLE        : {total_kb:.1f} KB ({total_kb/1024:.2f} MB)")
    finally:
        fcntl.flock(lock_file, fcntl.LOCK_UN)
        lock_file.close()
        print("[GPU Lock] Released.")


if __name__ == "__main__":
    main()
