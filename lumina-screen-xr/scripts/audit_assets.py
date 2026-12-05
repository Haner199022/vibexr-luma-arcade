"""
Gate 1 — Asset3DQualitySpec Automated CI Audit for 《重屏灯匣 · LUMINA SCREEN》
Validates all 7 GLB assets:
  - Existence & valid glTF binary header
  - Single asset < 1.8 MB (1843.2 KB), total bundle < 5.0 MB (5120 KB)
  - Total triangle count < 45,000
  - NORMAL & TEXCOORD_0/COLOR_0 attributes on every primitive
  - Finite vertex positions & valid world-space height bounds
  - OST self-emissive material present on every asset
"""
import json
import math
import struct
import sys
from pathlib import Path

OUT_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/lumina-screen-xr/assets/glb")

BUDGETS = {
    "lantern_box.glb":    {"max_tris": 14000, "max_kb": 1800, "min_h": 3.0, "max_h": 4.2},
    "screen_front.glb":   {"max_tris": 7000,  "max_kb": 1800, "min_h": 2.0, "max_h": 2.7},
    "screen_mid.glb":     {"max_tris": 7000,  "max_kb": 1800, "min_h": 2.0, "max_h": 2.7},
    "screen_back.glb":    {"max_tris": 7000,  "max_kb": 1800, "min_h": 2.0, "max_h": 2.7},
    "popup_bridge.glb":   {"max_tris": 7000,  "max_kb": 1800, "min_h": 0.7, "max_h": 1.3},
    "popup_pavilion.glb": {"max_tris": 8000,  "max_kb": 1800, "min_h": 1.2, "max_h": 1.8},
    "popup_peaks.glb":    {"max_tris": 8000,  "max_kb": 1800, "min_h": 1.7, "max_h": 2.5},
}

MAX_TOTAL_KB = 5120.0   # < 5.0 MB
MAX_TOTAL_TRIS = 45000  # < 45,000 tris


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
    total_tris = 0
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
        has_uv = True

        for m in meshes:
            for pr in m.get("primitives", []):
                prims += 1
                attrs = pr.get("attributes", {})
                if "NORMAL" not in attrs:
                    has_normal = False
                if "TEXCOORD_0" not in attrs:
                    has_uv = False
                pos_acc = gltf["accessors"][attrs["POSITION"]]
                if "min" in pos_acc and "max" in pos_acc:
                    for val in pos_acc["min"] + pos_acc["max"]:
                        if not math.isfinite(val):
                            failures.append(f"{fname}: non-finite vertex coordinate")
                    min_y = min(min_y, pos_acc["min"][1])
                    max_y = max(max_y, pos_acc["max"][1])
                idx_acc = gltf["accessors"][pr["indices"]] if "indices" in pr else pos_acc
                tris += idx_acc["count"] // 3

        # Accurate world-space Y extent across node hierarchy
        nodes = gltf.get("nodes", [])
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
        total_tris += tris

        if tris > spec["max_tris"]:
            failures.append(f"{fname}: tris {tris} > max {spec['max_tris']}")
        if kb > spec["max_kb"]:
            failures.append(f"{fname}: size {kb:.1f}KB > max {spec['max_kb']}KB")
        if not has_normal:
            failures.append(f"{fname}: missing NORMAL attribute")
        if not has_uv:
            failures.append(f"{fname}: missing TEXCOORD_0 attribute")
        if not (spec["min_h"] <= height <= spec["max_h"]):
            failures.append(f"{fname}: height {height:.2f} outside [{spec['min_h']}, {spec['max_h']}]")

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
        print(f"PASS-CHECK {fname:20s} | tris={tris:5d} | prims={prims:2d} | size={kb:6.1f} KB | h={height:4.2f} | emissive={has_emissive}")

    print(f"\nTotal bundle size : {total_kb:.1f} KB ({total_kb/1024:.2f} MB) | limit < {MAX_TOTAL_KB/1024:.1f} MB")
    print(f"Total triangles   : {total_tris:,} | limit < {MAX_TOTAL_TRIS:,}")
    if total_kb >= MAX_TOTAL_KB:
        failures.append(f"Total bundle {total_kb:.1f}KB >= {MAX_TOTAL_KB}KB")
    if total_tris >= MAX_TOTAL_TRIS:
        failures.append(f"Total tris {total_tris} >= {MAX_TOTAL_TRIS}")

    if failures:
        print("\nGATE 1 AUDIT FAILED:")
        for f in failures:
            print("  [X]", f)
        sys.exit(1)

    print("\nGATE 1 PASSED: ALL 7 LUMINA SCREEN GLB ASSETS VERIFIED (EXIT 0).")


if __name__ == "__main__":
    main()
