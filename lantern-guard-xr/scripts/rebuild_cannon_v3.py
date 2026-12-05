"""
Dedicated High-Craft Sculpt & Multi-Material Cycles METAL Bake for cannon_tower.glb (V3)
Matches the exact sculpted hand-painted stone-and-aged-brass family of arrow_tower & frost_tower!
- 32 individual beveled masonry stone blocks (4 staggered octagonal courses) + bronze-framed arched doorway
- Separate Stone PBR (metallic=0.0, roughness=0.78) vs Aged Bronze/Gold PBR (metallic=0.88, roughness=0.28)
- Pointiness edge-wear + procedural chisel/hammered normal bumps baked via Cycles METAL GPU
- Articulated `turret_yaw` armored beveled casemate + heavy stepped twin siege barrels with flared
  octagonal muzzle brakes, recoil dampers, and caged amber ember core (no white blown-out bulb!).
"""
import math
import random
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

PROJ_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/lantern-guard-xr")
OUT_GLB = PROJ_DIR / "assets" / "glb" / "cannon_tower.glb"
PREVIEW_PNG = PROJ_DIR / "test-artifacts" / "cannon_v3_studio_render.png"


def reset_scene(samples=32):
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


def ensure_smart_uv(obj, margin=0.015):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def add_bevel(obj, width=0.032, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(28)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), rotation=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    return obj


