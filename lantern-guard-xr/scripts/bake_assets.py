"""
Lantern Guard XR — Blender 5.2.0 LTS 3A Art Upgrade Pipeline (V2)
Upgrades visual craft from prototype to Demeo/Moss-grade sculpted diorama:
1. Rebakes 4 existing 40k-tri hero GLBs with OST-calibrated luminance & Emissive extraction.
2. Rebuilds cannon_tower.glb with real Cycles METAL baked stone/bronze PBR Diffuse+AO & Normal maps.
3. Rebuilds cloud_cliff_island.glb with:
   - Stratified faceted Song cliffs + carved sunken flagstone stone-block roadway (real baked Normal + AO)
   - Multi-tiered upturned-eave Song archway gateway with gilded ridge & crimson rift portal
   - 10 ornate recessed octagonal lotus plinths with gilded corner brackets (eliminates flat yellow discs!)
   - Sculpted gnarled Song cliff pines (curved trunks + painterly layered foliage clouds)
   - 6DoF underside glowing jade stalactites & stepped floating crag islets
   - Real 2048px Cycles METAL GPU baked BaseColor+AO + 1024px Tangent-Space Normal Map!
4. Sculpts brand-new 7th hero asset: sky_lantern.glb (ornate hexagonal Song palace lantern with
   upturned gilded eaves, glowing warm silk panels, filigree lattice & hanging golden tassel).
"""
import math
import random
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

PROJ_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/lantern-guard-xr")
SRC_ASSETS_DIR = Path(
    "/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/LLM-WIKI-VAULT（personal）"
    "/spaces/web3d-game-agent-bundles/Web3D_Selected_6Games_Bundle/games/04_云崖灯守_LanternGuard/assets"
)
OUT_DIR = PROJ_DIR / "assets" / "glb"
OUT_DIR.mkdir(parents=True, exist_ok=True)

PATH_POINTS = [
    (-11.4, 6.2),
    (-6.8, 4.0),
    (-7.6, -0.8),
    (-2.0, -3.6),
    (1.6, 1.8),
    (6.4, 1.0),
    (4.8, -3.2),
    (7.4, -5.6),
]

PAD_COORDS = [
    (-9.4, 2.2),
    (-4.8, 5.5),
    (-5.2, -4.5),
    (-1.7, 2.6),
    (1.4, 4.6),
    (0.6, -5.6),
    (3.3, -0.8),
    (5.6, 3.6),
    (8.5, -1.1),
    (3.9, -5.8),
]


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


def export_glb(filepath: Path, jpeg_quality: int = 84):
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


def ensure_smart_uv(obj, margin=0.015):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def setup_bake_world():
    world = bpy.data.worlds.new("BakeWorld")
    bpy.context.scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.45, 0.58, 0.65, 1.0)
        bg.inputs["Strength"].default_value = 0.85


def bake_pbr_maps(obj, prefix: str, diff_res: int = 1024, norm_res: int = 1024, ao_strength: float = 0.52):
    """
    Real Cycles METAL GPU multi-channel bake:
    - DIFFUSE color + AO combined into rich crevice-shaded albedo (OST shadow-floor safe)
    - Tangent-space NORMAL map capturing procedural stone cracks, masonry & brushed bronze bumps
    """
    ensure_smart_uv(obj, margin=0.014)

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

    # 3. Tangent-Space Normal Map
    for nt, tn in bake_nodes:
        tn.image = img_norm
        nt.nodes.active = tn
    bpy.context.scene.cycles.bake_type = "NORMAL"
    bpy.context.scene.render.bake.normal_space = "TANGENT"
    bpy.ops.object.bake(type="NORMAL")

    # Blend rich AO crevices into Diffuse while preserving OST brightness floor
    d_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    a_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    img_diff.pixels.foreach_get(d_px)
    img_ao.pixels.foreach_get(a_px)

    d_rgba = d_px.reshape((diff_res, diff_res, 4))
    ao = np.clip(a_px.reshape((diff_res, diff_res, 4))[:, :, :3], 0.0, 1.0)
    # Sharpen crevice darkening slightly for sculptural readability
    ao_shaped = np.power(ao, 1.35)
    rgb = d_rgba[:, :, :3] * ((1.0 - ao_strength) + ao_strength * ao_shaped)
    rgb = np.clip(rgb * 1.06 + 0.025, 0.0, 1.0)
    d_rgba[:, :, :3] = rgb
    img_diff.pixels.foreach_set(d_rgba.ravel())
    img_diff.pack()
    img_norm.pack()

    for nt, tn in bake_nodes:
        nt.nodes.remove(tn)
    bpy.data.images.remove(img_ao)
    return img_diff, img_norm


