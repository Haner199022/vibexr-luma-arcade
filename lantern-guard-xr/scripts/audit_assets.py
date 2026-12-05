"""
Asset3DQualitySpec Automated CI Gate for Lantern Guard XR
Validates all 6 GLB assets for triangle budget, file size, normals, UVs/colors,
bounding box normalization, and zero NaN/empty meshes.
"""
import json
import math
import struct
import sys
from pathlib import Path

OUT_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/lantern-guard-xr/assets/glb")

BUDGETS = {
    "crystal_core.glb": {"max_tris": 6500, "max_kb": 1800, "min_h": 3.8, "max_h": 4.8},
    "arrow_tower.glb": {"max_tris": 5500, "max_kb": 1800, "min_h": 2.8, "max_h": 3.6},
    "frost_tower.glb": {"max_tris": 5500, "max_kb": 1800, "min_h": 2.9, "max_h": 3.7},
    "cannon_tower.glb": {"max_tris": 6000, "max_kb": 1800, "min_h": 3.0, "max_h": 3.9, "need_node": "turret_yaw"},
    "enemy_raider.glb": {"max_tris": 4000, "max_kb": 1600, "min_h": 1.1, "max_h": 1.65},
    "sky_lantern.glb": {"max_tris": 2500, "max_kb": 800, "min_h": 1.8, "max_h": 3.0},
    "cloud_cliff_island.glb": {"max_tris": 15000, "max_kb": 1950, "min_h": 7.0, "max_h": 15.0},
}

MAX_TOTAL_KB = 6500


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
        min_y, max_y = 1e9, -1e9
        has_normal = True
        has_uv_or_col = True

        for m in meshes:
            for pr in m.get("primitives", []):
                prims += 1
                attrs = pr.get("attributes", {})
                if "NORMAL" not in attrs:
                    has_normal = False
                if "TEXCOORD_0" not in attrs and "COLOR_0" not in attrs:
                    has_uv_or_col = False
                pos_acc = gltf["accessors"][attrs["POSITION"]]
                if "min" in pos_acc and "max" in pos_acc:
                    for val in pos_acc["min"] + pos_acc["max"]:
                        if not math.isfinite(val):
                            failures.append(f"{fname}: non-finite vertex coordinate")
                    min_y = min(min_y, pos_acc["min"][1])
                    max_y = max(max_y, pos_acc["max"][1])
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
        height = (w_max_y - w_min_y) if w_max_y > w_min_y else (max_y - min_y)

        if tris > spec["max_tris"]:
            failures.append(f"{fname}: tris {tris} > max {spec['max_tris']}")
        if kb > spec["max_kb"]:
            failures.append(f"{fname}: size {kb:.1f}KB > max {spec['max_kb']}KB")
        if not has_normal:
            failures.append(f"{fname}: missing NORMAL attribute")
        if not has_uv_or_col:
            failures.append(f"{fname}: missing TEXCOORD_0/COLOR_0")
        if not (spec["min_h"] <= height <= spec["max_h"]):
            failures.append(f"{fname}: height {height:.2f} outside [{spec['min_h']}, {spec['max_h']}]")
        if "need_node" in spec and spec["need_node"] not in node_names:
            failures.append(f"{fname}: missing required node {spec['need_node']}")

        # Check emissive presence
        mats = gltf.get("materials", [])
        has_emissive = any(
            "emissiveTexture" in mt or any(c > 0.01 for c in mt.get("emissiveFactor", [0, 0, 0]))
            for mt in mats
        )
        if not has_emissive:
            failures.append(f"{fname}: missing OST emissive material/texture")

        summary[fname] = {
            "tris": tris,
            "prims": prims,
            "kb": round(kb, 1),
            "height": round(height, 2),
            "emissive": has_emissive,
        }
        print(f"PASS-CHECK {fname:24s} | tris={tris:5d} | prims={prims:2d} | size={kb:6.1f} KB | h={height:5.2f} | emissive={has_emissive}")

    # Theoretical peak scene triangle budget check:
    # 1 island + 1 core + 10 towers (avg 4.5k) + 15 enemies (3.1k)
    if all(k in summary for k in BUDGETS):
        peak_tris = (
            summary["cloud_cliff_island.glb"]["tris"]
            + summary["crystal_core.glb"]["tris"]
            + summary["sky_lantern.glb"]["tris"]
            + 4 * summary["arrow_tower.glb"]["tris"]
            + 3 * summary["frost_tower.glb"]["tris"]
            + 3 * summary["cannon_tower.glb"]["tris"]
            + 15 * summary["enemy_raider.glb"]["tris"]
        )
        print(f"\nTotal asset bundle: {total_kb:.1f} KB (limit {MAX_TOTAL_KB} KB)")
        print(f"Peak scene geometry (10 towers + 15 enemies + island + core): {peak_tris:,} tris (limit 140,000)")
        if total_kb > MAX_TOTAL_KB:
            failures.append(f"Total bundle {total_kb:.1f}KB > {MAX_TOTAL_KB}KB")
        if peak_tris > 140000:
            failures.append(f"Peak tris {peak_tris} > 140000")

    if failures:
        print("\nAUDIT FAILED:")
        for f in failures:
            print("  [X]", f)
        sys.exit(1)

    print("\nALL 3D ASSET QUALITY GATES PASSED (EXIT 0).")


if __name__ == "__main__":
    main()
