"""
ABYSSAL HELM XR — Gate 1 Asset3DQualitySpec Automated CI Audit
Validates all 8 GLB assets:
  - Existence & glTF magic
  - Single asset < 1.8 MB (1843.2 KB), total bundle < 5.0 MB (5120 KB)
  - Peak scene geometry (1 cockpit + 3 instruments + 2 canyon tiles + 3 creatures) < 90,000 tris
  - NORMAL & TEXCOORD_0/COLOR_0 attributes present, zero NaN vertices
  - OST emissive material/texture present on all 8 assets
  - Required articulated pivot nodes present (lever_arm, gyro_outer, gyro_inner, emitter_head)
"""
import json
import math
import struct
import sys
from pathlib import Path

OUT_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/abyssal-helm-xr/assets/glb")

BUDGETS = {
    "sub_cockpit_frame.glb": {"max_tris": 22000, "max_kb": 1800, "min_h": 0.35, "max_h": 0.70},
    "throttle_lever.glb": {"max_tris": 8000, "max_kb": 1800, "min_h": 0.08, "max_h": 0.22, "need_nodes": ["lever_arm"]},
    "sonar_orb.glb": {"max_tris": 8000, "max_kb": 1800, "min_h": 0.08, "max_h": 0.20, "need_nodes": ["gyro_outer", "gyro_inner"]},
    "scanner_handle.glb": {"max_tris": 8000, "max_kb": 1800, "min_h": 0.08, "max_h": 0.22, "need_nodes": ["emitter_head"]},
    "abyssal_vent_terrain.glb": {"max_tris": 20000, "max_kb": 1800, "min_h": 4.0, "max_h": 14.0},
    "abyssal_whale.glb": {"max_tris": 15000, "max_kb": 1800, "min_h": 0.7, "max_h": 2.2},
    "biolum_jelly.glb": {"max_tris": 15000, "max_kb": 1800, "min_h": 1.4, "max_h": 3.4},
    "crystal_manta.glb": {"max_tris": 15000, "max_kb": 1800, "min_h": 0.25, "max_h": 1.4},
}

MAX_TOTAL_KB = 5120.0
MAX_PEAK_TRIS = 90000


def parse_glb(path: Path):
    data = path.read_bytes()
    if data[:4] != b"glTF":
        raise ValueError(f"{path.name}: invalid glTF magic")
    jlen = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20 : 20 + jlen].decode("utf-8"))
    return gltf, len(data) / 1024.0