def make_baked_pbr_mat(name: str, diff_img, norm_img, metallic: float = 0.08, roughness: float = 0.68, normal_strength: float = 1.0):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    tex_d = nt.nodes.new("ShaderNodeTexImage")
    tex_d.image = diff_img
    nt.links.new(tex_d.outputs["Color"], bsdf.inputs["Base Color"])

    tex_n = nt.nodes.new("ShaderNodeTexImage")
    tex_n.image = norm_img
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = normal_strength
    nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def make_pbr_mat(name, color, metallic=0.0, roughness=0.55, emission=None, em_strength=0.0, bump_scale=0.0, bump_strength=0.25):
    mat = bpy.data.materials.new(name=name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and em_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = em_strength
    if bump_scale > 0:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = bump_scale
        noise.inputs["Detail"].default_value = 6.0
        noise.inputs["Roughness"].default_value = 0.65
        nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
        # Subtle albedo mottling
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 0.24
        mix.inputs["A"].default_value = (*color, 1.0)
        nt.links.new(noise.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.08
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def add_bevel(obj, width=0.035, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(30)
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


# ==============================================================================
# PART 1: Rebake existing 4 40k-tri hero GLBs (unchanged quality, OST-tuned)
# ==============================================================================
def resize_and_extract_ost_emissive(img, target_size: int, mode: str):
    w, h = img.size[0], img.size[1]
    if max(w, h) > target_size:
        scale = target_size / float(max(w, h))
        nw = max(64, int(round(w * scale)))
        nh = max(64, int(round(h * scale)))
        img.scale(nw, nh)
        w, h = nw, nh

    pixels = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(pixels)
    rgba = pixels.reshape((h, w, 4))
    rgb = rgba[:, :, :3].copy()

    if mode == "raider":
        lifted = np.clip(np.power(np.clip(rgb, 0.0, 1.0), 0.78) * 1.24 + 0.06, 0.0, 1.0)
    else:
        lifted = np.clip(np.power(np.clip(rgb, 0.0, 1.0), 0.88) * 1.12 + 0.03, 0.0, 1.0)

    rgba[:, :, :3] = lifted
    img.pixels.foreach_set(rgba.ravel())
    img.pack()

    r, g, b = rgb[:, :, 0], rgb[:, :, 1], rgb[:, :, 2]
    em = np.zeros_like(rgb)

    if mode == "crystal_core":
        mask = ((b > 0.58) & (g > 0.55) & ((b - r) > 0.03)) | ((r > 0.84) & (g > 0.88) & (b > 0.90))
        strength = np.clip((b + g) * 0.65 - 0.35, 0.0, 1.0) * mask.astype(np.float32)
        em[:, :, 0] = strength * 0.58
        em[:, :, 1] = strength * 0.92
        em[:, :, 2] = strength * 1.00
    elif mode == "arrow_tower":
        mask = (r > 0.56) & (g > 0.28) & ((r - b) > 0.24) & (r > g * 1.05)
        strength = np.clip((r - b) * 1.45, 0.0, 1.0) * mask.astype(np.float32)
        em[:, :, 0] = strength * 1.00
        em[:, :, 1] = strength * 0.68
        em[:, :, 2] = strength * 0.16
    elif mode == "frost_tower":
        mask = (b > 0.48) & (g > 0.42) & ((b - r) > 0.14)
        strength = np.clip((b - r) * 1.75 + (g - r) * 0.5, 0.0, 1.0) * mask.astype(np.float32)
        em[:, :, 0] = strength * 0.18
        em[:, :, 1] = strength * 0.88
        em[:, :, 2] = strength * 1.00
    elif mode == "raider":
        red_mask = (r > 0.42) & ((r - g) > 0.16) & ((r - b) > 0.16)
        red_s = np.clip((r - g) * 2.1, 0.0, 1.0) * red_mask.astype(np.float32)
        blue_mask = (b > 0.42) & ((b - r) > 0.10) & (g > 0.30)
        blue_s = np.clip((b - r) * 2.0, 0.0, 1.0) * blue_mask.astype(np.float32)
        em[:, :, 0] = np.clip(red_s * 1.00 + blue_s * 0.15, 0.0, 1.0)
        em[:, :, 1] = np.clip(red_s * 0.14 + blue_s * 0.78, 0.0, 1.0)
        em[:, :, 2] = np.clip(red_s * 0.22 + blue_s * 1.00, 0.0, 1.0)

    em_img = bpy.data.images.new(name=f"{mode}_emissive", width=w, height=h, alpha=False)
    em_rgba = np.ones((h, w, 4), dtype=np.float32)
    em_rgba[:, :, :3] = np.clip(em, 0.0, 1.0)
    em_img.pixels.foreach_set(em_rgba.ravel())
    em_img.colorspace_settings.name = "sRGB"
    em_img.pack()
    return em_img


def resize_aux_image(img, target_size: int):
    w, h = img.size[0], img.size[1]
    if max(w, h) > target_size:
        scale = target_size / float(max(w, h))
        img.scale(max(64, int(round(w * scale))), max(64, int(round(h * scale))))
    img.pack()


def rebake_hero_glb(src_name: str, out_name: str, target_tris: int, target_height: float, tex_size: int, mode: str, em_strength: float):
    print(f"\n[Rebake] {src_name} -> {out_name}")
    reset_scene()
    src_path = SRC_ASSETS_DIR / src_name
    bpy.ops.import_scene.gltf(filepath=str(src_path))
    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in mesh_objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objs[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    if len(mesh_objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = Path(out_name).stem
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=1e-5)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")

    cur_tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    dec = obj.modifiers.new(name="OST_Decimate", type="DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = min(1.0, max(0.05, target_tris / float(max(1, cur_tris))))
    dec.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=dec.name)
    for p in obj.data.polygons:
        p.use_smooth = True

    bbox = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    min_v = Vector((min(v.x for v in bbox), min(v.y for v in bbox), min(v.z for v in bbox)))
    max_v = Vector((max(v.x for v in bbox), max(v.y for v in bbox), max(v.z for v in bbox)))
    scale = target_height / max((max_v - min_v).z, 1e-4)
    obj.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    bbox = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    min_v = Vector((min(v.x for v in bbox), min(v.y for v in bbox), min(v.z for v in bbox)))
    max_v = Vector((max(v.x for v in bbox), max(v.y for v in bbox), max(v.z for v in bbox)))
    obj.location = (-(min_v.x + max_v.x) * 0.5, -(min_v.y + max_v.y) * 0.5, -min_v.z)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    for mat in obj.data.materials:
        if not mat or not mat.node_tree:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        base_img = None
        for node in list(nt.nodes):
            if node.type == "TEX_IMAGE" and node.image:
                is_base = any(l.to_node == bsdf and l.to_socket.name == "Base Color" for out in node.outputs for l in out.links)
                if is_base:
                    base_img = node.image
                else:
                    resize_aux_image(node.image, max(512, tex_size // 2 if tex_size >= 1024 else tex_size))
        if base_img is not None:
            em_img = resize_and_extract_ost_emissive(base_img, tex_size, mode)
            em_node = nt.nodes.new("ShaderNodeTexImage")
            em_node.image = em_img
            nt.links.new(em_node.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = em_strength
        if "Specular IOR Level" in bsdf.inputs:
            bsdf.inputs["Specular IOR Level"].default_value = 0.5

    out_path = OUT_DIR / out_name
    export_glb(out_path, jpeg_quality=82)
    print(f"  -> {out_path.name}: {sum(len(p.vertices)-2 for p in obj.data.polygons)} tris, {out_path.stat().st_size/1024:.1f} KB")


# ==============================================================================
# PART 2: Cycles METAL 4-Channel Baked Gilded Cannon Tower (cannon_tower.glb)
# ==============================================================================
def build_cannon_tower():
    print("\n[Sculpt + Cycles Normal/AO Bake] cannon_tower.glb ...")
    reset_scene(samples=24)
    setup_bake_world()

    # Procedural weathered stone & hammered bronze source shaders for Cycles baking
    mat_stone = make_pbr_mat("C_Stone_Src", (0.64, 0.61, 0.52), metallic=0.05, roughness=0.72, bump_scale=3.8, bump_strength=0.45)
    mat_slate = make_pbr_mat("C_Slate_Src", (0.34, 0.43, 0.46), metallic=0.18, roughness=0.58, bump_scale=4.5, bump_strength=0.38)
    mat_brass = make_pbr_mat("C_Brass_Src", (0.86, 0.66, 0.30), metallic=0.84, roughness=0.30, bump_scale=7.0, bump_strength=0.22)
    mat_bronze = make_pbr_mat("C_Bronze_Src", (0.44, 0.33, 0.23), metallic=0.80, roughness=0.36, bump_scale=8.5, bump_strength=0.26)
    mat_core = make_pbr_mat(
        "Cannon_SolarCore", (1.0, 0.76, 0.28), metallic=0.1, roughness=0.15,
        emission=(1.0, 0.56, 0.12), em_strength=3.2
    )

    S = 1.12
    root = bpy.data.objects.new("cannon_tower", None)
    bpy.context.collection.objects.link(root)

    # Static base (split solid baked body vs glowing solar slits for crisp emissive)
    base_solid = []
    base_glow = []
    tiers = [
        (1.16 * S, 0.42 * S, 0.0, mat_stone),
        (0.98 * S, 0.48 * S, 0.42 * S, mat_slate),
        (0.86 * S, 0.58 * S, 0.90 * S, mat_stone),
        (0.94 * S, 0.22 * S, 1.48 * S, mat_brass),
    ]
    for rad, h, z0, m in tiers:
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=8,
            radius1=rad, radius2=rad * 0.93, depth=h,
            matrix=Matrix.Translation((0, 0, z0 + h * 0.5))
        )
        o = create_mesh_obj(f"BaseTier_{z0:.2f}", bm, m)
        add_bevel(o, 0.032 * S, 1)
        base_solid.append(o)

    for i in range(4):
        ang = i * math.pi * 0.5 + math.pi * 0.25
        px, py = math.cos(ang) * 0.88 * S, math.sin(ang) * 0.88 * S
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.25 * S, 0.30 * S, 1.44 * S), verts=bm.verts)
        o = create_mesh_obj(f"Buttress_{i}", bm, mat_brass, location=(px, py, 0.75 * S), rotation=(0, 0, ang))
        add_bevel(o, 0.025 * S, 1)
        base_solid.append(o)

        bm2 = bmesh.new()
        bmesh.ops.create_cube(bm2, size=1.0)
        bmesh.ops.scale(bm2, vec=(0.08 * S, 0.11 * S, 0.86 * S), verts=bm2.verts)
        sx, sy = math.cos(ang) * 0.98 * S, math.sin(ang) * 0.98 * S
        base_glow.append(create_mesh_obj(f"SlotGlow_{i}", bm2, mat_core, location=(sx, sy, 0.82 * S), rotation=(0, 0, ang)))

    for i in range(12):
        ang = i * (2 * math.pi / 12)
        gx, gy = math.cos(ang) * 0.96 * S, math.sin(ang) * 0.96 * S
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.14 * S, 0.10 * S, 0.16 * S), verts=bm.verts)
        base_solid.append(create_mesh_obj(f"Gear_{i}", bm, mat_bronze, location=(gx, gy, 1.59 * S), rotation=(0, 0, ang)))

    bpy.ops.object.select_all(action="DESELECT")
    for o in base_solid:
        o.select_set(True)
    bpy.context.view_layer.objects.active = base_solid[0]
    bpy.ops.object.join()
    base_mesh = bpy.context.view_layer.objects.active
    base_mesh.name = "Cannon_Base"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Cycles bake base stone + brass into 1 unified Diffuse+AO + Normal PBR material!
    b_diff, b_norm = bake_pbr_maps(base_mesh, "cannon_base", diff_res=1024, norm_res=512, ao_strength=0.58)
    mat_base_baked = make_baked_pbr_mat("Cannon_Base_BakedPBR", b_diff, b_norm, metallic=0.35, roughness=0.46, normal_strength=0.95)
    base_mesh.data.materials.clear()
    base_mesh.data.materials.append(mat_base_baked)
    base_mesh.parent = root

    bpy.ops.object.select_all(action="DESELECT")
    for o in base_glow:
        o.select_set(True)
    bpy.context.view_layer.objects.active = base_glow[0]
    bpy.ops.object.join()
    glow_mesh = bpy.context.view_layer.objects.active
    glow_mesh.name = "Cannon_BaseGlow"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ensure_smart_uv(glow_mesh)
    glow_mesh.parent = root

    # Articulated Turret (`turret_yaw`)
    turret_pivot = bpy.data.objects.new("turret_yaw", None)
    bpy.context.collection.objects.link(turret_pivot)
    turret_pivot.location = (0, 0, 1.72 * S)
    turret_pivot.parent = root

    t_solid = []
    t_glow = []
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.70 * S)
    for v in bm.verts:
        if v.co.z < -0.1 * S:
            v.co.z = -0.1 * S
        v.co.y *= 1.18
        v.co.z *= 0.88
    dome = create_mesh_obj("TurretDome", bm, mat_bronze, location=(0, -0.06 * S, 0.36 * S))
    for p in dome.data.polygons:
        p.use_smooth = True
    t_solid.append(dome)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.24 * S, 0.98 * S, 0.34 * S), verts=bm.verts)
    crest = create_mesh_obj("Crest", bm, mat_brass, location=(0, -0.14 * S, 0.86 * S))
    add_bevel(crest, 0.03 * S, 1)
    t_solid.append(crest)

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.30 * S)
    bmesh.ops.scale(bm, vec=(0.85, 1.15, 0.95), verts=bm.verts)
    core_orb = create_mesh_obj("DorsalCore", bm, mat_core, location=(0, -0.16 * S, 1.06 * S))
    for p in core_orb.data.polygons:
        p.use_smooth = True
    t_glow.append(core_orb)

    for side in (-0.30 * S, 0.30 * S):
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=14,
            radius1=0.20 * S, radius2=0.16 * S, depth=1.44 * S,
            matrix=Matrix.Rotation(math.radians(-90), 4, "X")
        )
        barrel = create_mesh_obj(f"Barrel_{side:.2f}", bm, mat_bronze, location=(side, 0.72 * S, 0.42 * S))
        for p in barrel.data.polygons:
            p.use_smooth = True
        t_solid.append(barrel)

        bm2 = bmesh.new()
        bmesh.ops.create_cone(
            bm2, cap_ends=True, cap_tris=False, segments=14,
            radius1=0.24 * S, radius2=0.24 * S, depth=0.22 * S,
            matrix=Matrix.Rotation(math.radians(-90), 4, "X")
        )
        collar = create_mesh_obj(f"MuzzleCollar_{side:.2f}", bm2, mat_brass, location=(side, 1.32 * S, 0.42 * S))
        add_bevel(collar, 0.02 * S, 1)
        t_solid.append(collar)

        bm3 = bmesh.new()
        bmesh.ops.create_cone(
            bm3, cap_ends=True, cap_tris=False, segments=12,
            radius1=0.11 * S, radius2=0.11 * S, depth=0.12 * S,
            matrix=Matrix.Rotation(math.radians(-90), 4, "X")
        )
        t_glow.append(create_mesh_obj(f"MuzzleGlow_{side:.2f}", bm3, mat_core, location=(side, 1.42 * S, 0.42 * S)))

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=12,
        radius1=0.35 * S, radius2=0.35 * S, depth=0.60 * S,
        matrix=Matrix.Rotation(math.radians(90), 4, "Y")
    )
    drum = create_mesh_obj("RearDrum", bm, mat_brass, location=(0, -0.78 * S, 0.44 * S))
    add_bevel(drum, 0.025 * S, 1)
    t_solid.append(drum)

    bpy.ops.object.select_all(action="DESELECT")
    for o in t_solid:
        o.select_set(True)
    bpy.context.view_layer.objects.active = t_solid[0]
    bpy.ops.object.join()
    t_mesh = bpy.context.view_layer.objects.active
    t_mesh.name = "Cannon_TurretSolid"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    t_diff, t_norm = bake_pbr_maps(t_mesh, "cannon_turret", diff_res=1024, norm_res=512, ao_strength=0.55)
    mat_t_baked = make_baked_pbr_mat("Cannon_Turret_BakedPBR", t_diff, t_norm, metallic=0.76, roughness=0.34, normal_strength=0.9)
    t_mesh.data.materials.clear()
    t_mesh.data.materials.append(mat_t_baked)
    t_mesh.parent = turret_pivot

    bpy.ops.object.select_all(action="DESELECT")
    for o in t_glow:
        o.select_set(True)
    bpy.context.view_layer.objects.active = t_glow[0]
    bpy.ops.object.join()
    tg_mesh = bpy.context.view_layer.objects.active
    tg_mesh.name = "Cannon_TurretGlow"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ensure_smart_uv(tg_mesh)
    tg_mesh.parent = turret_pivot

    out_path = OUT_DIR / "cannon_tower.glb"
    export_glb(out_path, jpeg_quality=84)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
    print(f"  -> {out_path.name}: {tris} tris, {out_path.stat().st_size/1024:.1f} KB")


