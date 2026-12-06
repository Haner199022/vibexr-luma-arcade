"""
ABYSSAL HELM XR — 3A Blender 5.2.0 LTS Cycles METAL Asset Sculpt & Multi-Material Bake Pipeline
Generates all 8 production GLB assets + Studio Hero Inspection Render (test-artifacts/studio_hero.png):
  1. sub_cockpit_frame.glb    — Openwork brushed titanium + aerospace brass pressure-hull frame (>82% open viewport)
  2. throttle_lever.glb       — Articulated 3-notch aerospace thrust lever (`lever_arm` pivot)
  3. sonar_orb.glb            — Rotating brass gimbal holographic sonar orb (`gyro_outer`, `gyro_inner`)
  4. scanner_handle.glb       — Bio-scanner trigger grip & collimating emitter (`emitter_head` pivot)
  5. abyssal_vent_terrain.glb — Open-top basalt hydrothermal canyon + molten-amber chimneys (tileable along Y/Z)
  6. abyssal_whale.glb        — Streamlined bioluminescent abyssal whale (0-bone vertex shader ready)
  7. biolum_jelly.glb         — Pulsating star-vein electric jellyfish with flowing tentacles
  8. crystal_manta.glb        — Broad-winged crystal-backed abyssal manta ray

Hardware & PBR Discipline:
  - Acquires /tmp/blender_metal_bake.lock via fcntl.flock before touching Cycles METAL GPU.
  - Hard-surface titanium/brass uses Metallic=0.0 on bake source (prevents charcoal bake), then restores
    Metallic=0.86..0.88, Roughness=0.24..0.26 on export + Bevel(segments=2) + WeightedNormal.
  - Basalt canyon uses dark blue-gray linear albedo (0.028..0.072), Metallic=0.0, high-contrast normal relief.
  - Bioluminescent creatures use deep navy glaze + saturated emissive veins (Strength 2.1..2.4, zero whiteout).
"""
import fcntl
import math
import random
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

PROJ_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/abyssal-helm-xr")
GLB_DIR = PROJ_DIR / "assets" / "glb"
ART_DIR = PROJ_DIR / "test-artifacts"
HERO_PNG = ART_DIR / "studio_hero.png"
LOCK_FILE = Path("/tmp/blender_metal_bake.lock")

GLB_DIR.mkdir(parents=True, exist_ok=True)
ART_DIR.mkdir(parents=True, exist_ok=True)


# ==============================================================================
# CORE BLENDER CYCLES METAL & GEOMETRY HELPERS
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
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        bg.inputs["Strength"].default_value = 1.0
    return scene


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), rotation=(0, 0, 0), smooth=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def add_hard_surface_bevel(obj, width=0.004, segments=2, angle_deg=30.0):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_deg)
    mod.harden_normals = False
    bpy.ops.object.modifier_apply(modifier=mod.name)

    wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
    wn.keep_sharp = True
    try:
        bpy.ops.object.modifier_apply(modifier=wn.name)
    except Exception:
        obj.modifiers.remove(wn)

    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def add_subsurf(obj, levels=2):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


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


def ensure_smart_uv(obj, margin=0.018):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode="OBJECT")