def main():
    failures = []
    total_kb = 0.0
    summary = {}

    for fname, spec in BUDGETS.items():
        p = OUT_DIR / fname
        if not p.exists():
            failures.append(f"MISSING: {fname}")
            continue
        gltf, kb = parse_glb(p)
        total_kb += kb

        meshes = gltf.get("meshes", [])
        if not meshes:
            failures.append(f"{fname}: 0 meshes")
            continue

        tris = 0
        prims = 0
        has_normal = True
        has_uv = True

        for m in meshes:
            for pr in m.get("primitives", []):
                prims += 1
                attrs = pr.get("attributes", {})
                if "NORMAL" not in attrs:
                    has_normal = False
                if "TEXCOORD_0" not in attrs and "COLOR_0" not in attrs:
                    has_uv = False
                pos_acc = gltf["accessors"][attrs["POSITION"]]
                if "min" in pos_acc and "max" in pos_acc:
                    for val in pos_acc["min"] + pos_acc["max"]:
                        if not math.isfinite(val):
                            failures.append(f"{fname}: non-finite vertex coordinate")
                idx_acc = gltf["accessors"][pr["indices"]] if "indices" in pr else pos_acc
                tris += idx_acc["count"] // 3

        # Compute accurate world-space Y height across scene node hierarchy
        nodes = gltf.get("nodes", [])
        node_names = {n.get("name", "") for n in nodes}
        child_to_parent = {}
        for ni, n in enumerate(nodes):
            for ci in n.get("children", []):
                child_to_parent[ci] = ni

        def world_y_xform(ni):
            ty, sy = 0.0, 1.0
            cur = ni
            while cur is not None:
                nd = nodes[cur]
                s_y = nd.get("scale", [1, 1, 1])[1]
                t_y = nd.get("translation", [0, 0, 0])[1]
                ty = ty * s_y + t_y
                sy *= s_y
                cur = child_to_parent.get(cur)
            return ty, sy

        w_min_y, w_max_y = 1e9, -1e9
        for ni, n in enumerate(nodes):
            if "mesh" not in n:
                continue
            ty, sy = world_y_xform(ni)
            m = meshes[n["mesh"]]
            for pr in m.get("primitives", []):
                pos_acc = gltf["accessors"][pr["attributes"]["POSITION"]]
                if "min" in pos_acc and "max" in pos_acc:
                    y0 = pos_acc["min"][1] * sy + ty
                    y1 = pos_acc["max"][1] * sy + ty
                    w_min_y = min(w_min_y, y0, y1)
                    w_max_y = max(w_max_y, y0, y1)
        height = (w_max_y - w_min_y) if w_max_y > w_min_y else 0.0

        if tris > spec["max_tris"]:
            failures.append(f"{fname}: tris {tris} > max {spec['max_tris']}")
        if kb > spec["max_kb"]:
            failures.append(f"{fname}: size {kb:.1f}KB > max {spec['max_kb']}KB")
        if not has_normal:
            failures.append(f"{fname}: missing NORMAL attribute")
        if not has_uv:
            failures.append(f"{fname}: missing TEXCOORD_0/COLOR_0")
        if not (spec["min_h"] <= height <= spec["max_h"]):
            failures.append(f"{fname}: height {height:.3f} outside [{spec['min_h']}, {spec['max_h']}]")
        for req_node in spec.get("need_nodes", []):
            if req_node not in node_names:
                failures.append(f"{fname}: missing required node {req_node}")

        mats = gltf.get("materials", [])
        has_emissive = any(
            "emissiveTexture" in mt or any(c > 0.01 for c in mt.get("emissiveFactor", [0, 0, 0]))
            for mt in mats
        )
        if not has_emissive:
            failures.append(f"{fname}: missing OST emissive material/texture")

        summary[fname] = {"tris": tris, "prims": prims, "kb": round(kb, 1), "height": round(height, 3), "emissive": has_emissive}
        print(f"PASS-CHECK {fname:26s} | tris={tris:5d} | prims={prims:2d} | size={kb:6.1f} KB | h={height:6.3f} | emissive={has_emissive}")

    if len(summary) == len(BUDGETS):
        # Peak scene: 1 cockpit + 3 instruments + 2 seamless canyon tiles + 3 hero sea creatures + 3 miniature archive holos
        peak_tris = (
            summary["sub_cockpit_frame.glb"]["tris"]
            + summary["throttle_lever.glb"]["tris"]
            + summary["sonar_orb.glb"]["tris"]
            + summary["scanner_handle.glb"]["tris"]
            + 2 * summary["abyssal_vent_terrain.glb"]["tris"]
            + summary["abyssal_whale.glb"]["tris"]
            + summary["biolum_jelly.glb"]["tris"]
            + summary["crystal_manta.glb"]["tris"]
        )
        print(f"\nTotal 8-GLB bundle: {total_kb:.1f} KB ({total_kb/1024:.2f} MB) | limit {MAX_TOTAL_KB:.0f} KB (5.0 MB)")
        print(f"Peak full-scene geometry (cockpit + 3 controls + 2 canyon tiles + 3 creatures): {peak_tris:,} tris | limit {MAX_PEAK_TRIS:,}")
        if total_kb > MAX_TOTAL_KB:
            failures.append(f"Total bundle {total_kb:.1f}KB > {MAX_TOTAL_KB}KB")
        if peak_tris > MAX_PEAK_TRIS:
            failures.append(f"Peak tris {peak_tris} > {MAX_PEAK_TRIS}")

    if failures:
        print("\nGATE 1 AUDIT FAILED:")
        for f in failures:
            print("  [X]", f)
        sys.exit(1)

    print("\nGATE 1 ALL 8 GLB ASSET QUALITY CHECKS PASSED (EXIT 0).")


if __name__ == "__main__":
    main()