def make_handcrafted_stone_src(name="Src_HandStone"):
    """Warm gray-beige carved masonry stone matching arrow_tower/frost_tower with edge highlight + chisel bump."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    # Fine mineral grain + broad stone tonal patches
    n_broad = nt.nodes.new("ShaderNodeTexNoise")
    n_broad.inputs["Scale"].default_value = 2.4
    n_broad.inputs["Detail"].default_value = 6.0
    n_broad.inputs["Roughness"].default_value = 0.65
    nt.links.new(tc.outputs["Object"], n_broad.inputs["Vector"])

    n_fine = nt.nodes.new("ShaderNodeTexNoise")
    n_fine.inputs["Scale"].default_value = 11.0
    n_fine.inputs["Detail"].default_value = 8.0
    n_fine.inputs["Roughness"].default_value = 0.72
    nt.links.new(tc.outputs["Object"], n_fine.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 4.2
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    # Stone color ramp matching arrow_tower warm parchment-sandstone masonry
    ramp_stone = nt.nodes.new("ShaderNodeValToRGB")
    ramp_stone.color_ramp.elements[0].position = 0.25
    ramp_stone.color_ramp.elements[0].color = (0.68, 0.62, 0.50, 1.0)
    ramp_stone.color_ramp.elements[1].position = 0.78
    ramp_stone.color_ramp.elements[1].color = (0.88, 0.82, 0.68, 1.0)
    nt.links.new(n_broad.outputs["Fac"], ramp_stone.inputs["Fac"])

    # Pointiness edge highlight (carved stone edges catch light like hand-painted stylized 3A assets!)
    ramp_edge = nt.nodes.new("ShaderNodeValToRGB")
    ramp_edge.color_ramp.elements[0].position = 0.48
    ramp_edge.color_ramp.elements[0].color = (0.86, 0.86, 0.86, 1.0)
    ramp_edge.color_ramp.elements[1].position = 0.57
    ramp_edge.color_ramp.elements[1].color = (1.0, 0.98, 0.92, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_edge.inputs["Fac"])

    mix_edge = nt.nodes.new("ShaderNodeMix")
    mix_edge.data_type = "RGBA"
    mix_edge.blend_type = "SCREEN"
    mix_edge.inputs["Factor"].default_value = 0.28
    nt.links.new(ramp_stone.outputs["Color"], mix_edge.inputs["A"])
    nt.links.new(ramp_edge.outputs["Color"], mix_edge.inputs["B"])

    # Subtle micro crack darkening
    ramp_crack = nt.nodes.new("ShaderNodeValToRGB")
    ramp_crack.color_ramp.elements[0].position = 0.015
    ramp_crack.color_ramp.elements[0].color = (0.58, 0.56, 0.52, 1.0)
    ramp_crack.color_ramp.elements[1].position = 0.09
    ramp_crack.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    nt.links.new(vor.outputs["Distance"], ramp_crack.inputs["Fac"])

    mix_final = nt.nodes.new("ShaderNodeMix")
    mix_final.data_type = "RGBA"
    mix_final.blend_type = "MULTIPLY"
    mix_final.inputs["Factor"].default_value = 0.45
    nt.links.new(mix_edge.outputs["Result"], mix_final.inputs["A"])
    nt.links.new(ramp_crack.outputs["Color"], mix_final.inputs["B"])
    nt.links.new(mix_final.outputs["Result"], bsdf.inputs["Base Color"])

    # Chisel stone normal bump
    math_b = nt.nodes.new("ShaderNodeMath")
    math_b.operation = "MULTIPLY_ADD"
    math_b.inputs[1].default_value = 0.7
    nt.links.new(n_fine.outputs["Fac"], math_b.inputs[0])
    nt.links.new(vor.outputs["Distance"], math_b.inputs[2])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.55
    bump.inputs["Distance"].default_value = 0.06
    nt.links.new(math_b.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.78
    return mat


def make_handcrafted_metal_src(name, dark_col, bright_col, edge_col=(1.0, 0.88, 0.50), bump_scale=12.0, bump_strength=0.22):
    """Aged gilded brass or gunmetal steel with Pointiness edge highlights & hammered grain."""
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

    # Base patina variation
    ramp_m = nt.nodes.new("ShaderNodeValToRGB")
    ramp_m.color_ramp.elements[0].position = 0.25
    ramp_m.color_ramp.elements[0].color = (*dark_col, 1.0)
    ramp_m.color_ramp.elements[1].position = 0.75
    ramp_m.color_ramp.elements[1].color = (*bright_col, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp_m.inputs["Fac"])

    # Pointiness sharp metallic edge highlight
    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.52
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.60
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
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # CRITICAL: Keep Metallic=0.0 on bake source so Cycles DIFFUSE bake captures 100% of albedo color!
    # True metallic (0.82-0.88) is applied on the final baked glTF material right after baking.
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.30
    return mat


def make_ember_mat():
    """Rich molten-amber furnace glow (deep orange-gold, never washes out into a sterile white bulb under ACES!)."""
    mat = bpy.data.materials.new("Cannon_MoltenCore")
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1.0, 0.48, 0.08, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.05
    bsdf.inputs["Roughness"].default_value = 0.22
    bsdf.inputs["Emission Color"].default_value = (1.0, 0.42, 0.06, 1.0)
    bsdf.inputs["Emission Strength"].default_value = 2.4
    return mat


def bake_single_material_group(obj, prefix: str, diff_res: int, norm_res: int, ao_strength: float, out_metallic: float, out_roughness: float, norm_strength: float):
    """Cycles METAL GPU bake for a cleanly separated material class (pure Stone OR pure Metal!)."""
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

    # 1. Diffuse
    bpy.context.scene.cycles.bake_type = "DIFFUSE"
    bpy.context.scene.render.bake.use_pass_direct = False
    bpy.context.scene.render.bake.use_pass_indirect = False
    bpy.context.scene.render.bake.use_pass_color = True
    bpy.ops.object.bake(type="DIFFUSE")

    # 2. AO (whole scene occludes crevices!)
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
    ao_shaped = np.power(ao, 1.45)
    rgb = d_rgba[:, :, :3] * ((1.0 - ao_strength) + ao_strength * ao_shaped)
    rgb = np.clip(rgb * 1.04 + 0.02, 0.0, 1.0)
    d_rgba[:, :, :3] = rgb
    img_diff.pixels.foreach_set(d_rgba.ravel())
    img_diff.pack()
    img_norm.pack()

    for nt, tn in bake_nodes:
        nt.nodes.remove(tn)
    bpy.data.images.remove(img_ao)

    # Replace with ultra-clean glTF PBR material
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


def build_cannon_tower_v3():
    print("=== Building V3 Hero Sculpted Gilded Siege Cannon (cannon_tower.glb) ===")
    reset_scene(samples=28)
    rng = random.Random(20261206)

    world = bpy.data.worlds.new("BakeWorld")
    bpy.context.scene.world = world
    world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 1.0

    mat_stone_src = make_handcrafted_stone_src("Src_Stone")
    mat_brass_src = make_handcrafted_metal_src("Src_GildedBrass", (0.78, 0.52, 0.14), (1.0, 0.78, 0.28), edge_col=(1.0, 0.92, 0.56), bump_scale=10.0, bump_strength=0.18)
    mat_gunmetal_src = make_handcrafted_metal_src("Src_BronzeSteel", (0.26, 0.30, 0.36), (0.44, 0.49, 0.56), edge_col=(0.76, 0.82, 0.88), bump_scale=14.0, bump_strength=0.24)
    mat_ember = make_ember_mat()

    root = bpy.data.objects.new("cannon_tower", None)
    bpy.context.collection.objects.link(root)

    # ==========================================================================
    # 1. BASE — HAND-SCULPTED STAGGERED MASONRY STONE BLOCKS (32 beveled stones!)
    # ==========================================================================
    base_stone_parts = []
    base_metal_parts = []
    base_glow_parts = []

    # Solid inner mortar core (prevents see-through gaps between stones while creating deep mortar shadow crevices!)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=1.08, radius2=0.84, depth=1.72, matrix=Matrix.Translation((0, 0, 0.86)))
    base_stone_parts.append(create_mesh_obj("MortarCore", bm, mat_stone_src))

    # 4 staggered courses of tightly fitted carved stone ashlar blocks (clean silhouette matching arrow_tower)
    courses = [
        # (z_center, height, radius, block_w, block_d, angle_offset)
        (0.20, 0.38, 1.06, 0.86, 0.36, 0.0),
        (0.58, 0.38, 0.99, 0.80, 0.34, math.pi / 8.0),
        (0.98, 0.39, 0.92, 0.74, 0.32, 0.0),
        (1.38, 0.39, 0.86, 0.70, 0.30, math.pi / 8.0),
    ]
    for ci, (zc, bh, rad, bw, bd, a_off) in enumerate(courses):
        for bi in range(8):
            ang = bi * (math.tau / 8.0) + a_off
            # Subtle organic hand-carved jitter so blocks feel sculpted, not sterile CAD
            jx = (rng.random() - 0.5) * 0.03
            jz = (rng.random() - 0.5) * 0.02
            jtilt = (rng.random() - 0.5) * 0.045
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(bd + jx, bw * (0.94 + rng.random() * 0.08), bh), verts=bm.verts)
            # Slight outward batter taper on each stone
            for v in bm.verts:
                if v.co.z > 0:
                    v.co.x *= 0.94
                    v.co.y *= 0.96
            px, py = math.cos(ang) * rad, math.sin(ang) * rad
            o = create_mesh_obj(f"Stone_{ci}_{bi}", bm, mat_stone_src, location=(px, py, zc + jz), rotation=(jtilt, jtilt * 0.5, ang))
            add_bevel(o, 0.036, 1)
            base_stone_parts.append(o)

    # Heavy octagonal stone crown ledge beneath turret ring
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=1.08, radius2=1.14, depth=0.20, matrix=Matrix.Translation((0, 0, 1.66)))
    ledge = create_mesh_obj("CrownLedge", bm, mat_stone_src)
    add_bevel(ledge, 0.03, 1)
    base_stone_parts.append(ledge)

    # Bronze-framed stone doorway on front (-Y -> +Z in glTF) echoing arrow_tower's doorway!
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.56, 0.18, 0.72), verts=bm.verts)
    door_slab = create_mesh_obj("DoorSlab", bm, mat_stone_src, location=(0, -1.24, 0.38))
    add_bevel(door_slab, 0.025, 1)
    base_stone_parts.append(door_slab)

    # Thick gilded bronze doorway arch frame
    for dx, dz, sx, sz in [(-0.32, 0.38, 0.12, 0.80), (0.32, 0.38, 0.12, 0.80), (0.0, 0.78, 0.78, 0.14)]:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(sx, 0.24, sz), verts=bm.verts)
        fr = create_mesh_obj(f"DoorFrame_{dx}_{dz}", bm, mat_brass_src, location=(dx, -1.27, dz))
        add_bevel(fr, 0.02, 1)
        base_metal_parts.append(fr)

    # 4 heavy gilded bronze buttress armor ribs + rivets + recessed furnace energy vents
    for i in range(4):
        ang = i * math.pi * 0.5 + math.pi * 0.25
        px, py = math.cos(ang) * 1.06, math.sin(ang) * 1.06
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.30, 0.34, 1.56), verts=bm.verts)
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= 0.78
                v.co.y *= 0.82
        rib = create_mesh_obj(f"BrassRib_{i}", bm, mat_brass_src, location=(px, py, 0.82), rotation=(0, 0, ang))
        add_bevel(rib, 0.028, 1)
        base_metal_parts.append(rib)

        # Glowing recessed furnace slit framed inside rib
        sx, sy = math.cos(ang) * 1.15, math.sin(ang) * 1.15
        bm2 = bmesh.new()
        bmesh.ops.create_cube(bm2, size=1.0)
        bmesh.ops.scale(bm2, vec=(0.06, 0.10, 0.68), verts=bm2.verts)
        base_glow_parts.append(create_mesh_obj(f"FurnaceSlit_{i}", bm2, mat_ember, location=(sx, sy, 0.88), rotation=(0, 0, ang)))

    # 2 bold gilded bronze structural banding collars + gear bearing ring
    for bz, br, bh in [(0.40, 1.18, 0.10), (1.18, 1.00, 0.12), (1.80, 1.12, 0.16)]:
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=br, radius2=br * 0.99, depth=bh, matrix=Matrix.Translation((0, 0, bz)))
        collar = create_mesh_obj(f"Collar_{bz:.2f}", bm, mat_brass_src)
        add_bevel(collar, 0.018, 1)
        base_metal_parts.append(collar)

    # 16 heavy forged bearing gear teeth around top turret ring
    for gi in range(16):
        ang = gi * (math.tau / 16.0)
        gx, gy = math.cos(ang) * 1.15, math.sin(ang) * 1.15
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.14, 0.11, 0.15), verts=bm.verts)
        base_metal_parts.append(create_mesh_obj(f"RingTooth_{gi}", bm, mat_gunmetal_src, location=(gx, gy, 1.81), rotation=(0, 0, ang)))

    # ==========================================================================
    # 2. ARTICULATED TURRET (`turret_yaw`) — ARMORED CASEMATE + HEAVY TWIN SIEGE BARRELS
    # ==========================================================================
    turret_pivot = bpy.data.objects.new("turret_yaw", None)
    bpy.context.collection.objects.link(turret_pivot)
    turret_pivot.location = (0, 0, 1.90)
    turret_pivot.parent = root

    t_metal_parts = []
    t_glow_parts = []

    # Heavy forged turret swivel ring base
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.98, radius2=0.92, depth=0.22, matrix=Matrix.Translation((0, 0, 0.11)))
    swivel = create_mesh_obj("TurretSwivel", bm, mat_brass_src)
    add_bevel(swivel, 0.02, 1)
    t_metal_parts.append(swivel)

    # Angular Beveled Armored Casemate Body (NO round mushroom dome!)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(1.42, 1.56, 0.96), verts=bm.verts)
    for v in bm.verts:
        # Sloped front & top heavy tank-like armor glacis
        if v.co.z > 0:
            v.co.x *= 0.74
            v.co.y *= 0.80
        if v.co.y > 0 and v.co.z > 0:
            v.co.y -= 0.14
    casemate = create_mesh_obj("ArmoredCasemate", bm, mat_gunmetal_src, location=(0, -0.08, 0.68))
    add_bevel(casemate, 0.065, 2)
    t_metal_parts.append(casemate)

    # Heavy gilded front gun-mantlet shield plate + side cheek shields
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(1.46, 0.24, 0.78), verts=bm.verts)
    mantlet = create_mesh_obj("FrontMantlet", bm, mat_brass_src, location=(0, 0.64, 0.62), rotation=(math.radians(-12), 0, 0))
    add_bevel(mantlet, 0.035, 1)
    t_metal_parts.append(mantlet)

    # Rivet studs along gilded front mantlet & side armor plates for true miniature mechanical craft
    for rx in (-0.60, -0.36, 0.36, 0.60):
        for rz in (0.36, 0.86):
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.055)
            t_metal_parts.append(create_mesh_obj(f"RivetF_{rx}_{rz}", bm, mat_brass_src, location=(rx, 0.76, rz)))

    for sx in (-0.76, 0.76):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.16, 1.24, 0.68), verts=bm.verts)
        plate = create_mesh_obj(f"SidePlate_{sx}", bm, mat_brass_src, location=(sx, -0.06, 0.60), rotation=(0, math.radians(-14 if sx > 0 else 14), 0))
        add_bevel(plate, 0.025, 1)
        t_metal_parts.append(plate)
        # Side furnace exhaust louver glow
        bm2 = bmesh.new()
        bmesh.ops.create_cube(bm2, size=1.0)
        bmesh.ops.scale(bm2, vec=(0.06, 0.52, 0.14), verts=bm2.verts)
        t_glow_parts.append(create_mesh_obj(f"SideVentGlow_{sx}", bm2, mat_ember, location=(sx * 1.07, -0.14, 0.62)))

    # MASSIVE Stepped Twin Siege Barrels with genuinely HOLLOW recessed muzzle cups!
    for side in (-0.38, 0.38):
        # Stage 1: Heavy breech sleeve
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.28, radius2=0.24, depth=0.68, matrix=Matrix.Rotation(math.radians(-90), 4, "X"))
        s1 = create_mesh_obj(f"Breech_{side}", bm, mat_gunmetal_src, location=(side, 0.88, 0.62))
        add_bevel(s1, 0.018, 1)
        t_metal_parts.append(s1)

        # Stage 2: Main cannon tube
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.22, radius2=0.19, depth=0.92, matrix=Matrix.Rotation(math.radians(-90), 4, "X"))
        s2 = create_mesh_obj(f"Tube_{side}", bm, mat_gunmetal_src, location=(side, 1.48, 0.62))
        for p in s2.data.polygons:
            p.use_smooth = True
        t_metal_parts.append(s2)

        # Mid gilded reinforcing hoop
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.27, radius2=0.27, depth=0.16, matrix=Matrix.Rotation(math.radians(-90), 4, "X"))
        hoop = create_mesh_obj(f"BarrelHoop_{side}", bm, mat_brass_src, location=(side, 1.32, 0.62))
        add_bevel(hoop, 0.018, 1)
        t_metal_parts.append(hoop)

        # Stage 3: True HOLLOW Flared Octagonal Gilded Siege Muzzle Brake (thick rim wall + deep dark bore!)
        bm = bmesh.new()
        segs_m = 8
        r_back, r_front_out, r_front_in = 0.24, 0.34, 0.19
        y0, y1, y_deep = -0.17, 0.17, -0.05
        ring_back = []
        ring_out = []
        ring_in = []
        ring_deep = []
        for si in range(segs_m):
            a = si * (math.tau / segs_m) + math.pi / 8.0
            ca, sa = math.cos(a), math.sin(a)
            ring_back.append(bm.verts.new((ca * r_back, y0, sa * r_back)))
            ring_out.append(bm.verts.new((ca * r_front_out, y1, sa * r_front_out)))
            ring_in.append(bm.verts.new((ca * r_front_in, y1, sa * r_front_in)))
            ring_deep.append(bm.verts.new((ca * (r_front_in * 0.85), y_deep, sa * (r_front_in * 0.85))))
        for si in range(segs_m):
            sn = (si + 1) % segs_m
            bm.faces.new((ring_back[si], ring_out[si], ring_out[sn], ring_back[sn]))
            bm.faces.new((ring_out[si], ring_in[si], ring_in[sn], ring_out[sn]))
            bm.faces.new((ring_in[si], ring_deep[si], ring_deep[sn], ring_in[sn]))
        bm.faces.new(tuple(reversed(ring_back)))
        bm.faces.new(tuple(ring_deep))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        brake = create_mesh_obj(f"MuzzleBrake_{side}", bm, mat_brass_src, location=(side, 2.02, 0.62))
        add_bevel(brake, 0.014, 1)
        t_metal_parts.append(brake)

        # Deep recessed molten barrel furnace ember tucked INSIDE the hollow muzzle cup!
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.14, radius2=0.14, depth=0.05, matrix=Matrix.Rotation(math.radians(-90), 4, "X"))
        t_glow_parts.append(create_mesh_obj(f"BoreGlow_{side}", bm, mat_ember, location=(side, 1.99, 0.62)))

        # Under-barrel hydraulic recoil damper cylinder
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.11, radius2=0.10, depth=1.05, matrix=Matrix.Rotation(math.radians(-90), 4, "X"))
        damp = create_mesh_obj(f"RecoilDamper_{side}", bm, mat_brass_src, location=(side, 1.15, 0.34))
        t_metal_parts.append(damp)

    # Dorsal Gilded Crown Furnace Cage (replaces the ugly white bulb!)
    # Octagonal bronze collar + 4 arched gilded ribs encasing a sculpted multifaceted amber hearth crystal
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.46, radius2=0.40, depth=0.18, matrix=Matrix.Translation((0, -0.14, 1.22)))
    cage_base = create_mesh_obj("CageBase", bm, mat_brass_src)
    add_bevel(cage_base, 0.02, 1)
    t_metal_parts.append(cage_base)

    for ci in range(4):
        cang = ci * math.pi * 0.5 + math.pi * 0.25
        cx, cy = math.cos(cang) * 0.34, -0.14 + math.sin(cang) * 0.34
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.09, 0.10, 0.44), verts=bm.verts)
        rib = create_mesh_obj(f"CageRib_{ci}", bm, mat_brass_src, location=(cx, cy, 1.44), rotation=(0, 0, cang))
        add_bevel(rib, 0.012, 1)
        t_metal_parts.append(rib)

    # Top bronze finial cap over furnace cage (shades core from above so it glows richly through side lattice!)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.38, radius2=0.14, depth=0.18, matrix=Matrix.Translation((0, -0.14, 1.70)))
    cap = create_mesh_obj("CageCap", bm, mat_brass_src)
    add_bevel(cap, 0.015, 1)
    t_metal_parts.append(cap)

    # Sculpted hexagonal molten amber hearth crystal tucked inside the gilded cage
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.22, radius2=0.10, depth=0.38, matrix=Matrix.Translation((0, -0.14, 1.46)))
    t_glow_parts.append(create_mesh_obj("HearthCrystal", bm, mat_ember))

    # Heavy rear gilded ammo breech drum + twin brass side brackets
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.42, radius2=0.42, depth=0.88, matrix=Matrix.Rotation(math.radians(90), 4, "Y"))
    drum = create_mesh_obj("RearAmmoDrum", bm, mat_brass_src, location=(0, -0.96, 0.62))
    add_bevel(drum, 0.03, 1)
    t_metal_parts.append(drum)

    # ==========================================================================
    # 3. JOIN BY CLEAN MATERIAL CLASS & RUN SEPARATED CYCLES METAL GPU BAKES
    # ==========================================================================
    obj_base_stone = join_parts(base_stone_parts, "Cannon_BaseStone")
    obj_base_metal = join_parts(base_metal_parts, "Cannon_BaseMetal")
    obj_base_glow = join_parts(base_glow_parts, "Cannon_BaseGlow")
    obj_base_stone.parent = root
    obj_base_metal.parent = root
    obj_base_glow.parent = root

    obj_t_metal = join_parts(t_metal_parts, "Cannon_TurretMetal")
    obj_t_glow = join_parts(t_glow_parts, "Cannon_TurretGlow")
    obj_t_metal.parent = turret_pivot
    obj_t_glow.parent = turret_pivot

    # Bake 3 separated true PBR texture sets (Stone metallic=0 vs Metal metallic=0.86!)
    # Note: All objects stay visible during AO bake so stone blocks & brass ribs cast crisp mutual crevices!
    print("  Baking Base Masonry Stone (1024px Diffuse+AO + 1024px Normal, metallic=0.0)...")
    bake_single_material_group(obj_base_stone, "cannon_stone", 1024, 1024, ao_strength=0.58, out_metallic=0.0, out_roughness=0.76, norm_strength=1.05)

    print("  Baking Base Aged Brass (1024px Diffuse+AO + 512px Normal, metallic=0.80)...")
    bake_single_material_group(obj_base_metal, "cannon_base_metal", 1024, 512, ao_strength=0.36, out_metallic=0.80, out_roughness=0.28, norm_strength=0.65)

    print("  Baking Turret Armored Bronze & Brass (1024px Diffuse+AO + 512px Normal, metallic=0.78)...")
    bake_single_material_group(obj_t_metal, "cannon_turret_metal", 1024, 512, ao_strength=0.35, out_metallic=0.78, out_roughness=0.30, norm_strength=0.72)

    ensure_smart_uv(obj_base_glow)
    ensure_smart_uv(obj_t_glow)

    # Export production GLB
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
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
    print(f"  -> Exported {OUT_GLB.name}: {tris} tris, {OUT_GLB.stat().st_size/1024:.1f} KB")

    # ==========================================================================
    # 4. STUDIO 3/4 BEAUTY RENDER FOR DIRECT VISUAL INSPECTION
    # ==========================================================================
    scene = bpy.context.scene
    scene.render.resolution_x = 768
    scene.render.resolution_y = 768
    scene.cycles.samples = 48
    scene.view_settings.view_transform = "AgX"

    # Soft studio lighting for preview render
    world.node_tree.nodes.get("Background").inputs["Color"].default_value = (0.10, 0.16, 0.20, 1.0)
    world.node_tree.nodes.get("Background").inputs["Strength"].default_value = 0.7

    def add_area(name, loc, rot_deg, energy, size, col):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    add_area("Key", (4.5, -4.2, 5.2), (52, 0, 48), 520, 3.0, (1.0, 0.90, 0.76))
    add_area("Rim", (-4.8, 3.5, 4.0), (60, 0, -135), 340, 2.5, (0.55, 0.88, 1.0))
    add_area("Fill", (-3.2, -4.5, 2.2), (72, 0, -35), 140, 4.0, (0.85, 0.92, 1.0))

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam_data.lens = 52
    cam_obj = bpy.data.objects.new("PreviewCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    # 3/4 view showing front barrels (+Y) and stonework
    cam_obj.location = (4.6, 5.2, 3.6)
    direction = Vector((0.0, 0.25, 1.85)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    scene.render.filepath = str(PREVIEW_PNG)
    bpy.ops.render.render(write_still=True)
    print(f"  -> Studio preview saved: {PREVIEW_PNG}")


if __name__ == "__main__":
    build_cannon_tower_v3()