def build_tube_bm(points, radii, segs=12, cap_start=True, cap_end=True, twist=0.0):
    """Sweeps a smooth organic or mechanical circular/elliptical tube along a 3D spine."""
    bm = bmesh.new()
    rings = []
    prev_up = Vector((0, 0, 1))
    n = len(points)
    for i, pt in enumerate(points):
        p = Vector(pt)
        if i == 0:
            tan = (Vector(points[1]) - p).normalized()
        elif i == n - 1:
            tan = (p - Vector(points[i - 1])).normalized()
        else:
            tan = (Vector(points[i + 1]) - Vector(points[i - 1])).normalized()
        if tan.length < 1e-6:
            tan = Vector((0, 1, 0))
        if abs(tan.dot(prev_up)) > 0.96:
            prev_up = Vector((1, 0, 0)) if abs(tan.x) < 0.8 else Vector((0, 1, 0))
        side = tan.cross(prev_up).normalized()
        up = side.cross(tan).normalized()
        prev_up = up

        r = radii[i]
        rx, rz = (r[0], r[1]) if isinstance(r, (tuple, list)) else (r, r)
        ring = []
        tw = twist * (i / max(1, n - 1))
        for j in range(segs):
            a = j * (math.tau / segs) + tw
            ca, sa = math.cos(a), math.sin(a)
            vpos = p + side * (ca * rx) + up * (sa * rz)
            ring.append(bm.verts.new(vpos))
        rings.append(ring)

    for i in range(n - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(segs):
            jn = (j + 1) % segs
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))

    if cap_start and len(rings[0]) >= 3:
        bm.faces.new(tuple(reversed(rings[0])))
    if cap_end and len(rings[-1]) >= 3:
        bm.faces.new(tuple(rings[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


# ==============================================================================
# PROCEDURAL SOURCE MATERIALS (METALLIC=0.0 FOR CLEAN DIFFUSE BAKE!)
# ==============================================================================
def make_brushed_metal_src(name, dark_col, bright_col, edge_col, scale=28.0, bump_strength=0.16, aniso_stretch=(1.0, 8.0, 1.0)):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = aniso_stretch
    nt.links.new(tc.outputs["Object"], mapping.inputs["Vector"])

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 7.0
    noise.inputs["Roughness"].default_value = 0.60
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])

    ramp_base = nt.nodes.new("ShaderNodeValToRGB")
    ramp_base.color_ramp.elements[0].position = 0.28
    ramp_base.color_ramp.elements[0].color = (*dark_col, 1.0)
    ramp_base.color_ramp.elements[1].position = 0.74
    ramp_base.color_ramp.elements[1].color = (*bright_col, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp_base.inputs["Fac"])

    ramp_edge = nt.nodes.new("ShaderNodeValToRGB")
    ramp_edge.color_ramp.elements[0].position = 0.515
    ramp_edge.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_edge.color_ramp.elements[1].position = 0.59
    ramp_edge.color_ramp.elements[1].color = (0.85, 0.85, 0.85, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_edge.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MIX"
    nt.links.new(ramp_edge.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(ramp_base.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = (*edge_col, 1.0)
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.008
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # CRITICAL: Metallic=0.0 on bake source so Cycles DIFFUSE bake never turns charcoal black!
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.28
    return mat


def make_basalt_canyon_src(name="Src_AbyssalBasalt"):
    """Dark blue-gray abyssal basalt (linear 0.028..0.075, Metallic=0.0) with columnar cracks + mineral edge relief."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    n_broad = nt.nodes.new("ShaderNodeTexNoise")
    n_broad.inputs["Scale"].default_value = 0.35
    n_broad.inputs["Detail"].default_value = 7.0
    n_broad.inputs["Roughness"].default_value = 0.68
    nt.links.new(tc.outputs["Object"], n_broad.inputs["Vector"])

    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 0.95
    nt.links.new(tc.outputs["Object"], vor.inputs["Vector"])

    # Low linear dark blue-gray basalt range (0.025..0.075)
    ramp_rock = nt.nodes.new("ShaderNodeValToRGB")
    ramp_rock.color_ramp.elements[0].position = 0.20
    ramp_rock.color_ramp.elements[0].color = (0.026, 0.038, 0.058, 1.0)
    ramp_rock.color_ramp.elements[1].position = 0.80
    ramp_rock.color_ramp.elements[1].color = (0.055, 0.074, 0.095, 1.0)
    nt.links.new(n_broad.outputs["Fac"], ramp_rock.inputs["Fac"])

    ramp_edge = nt.nodes.new("ShaderNodeValToRGB")
    ramp_edge.color_ramp.elements[0].position = 0.50
    ramp_edge.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_edge.color_ramp.elements[1].position = 0.58
    ramp_edge.color_ramp.elements[1].color = (0.75, 0.75, 0.75, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_edge.inputs["Fac"])

    mix_e = nt.nodes.new("ShaderNodeMix")
    mix_e.data_type = "RGBA"
    mix_e.blend_type = "MIX"
    nt.links.new(ramp_edge.outputs["Color"], mix_e.inputs["Factor"])
    nt.links.new(ramp_rock.outputs["Color"], mix_e.inputs["A"])
    mix_e.inputs["B"].default_value = (0.088, 0.135, 0.175, 1.0)
    nt.links.new(mix_e.outputs["Result"], bsdf.inputs["Base Color"])

    math_b = nt.nodes.new("ShaderNodeMath")
    math_b.operation = "MULTIPLY_ADD"
    math_b.inputs[1].default_value = 0.65
    nt.links.new(n_broad.outputs["Fac"], math_b.inputs[0])
    nt.links.new(vor.outputs["Distance"], math_b.inputs[2])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.78
    bump.inputs["Distance"].default_value = 0.18
    nt.links.new(math_b.outputs["Value"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.84
    return mat


def make_bio_glaze_src(name, dark_col, mid_col, crest_col, noise_scale=2.2, bump_strength=0.22):
    """Deep-sea navy/indigo biological glaze skin with smooth organic mottling & ridge sheen."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")

    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Roughness"].default_value = 0.55
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.25
    ramp.color_ramp.elements[0].color = (*dark_col, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (*mid_col, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])

    ramp_p = nt.nodes.new("ShaderNodeValToRGB")
    ramp_p.color_ramp.elements[0].position = 0.505
    ramp_p.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    ramp_p.color_ramp.elements[1].position = 0.585
    ramp_p.color_ramp.elements[1].color = (0.75, 0.75, 0.75, 1.0)
    nt.links.new(geom.outputs["Pointiness"], ramp_p.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MIX"
    nt.links.new(ramp_p.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = (*crest_col, 1.0)
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.04
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 0.28
    return mat


def make_emissive_mat(name, base_rgb, emissive_rgb, strength=2.25, roughness=0.20, metallic=0.05):
    """Saturated OST-safe bioluminescent / HUD indicator material (Strength 2.1..2.5, never bleached white!)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Emission Color"].default_value = (*emissive_rgb, 1.0)
    bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def bake_material_group(obj, prefix: str, diff_res: int, norm_res: int, ao_strength: float,
                        out_metallic: float, out_roughness: float, norm_strength: float,
                        brightness_gain: float = 1.04, brightness_bias: float = 0.01):
    """Bakes Diffuse + AO + Tangent Normal via Cycles METAL GPU and swaps onto a clean glTF PBR material."""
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

    # 1. DIFFUSE (Color only)
    bpy.context.scene.cycles.bake_type = "DIFFUSE"
    bpy.context.scene.render.bake.use_pass_direct = False
    bpy.context.scene.render.bake.use_pass_indirect = False
    bpy.context.scene.render.bake.use_pass_color = True
    bpy.ops.object.bake(type="DIFFUSE")

    # 2. AO
    for nt, tn in bake_nodes:
        tn.image = img_ao
        nt.nodes.active = tn
    bpy.context.scene.cycles.bake_type = "AO"
    bpy.ops.object.bake(type="AO")

    # 3. NORMAL
    for nt, tn in bake_nodes:
        tn.image = img_norm
        nt.nodes.active = tn
    bpy.context.scene.cycles.bake_type = "NORMAL"
    bpy.context.scene.render.bake.normal_space = "TANGENT"
    bpy.ops.object.bake(type="NORMAL")

    # Composite AO into Diffuse
    d_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    a_px = np.empty(diff_res * diff_res * 4, dtype=np.float32)
    img_diff.pixels.foreach_get(d_px)
    img_ao.pixels.foreach_get(a_px)

    d_rgba = d_px.reshape((diff_res, diff_res, 4))
    ao = np.clip(a_px.reshape((diff_res, diff_res, 4))[:, :, :3], 0.0, 1.0)
    ao_shaped = np.power(ao, 1.35)
    rgb = d_rgba[:, :, :3] * ((1.0 - ao_strength) + ao_strength * ao_shaped)
    rgb = np.clip(rgb * brightness_gain + brightness_bias, 0.0, 1.0)
    d_rgba[:, :, :3] = rgb
    img_diff.pixels.foreach_set(d_rgba.ravel())
    img_diff.pack()
    img_norm.pack()

    for nt, tn in bake_nodes:
        nt.nodes.remove(tn)
    bpy.data.images.remove(img_ao)

    # Final glTF-ready PBR material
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


def export_glb(filename: str, jpeg_quality: int = 82):
    out = GLB_DIR / filename
    bpy.ops.export_scene.gltf(
        filepath=str(out),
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
    print(f"  [GLB] {filename:26s} | {tris:6d} tris | {out.stat().st_size / 1024.0:6.1f} KB")
    return tris, out.stat().st_size / 1024.0


# ==============================================================================
# 1. SUB_COCKPIT_FRAME.GLB — OPENWORK TITANIUM PRESSURE-HULL FRAME (>82% OPEN!)
# ==============================================================================
def build_sub_cockpit_frame():
    print("\n=== [1/8] Sculpting & Baking sub_cockpit_frame.glb ===")
    reset_scene(samples=24)

    mat_ti = make_brushed_metal_src(
        "Src_Titanium", (0.34, 0.40, 0.48), (0.62, 0.69, 0.78), (0.86, 0.92, 0.98),
        scale=36.0, bump_strength=0.14, aniso_stretch=(1.0, 6.0, 1.0)
    )
    mat_brass = make_brushed_metal_src(
        "Src_AeroBrass", (0.66, 0.45, 0.16), (0.94, 0.72, 0.28), (1.0, 0.90, 0.58),
        scale=28.0, bump_strength=0.16, aniso_stretch=(2.0, 2.0, 2.0)
    )
    mat_cyan = make_emissive_mat("Cockpit_CyanGlow", (0.05, 0.85, 1.0), (0.05, 0.85, 1.0), strength=2.25)
    mat_amber = make_emissive_mat("Cockpit_AmberGlow", (1.0, 0.45, 0.08), (1.0, 0.45, 0.08), strength=2.3)

    root = bpy.data.objects.new("sub_cockpit_frame", None)
    bpy.context.collection.objects.link(root)

    ti_parts = []
    brass_parts = []
    glow_parts = []

    # Coordinate convention in Blender:
    # Pilot eye at (0, 0, 0), looking along +Y (which exports to -Z in glTF!).
    # So forward window sits at y = +0.48 m, left = -X, right = +X, up = +Z!
    # Wait: Blender Y+ -> glTF Z-! Let's verify:
    # Standard glTF export_yup=True maps Blender (X, Y, Z) -> glTF (X, Z, -Y)!
    # Yes! So in Blender, forward (-Z in Three.js) is +Y! Right (+X) is +X! Up (+Y) is +Z!

    # A. Curved Main Lower Instrument Console Desk (arcs gently at y=+0.45..0.52, z=-0.22..-0.14)
    # Kept slim & ergonomic so >82% of central viewport (z in [-0.14, +0.26], x in [-0.36, +0.36]) is 100% OPEN!
    desk_pts = []
    desk_rad = []
    for i in range(17):
        u = i / 16.0
        ang = math.radians(-48.0 + u * 96.0)  # wide panoramic arc
        r_arc = 0.50
        px = math.sin(ang) * r_arc
        py = math.cos(ang) * r_arc
        pz = -0.185 - 0.015 * math.cos(ang * 1.4)
        desk_pts.append((px, py, pz))
        # Slimmer at center, thicker armored shoulders at edges
        rx = 0.052 + 0.018 * abs(u - 0.5) * 2.0
        rz = 0.022 + 0.008 * abs(u - 0.5) * 2.0
        desk_rad.append((rx, rz))
    bm_desk = build_tube_bm(desk_pts, desk_rad, segs=10)
    desk_obj = create_mesh_obj("ConsoleArcDeck", bm_desk, mat_ti)
    add_hard_surface_bevel(desk_obj, 0.0028, 2)
    ti_parts.append(desk_obj)

    # Lower structural titanium keel lip under console deck
    keel_pts = [(p[0] * 0.96, p[1] * 0.96, p[2] - 0.036) for p in desk_pts]
    bm_keel = build_tube_bm(keel_pts, [(0.028, 0.014)] * len(keel_pts), segs=8)
    ti_parts.append(create_mesh_obj("ConsoleKeel", bm_keel, mat_ti))

    # 3 Sculpted Instrument Housing Mount Bays on the Console Deck:
    # Left (-0.19, 0.455, -0.178), Center (0.0, 0.485, -0.175), Right (+0.19, 0.455, -0.178)
    bay_specs = [
        ("LeftBay", (-0.19, 0.458, -0.172), (0.095, 0.098, 0.024), math.radians(-20)),
        ("CenterBay", (0.0, 0.492, -0.170), (0.115, 0.115, 0.026), 0.0),
        ("RightBay", (0.19, 0.458, -0.172), (0.095, 0.098, 0.024), math.radians(20)),
    ]
    for bname, loc, dims, rotz in bay_specs:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=dims, verts=bm.verts)
        for v in bm.verts:
            if v.co.z > 0:
                v.co.x *= 0.88
                v.co.y *= 0.88
        bay = create_mesh_obj(bname, bm, mat_ti, location=loc, rotation=(math.radians(-12), 0, rotz))
        add_hard_surface_bevel(bay, 0.004, 2)
        ti_parts.append(bay)

        # Brass bezel trim around each instrument bay
        bm2 = bmesh.new()
        bmesh.ops.create_cone(
            bm2, cap_ends=True, cap_tris=False, segments=16,
            radius1=dims[0] * 0.52, radius2=dims[0] * 0.48, depth=0.009
        )
        bezel = create_mesh_obj(f"{bname}_BrassBezel", bm2, mat_brass,
                                location=(loc[0], loc[1], loc[2] + 0.013),
                                rotation=(math.radians(-12), 0, rotz))
        add_hard_surface_bevel(bezel, 0.0018, 2)
        brass_parts.append(bezel)

    # B. Thin Sculpted Overhead Spherical Pressure-Hull Arch (leaves center 100% open!)
    top_pts = []
    for i in range(19):
        u = i / 18.0
        ang = math.radians(-52.0 + u * 104.0)
        r_top = 0.51
        px = math.sin(ang) * r_top
        py = math.cos(ang) * r_top
        pz = 0.255 + 0.032 * math.cos(ang * 1.6)
        top_pts.append((px, py, pz))
    bm_top = build_tube_bm(top_pts, [(0.015, 0.012)] * len(top_pts), segs=10)
    top_arch = create_mesh_obj("OverheadPressureArch", bm_top, mat_ti)
    add_hard_surface_bevel(top_arch, 0.002, 2)
    ti_parts.append(top_arch)

    # Secondary thin outer titanium reinforcement rib above overhead arch
    top_rib_pts = [(p[0] * 1.03, p[1] * 1.03 + 0.014, p[2] + 0.018) for p in top_pts[2:-2]]
    bm_trib = build_tube_bm(top_rib_pts, [(0.008, 0.007)] * len(top_rib_pts), segs=8)
    ti_parts.append(create_mesh_obj("OverheadOuterRib", bm_trib, mat_ti))

    # C. Left & Right Curved A-Pillar Pressure Struts (at +/-41° so they frame the viewport handsomely while keeping >82% open!)
    for side in (-1.0, 1.0):
        pillar_pts = []
        pillar_rads = []
        for i in range(13):
            u = i / 12.0
            ang_x = math.radians(side * (40.5 + 3.8 * math.sin(u * math.pi)))
            pz = -0.185 + u * 0.440
            r_p = 0.502 - 0.012 * math.sin(u * math.pi)
            px = math.sin(ang_x) * r_p
            py = math.cos(ang_x) * r_p
            pillar_pts.append((px, py, pz))
            w = 0.015 if 0.2 < u < 0.8 else 0.021
            pillar_rads.append((w, 0.014))
        bm_p = build_tube_bm(pillar_pts, pillar_rads, segs=8)
        p_obj = create_mesh_obj(f"SidePillar_{side:+.0f}", bm_p, mat_ti)
        add_hard_surface_bevel(p_obj, 0.002, 2)
        ti_parts.append(p_obj)

        # Heavy Aerospace Brass Pressure Coupling Rings along A-pillars
        for frac in (0.14, 0.40, 0.66, 0.88):
            idx = int(frac * (len(pillar_pts) - 1))
            pt = pillar_pts[idx]
            bm_c = bmesh.new()
            bmesh.ops.create_cone(bm_c, cap_ends=True, cap_tris=False, segments=12,
                                  radius1=0.022, radius2=0.022, depth=0.016)
            clamp = create_mesh_obj(f"BrassClamp_{side:+.0f}_{frac:.2f}", bm_c, mat_brass,
                                    location=pt, rotation=(math.radians(8), math.radians(side * -16), 0))
            add_hard_surface_bevel(clamp, 0.002, 2)
            brass_parts.append(clamp)

        # Dual miniature analog brass pressure gauges solidly bracketed DIRECTLY onto the A-pillar!
        for gi, (frac, gr) in enumerate([(0.24, 0.021), (0.37, 0.016)]):
            idx = int(frac * (len(pillar_pts) - 1))
            px0, py0, pz0 = pillar_pts[idx]
            gx = px0 - side * 0.026
            gy = py0 - 0.012
            gz = pz0

            # Solid titanium mounting arm welding the gauge to the A-pillar (ZERO floating gap!)
            bm_arm = build_tube_bm([(px0, py0, pz0), (gx, gy, gz)], [(0.007, 0.007), (0.006, 0.006)], segs=8)
            ti_parts.append(create_mesh_obj(f"GaugeBracket_{side:+.0f}_{gi}", bm_arm, mat_ti))

            bm_g = bmesh.new()
            bmesh.ops.create_cone(
                bm_g, cap_ends=True, cap_tris=False, segments=16,
                radius1=gr, radius2=gr * 0.90, depth=0.014,
                matrix=Matrix.Rotation(math.radians(90), 4, "X")
            )
            gauge = create_mesh_obj(f"BrassGauge_{side:+.0f}_{gi}", bm_g, mat_brass,
                                    location=(gx, gy, gz), rotation=(0, 0, math.radians(side * 38)))
            add_hard_surface_bevel(gauge, 0.0018, 2)
            brass_parts.append(gauge)

            # Recessed luminous dial face pointing inward toward pilot
            bm_d = bmesh.new()
            bmesh.ops.create_cone(
                bm_d, cap_ends=True, cap_tris=False, segments=14,
                radius1=gr * 0.66, radius2=gr * 0.66, depth=0.003,
                matrix=Matrix.Rotation(math.radians(90), 4, "X")
            )
            glow_parts.append(create_mesh_obj(
                f"GaugeDial_{side:+.0f}_{gi}", bm_d, mat_cyan if gi == 0 else mat_amber,
                location=(gx - side * 0.0045, gy - 0.0065, gz),
                rotation=(0, 0, math.radians(side * 38))
            ))

    # D. Aviation Brass Rivet Array along Console Rim & Overhead Arch
    for i in range(13):
        ang = math.radians(-42.0 + i * 7.0)
        rx = math.sin(ang) * 0.452
        ry = math.cos(ang) * 0.452
        bm_r = bmesh.new()
        bmesh.ops.create_icosphere(bm_r, subdivisions=1, radius=0.0042)
        brass_parts.append(create_mesh_obj(f"DeckRivet_{i}", bm_r, mat_brass, location=(rx, ry, -0.165)))

    for i in range(11):
        ang = math.radians(-40.0 + i * 8.0)
        rx = math.sin(ang) * 0.495
        ry = math.cos(ang) * 0.495
        rz = 0.255 + 0.030 * math.cos(ang * 1.6)
        bm_r = bmesh.new()
        bmesh.ops.create_icosphere(bm_r, subdivisions=1, radius=0.0040)
        brass_parts.append(create_mesh_obj(f"ArchRivet_{i}", bm_r, mat_brass, location=(rx, ry, rz)))

    # E. Slim Luminous Cyan Telemetry Accent Strips + Overhead Compass Beacon
    for side in (-1.0, 1.0):
        strip_pts = []
        for k in range(6):
            u = k / 5.0
            ang = math.radians(side * (16.0 + u * 26.0))
            strip_pts.append((math.sin(ang) * 0.456, math.cos(ang) * 0.456, -0.158))
        bm_s = build_tube_bm(strip_pts, [(0.0028, 0.0022)] * 6, segs=6)
        glow_parts.append(create_mesh_obj(f"ConsoleGlowStrip_{side:+.0f}", bm_s, mat_cyan))

    # Overhead dive-heading amber/cyan center compass housing
    bm_comp = bmesh.new()
    bmesh.ops.create_cube(bm_comp, size=1.0)
    bmesh.ops.scale(bm_comp, vec=(0.095, 0.032, 0.022), verts=bm_comp.verts)
    comp_box = create_mesh_obj("OverheadCompassPod", bm_comp, mat_brass, location=(0.0, 0.502, 0.278))
    add_hard_surface_bevel(comp_box, 0.003, 2)
    brass_parts.append(comp_box)

    bm_cb = bmesh.new()
    bmesh.ops.create_cube(bm_cb, size=1.0)
    bmesh.ops.scale(bm_cb, vec=(0.068, 0.006, 0.007), verts=bm_cb.verts)
    glow_parts.append(create_mesh_obj("OverheadCompassBar", bm_cb, mat_cyan, location=(0.0, 0.484, 0.278)))

    obj_ti = join_parts(ti_parts, "Cockpit_Titanium")
    obj_brass = join_parts(brass_parts, "Cockpit_AeroBrass")
    obj_glow = join_parts(glow_parts, "Cockpit_Indicators")
    obj_ti.parent = root
    obj_brass.parent = root
    obj_glow.parent = root

    bake_material_group(obj_ti, "cockpit_ti", 1024, 512, ao_strength=0.44, out_metallic=0.86, out_roughness=0.25, norm_strength=0.55)
    bake_material_group(obj_brass, "cockpit_brass", 512, 512, ao_strength=0.36, out_metallic=0.88, out_roughness=0.24, norm_strength=0.48)
    ensure_smart_uv(obj_glow)

    return export_glb("sub_cockpit_frame.glb", jpeg_quality=82)


# ==============================================================================
# 2. THROTTLE_LEVER.GLB — ARTICULATED 3-NOTCH AEROSPACE THRUST LEVER
# ==============================================================================
def build_throttle_lever():
    print("\n=== [2/8] Sculpting & Baking throttle_lever.glb ===")
    reset_scene(samples=24)

    mat_ti = make_brushed_metal_src("Src_LeverTi", (0.36, 0.42, 0.50), (0.64, 0.72, 0.80), (0.88, 0.94, 1.0), scale=42.0, bump_strength=0.14)
    mat_brass = make_brushed_metal_src("Src_LeverBrass", (0.68, 0.46, 0.16), (0.96, 0.74, 0.28), (1.0, 0.92, 0.62), scale=36.0, bump_strength=0.15)
    mat_cyan = make_emissive_mat("Lever_CyanLED", (0.05, 0.88, 1.0), (0.05, 0.88, 1.0), strength=2.3)
    mat_amber = make_emissive_mat("Lever_AmberNotch", (1.0, 0.48, 0.08), (1.0, 0.48, 0.08), strength=2.2)

    root = bpy.data.objects.new("throttle_lever", None)
    bpy.context.collection.objects.link(root)

    # Static Slotted Quadrant Base
    base_ti = []
    base_brass = []
    base_glow = []

    # Heavy chamfered base housing with dual quadrant track walls
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(0.074, 0.118, 0.022), verts=bm.verts)
    b_plate = create_mesh_obj("QuadrantBase", bm, mat_ti, location=(0, 0, 0.011))
    add_hard_surface_bevel(b_plate, 0.003, 2)
    base_ti.append(b_plate)

    # Twin arched quadrant rails framing the lever travel slot
    for sx in (-0.024, 0.024):
        arc_pts = []
        for k in range(11):
            a = math.radians(-42.0 + k * 8.4)
            arc_pts.append((sx, math.sin(a) * 0.048, 0.016 + math.cos(a) * 0.032))
        bm_a = build_tube_bm(arc_pts, [(0.006, 0.008)] * 11, segs=8)
        rail = create_mesh_obj(f"QuadRail_{sx:+.3f}", bm_a, mat_ti)
        add_hard_surface_bevel(rail, 0.0014, 2)
        base_ti.append(rail)

    # 3 Brass detent pins + 3 glowing notch pips along right side (0 kn / 4 kn / 8 kn)
    for ni, ang_deg in enumerate((-26.0, 0.0, 26.0)):
        a = math.radians(ang_deg)
        py = math.sin(a) * 0.048
        pz = 0.018 + math.cos(a) * 0.035
        bm_pin = bmesh.new()
        bmesh.ops.create_cone(bm_pin, cap_ends=True, cap_tris=False, segments=10, radius1=0.004, radius2=0.004, depth=0.012)
        base_brass.append(create_mesh_obj(f"DetentPin_{ni}", bm_pin, mat_brass, location=(-0.031, py, pz), rotation=(0, math.radians(90), 0)))

        bm_led = bmesh.new()
        bmesh.ops.create_cube(bm_led, size=1.0)
        bmesh.ops.scale(bm_led, vec=(0.005, 0.010, 0.004), verts=bm_led.verts)
        base_glow.append(create_mesh_obj(f"NotchLED_{ni}", bm_led, mat_cyan if ni < 2 else mat_amber, location=(0.031, py, pz)))

    # Corner brass mounting bolts
    for bx in (-0.030, 0.030):
        for by in (-0.048, 0.048):
            bm_b = bmesh.new()
            bmesh.ops.create_cone(bm_b, cap_ends=True, cap_tris=False, segments=6, radius1=0.0048, radius2=0.0048, depth=0.006)
            base_brass.append(create_mesh_obj(f"Bolt_{bx:.2f}_{by:.2f}", bm_b, mat_brass, location=(bx, by, 0.024)))

    # Articulated Lever Arm (`lever_arm` rotates around X axis in Three.js!)
    arm_pivot = bpy.data.objects.new("lever_arm", None)
    bpy.context.collection.objects.link(arm_pivot)
    arm_pivot.location = (0, 0, 0.022)
    arm_pivot.parent = root

    arm_ti = []
    arm_brass = []
    arm_glow = []

    # Brass pivot axle drum
    bm_ax = bmesh.new()
    bmesh.ops.create_cone(bm_ax, cap_ends=True, cap_tris=False, segments=16, radius1=0.013, radius2=0.013, depth=0.044,
                          matrix=Matrix.Rotation(math.radians(90), 4, "Y"))
    axle = create_mesh_obj("LeverAxle", bm_ax, mat_brass, location=(0, 0, 0))
    add_hard_surface_bevel(axle, 0.0018, 2)
    arm_brass.append(axle)

    # Twin brushed titanium struts rising to ergonomic T-handle
    for sx in (-0.011, 0.011):
        bm_st = bmesh.new()
        bmesh.ops.create_cube(bm_st, size=1.0)
        bmesh.ops.scale(bm_st, vec=(0.007, 0.014, 0.078), verts=bm_st.verts)
        strut = create_mesh_obj(f"LeverStrut_{sx:+.3f}", bm_st, mat_ti, location=(sx, 0, 0.042))
        add_hard_surface_bevel(strut, 0.0015, 2)
        arm_ti.append(strut)

    # Ergonomic Contoured Aviation T-Grip Handle (knurled titanium body + brass endcaps + top cyan thrust bar)
    bm_gr = bmesh.new()
    bmesh.ops.create_cone(bm_gr, cap_ends=True, cap_tris=False, segments=18, radius1=0.0155, radius2=0.0155, depth=0.068,
                          matrix=Matrix.Rotation(math.radians(90), 4, "Y"))
    grip = create_mesh_obj("LeverGrip", bm_gr, mat_ti, location=(0, 0, 0.084))
    add_hard_surface_bevel(grip, 0.0025, 2)
    arm_ti.append(grip)

    for ex in (-0.036, 0.036):
        bm_ec = bmesh.new()
        bmesh.ops.create_cone(bm_ec, cap_ends=True, cap_tris=False, segments=16, radius1=0.0168, radius2=0.0135, depth=0.010,
                              matrix=Matrix.Rotation(math.radians(90 if ex > 0 else -90), 4, "Y"))
        cap = create_mesh_obj(f"GripCap_{ex:+.3f}", bm_ec, mat_brass, location=(ex, 0, 0.084))
        add_hard_surface_bevel(cap, 0.0016, 2)
        arm_brass.append(cap)

    # Forward trigger guard lip + glowing cyan status crest on grip top
    bm_gl = bmesh.new()
    bmesh.ops.create_cube(bm_gl, size=1.0)
    bmesh.ops.scale(bm_gl, vec=(0.044, 0.007, 0.005), verts=bm_gl.verts)
    arm_glow.append(create_mesh_obj("GripThrustLight", bm_gl, mat_cyan, location=(0, 0, 0.099)))

    obj_bti = join_parts(base_ti, "Throttle_BaseTi")
    obj_bbr = join_parts(base_brass, "Throttle_BaseBrass")
    obj_bgl = join_parts(base_glow, "Throttle_BaseGlow")
    obj_bti.parent = root
    obj_bbr.parent = root
    obj_bgl.parent = root

    obj_ati = join_parts(arm_ti, "Throttle_ArmTi")
    obj_abr = join_parts(arm_brass, "Throttle_ArmBrass")
    obj_agl = join_parts(arm_glow, "Throttle_ArmGlow")
    obj_ati.parent = arm_pivot
    obj_abr.parent = arm_pivot
    obj_agl.parent = arm_pivot

    bake_material_group(obj_bti, "thr_bti", 512, 512, 0.40, 0.86, 0.25, 0.50)
    bake_material_group(obj_bbr, "thr_bbr", 512, 256, 0.35, 0.88, 0.24, 0.45)
    bake_material_group(obj_ati, "thr_ati", 512, 512, 0.38, 0.86, 0.24, 0.48)
    bake_material_group(obj_abr, "thr_abr", 512, 256, 0.34, 0.88, 0.24, 0.44)
    ensure_smart_uv(obj_bgl)
    ensure_smart_uv(obj_agl)

    return export_glb("throttle_lever.glb", jpeg_quality=82)


# ==============================================================================
# 3. SONAR_ORB.GLB — ROTATING HOLOGRAPHIC DEEP-SEA SONAR GYRO ORB
# ==============================================================================
def build_sonar_orb():
    print("\n=== [3/8] Sculpting & Baking sonar_orb.glb ===")
    reset_scene(samples=24)

    mat_ti = make_brushed_metal_src("Src_SonarTi", (0.34, 0.40, 0.48), (0.62, 0.70, 0.78), (0.86, 0.92, 0.98), scale=40.0, bump_strength=0.14)
    mat_brass = make_brushed_metal_src("Src_SonarBrass", (0.68, 0.46, 0.16), (0.96, 0.76, 0.30), (1.0, 0.92, 0.62), scale=34.0, bump_strength=0.15)
    mat_cyan = make_emissive_mat("Sonar_CoreCyan", (0.05, 0.88, 1.0), (0.05, 0.90, 1.0), strength=2.45)
    mat_teal = make_emissive_mat("Sonar_RingTeal", (0.08, 0.95, 0.78), (0.08, 0.95, 0.78), strength=2.15)

    root = bpy.data.objects.new("sonar_orb", None)
    bpy.context.collection.objects.link(root)

    # Base Pedestal + 3 Sculpted Cradle Prongs
    base_ti = []
    base_brass = []
    base_glow = []

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=24, radius1=0.052, radius2=0.044, depth=0.018,
                          matrix=Matrix.Translation((0, 0, 0.009)))
    ped = create_mesh_obj("SonarPedestal", bm, mat_ti)
    add_hard_surface_bevel(ped, 0.002, 2)
    base_ti.append(ped)

    # Brass graduated azimuth collar ring
    ring_pts = [(math.cos(i * math.tau / 28) * 0.047, math.sin(i * math.tau / 28) * 0.047, 0.019) for i in range(29)]
    bm_rg = build_tube_bm(ring_pts, [(0.0045, 0.0045)] * 29, segs=8, cap_start=False, cap_end=False)
    base_brass.append(create_mesh_obj("AzimuthCollar", bm_rg, mat_brass))

    # 3 Curved Titanium+Brass Emitter Pylons cradling the gyro sphere
    for i in range(3):
        a = i * (math.tau / 3.0) + math.pi / 6.0
        ca, sa = math.cos(a), math.sin(a)
        p_pts = [
            (ca * 0.044, sa * 0.044, 0.016),
            (ca * 0.050, sa * 0.050, 0.040),
            (ca * 0.044, sa * 0.044, 0.062),
        ]
        bm_p = build_tube_bm(p_pts, [(0.006, 0.005), (0.005, 0.0045), (0.004, 0.004)], segs=8)
        pyl = create_mesh_obj(f"CradlePylon_{i}", bm_p, mat_ti)
        add_hard_surface_bevel(pyl, 0.0012, 2)
        base_ti.append(pyl)

        bm_tip = bmesh.new()
        bmesh.ops.create_icosphere(bm_tip, subdivisions=1, radius=0.0055)
        base_brass.append(create_mesh_obj(f"PylonTip_{i}", bm_tip, mat_brass, location=(ca * 0.043, sa * 0.043, 0.064)))

    # Glowing base projector ring
    glow_pts = [(math.cos(i * math.tau / 24) * 0.036, math.sin(i * math.tau / 24) * 0.036, 0.020) for i in range(25)]
    bm_gl = build_tube_bm(glow_pts, [(0.0022, 0.0022)] * 25, segs=6, cap_start=False, cap_end=False)
    base_glow.append(create_mesh_obj("BaseRadarGlow", bm_gl, mat_teal))

    # Outer Gimbal Ring (`gyro_outer`)
    gyro_outer = bpy.data.objects.new("gyro_outer", None)
    bpy.context.collection.objects.link(gyro_outer)
    gyro_outer.location = (0, 0, 0.064)
    gyro_outer.parent = root

    o_pts = [(math.cos(i * math.tau / 32) * 0.039, 0.0, math.sin(i * math.tau / 32) * 0.039) for i in range(33)]
    bm_o = build_tube_bm(o_pts, [(0.0036, 0.0028)] * 33, segs=8, cap_start=False, cap_end=False)
    obj_outer_ring = create_mesh_obj("OuterGimbalBrass", bm_o, mat_brass)
    obj_outer_ring.parent = gyro_outer

    # Inner Gimbal Ring + Glowing Sonar Core (`gyro_inner`)
    gyro_inner = bpy.data.objects.new("gyro_inner", None)
    bpy.context.collection.objects.link(gyro_inner)
    gyro_inner.location = (0, 0, 0.064)
    gyro_inner.parent = root

    i_pts = [(0.0, math.cos(i * math.tau / 28) * 0.031, math.sin(i * math.tau / 28) * 0.031) for i in range(29)]
    bm_i = build_tube_bm(i_pts, [(0.0028, 0.0024)] * 29, segs=8, cap_start=False, cap_end=False)
    obj_inner_ring = create_mesh_obj("InnerGimbalTi", bm_i, mat_ti)
    obj_inner_ring.parent = gyro_inner

    # Faceted glowing sonar core crystal + equatorial luminous pulse band
    bm_core = bmesh.new()
    bmesh.ops.create_icosphere(bm_core, subdivisions=2, radius=0.021)
    obj_core = create_mesh_obj("SonarCrystalCore", bm_core, mat_cyan, smooth=False)
    obj_core.parent = gyro_inner

    eq_pts = [(math.cos(i * math.tau / 24) * 0.025, math.sin(i * math.tau / 24) * 0.025, 0.0) for i in range(25)]
    bm_eq = build_tube_bm(eq_pts, [(0.0020, 0.0020)] * 25, segs=6, cap_start=False, cap_end=False)
    obj_eq = create_mesh_obj("SonarCoreBand", bm_eq, mat_teal)
    obj_eq.parent = gyro_inner

    obj_bti = join_parts(base_ti, "Sonar_BaseTi")
    obj_bbr = join_parts(base_brass, "Sonar_BaseBrass")
    obj_bgl = join_parts(base_glow, "Sonar_BaseGlow")
    obj_bti.parent = root
    obj_bbr.parent = root
    obj_bgl.parent = root

    bake_material_group(obj_bti, "sonar_bti", 512, 512, 0.40, 0.86, 0.25, 0.48)
    bake_material_group(obj_bbr, "sonar_bbr", 512, 256, 0.35, 0.88, 0.24, 0.45)
    bake_material_group(obj_outer_ring, "sonar_outer", 512, 256, 0.32, 0.88, 0.24, 0.42)
    bake_material_group(obj_inner_ring, "sonar_inner", 512, 256, 0.32, 0.86, 0.25, 0.42)
    ensure_smart_uv(obj_bgl)
    ensure_smart_uv(obj_core)
    ensure_smart_uv(obj_eq)

    return export_glb("sonar_orb.glb", jpeg_quality=82)


# ==============================================================================
# 4. SCANNER_HANDLE.GLB — BIO-SCANNER TRIGGER GRIP & COLLIMATING EMITTER
# ==============================================================================
def build_scanner_handle():
    print("\n=== [4/8] Sculpting & Baking scanner_handle.glb ===")
    reset_scene(samples=24)

    mat_ti = make_brushed_metal_src("Src_ScanTi", (0.35, 0.41, 0.49), (0.64, 0.72, 0.80), (0.88, 0.94, 1.0), scale=40.0, bump_strength=0.14)
    mat_brass = make_brushed_metal_src("Src_ScanBrass", (0.68, 0.46, 0.16), (0.96, 0.76, 0.30), (1.0, 0.92, 0.62), scale=34.0, bump_strength=0.15)
    mat_cyan = make_emissive_mat("Scan_EmitterCyan", (0.05, 0.88, 1.0), (0.05, 0.88, 1.0), strength=2.35)
    mat_gold = make_emissive_mat("Scan_TriggerAmber", (1.0, 0.56, 0.12), (1.0, 0.52, 0.10), strength=2.25)

    root = bpy.data.objects.new("scanner_handle", None)
    bpy.context.collection.objects.link(root)

    base_ti = []
    base_brass = []

    # Swivel Turret Dock Base
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=20, radius1=0.044, radius2=0.036, depth=0.020,
                          matrix=Matrix.Translation((0, 0, 0.010)))
    dock = create_mesh_obj("ScannerDock", bm, mat_ti)
    add_hard_surface_bevel(dock, 0.002, 2)
    base_ti.append(dock)

    bm_br = bmesh.new()
    bmesh.ops.create_cone(bm_br, cap_ends=True, cap_tris=False, segments=16, radius1=0.026, radius2=0.024, depth=0.018,
                          matrix=Matrix.Translation((0, 0, 0.026)))
    joint = create_mesh_obj("BrassSwivelBall", bm_br, mat_brass)
    add_hard_surface_bevel(joint, 0.002, 2)
    base_brass.append(joint)

    # Articulated Scanner Emitter Head (`emitter_head` aims toward locked sea creature!)
    head = bpy.data.objects.new("emitter_head", None)
    bpy.context.collection.objects.link(head)
    head.location = (0, 0, 0.038)
    head.parent = root

    h_ti = []
    h_brass = []
    h_glow = []

    # Ergonomic swept pistol-style control stick + top scanner barrel pointing forward (+Y in Blender -> -Z in glTF!)
    grip_pts = [
        (0, -0.010, 0.000),
        (0, -0.018, 0.024),
        (0, -0.014, 0.052),
        (0, -0.004, 0.070),
    ]
    bm_g = build_tube_bm(grip_pts, [(0.014, 0.017), (0.013, 0.016), (0.014, 0.017), (0.016, 0.019)], segs=12)
    grip = create_mesh_obj("ScannerGrip", bm_g, mat_ti)
    add_hard_surface_bevel(grip, 0.0018, 2)
    h_ti.append(grip)

    # Main upper armored scanner barrel housing along +Y (forward)
    bm_b = bmesh.new()
    bmesh.ops.create_cube(bm_b, size=1.0)
    bmesh.ops.scale(bm_b, vec=(0.038, 0.092, 0.030), verts=bm_b.verts)
    for v in bm_b.verts:
        if v.co.y > 0:
            v.co.x *= 0.78
            v.co.z *= 0.80
    barrel = create_mesh_obj("ScannerBarrelBody", bm_b, mat_ti, location=(0, 0.024, 0.072))
    add_hard_surface_bevel(barrel, 0.003, 2)
    h_ti.append(barrel)

    # Dual lateral collimating tuning fins flanking the emitter lens
    for sx in (-0.021, 0.021):
        bm_f = bmesh.new()
        bmesh.ops.create_cube(bm_f, size=1.0)
        bmesh.ops.scale(bm_f, vec=(0.006, 0.068, 0.014), verts=bm_f.verts)
        fin = create_mesh_obj(f"CollimatorFin_{sx:+.3f}", bm_f, mat_brass, location=(sx, 0.044, 0.072))
        add_hard_surface_bevel(fin, 0.0012, 2)
        h_brass.append(fin)

    # Brass focusing aperture ring at front muzzle (+Y)
    bm_ap = bmesh.new()
    bmesh.ops.create_cone(bm_ap, cap_ends=True, cap_tris=False, segments=16, radius1=0.016, radius2=0.018, depth=0.018,
                          matrix=Matrix.Rotation(math.radians(-90), 4, "X"))
    ap = create_mesh_obj("EmitterNozzle", bm_ap, mat_brass, location=(0, 0.076, 0.072))
    add_hard_surface_bevel(ap, 0.0016, 2)
    h_brass.append(ap)

    # Ergonomic amber-brass thumb trigger
    bm_tr = bmesh.new()
    bmesh.ops.create_cube(bm_tr, size=1.0)
    bmesh.ops.scale(bm_tr, vec=(0.010, 0.014, 0.022), verts=bm_tr.verts)
    h_glow.append(create_mesh_obj("ScannerTrigger", bm_tr, mat_gold, location=(0, 0.004, 0.044), rotation=(math.radians(18), 0, 0)))

    # Glowing cyan focusing lens core + dorsal charge strip
    bm_ln = bmesh.new()
    bmesh.ops.create_cone(bm_ln, cap_ends=True, cap_tris=False, segments=16, radius1=0.012, radius2=0.012, depth=0.005,
                          matrix=Matrix.Rotation(math.radians(-90), 4, "X"))
    h_glow.append(create_mesh_obj("EmitterLensCore", bm_ln, mat_cyan, location=(0, 0.085, 0.072)))

    bm_cs = bmesh.new()
    bmesh.ops.create_cube(bm_cs, size=1.0)
    bmesh.ops.scale(bm_cs, vec=(0.010, 0.056, 0.005), verts=bm_cs.verts)
    h_glow.append(create_mesh_obj("DorsalChargeBar", bm_cs, mat_cyan, location=(0, 0.022, 0.088)))

    obj_bti = join_parts(base_ti, "Scanner_BaseTi")
    obj_bbr = join_parts(base_brass, "Scanner_BaseBrass")
    obj_bti.parent = root
    obj_bbr.parent = root

    obj_hti = join_parts(h_ti, "Scanner_HeadTi")
    obj_hbr = join_parts(h_brass, "Scanner_HeadBrass")
    obj_hgl = join_parts(h_glow, "Scanner_HeadGlow")
    obj_hti.parent = head
    obj_hbr.parent = head
    obj_hgl.parent = head

    bake_material_group(obj_bti, "scn_bti", 512, 256, 0.38, 0.86, 0.25, 0.45)
    bake_material_group(obj_bbr, "scn_bbr", 512, 256, 0.34, 0.88, 0.24, 0.42)
    bake_material_group(obj_hti, "scn_hti", 512, 512, 0.38, 0.86, 0.25, 0.48)
    bake_material_group(obj_hbr, "scn_hbr", 512, 256, 0.34, 0.88, 0.24, 0.44)
    ensure_smart_uv(obj_hgl)

    return export_glb("scanner_handle.glb", jpeg_quality=82)


# ==============================================================================
# 5. ABYSSAL_VENT_TERRAIN.GLB — OPEN-TOP BASALT CANYON & HYDROTHERMAL CHIMNEYS
# ==============================================================================
def build_abyssal_vent_terrain():
    print("\n=== [5/8] Sculpting & Baking abyssal_vent_terrain.glb ===")
    reset_scene(samples=24)
    rng = random.Random(3000)

    mat_rock = make_basalt_canyon_src("Src_AbyssalBasalt")
    mat_magma = make_emissive_mat("Vent_MoltenAmber", (1.0, 0.44, 0.06), (1.0, 0.42, 0.06), strength=2.45)
    mat_mineral = make_emissive_mat("Vent_CyanMineral", (0.05, 0.82, 0.96), (0.05, 0.82, 0.96), strength=2.05)

    root = bpy.data.objects.new("abyssal_vent_terrain", None)
    bpy.context.collection.objects.link(root)

    rock_parts = []
    glow_parts = []

    # Tileable canyon segment: Blender Y in [-12, +12] (length = 24 m -> Three.js Z in [-12, +12])
    # Central clear navigation trench x in [-4.5, +4.5], dramatic terraced basalt cliffs rising on both sides!
    # Open top (NO ceiling!) so OST optical view stays airy & non-claustrophobic.
    nx, ny = 34, 32
    W, L = 19.0, 24.0
    bm = bmesh.new()
    grid = []
    for iy in range(ny + 1):
        row = []
        v = iy / ny
        y = (v - 0.5) * L
        # Periodic along Y so 2 segments tile seamlessly!
        ang_y = v * math.tau
        for ix in range(nx + 1):
            u = ix / nx
            x = (u - 0.5) * W
            ax = abs(x)
            # Smooth floor in center (ax < 3.6), steep terraced basalt walls for ax > 3.8
            if ax < 3.4:
                h = -0.35 + 0.25 * math.sin(ang_y * 2.0 + x * 0.6)
            else:
                t_wall = min(1.0, (ax - 3.4) / 6.1)
                # Stepped volcanic basalt terraces
                terrace = math.floor(t_wall * 4.0) * 0.14 + (t_wall * 4.0 % 1.0) ** 1.6 * 0.14
                ridge = (
                    0.85 * math.sin(ang_y * 2.0 + ax * 0.7 + (0.0 if x > 0 else 1.7))
                    + 0.45 * math.cos(ang_y * 3.0 - ax * 1.1)
                )
                h = -0.25 + (t_wall ** 1.35 * 6.8 + terrace * 2.4 + ridge * t_wall)
            row.append(bm.verts.new((x, y, h)))
        grid.append(row)

    for iy in range(ny):
        for ix in range(nx):
            bm.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))

    canyon = create_mesh_obj("BasaltCanyonFloorWalls", bm, mat_rock, smooth=False)
    rock_parts.append(canyon)

    # Sculpted Hexagonal Basalt Columnar Clusters framing canyon shelves
    col_specs = [
        (-5.6, -7.5, 0.7, 3.8), (-6.8, -3.2, 1.3, 4.6), (-5.2, 2.4, 0.5, 3.4), (-6.4, 8.2, 1.1, 4.2),
        (5.4, -8.4, 0.8, 4.0), (6.5, -1.6, 1.2, 4.8), (5.3, 4.5, 0.6, 3.6), (6.8, 9.0, 1.4, 4.5),
    ]
    for ci, (cx, cy, cz, ch) in enumerate(col_specs):
        for sub in range(3):
            ox = cx + (sub - 1) * 0.72
            oy = cy + (rng.random() - 0.5) * 0.9
            sh = ch * (0.68 + 0.35 * (sub == 1))
            rad = 0.42 + rng.random() * 0.22
            bm_c = bmesh.new()
            bmesh.ops.create_cone(bm_c, cap_ends=True, cap_tris=False, segments=6,
                                  radius1=rad * 1.15, radius2=rad * 0.88, depth=sh,
                                  matrix=Matrix.Translation((0, 0, sh * 0.5)))
            col_obj = create_mesh_obj(f"BasaltColumn_{ci}_{sub}", bm_c, mat_rock,
                                      location=(ox, oy, cz),
                                      rotation=((rng.random() - 0.5) * 0.12, (rng.random() - 0.5) * 0.12, rng.random() * math.tau),
                                      smooth=False)
            rock_parts.append(col_obj)

    # 6 Iconic Tiered Hydrothermal "Black Smoker" Chimneys with Molten Amber Glow Cores!
    vent_specs = [
        (-3.6, -8.5, 2.6, 0.68),
        (3.5, -4.2, 3.1, 0.74),
        (-3.3, 1.2, 2.9, 0.70),
        (3.8, 5.6, 2.7, 0.66),
        (-2.9, 9.2, 2.3, 0.58),
        (2.8, -9.8, 2.2, 0.56),
    ]
    for vi, (vx, vy, vh, vr) in enumerate(vent_specs):
        # 4 organic volcanic mineral tiers per chimney
        z_cur = -0.30
        for tier in range(4):
            th = vh * (0.34 - tier * 0.04)
            r1 = vr * (1.0 - tier * 0.18)
            r2 = vr * (0.80 - tier * 0.16)
            bm_v = bmesh.new()
            bmesh.ops.create_cone(bm_v, cap_ends=True, cap_tris=False, segments=9,
                                  radius1=r1, radius2=r2, depth=th,
                                  matrix=Matrix.Translation((0, 0, z_cur + th * 0.5)))
            # Organic lumpy rock jitter
            for vtx in bm_v.verts:
                vtx.co.x += (rng.random() - 0.5) * 0.09
                vtx.co.y += (rng.random() - 0.5) * 0.09
            rock_parts.append(create_mesh_obj(f"VentChimney_{vi}_{tier}", bm_v, mat_rock,
                                              location=(vx, vy, 0.0), smooth=False))
            z_cur += th * 0.86

        # True HOLLOW volcanic caldera rim ring around chimney top so molten amber core glows deeply inside!
        bm_rim = bmesh.new()
        segs_r = 9
        r_out_b, r_out_t, r_in_t, r_in_b = vr * 0.42, vr * 0.34, vr * 0.20, vr * 0.16
        z0, z1, z_dep = z_cur - 0.18, z_cur + 0.18, z_cur - 0.12
        rb, rt_o, rt_i, rd = [], [], [], []
        for si in range(segs_r):
            a = si * (math.tau / segs_r)
            ca, sa = math.cos(a), math.sin(a)
            jag = 0.05 * math.sin(si * 2.3 + vi)
            rb.append(bm_rim.verts.new((vx + ca * r_out_b, vy + sa * r_out_b, z0)))
            rt_o.append(bm_rim.verts.new((vx + ca * r_out_t, vy + sa * r_out_t, z1 + jag)))
            rt_i.append(bm_rim.verts.new((vx + ca * r_in_t, vy + sa * r_in_t, z1 + jag * 0.7)))
            rd.append(bm_rim.verts.new((vx + ca * r_in_b, vy + sa * r_in_b, z_dep)))
        for si in range(segs_r):
            sn = (si + 1) % segs_r
            bm_rim.faces.new((rb[si], rt_o[si], rt_o[sn], rb[sn]))
            bm_rim.faces.new((rt_o[si], rt_i[si], rt_i[sn], rt_o[sn]))
            bm_rim.faces.new((rt_i[si], rd[si], rd[sn], rt_i[sn]))
        bm_rim.faces.new(tuple(rd))
        rock_parts.append(create_mesh_obj(f"VentCalderaRim_{vi}", bm_rim, mat_rock, smooth=False))

        # Deeply recessed molten amber magma throat tucked INSIDE the hollow basalt caldera!
        bm_g = bmesh.new()
        bmesh.ops.create_cone(bm_g, cap_ends=True, cap_tris=False, segments=9,
                              radius1=vr * 0.17, radius2=vr * 0.19, depth=0.14,
                              matrix=Matrix.Translation((vx, vy, z_cur - 0.03)))
        glow_parts.append(create_mesh_obj(f"VentCoreGlow_{vi}", bm_g, mat_magma))

        # Fine jagged glowing mineral/magma fissures embedded along chimney flank
        for fi in range(2):
            ang = fi * math.pi + vi * 0.8 + 0.5
            fx = vx + math.cos(ang) * (vr * 0.50)
            fy = vy + math.sin(ang) * (vr * 0.50)
            bm_f = bmesh.new()
            bmesh.ops.create_cube(bm_f, size=1.0)
            bmesh.ops.scale(bm_f, vec=(0.045, 0.09, vh * 0.36), verts=bm_f.verts)
            glow_parts.append(create_mesh_obj(
                f"VentFissure_{vi}_{fi}", bm_f, mat_magma if fi == 0 else mat_mineral,
                location=(fx, fy, vh * 0.34), rotation=(0.12, -0.1, ang)
            ))

    # Narrow jagged tectonic magma crack vein along canyon floor (recessed, subtle & dramatic!)
    crack_pts = [(math.sin(i * 0.7) * 0.95, -11.4 + i * 1.63, -0.26) for i in range(15)]
    bm_cr = build_tube_bm(crack_pts, [(0.055, 0.022)] * 15, segs=6)
    glow_parts.append(create_mesh_obj("AbyssalFaultGlow", bm_cr, mat_magma))

    obj_rock = join_parts(rock_parts, "Canyon_BasaltRock")
    obj_glow = join_parts(glow_parts, "Canyon_ThermalGlow")
    obj_rock.parent = root
    obj_glow.parent = root

    # Bake crisp low-linear dark basalt PBR (Metallic=0.0, Roughness=0.84, strong normal relief)
    bake_material_group(
        obj_rock, "canyon_basalt", 1024, 512, ao_strength=0.62,
        out_metallic=0.0, out_roughness=0.84, norm_strength=1.15,
        brightness_gain=1.0, brightness_bias=0.004
    )
    ensure_smart_uv(obj_glow)

    return export_glb("abyssal_vent_terrain.glb", jpeg_quality=80)


# ==============================================================================
# 6. ABYSSAL_WHALE.GLB — STREAMLINED BIOLUMINESCENT ABYSSAL LEVIATHAN
# ==============================================================================
def build_abyssal_whale():
    print("\n=== [6/8] Sculpting & Baking abyssal_whale.glb ===")
    reset_scene(samples=24)

    mat_skin = make_bio_glaze_src(
        "Src_WhaleSkin", (0.03, 0.09, 0.20), (0.07, 0.20, 0.36), (0.14, 0.44, 0.62),
        noise_scale=1.6, bump_strength=0.18
    )
    mat_cyan = make_emissive_mat("Whale_BioCyan", (0.05, 0.85, 1.0), (0.05, 0.85, 1.0), strength=2.30)
    mat_amber = make_emissive_mat("Whale_BioAmber", (1.0, 0.48, 0.10), (1.0, 0.45, 0.08), strength=2.25)

    root = bpy.data.objects.new("abyssal_whale", None)
    bpy.context.collection.objects.link(root)

    body_parts = []
    glow_parts = []

    # Whale swims along +Y in Blender -> exports as -Z forward in Three.js!
    # Head at y = +2.2, Tail fluke at y = -2.2 (Total length = 4.4 m)
    # Cross-section profile: (y, width_rx, height_rz, z_center)
    profile = [
        (2.20, 0.06, 0.05, 0.02),
        (2.02, 0.28, 0.24, 0.04),
        (1.65, 0.50, 0.44, 0.08),
        (1.15, 0.62, 0.56, 0.10),
        (0.55, 0.64, 0.58, 0.08),
        (-0.10, 0.54, 0.48, 0.04),
        (-0.75, 0.38, 0.34, 0.01),
        (-1.35, 0.22, 0.21, 0.00),
        (-1.85, 0.11, 0.11, 0.00),
        (-2.12, 0.06, 0.05, 0.00),
    ]
    bm = bmesh.new()
    segs = 18
    rings = []
    for y, rx, rz, zc in profile:
        ring = []
        for j in range(segs):
            a = j * (math.tau / segs)
            ca, sa = math.cos(a), math.sin(a)
            # Flattened ventral belly grooves + slightly arched dorsal sonar melon crest
            z_mod = sa * rz * (1.12 if sa > 0 else 0.86)
            x_mod = ca * rx * (1.0 + 0.08 * math.sin(a * 2.0))
            ring.append(bm.verts.new((x_mod, y, zc + z_mod)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(segs):
            jn = (j + 1) % segs
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(tuple(reversed(rings[0])))
    bm.faces.new(tuple(rings[-1]))
    whale_body = create_mesh_obj("WhaleBody", bm, mat_skin)
    add_subsurf(whale_body, levels=1)
    body_parts.append(whale_body)

    # Graceful Swept Wing-like Pectoral Fins (left & right)
    for side in (-1.0, 1.0):
        fin_pts = [
            (side * 0.48, 0.72, -0.14),
            (side * 0.92, 0.46, -0.22),
            (side * 1.32, 0.10, -0.24),
            (side * 1.56, -0.28, -0.18),
        ]
        fin_rads = [(0.16, 0.05), (0.20, 0.042), (0.14, 0.032), (0.05, 0.015)]
        bm_f = build_tube_bm(fin_pts, fin_rads, segs=10)
        fin = create_mesh_obj(f"PectoralFin_{side:+.0f}", bm_f, mat_skin)
        add_subsurf(fin, levels=1)
        body_parts.append(fin)

        # Bioluminescent trailing-edge stripe along each pectoral fin
        glow_f_pts = [(p[0], p[1] - 0.05, p[2] + 0.028) for p in fin_pts]
        bm_gf = build_tube_bm(glow_f_pts, [(0.026, 0.016), (0.024, 0.014), (0.020, 0.012), (0.012, 0.008)], segs=6)
        glow_parts.append(create_mesh_obj(f"FinBioRibbon_{side:+.0f}", bm_gf, mat_cyan))

    # Wide Sweeping Crescent Tail Flukes (majestic leviathan silhouette!)
    for side in (-1.0, 1.0):
        fluke_pts = [
            (side * 0.04, -1.94, 0.00),
            (side * 0.50, -2.12, 0.03),
            (side * 1.02, -2.38, 0.06),
            (side * 1.36, -2.62, 0.08),
        ]
        fluke_rads = [(0.18, 0.048), (0.26, 0.036), (0.18, 0.026), (0.05, 0.012)]
        bm_fl = build_tube_bm(fluke_pts, fluke_rads, segs=8)
        fluke = create_mesh_obj(f"TailFluke_{side:+.0f}", bm_fl, mat_skin)
        add_subsurf(fluke, levels=1)
        body_parts.append(fluke)

        bm_gfl = build_tube_bm([(p[0], p[1], p[2] + 0.032) for p in fluke_pts], [(0.024, 0.014)] * 4, segs=6)
        glow_parts.append(create_mesh_obj(f"FlukeBioEdge_{side:+.0f}", bm_gfl, mat_cyan))

    # Swept Dorsal Ridge Fin
    dorsal_pts = [(0.0, -0.25, 0.48), (0.0, -0.58, 0.72), (0.0, -0.92, 0.80)]
    bm_dor = build_tube_bm(dorsal_pts, [(0.06, 0.16), (0.04, 0.12), (0.015, 0.04)], segs=8)
    body_parts.append(create_mesh_obj("DorsalFin", bm_dor, mat_skin))

    # Signature Bioluminescent Lateral Veins + Diagonal Gill Chevrons + Dorsal Star-Nodes + Eyes!
    for side in (-1.0, 1.0):
        vein_pts = [
            (side * 0.34, 1.82, 0.12),
            (side * 0.56, 1.25, 0.18),
            (side * 0.62, 0.55, 0.16),
            (side * 0.50, -0.15, 0.12),
            (side * 0.34, -0.82, 0.08),
            (side * 0.18, -1.45, 0.05),
            (side * 0.09, -1.92, 0.03),
        ]
        bm_v = build_tube_bm(vein_pts, [(0.024, 0.018), (0.032, 0.022), (0.034, 0.022), (0.030, 0.020), (0.024, 0.016), (0.018, 0.012), (0.012, 0.010)], segs=6)
        glow_parts.append(create_mesh_obj(f"LateralBioVein_{side:+.0f}", bm_v, mat_cyan))

        # 3 Diagonal Glowing Bioluminescent Gill Stripes (iconic deep-sea leviathan craft!)
        for gi in range(3):
            gy = 1.05 - gi * 0.28
            g_pts = [
                (side * 0.58, gy + 0.06, 0.22),
                (side * 0.63, gy, 0.04),
                (side * 0.55, gy - 0.08, -0.16),
            ]
            bm_gi = build_tube_bm(g_pts, [(0.018, 0.014)] * 3, segs=6)
            glow_parts.append(create_mesh_obj(f"GillBioStripe_{side:+.0f}_{gi}", bm_gi, mat_cyan if gi != 1 else mat_amber))

        # Lower belly rib glow streaks
        belly_pts = [
            (side * 0.38, 1.40, -0.22),
            (side * 0.48, 0.65, -0.28),
            (side * 0.36, -0.15, -0.22),
            (side * 0.20, -0.92, -0.12),
        ]
        bm_bv = build_tube_bm(belly_pts, [(0.020, 0.014)] * 4, segs=6)
        glow_parts.append(create_mesh_obj(f"BellyBioStreak_{side:+.0f}", bm_bv, mat_cyan))

        # Warm amber bioluminescent eye orb + brow crescent
        bm_eye = bmesh.new()
        bmesh.ops.create_icosphere(bm_eye, subdivisions=2, radius=0.055)
        glow_parts.append(create_mesh_obj(f"WhaleEye_{side:+.0f}", bm_eye, mat_amber, location=(side * 0.46, 1.56, 0.04)))

    # 7 Glowing dorsal spine constellation nodes
    for k in range(7):
        y = 1.45 - k * 0.46
        zc = 0.54 - k * 0.068
        bm_n = bmesh.new()
        bmesh.ops.create_icosphere(bm_n, subdivisions=1, radius=0.052 - k * 0.004)
        glow_parts.append(create_mesh_obj(f"DorsalBioNode_{k}", bm_n, mat_cyan if k % 2 == 0 else mat_amber, location=(0, y, zc)))

    obj_body = join_parts(body_parts, "Whale_BodyGlaze")
    obj_glow = join_parts(glow_parts, "Whale_BiolumVeins")
    obj_body.parent = root
    obj_glow.parent = root

    bake_material_group(obj_body, "whale_skin", 1024, 512, ao_strength=0.45, out_metallic=0.14, out_roughness=0.26, norm_strength=0.45)
    ensure_smart_uv(obj_glow)

    return export_glb("abyssal_whale.glb", jpeg_quality=82)


# ==============================================================================
# 7. BIOLUM_JELLY.GLB — STAR-VEIN ELECTRIC JELLYFISH
# ==============================================================================
def build_biolum_jelly():
    print("\n=== [7/8] Sculpting & Baking biolum_jelly.glb ===")
    reset_scene(samples=24)

    mat_bell = make_bio_glaze_src(
        "Src_JellyBell", (0.08, 0.06, 0.24), (0.18, 0.14, 0.44), (0.42, 0.24, 0.72),
        noise_scale=2.6, bump_strength=0.16
    )
    mat_violet = make_emissive_mat("Jelly_BioViolet", (0.78, 0.22, 1.0), (0.78, 0.22, 1.0), strength=2.35)
    mat_cyan = make_emissive_mat("Jelly_BioCyan", (0.05, 0.88, 1.0), (0.05, 0.88, 1.0), strength=2.30)

    root = bpy.data.objects.new("biolum_jelly", None)
    bpy.context.collection.objects.link(root)

    bell_parts = []
    glow_parts = []

    # Sculpted 8-Lobed Scalloped Translucent-Look Dome Bell (z from +0.25 to +0.98)
    bm = bmesh.new()
    segs_a = 24
    rings_h = 10
    rings = []
    for ir in range(rings_h + 1):
        u = ir / rings_h  # 0 at top apex, 1 at ruffled skirt rim
        theta = u * (math.pi * 0.62)
        r_base = math.sin(theta) * 0.72
        z_base = 0.22 + math.cos(theta) * 0.70
        ring = []
        for ia in range(segs_a):
            ang = ia * (math.tau / segs_a)
            lobe = 1.0 + 0.085 * math.cos(ang * 8.0) * (u ** 1.4)
            r = max(0.015, r_base * lobe)
            z = z_base - 0.055 * math.cos(ang * 8.0) * (u ** 2.0)
            ring.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, z)))
        rings.append(ring)

    # Inner bell wall for thick crystalline edge thickness
    inner_rings = []
    for ir in range(rings_h, 0, -1):
        u = ir / rings_h
        theta = u * (math.pi * 0.60)
        r_base = math.sin(theta) * 0.62
        z_base = 0.26 + math.cos(theta) * 0.60
        ring = []
        for ia in range(segs_a):
            ang = ia * (math.tau / segs_a)
            r = max(0.015, r_base)
            ring.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, z_base)))
        inner_rings.append(ring)

    all_rings = rings + inner_rings
    for i in range(len(all_rings) - 1):
        r0, r1 = all_rings[i], all_rings[i + 1]
        for j in range(segs_a):
            jn = (j + 1) % segs_a
            bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
    bm.faces.new(tuple(rings[0]))
    bm.faces.new(tuple(reversed(inner_rings[-1])))

    bell_obj = create_mesh_obj("JellyBellDome", bm, mat_bell)
    add_subsurf(bell_obj, levels=1)
    bell_parts.append(bell_obj)

    # 8 Glowing Star-Vein Ribs arcing down the bell exterior + glowing scalloped rim ring
    for i in range(8):
        ang = i * (math.tau / 8.0)
        ca, sa = math.cos(ang), math.sin(ang)
        rib_pts = []
        for k in range(8):
            u = 0.08 + (k / 7.0) * 0.92
            theta = u * (math.pi * 0.62)
            r = math.sin(theta) * 0.745 * (1.0 + 0.085 * (u ** 1.4))
            z = 0.22 + math.cos(theta) * 0.715 - 0.055 * (u ** 2.0)
            rib_pts.append((ca * r, sa * r, z))
        bm_r = build_tube_bm(rib_pts, [(0.022, 0.018)] * 8, segs=6)
        glow_parts.append(create_mesh_obj(f"BellStarVein_{i}", bm_r, mat_violet if i % 2 == 0 else mat_cyan))

    # Glowing inner pulsing star-organ nucleus
    bm_nuc = bmesh.new()
    bmesh.ops.create_icosphere(bm_nuc, subdivisions=2, radius=0.22)
    bmesh.ops.scale(bm_nuc, vec=(1.0, 1.0, 0.85), verts=bm_nuc.verts)
    glow_parts.append(create_mesh_obj("JellyStarNucleus", bm_nuc, mat_cyan, location=(0, 0, 0.56)))

    # 4 Central Ribbon Oral Arms + 8 Long Flowing Bioluminescent Outer Tentacles (down to z = -1.25 m)
    for i in range(4):
        ang = i * (math.tau / 4.0) + math.pi / 4.0
        arm_pts = []
        arm_rads = []
        for k in range(11):
            u = k / 10.0
            rad = 0.14 + 0.11 * math.sin(u * math.pi * 2.5 + i)
            twist_a = ang + u * 1.4
            arm_pts.append((math.cos(twist_a) * rad, math.sin(twist_a) * rad, 0.42 - u * 1.45))
            arm_rads.append((0.062 * (1.0 - u * 0.65), 0.024 * (1.0 - u * 0.55)))
        bm_oa = build_tube_bm(arm_pts, arm_rads, segs=6, twist=1.6)
        glow_parts.append(create_mesh_obj(f"OralRibbon_{i}", bm_oa, mat_violet))

    for i in range(8):
        ang = i * (math.tau / 8.0)
        t_pts = []
        t_rads = []
        for k in range(12):
            u = k / 11.0
            rad = 0.58 * (1.0 - u * 0.35) + 0.10 * math.sin(u * math.pi * 3.0 + i * 0.9)
            sway_a = ang + 0.25 * math.cos(u * math.pi * 2.0 + i)
            t_pts.append((math.cos(sway_a) * rad, math.sin(sway_a) * rad, 0.08 - u * 1.38))
            t_rads.append((0.022 * (1.0 - u * 0.65), 0.022 * (1.0 - u * 0.65)))
        bm_t = build_tube_bm(t_pts, t_rads, segs=6)
        glow_parts.append(create_mesh_obj(f"Tentacle_{i}", bm_t, mat_cyan if i % 2 == 0 else mat_violet))

    obj_bell = join_parts(bell_parts, "Jelly_BellGlaze")
    obj_glow = join_parts(glow_parts, "Jelly_BioTentacles")
    obj_bell.parent = root
    obj_glow.parent = root

    bake_material_group(obj_bell, "jelly_bell", 512, 512, ao_strength=0.36, out_metallic=0.10, out_roughness=0.22, norm_strength=0.35)
    ensure_smart_uv(obj_glow)

    return export_glb("biolum_jelly.glb", jpeg_quality=82)


# ==============================================================================
# 8. CRYSTAL_MANTA.GLB — BROAD-WINGED CRYSTAL-BACKED ABYSSAL MANTA RAY
# ==============================================================================
def build_crystal_manta():
    print("\n=== [8/8] Sculpting & Baking crystal_manta.glb ===")
    reset_scene(samples=24)

    mat_skin = make_bio_glaze_src(
        "Src_MantaSkin", (0.04, 0.08, 0.22), (0.10, 0.18, 0.42), (0.28, 0.38, 0.72),
        noise_scale=2.0, bump_strength=0.16
    )
    mat_violet = make_emissive_mat("Manta_BioViolet", (0.76, 0.22, 1.0), (0.76, 0.22, 1.0), strength=2.35)
    mat_cyan = make_emissive_mat("Manta_BioCyan", (0.05, 0.88, 1.0), (0.05, 0.88, 1.0), strength=2.30)

    root = bpy.data.objects.new("crystal_manta", None)
    bpy.context.collection.objects.link(root)

    body_parts = []
    glow_parts = []

    # Sculpted Hydrodynamic Manta Ray Wing-Body Grid (X = wingspan -1.65..+1.65, Y = forward +0.95..-0.95)
    # Vertex shader will flap wings gracefully based on abs(x)!
    nx_half = 12
    ny = 10
    bm = bmesh.new()
    top_grid = []
    bot_grid = []

    for ix in range(-nx_half, nx_half + 1):
        ux = abs(ix) / nx_half  # 0 at spine, 1 at wingtip
        x = (ix / nx_half) * 1.65
        # Swept diamond wing planform: wide chord at center, swept back & tapered toward wingtips
        y_front = 0.88 * (1.0 - ux ** 1.15) - 0.18 * ux
        y_back = -0.78 * (1.0 - ux ** 0.92) - 0.22 * ux
        thick_max = 0.22 * (1.0 - ux ** 0.85) + 0.015
        dihedral_z = 0.14 * math.sin(ux * math.pi * 0.85)

        t_row = []
        b_row = []
        for iy in range(ny + 1):
            uy = iy / ny  # 0 at leading edge, 1 at trailing edge
            y = y_front * (1.0 - uy) + y_back * uy
            # Airfoil camber thickness distribution along chord
            airfoil = math.sin(uy * math.pi) ** 0.72
            zt = dihedral_z + thick_max * airfoil * 1.12
            zb = dihedral_z - thick_max * airfoil * 0.58
            t_row.append(bm.verts.new((x, y, zt)))
            b_row.append(bm.verts.new((x, y, zb)))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    total_x = 2 * nx_half + 1
    for ix in range(total_x - 1):
        for iy in range(ny):
            bm.faces.new((top_grid[ix][iy], top_grid[ix + 1][iy], top_grid[ix + 1][iy + 1], top_grid[ix][iy + 1]))
            bm.faces.new((bot_grid[ix][iy], bot_grid[ix][iy + 1], bot_grid[ix + 1][iy + 1], bot_grid[ix + 1][iy]))
    # Stitch leading & trailing edges
    for ix in range(total_x - 1):
        bm.faces.new((top_grid[ix][0], bot_grid[ix][0], bot_grid[ix + 1][0], top_grid[ix + 1][0]))
        bm.faces.new((top_grid[ix][ny], top_grid[ix + 1][ny], bot_grid[ix + 1][ny], bot_grid[ix][ny]))
    for iy in range(ny):
        bm.faces.new((top_grid[0][iy], top_grid[0][iy + 1], bot_grid[0][iy + 1], bot_grid[0][iy]))
        bm.faces.new((top_grid[-1][iy], bot_grid[-1][iy], bot_grid[-1][iy + 1], top_grid[-1][iy + 1]))

    wing_obj = create_mesh_obj("MantaWingBody", bm, mat_skin)
    add_subsurf(wing_obj, levels=1)
    body_parts.append(wing_obj)

    # Twin Cephalic Head Fins curving forward
    for side in (-1.0, 1.0):
        cf_pts = [
            (side * 0.24, 0.72, 0.02),
            (side * 0.28, 0.98, 0.00),
            (side * 0.22, 1.18, -0.02),
        ]
        bm_cf = build_tube_bm(cf_pts, [(0.06, 0.04), (0.05, 0.03), (0.025, 0.015)], segs=8)
        body_parts.append(create_mesh_obj(f"CephalicFin_{side:+.0f}", bm_cf, mat_skin))

    # Long Whip Tail extending aft (-Y)
    tail_pts = [(0.0, -0.70 - k * 0.22, 0.02 - 0.04 * math.sin(k * 0.5)) for k in range(8)]
    tail_rads = [(0.065 * (1.0 - k / 8.5), 0.055 * (1.0 - k / 8.5)) for k in range(8)]
    bm_tl = build_tube_bm(tail_pts, tail_rads, segs=8)
    body_parts.append(create_mesh_obj("MantaWhipTail", bm_tl, mat_skin))

    # Glowing Crystalline Dorsal Spine Prisms (bold, iconic crystal-backed silhouette!)
    for ci in range(6):
        cy = 0.56 - ci * 0.24
        ch = 0.34 - ci * 0.032
        bm_cr = bmesh.new()
        bmesh.ops.create_cone(bm_cr, cap_ends=True, cap_tris=False, segments=5,
                              radius1=0.092 - ci * 0.009, radius2=0.014, depth=ch,
                              matrix=Matrix.Translation((0, 0, ch * 0.5)))
        cryst = create_mesh_obj(f"SpineCrystal_{ci}", bm_cr, mat_cyan if ci % 2 == 0 else mat_violet,
                                location=(0, cy, 0.16 - ci * 0.014), rotation=(math.radians(-18), 0, 0), smooth=False)
        glow_parts.append(cryst)

    # Bioluminescent Wing Constellation Spots flanking the dorsal crystal ridge
    for side in (-1.0, 1.0):
        for si, (sx, sy, sz, sr) in enumerate([(0.52, 0.22, 0.19, 0.055), (0.86, 0.04, 0.18, 0.048), (1.18, -0.10, 0.14, 0.042)]):
            bm_sp = bmesh.new()
            bmesh.ops.create_icosphere(bm_sp, subdivisions=1, radius=sr)
            bmesh.ops.scale(bm_sp, vec=(1.2, 1.6, 0.35), verts=bm_sp.verts)
            glow_parts.append(create_mesh_obj(f"WingSpot_{side:+.0f}_{si}", bm_sp, mat_cyan if si % 2 == 0 else mat_violet,
                                              location=(side * sx, sy, sz)))

    # Bioluminescent Purple-Cyan Leading & Trailing Wing Rim Veins + Tail Tip Glow
    for side in (-1.0, 1.0):
        lead_pts = []
        for k in range(9):
            ux = k / 8.0
            x = side * ux * 1.62
            y = 0.86 * (1.0 - ux ** 1.15) - 0.18 * ux
            z = 0.14 * math.sin(ux * math.pi * 0.85) + 0.045 * (1.0 - ux * 0.6)
            lead_pts.append((x, y, z))
        bm_lv = build_tube_bm(lead_pts, [(0.022, 0.016)] * 9, segs=6)
        glow_parts.append(create_mesh_obj(f"WingLeadBio_{side:+.0f}", bm_lv, mat_violet))

        mid_pts = []
        for k in range(7):
            ux = 0.15 + (k / 6.0) * 0.80
            x = side * ux * 1.56
            y = 0.06 * (1.0 - ux) - 0.20 * ux
            z = 0.14 * math.sin(ux * math.pi * 0.85) + 0.11 * (1.0 - ux * 0.7)
            mid_pts.append((x, y, z))
        bm_mv = build_tube_bm(mid_pts, [(0.024, 0.016)] * 7, segs=6)
        glow_parts.append(create_mesh_obj(f"WingArcBio_{side:+.0f}", bm_mv, mat_cyan))

    bm_tt = build_tube_bm(tail_pts[3:], [(0.022, 0.022)] * 5, segs=6)
    glow_parts.append(create_mesh_obj("TailGlowTip", bm_tt, mat_cyan))

    obj_body = join_parts(body_parts, "Manta_BodyGlaze")
    obj_glow = join_parts(glow_parts, "Manta_CrystalBio")
    obj_body.parent = root
    obj_glow.parent = root

    bake_material_group(obj_body, "manta_skin", 512, 512, ao_strength=0.40, out_metallic=0.14, out_roughness=0.25, norm_strength=0.42)
    ensure_smart_uv(obj_glow)

    return export_glb("crystal_manta.glb", jpeg_quality=82)


# ==============================================================================
# 9. CYCLES METAL STUDIO HERO INSPECTION RENDER (800x600, 24 SAMPLES)
# ==============================================================================
def render_studio_hero():
    print("\n=== Rendering Studio Hero Assembly Preview (test-artifacts/studio_hero.png) ===")
    scene = reset_scene(samples=24)
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.view_settings.view_transform = "AgX"

    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.015, 0.042, 0.075, 1.0)
        bg.inputs["Strength"].default_value = 0.55

    def import_glb(fname, loc=(0, 0, 0), rot_deg=(0, 0, 0), scale=1.0):
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=str(GLB_DIR / fname))
        added = [o for o in bpy.context.scene.objects if o not in before]
        holder = bpy.data.objects.new(f"Holder_{fname}", None)
        bpy.context.collection.objects.link(holder)
        for o in added:
            if o.parent is None:
                o.parent = holder
        holder.location = loc
        holder.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        holder.scale = (scale, scale, scale)
        return holder

    # Mount cockpit + 3 real instruments in foreground, canyon + 3 glowing sea creatures in hero midground!
    import_glb("sub_cockpit_frame.glb", loc=(0, 0, 0), scale=1.0)
    import_glb("throttle_lever.glb", loc=(-0.19, 0.455, -0.158), rot_deg=(-12, 0, -16), scale=0.88)
    import_glb("sonar_orb.glb", loc=(0.0, 0.490, -0.156), rot_deg=(-12, 0, 0), scale=0.92)
    import_glb("scanner_handle.glb", loc=(0.19, 0.455, -0.158), rot_deg=(-10, 0, -8), scale=0.88)

    # Hydrothermal canyon framing the viewport background
    import_glb("abyssal_vent_terrain.glb", loc=(0.0, 12.5, -2.8), scale=0.9)

    # 3 Hero Bioluminescent Creatures swimming gracefully through the open viewport
    import_glb("abyssal_whale.glb", loc=(0.15, 6.0, 0.55), rot_deg=(6, -12, -55), scale=0.68)
    import_glb("biolum_jelly.glb", loc=(-1.35, 3.9, 0.25), rot_deg=(8, 12, 15), scale=0.52)
    import_glb("crystal_manta.glb", loc=(1.42, 4.3, 0.35), rot_deg=(28, -24, -18), scale=0.56)

    # Studio 3-point oceanic rim lighting so titanium/brass bevels & glowing creatures pop!
    def add_area(name, loc, rot_deg, energy, size, col):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    add_area("CockpitKey", (0.8, -0.5, 1.1), (52, 0, 32), 28, 1.2, (0.76, 0.92, 1.0))
    add_area("BrassWarmFill", (-0.9, -0.3, 0.7), (64, 0, -45), 18, 1.0, (1.0, 0.85, 0.62))
    add_area("AbyssTopKey", (2.5, 4.5, 5.5), (38, 0, 155), 320, 4.0, (0.45, 0.88, 1.0))
    add_area("VentAmberUp", (0.0, 9.0, -1.8), (165, 0, 0), 220, 3.5, (1.0, 0.48, 0.14))

    # Camera slightly behind pilot eye looking cleanly through the open sphere cockpit!
    cam_data = bpy.data.cameras.new("HeroCam")
    cam_data.lens = 24
    cam_obj = bpy.data.objects.new("HeroCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, -0.14, 0.04)
    direction = Vector((0.0, 1.0, -0.08)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    scene.render.filepath = str(HERO_PNG)
    bpy.ops.render.render(write_still=True)
    print(f"  [Render] Saved Studio Hero Preview -> {HERO_PNG}")


def main():
    print("Waiting for GPU bake mutex lock:", LOCK_FILE)
    with open(LOCK_FILE, "w") as lf:
        fcntl.flock(lf, fcntl.LOCK_EX)
        try:
            print("Acquired GPU bake lock. Starting Blender 5.2.0 LTS Cycles METAL pipeline...")
            stats = {}
            stats["sub_cockpit_frame.glb"] = build_sub_cockpit_frame()
            stats["throttle_lever.glb"] = build_throttle_lever()
            stats["sonar_orb.glb"] = build_sonar_orb()
            stats["scanner_handle.glb"] = build_scanner_handle()
            stats["abyssal_vent_terrain.glb"] = build_abyssal_vent_terrain()
            stats["abyssal_whale.glb"] = build_abyssal_whale()
            stats["biolum_jelly.glb"] = build_biolum_jelly()
            stats["crystal_manta.glb"] = build_crystal_manta()

            render_studio_hero()

            tot_tris = sum(v[0] for v in stats.values())
            tot_kb = sum(v[1] for v in stats.values())
            print("\n=== ALL 8 GLB ASSETS BAKED & EXPORTED ===")
            print(f"Total 8 GLBs: {tot_tris:,} tris | {tot_kb:.1f} KB ({tot_kb / 1024.0:.2f} MB)")
        finally:
            fcntl.flock(lf, fcntl.LOCK_UN)
            print("Released GPU bake lock.")


if __name__ == "__main__":
    main()