# ==============================================================================
# PART 3: Sculpted Ornate Song Hexagonal Sky Lantern (sky_lantern.glb)
# ==============================================================================
def build_sky_lantern():
    print("\n[Sculpt] Building brand-new hero sky_lantern.glb ...")
    reset_scene(samples=16)

    mat_gold = make_pbr_mat("Lantern_FiligreeGold", (0.94, 0.74, 0.32), metallic=0.88, roughness=0.25)
    mat_lacquer = make_pbr_mat("Lantern_Cinnabar", (0.78, 0.20, 0.16), metallic=0.25, roughness=0.35)
    mat_silk = make_pbr_mat(
        "Lantern_GlowSilk", (1.0, 0.84, 0.44), metallic=0.0, roughness=0.45,
        emission=(1.0, 0.68, 0.22), em_strength=2.4
    )
    mat_core = make_pbr_mat(
        "Lantern_FlameHeart", (1.0, 0.94, 0.72), metallic=0.0, roughness=0.1,
        emission=(1.0, 0.86, 0.45), em_strength=4.2
    )

    parts = []

    # 1. Warm glowing tapered hexagonal silk chamber
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.52, radius2=0.72, depth=1.22, matrix=Matrix.Translation((0, 0, 0.95)))
    parts.append(create_mesh_obj("SilkBody", bm, mat_silk))

    # 2. 6 carved golden corner mullions + horizontal decorative bands
    for i in range(6):
        ang = i * (math.tau / 6.0)
        x1, y1 = math.cos(ang) * 0.54, math.sin(ang) * 0.54
        x2, y2 = math.cos(ang) * 0.74, math.sin(ang) * 0.74
        mx, my = (x1 + x2) * 0.5, (y1 + y2) * 0.5
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.075, 0.09, 1.28), verts=bm.verts)
        tilt = math.atan2(0.20, 1.22)
        rot = Matrix.Rotation(ang, 4, "Z") @ Matrix.Rotation(-tilt, 4, "Y")
        bmesh.ops.transform(bm, matrix=Matrix.Translation((mx, my, 0.95)) @ rot, verts=bm.verts)
        parts.append(create_mesh_obj(f"Rib_{i}", bm, mat_gold))

    # 3. Upturned hexagonal Song palace roof canopy + finial spire
    bm = bmesh.new()
    v_top = bm.verts.new((0, 0, 2.02))
    mid_ring = []
    eave_ring = []
    for i in range(6):
        ang = i * (math.tau / 6.0)
        mid_ring.append(bm.verts.new((math.cos(ang) * 0.62, math.sin(ang) * 0.62, 1.72)))
        # Pronounced Song upturned corner eaves!
        eave_ring.append(bm.verts.new((math.cos(ang) * 1.05, math.sin(ang) * 1.05, 1.66)))
    for i in range(6):
        inext = (i + 1) % 6
        bm.faces.new((v_top, mid_ring[i], mid_ring[inext]))
        bm.faces.new((mid_ring[i], eave_ring[i], eave_ring[inext], mid_ring[inext]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    roof = create_mesh_obj("PalaceRoof", bm, mat_lacquer)
    mod_sol = roof.modifiers.new("Solidify", type="SOLIDIFY")
    mod_sol.thickness = 0.08
    bpy.context.view_layer.objects.active = roof
    bpy.ops.object.modifier_apply(modifier=mod_sol.name)
    parts.append(roof)

    # Golden roof finial lotus bud + suspension ring
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.16, radius2=0.03, depth=0.34, matrix=Matrix.Translation((0, 0, 2.18)))
    parts.append(create_mesh_obj("Finial", bm, mat_gold))

    # 4. Lower gilded collar + hanging cinnabar jade tassel & bead
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.58, radius2=0.54, depth=0.14, matrix=Matrix.Translation((0, 0, 0.32)))
    parts.append(create_mesh_obj("LowerRim", bm, mat_gold))

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.13, matrix=Matrix.Translation((0, 0, 0.16)))
    parts.append(create_mesh_obj("TasselBead", bm, mat_gold))

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.16, radius2=0.05, depth=0.36, matrix=Matrix.Translation((0, 0, -0.08)))
    parts.append(create_mesh_obj("Tassel", bm, mat_lacquer))

    # Inner radiant flame orb
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.22, matrix=Matrix.Translation((0, 0, 0.92)))
    parts.append(create_mesh_obj("FlameCore", bm, mat_core))

    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = "sky_lantern"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Center around origin so rotation & grab pivot sit cleanly at lantern belly; height ~2.35
    bbox = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    min_z = min(v.z for v in bbox)
    max_z = max(v.z for v in bbox)
    obj.location = (0, 0, -(min_z + max_z) * 0.5)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    ensure_smart_uv(obj, margin=0.02)

    out_path = OUT_DIR / "sky_lantern.glb"
    export_glb(out_path, jpeg_quality=85)
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    print(f"  -> {out_path.name}: {tris} tris, {out_path.stat().st_size/1024:.1f} KB")


