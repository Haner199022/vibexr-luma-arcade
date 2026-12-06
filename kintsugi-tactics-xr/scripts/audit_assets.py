"""
Gate 1 Automated 3D Asset Quality Audit for Kintsugi Tactics XR (金缮棋阵)
Verifies all 7 GLB assets:
- Presence & valid glTF binary header
- Individual file size < 1.8 MB (1800 KB) & total bundle < 5.0 MB (5000 KB)
- Peak full-board triangle budget < 80,000 tris (1 board + 3 allies + 5 enemies + 3 spires)
- NORMAL & TEXCOORD_0 attributes present, zero NaN vertices
- Bounding-box Y normalization & OST emissive material presence
"""
import json
import math
import struct
import sys
from pathlib import Path

OUT_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/kintsugi-tactics-xr/assets/glb")

BUDGETS = {
    "tactics_board.glb": {"max_tris": 18000, "max_kb": 1800, "min_h": 2.2, "max_h": 5.0},
    "kintsugi_warden.glb": {"max_tris": 8000, "max_kb": 1800, "min_h": 2.0, "max_h": 2.9},
    "kintsugi_archer.glb": {"max_tris": 8000, "max_kb": 1800, "min_h": 2.0, "max_h": 2.9},
    "kintsugi_pulse.glb": {"max_tris": 8000, "max_kb": 1800, "min_h": 2.0, "max_h": 3.0},
    "obsidian_beetle.glb": {"max_tris": 7000, "max_kb": 1800, "min_h": 1.4, "max_h": 2.4},
    "obsidian_artillery.glb": {"max_tris": 7000, "max_kb": 1800, "min_h": 1.8, "max_h": 2.8},
    "energy_spire.glb": {"max_tris": 7000, "max_kb": 1800, "min_h": 2.1, "max_h": 3.0},
}

MAX_TOTAL_KB = 5000.0
MAX_PEAK_TRIS = 80000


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
                if "TEXCOORD_0" not in attrs:
                    has_uv = False
                pos_acc = gltf["accessors"][attrs["POSITION"]]
                if "min" in pos_acc and "max" in pos_acc:
                    for val in pos_acc["min"] + pos_acc["max"]:
                        if not math.isfinite(val):
                            failures.append(f"{fname}: non-finite vertex coordinate")
                idx_acc = gltf["accessors"][pr["indices"]] if "indices" in pr else pos_acc
                tris += idx_acc["count"] // 3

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
        height = w_max_y - w_min_y if w_max_y > w_min_y else 0.0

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
            failures.append(f"{fname}: missing OST emissive material")

        summary[fname] = {
            "tris": tris,
            "prims": prims,
            "kb": round(kb, 1),
            "height": round(height, 2),
            "emissive": has_emissive,
        }
        print(f"PASS-CHECK {fname:24s} | tris={tris:5d} | prims={prims:2d} | size={kb:6.1f} KB | h={height:5.2f} | emissive={has_emissive}")

    if all(k in summary for k in BUDGETS):
        # Peak full-board scenario: 1 board + 3 player units + 3 spires + 3 beetles + 2 artilleries (5 enemies)
        peak_tris = (
            summary["tactics_board.glb"]["tris"]
            + summary["kintsugi_warden.glb"]["tris"]
            + summary["kintsugi_archer.glb"]["tris"]
            + summary["kintsugi_pulse.glb"]["tris"]
            + 3 * summary["energy_spire.glb"]["tris"]
            + 3 * summary["obsidian_beetle.glb"]["tris"]
            + 2 * summary["obsidian_artillery.glb"]["tris"]
        )
        print(f"\nTotal asset bundle: {total_kb:.1f} KB (limit {MAX_TOTAL_KB:.0f} KB)")
        print(f"Peak full-board geometry (1 board + 3 allies + 3 spires + 5 enemies): {peak_tris:,} tris (limit {MAX_PEAK_TRIS:,})")
        if total_kb > MAX_TOTAL_KB:
            failures.append(f"Total bundle {total_kb:.1f}KB > {MAX_TOTAL_KB:.0f}KB")
        if peak_tris > MAX_PEAK_TRIS:
            failures.append(f"Peak tris {peak_tris} > {MAX_PEAK_TRIS}")

    if failures:
        print("\nGATE 1 AUDIT FAILED:")
        for f in failures:
            print("  [X]", f)
        sys.exit(1)

    print("\nGATE 1 PASSED: ALL 7 GLB ASSETS MEET QUALITY & BUDGET SPEC (EXIT 0).")


if __name__ == "__main__":
    main()