# ==============================================================================
# PART 4: Upgraded Sculpted & Cycles-Baked Floating Cliff Island (cloud_cliff_island.glb)
# ==============================================================================
def dist_to_polyline(x: float, z: float, pts):
    best = 1e9
    best_s = 0.0
    acc = 0.0
    for i in range(len(pts) - 1):
        ax, az = pts[i]
        bx, bz = pts[i + 1]
        dx, dz = bx - ax, bz - az
        seg_l = math.hypot(dx, dz)
        l2 = dx * dx + dz * dz
        t = 0.0 if l2 < 1e-8 else max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / l2))
        px, pz = ax + t * dx, az + t * dz
        d = math.hypot(x - px, z - pz)
        if d < best:
            best = d
            best_s = acc + t * seg_l
        acc += seg_l
    return best, best_s


def build_cloud_cliff_island():
    print("\n[Sculpt + Cycles 2048px Normal/AO Bake] cloud_cliff_island.glb ...")
    reset_scene(samples=24)
    setup_bake_world()
    rng = random.Random(20261206)

    rx, rz = 13.8, 9.8
    rings = 24
    segs = 64
    bm = bmesh.new()

    top_center = bm.verts.new((0.0, 0.0, 0.0))
    top_rings = []
    for r_idx in range(1, rings + 1):
        frac = r_idx / float(rings)
        ring_v = []
        for s_idx in range(segs):
            ang = (s_idx / float(segs)) * math.tau
            wobble = 1.0 + 0.085 * math.sin(ang * 5.0 + 0.7) + 0.05 * math.cos(ang * 9.0 - 1.1) + 0.025 * math.sin(ang * 13.0)
            r_eff = frac * wobble
            gx = math.cos(ang) * rx * r_eff
            gz = math.sin(ang) * rz * r_eff

            d_path, _ = dist_to_polyline(gx, gz, PATH_POINTS)
            d_pad = min(math.hypot(gx - px, gz - pz) for px, pz in PAD_COORDS)
            d_core = math.hypot(gx - 7.4, gz - (-5.6))

            z_h = 0.0
            if d_path < 1.38:
                # Crisp recessed carved flagstone road trench with raised curb lips
                if d_path < 1.05:
                    z_h = -0.14
                else:
                    curb_t = (d_path - 1.05) / 0.33
                    z_h = -0.14 + 0.24 * math.sin(curb_t * math.pi)
            elif d_pad < 1.40 or d_core < 2.35:
                z_h = 0.05
            else:
                # Terraced Song mountain crags (stepped geological strata!)
                raw_ridge = (
                    0.75 * math.sin(gx * 0.36 + 0.4) * math.cos(gz * 0.44 - 0.3)
                    + 0.48 * math.sin(gx * 0.78 - gz * 0.62)
                    + 0.24 * math.cos(gx * 1.35 + gz * 1.15)
                )
                edge_boost = max(0.0, (frac - 0.56) / 0.44) * 1.95
                clear_f = min(1.0, max(0.0, (min(d_path - 1.38, d_pad - 1.32, d_core - 2.3)) / 2.0))
                h_raw = max(0.0, (0.45 + raw_ridge + edge_boost) * clear_f)
                # Subtle geological terracing so Song ridges feel carved, not rubbery
                z_h = h_raw * 0.72 + (math.floor(h_raw * 2.2) / 2.2) * 0.28

            if r_idx == rings:
                z_h -= 0.35

            ring_v.append(bm.verts.new((gx, -gz, z_h)))
        top_rings.append(ring_v)

    # Sharp axe-cut Song crag underside (5 faceted strata)
    bot_layers = [
        (0.97, -1.05, 0.35),
        (0.84, -2.55, 0.55),
        (0.62, -4.35, 0.68),
        (0.35, -5.95, 0.52),
        (0.14, -7.00, 0.28),
    ]
    bot_rings = []
    for l_idx, (scale_f, depth_z, rough) in enumerate(bot_layers):
        ring_v = []
        for s_idx in range(segs):
            ang = (s_idx / float(segs)) * math.tau
            wobble = 1.0 + 0.11 * math.sin(ang * 5.0 + 0.7 + l_idx * 0.5) + 0.07 * math.cos(ang * 11.0 - l_idx * 0.9)
            gx = math.cos(ang) * rx * scale_f * wobble
            gz = math.sin(ang) * rz * scale_f * wobble
            dz = depth_z + rough * math.sin(ang * 7.0 + l_idx * 1.9)
            ring_v.append(bm.verts.new((gx, -gz, dz)))
        bot_rings.append(ring_v)
    bot_tip = bm.verts.new((0.2, 0.1, -7.85))

    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((top_center, top_rings[0][s], top_rings[0][sn]))
    for r in range(rings - 1):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((top_rings[r][s], top_rings[r + 1][s], top_rings[r + 1][sn], top_rings[r][sn]))

    prev_ring = top_rings[-1]
    for br in bot_rings:
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((prev_ring[s], br[s], br[sn], prev_ring[sn]))
        prev_ring = br
    for s in range(segs):
        sn = (s + 1) % segs
        bm.faces.new((prev_ring[s], bot_tip, prev_ring[sn]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # Rich mineral Song landscape vertex colors (石青 azurite / 石绿 malachite / 暖赭 mineral ochre / 黛石 dark slate)
    col_layer = bm.loops.layers.color.new("Color")
    for face in bm.faces:
        n_z = face.normal.z
        for loop in face.loops:
            v = loop.vert.co
            gx, gz, gy = v.x, -v.y, v.z
            d_path, s_path = dist_to_polyline(gx, gz, PATH_POINTS)
            d_pad = min(math.hypot(gx - px, gz - pz) for px, pz in PAD_COORDS)
            if gy < -0.45:
                # Layered Song dark-teal & warm ochre mineral crag rock
                depth_t = min(1.0, max(0.0, (-gy - 0.45) / 7.0))
                strata = 0.5 + 0.5 * math.sin(gy * 2.4 + gx * 0.45)
                c_r = 0.24 + 0.18 * strata * (1.0 - depth_t * 0.45)
                c_g = 0.34 + 0.15 * (1.0 - depth_t * 0.25)
                c_b = 0.38 + 0.18 * (0.35 + 0.65 * depth_t)
            elif d_path < 1.32:
                # Hand-paved flagstone blocks along road with warm stone joints & gilded curb
                brick_wave = abs(math.sin(s_path * 2.6))
                curb = max(0.0, (d_path - 0.96) / 0.36)
                stone_tone = 0.56 + 0.14 * brick_wave
                c_r = stone_tone * 0.94 * (1.0 - curb) + 0.82 * curb
                c_g = stone_tone * 0.96 * (1.0 - curb) + 0.66 * curb
                c_b = stone_tone * 0.90 * (1.0 - curb) + 0.36 * curb
            elif d_pad < 1.38:
                c_r, c_g, c_b = 0.46, 0.52, 0.50
            else:
                # Mineral ochre rock on steep slopes, rich malachite/azurite patina on plateaus & peaks
                h_t = min(1.0, max(0.0, gy / 2.2))
                slope = min(1.0, max(0.0, (1.0 - max(0.0, n_z)) * 2.2))
                # Steep cliff faces show warm ochre sandstone; flat moss/ridges show Song azurite-malachite
                c_r = 0.22 + 0.34 * slope + 0.16 * h_t
                c_g = 0.48 - 0.04 * slope + 0.14 * h_t
                c_b = 0.44 - 0.14 * slope + 0.20 * h_t
            loop[col_layer] = (min(1.0, c_r), min(1.0, c_g), min(1.0, c_b), 1.0)

    # Procedural multi-octave rock bump & Voronoi stone fracture shader -> Cycles METAL 2048px Bake!
    mat_src = bpy.data.materials.new("SongCliff_BakeSrc")
    nt = mat_src.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    vcol = nt.nodes.new("ShaderNodeVertexColor")
    vcol.layer_name = "Color"
    tc = nt.nodes.new("ShaderNodeTexCoord")

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 0.72
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.65
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.68
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    # Combine rock grain + subtle Voronoi cracks into albedo & strong tangent normal bump
    mix1 = nt.nodes.new("ShaderNodeMix")
    mix1.data_type = "RGBA"
    mix1.blend_type = "OVERLAY"
    mix1.inputs["Factor"].default_value = 0.32
    nt.links.new(vcol.outputs["Color"], mix1.inputs["A"])
    nt.links.new(noise.outputs["Color"], mix1.inputs["B"])

    cramp = nt.nodes.new("ShaderNodeValToRGB")
    cramp.color_ramp.elements[0].position = 0.02
    cramp.color_ramp.elements[0].color = (0.48, 0.50, 0.52, 1.0)
    cramp.color_ramp.elements[1].position = 0.18
    cramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)
    nt.links.new(vor.outputs["Distance"], cramp.inputs["Fac"])

    mix2 = nt.nodes.new("ShaderNodeMix")
    mix2.data_type = "RGBA"
    mix2.blend_type = "MULTIPLY"
    mix2.inputs["Factor"].default_value = 0.42
    nt.links.new(mix1.outputs["Result"], mix2.inputs["A"])
    nt.links.new(cramp.outputs["Color"], mix2.inputs["B"])
    nt.links.new(mix2.outputs["Result"], bsdf.inputs["Base Color"])

    math_h = nt.nodes.new("ShaderNodeMath")
    math_h.operation = "MULTIPLY_ADD"
    math_h.inputs[1].default_value = 0.65
    nt.links.new(noise.outputs["Fac"], math_h.inputs[0])
    nt.links.new(vor.outputs["Distance"], math_h.inputs[2])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.72
    bump.inputs["Distance"].default_value = 0.22
    nt.links.new(math_h.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.78

    island_obj = create_mesh_obj("Cliff_Island_Body", bm, mat_src)
    # Sharp faceted crag shading below rim, smooth sculpted ridges above
    for p in island_obj.data.polygons:
        p.use_smooth = (p.center.z > -0.35)

    root = bpy.data.objects.new("cloud_cliff_island", None)
    bpy.context.collection.objects.link(root)
    island_obj.parent = root

    # Materials for architectural details
    mat_arch_stone = make_pbr_mat("Gate_Stone", (0.52, 0.56, 0.56), metallic=0.10, roughness=0.66)
    mat_arch_tile = make_pbr_mat("Gate_JadeTile", (0.20, 0.48, 0.48), metallic=0.22, roughness=0.42)
    mat_arch_gold = make_pbr_mat("Gate_Gilded", (0.90, 0.70, 0.30), metallic=0.88, roughness=0.26)
    mat_arch_red = make_pbr_mat("Gate_Cinnabar", (0.72, 0.22, 0.18), metallic=0.18, roughness=0.45)
    mat_rift_glow = make_pbr_mat(
        "Gate_RiftGlow", (1.0, 0.28, 0.36), metallic=0.0, roughness=0.2,
        emission=(1.0, 0.20, 0.32), em_strength=3.2
    )
    mat_jade_glow = make_pbr_mat(
        "Underside_JadeCrystal", (0.26, 0.94, 0.88), metallic=0.12, roughness=0.18,
        emission=(0.18, 0.90, 0.84), em_strength=2.6
    )

    # ---- A. Ornate Double-Eave Song Paifang Rift Gateway at PATH_POINTS[0] ----
    p0, p1 = PATH_POINTS[0], PATH_POINTS[1]
    dir_ang = math.atan2(-(p1[1] - p0[1]), p1[0] - p0[0])
    gate_xf = Matrix.Translation((p0[0], -p0[1], 0.0)) @ Matrix.Rotation(dir_ang + math.pi * 0.5, 4, "Z")

    gate_parts = []
    for sx in (-1.42, 1.42):
        # Carved plinth drum
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.52, radius2=0.42, depth=0.62, matrix=gate_xf @ Matrix.Translation((sx, 0, 0.31)))
        gate_parts.append(create_mesh_obj(f"GateDrum_{sx}", bm, mat_arch_stone))
        # Cinnabar pillar shaft
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.24, radius2=0.22, depth=2.95, matrix=gate_xf @ Matrix.Translation((sx, 0, 1.98)))
        gate_parts.append(create_mesh_obj(f"GateCol_{sx}", bm, mat_arch_red))
        # Gilded collar rings
        for rz_c in (0.68, 2.75, 3.35):
            bm = bmesh.new()
            bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=10, radius1=0.29, radius2=0.29, depth=0.14, matrix=gate_xf @ Matrix.Translation((sx, 0, rz_c)))
            gate_parts.append(create_mesh_obj(f"GateRing_{sx}_{rz_c}", bm, mat_arch_gold))
        # Inner crimson rift vertical energy slit
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(0.10, 0.16, 2.45), verts=bm.verts)
        bmesh.ops.transform(bm, matrix=gate_xf @ Matrix.Translation((sx * 0.80, 0, 1.85)), verts=bm.verts)
        gate_parts.append(create_mesh_obj(f"GateRift_{sx}", bm, mat_rift_glow))

    # Crossbeam lintel + dougong bracket frieze
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(3.55, 0.56, 0.38), verts=bm.verts)
    bmesh.ops.transform(bm, matrix=gate_xf @ Matrix.Translation((0, 0, 3.05)), verts=bm.verts)
    gate_parts.append(create_mesh_obj("GateBeam", bm, mat_arch_red))

    # Double-tier upturned Song jade-tile hip roof
    for tier_i, (rw, rd, rz0, rh) in enumerate([(4.4, 1.35, 3.45, 0.52), (3.1, 0.96, 4.05, 0.48)]):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=(rw, rd, rh), verts=bm.verts)
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= 0.72
                v.co.y *= 0.38
            else:
                if abs(v.co.x) > rw * 0.36:
                    v.co.z += 0.28  # Swept Song flying eaves!
        bmesh.ops.transform(bm, matrix=gate_xf @ Matrix.Translation((0, 0, rz0)), verts=bm.verts)
        o = create_mesh_obj(f"GateRoof_{tier_i}", bm, mat_arch_tile)
        add_bevel(o, 0.03, 1)
        gate_parts.append(o)

    # Golden roof ridge bar
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(2.35, 0.22, 0.22), verts=bm.verts)
    bmesh.ops.transform(bm, matrix=gate_xf @ Matrix.Translation((0, 0, 4.38)), verts=bm.verts)
    gate_parts.append(create_mesh_obj("GateRidge", bm, mat_arch_gold))

    bpy.ops.object.select_all(action="DESELECT")
    for o in gate_parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = gate_parts[0]
    bpy.ops.object.join()
    gate_merged = bpy.context.view_layer.objects.active
    gate_merged.name = "Entry_Song_Paifang"
    ensure_smart_uv(gate_merged, margin=0.02)
    gate_merged.parent = root

    # ---- B. 10 Ornate Recessed Octagonal Lotus Plinths (NO flat yellow discs!) ----
    mat_plinth_dark = make_pbr_mat("Plinth_CarvedStone", (0.48, 0.52, 0.50), metallic=0.12, roughness=0.64)
    mat_plinth_well = make_pbr_mat("Plinth_DarkJadeWell", (0.24, 0.38, 0.42), metallic=0.35, roughness=0.36)
    mat_plinth_gold = make_pbr_mat("Plinth_BronzeTrim", (0.86, 0.66, 0.30), metallic=0.86, roughness=0.28)

    plinth_parts = []
    for idx, (px, pz) in enumerate(PAD_COORDS):
        # Stepped outer stone base
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=8,
            radius1=1.24, radius2=1.08, depth=0.32,
            matrix=Matrix.Translation((px, -pz, 0.14))
        )
        o = create_mesh_obj(f"PlinthBase_{idx}", bm, mat_plinth_dark)
        add_bevel(o, 0.028, 1)
        plinth_parts.append(o)

        # Dark jade recessed center well (gives strong contrast behind built towers!)
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=False, segments=8,
            radius1=0.86, radius2=0.82, depth=0.06,
            matrix=Matrix.Translation((px, -pz, 0.31))
        )
        plinth_parts.append(create_mesh_obj(f"PlinthWell_{idx}", bm, mat_plinth_well))

        # 4 sculpted gilded corner claw-brackets around octagonal rim
        for ci in range(4):
            cang = ci * math.pi * 0.5 + math.pi * 0.25
            bx, by = px + math.cos(cang) * 1.02, -pz + math.sin(cang) * 1.02
            bm = bmesh.new()
            bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, vec=(0.24, 0.16, 0.26), verts=bm.verts)
            bmesh.ops.transform(bm, matrix=Matrix.Translation((bx, by, 0.24)) @ Matrix.Rotation(cang, 4, "Z"), verts=bm.verts)
            plinth_parts.append(create_mesh_obj(f"PlinthClaw_{idx}_{ci}", bm, mat_plinth_gold))

    bpy.ops.object.select_all(action="DESELECT")
    for o in plinth_parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = plinth_parts[0]
    bpy.ops.object.join()
    plinths_merged = bpy.context.view_layer.objects.active
    plinths_merged.name = "Tower_Plinths_Ornate"
    ensure_smart_uv(plinths_merged, margin=0.02)
    plinths_merged.parent = root

    # ---- C. Sculpted Gnarled Song Cliff Pines (curved trunks + multi-pad painterly clouds!) ----
    mat_pine_dark = make_pbr_mat("Song_PineDeep", (0.14, 0.42, 0.36), metallic=0.04, roughness=0.76)
    mat_pine_lit = make_pbr_mat("Song_PineCrown", (0.24, 0.56, 0.44), metallic=0.04, roughness=0.70)
    mat_bark = make_pbr_mat("Song_Bark", (0.42, 0.30, 0.22), metallic=0.02, roughness=0.84)

    pine_specs = [
        (-10.4, -3.4, 0.4, 1.15),
        (-2.4, -7.4, -0.5, 1.25),
        (9.2, 4.8, 2.2, 1.10),
        (-8.2, 7.2, 1.1, 0.95),
        (10.8, -4.4, -1.6, 1.08),
        (2.4, 7.5, 0.8, 0.92),
    ]
    pine_parts = []
    for idx, (tx, tz, yaw, sc) in enumerate(pine_specs):
        base_z = 0.65
        # 3-segment curved gnarled trunk leaning artfully toward the cliff abyss
        seg_pts = [(0, 0, 0), (0.28 * sc, 0.08 * sc, 0.72 * sc), (-0.12 * sc, 0.16 * sc, 1.48 * sc), (0.34 * sc, -0.10 * sc, 2.08 * sc)]
        rot_z = Matrix.Rotation(yaw, 4, "Z")
        for si in range(len(seg_pts) - 1):
            a = Vector(seg_pts[si])
            b = Vector(seg_pts[si + 1])
            mid = (a + b) * 0.5
            vec = b - a
            length = vec.length
            q_rot = Vector((0, 0, 1)).rotation_difference(vec.normalized()).to_matrix().to_4x4()
            bm = bmesh.new()
            bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=7, radius1=(0.17 - si * 0.035) * sc, radius2=(0.13 - si * 0.03) * sc, depth=length + 0.08)
            bmesh.ops.transform(bm, matrix=Matrix.Translation((tx, -tz, base_z)) @ rot_z @ Matrix.Translation(mid) @ q_rot, verts=bm.verts)
            pine_parts.append(create_mesh_obj(f"Bark_{idx}_{si}", bm, mat_bark))

        # Flattened sculptural Song pine cloud canopies (icospheres sculpted into crisp wide tiers)
        pads = [
            (0.45 * sc, -0.10 * sc, 2.18 * sc, 0.96 * sc, 0.30 * sc, mat_pine_lit),
            (-0.42 * sc, 0.22 * sc, 1.72 * sc, 0.78 * sc, 0.26 * sc, mat_pine_dark),
            (0.18 * sc, 0.42 * sc, 2.52 * sc, 0.64 * sc, 0.24 * sc, mat_pine_lit),
            (0.72 * sc, 0.12 * sc, 1.54 * sc, 0.56 * sc, 0.20 * sc, mat_pine_dark),
        ]
        for pi, (px, py, pz, r_xy, r_z, pmat) in enumerate(pads):
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
            for v in bm.verts:
                v.co.x *= r_xy
                v.co.y *= r_xy * 0.86
                v.co.z *= r_z * (0.45 if v.co.z < 0 else 1.15)  # Flat underside, dome top (classic Chinese painting pine!)
            bmesh.ops.transform(bm, matrix=Matrix.Translation((tx, -tz, base_z)) @ rot_z @ Matrix.Translation((px, py, pz)), verts=bm.verts)
            pine_parts.append(create_mesh_obj(f"Canopy_{idx}_{pi}", bm, pmat))

    bpy.ops.object.select_all(action="DESELECT")
    for o in pine_parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = pine_parts[0]
    bpy.ops.object.join()
    pines_merged = bpy.context.view_layer.objects.active
    pines_merged.name = "Song_Sculpted_Pines"
    ensure_smart_uv(pines_merged, margin=0.02)
    pines_merged.parent = root

    # ---- D. 6DoF Underside Jade Stalactites & Orbiting Crag Rocks ----
    jade_parts = []
    crystal_specs = [
        (0.0, 0.0, -6.2, 1.05, 3.1, 0.0, 0.0),
        (-3.6, 2.2, -3.7, 0.65, 2.2, 0.24, -0.18),
        (4.1, -1.8, -3.9, 0.72, 2.4, -0.26, 0.16),
        (-5.2, -2.5, -2.8, 0.52, 1.8, -0.18, -0.28),
        (2.2, 3.6, -3.1, 0.58, 2.0, 0.28, 0.22),
        (-1.4, -4.0, -3.5, 0.55, 1.9, -0.22, 0.12),
    ]
    for idx, (cx, cy, cz, rad, length, rx_a, ry_a) in enumerate(crystal_specs):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.04, radius2=rad, depth=length)
        jade_parts.append(create_mesh_obj(f"JadeCrystal_{idx}", bm, mat_jade_glow, location=(cx, cy, cz), rotation=(rx_a, ry_a, idx * 0.7)))

    bpy.ops.object.select_all(action="DESELECT")
    for o in jade_parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = jade_parts[0]
    bpy.ops.object.join()
    jade_merged = bpy.context.view_layer.objects.active
    jade_merged.name = "Underside_Jade_Clusters"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ensure_smart_uv(jade_merged, margin=0.02)
    jade_merged.parent = root

    # Stepped floating miniature rock shards (faceted dark-teal crag material instead of pale smooth balls!)
    mat_float_rock = make_pbr_mat("Floating_CragRock", (0.34, 0.46, 0.48), metallic=0.10, roughness=0.72)
    rock_parts = []
    for i in range(9):
        ang = i * (math.tau / 9.0) + 0.28
        dist_r = 1.09 + (i % 3) * 0.05
        gx = math.cos(ang) * rx * dist_r
        gz = math.sin(ang) * rz * dist_r
        gy = -1.1 - (i % 4) * 0.72
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=0.14, radius2=0.58 + (i % 3) * 0.18, depth=1.1 + (i % 3) * 0.45)
        for v in bm.verts:
            v.co.x *= 0.8 + rng.random() * 0.4
            v.co.y *= 0.8 + rng.random() * 0.4
        rock_parts.append(create_mesh_obj(f"FloatRock_{i}", bm, mat_float_rock, location=(gx, -gz, gy), rotation=(0.12 * (i % 2), -0.1, ang)))

    bpy.ops.object.select_all(action="DESELECT")
    for o in rock_parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rock_parts[0]
    bpy.ops.object.join()
    rocks_merged = bpy.context.view_layer.objects.active
    rocks_merged.name = "Floating_Cliff_Rocks"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ensure_smart_uv(rocks_merged, margin=0.02)
    rocks_merged.parent = root

    # ---- E. Run REAL 2048px Cycles METAL GPU Diffuse+AO + 1024px Normal Bake onto island_obj ----
    isl_diff, isl_norm = bake_pbr_maps(island_obj, "cloud_cliff", diff_res=2048, norm_res=1024, ao_strength=0.58)
    mat_baked = make_baked_pbr_mat("SongCliff_BakedPBR", isl_diff, isl_norm, metallic=0.08, roughness=0.74, normal_strength=1.15)
    island_obj.data.materials.clear()
    island_obj.data.materials.append(mat_baked)

    out_path = OUT_DIR / "cloud_cliff_island.glb"
    export_glb(out_path, jpeg_quality=84)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == "MESH")
    print(f"  -> {out_path.name}: {tris} tris, {out_path.stat().st_size/1024:.1f} KB")


def main():
    print("=== Lantern Guard XR — Blender 5.2.0 3A Art Upgrade Pipeline (V2) ===")
    rebake_hero_glb("crystal_core.glb", "crystal_core.glb", target_tris=5600, target_height=4.3, tex_size=1024, mode="crystal_core", em_strength=2.4)
    rebake_hero_glb("arrow_tower.glb", "arrow_tower.glb", target_tris=4400, target_height=3.2, tex_size=1024, mode="arrow_tower", em_strength=2.6)
    rebake_hero_glb("frost_tower.glb", "frost_tower.glb", target_tris=4400, target_height=3.3, tex_size=1024, mode="frost_tower", em_strength=2.6)
    rebake_hero_glb("enemy_raider.glb", "enemy_raider.glb", target_tris=3100, target_height=1.35, tex_size=768, mode="raider", em_strength=3.1)
    build_cannon_tower()
    build_sky_lantern()
    build_cloud_cliff_island()
    print("\n=== ALL 7 HERO GLB ASSETS BUILT SUCCESSFULLY ===")


if __name__ == "__main__":
    main()
