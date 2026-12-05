"""
PIGMENT. 琉璃弹珠 XR (pigment-pinball-xr) — Gate 1 Automated 3D Asset Quality Audit
Verifies all 6 GLB assets: existence, per-asset size < 1.8 MB, total bundle < 5.0 MB,
triangle budget, normals + UVs, finite vertex bounds, and OST emissive presence.
"""
import json
import math
import struct
import sys
from pathlib import Path

OUT_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/pigment-pinball-xr/assets/glb")

BUDGETS = {
    "pinball_cabinet.glb": {"max_tris": 16000, "max_kb": 1800, "min_dim": 4.0, "max_dim": 7.0},
    "flipper_blade.glb":   {"max_tris": 4000,  "max_kb": 1800, "min_dim": 0.6, "max_dim": 1.2},
    "crystal_bumper.glb":  {"max_tris": 4500,  "max_kb": 1800, "min_dim": 0.4, "max_dim": 1.0},
    "chime_target.glb":    {"max_tris": 3500,  "max_kb": 1800, "min_dim": 0.25, "max_dim": 0.8},
    "plunger_rod.glb":     {"max_tris": 4500,  "max_kb": 1800, "min_dim": 0.6, "max_dim": 1.3},
    "jade_marble.glb":     {"max_tris": 3000,  "max_kb": 1800, "min_dim": 0.18, "max_dim": 0.35},
}

MAX_TOTAL_KB = 5120  # < 5.0 MB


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
        bmin = [1e9, 1e9, 1e9]
        bmax = [-1e9, -1e9, -1e9]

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
                    for axis in range(3):
                        bmin[axis] = min(bmin[axis], pos_acc["min"][axis])
                        bmax[axis] = max(bmax[axis], pos_acc["max"][axis])
                idx_acc = gltf["accessors"][pr["indices"]] if "indices" in pr else pos_acc
                tris += idx_acc["count"] // 3

        max_span = max(bmax[0] - bmin[0], bmax[1] - bmin[1], bmax[2] - bmin[2])

        if tris > spec["max_tris"]:
            failures.append(f"{fname}: tris {tris} > max {spec['max_tris']}")
        if kb > spec["max_kb"]:
            failures.append(f"{fname}: size {kb:.1f}KB > max {spec['max_kb']}KB")
        if not has_normal:
            failures.append(f"{fname}: missing NORMAL attribute")
        if not has_uv:
            failures.append(f"{fname}: missing TEXCOORD_0 attribute")
        if not (spec["min_dim"] <= max_span <= spec["max_dim"]):
            failures.append(f"{fname}: max_span {max_span:.3f} outside [{spec['min_dim']}, {spec['max_dim']}]")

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
            "max_span": round(max_span, 3),
            "emissive": has_emissive,
        }
        print(
            f"PASS-CHECK {fname:22s} | tris={tris:5d} | prims={prims:2d} | "
            f"size={kb:6.1f} KB | span={max_span:5.3f} | emissive={has_emissive}"
        )

    if all(k in summary for k in BUDGETS):
        # Peak scene geometry: 1 cabinet + 2 flippers + 3 bumpers + 5 chimes + 1 plunger + 2 multiballs
        peak_tris = (
            summary["pinball_cabinet.glb"]["tris"]
            + 2 * summary["flipper_blade.glb"]["tris"]
            + 3 * summary["crystal_bumper.glb"]["tris"]
            + 5 * summary["chime_target.glb"]["tris"]
            + summary["plunger_rod.glb"]["tris"]
            + 2 * summary["jade_marble.glb"]["tris"]
        )
        print(f"\nTotal asset bundle: {total_kb:.1f} KB ({total_kb/1024:.2f} MB, limit 5.00 MB)")
        print(f"Peak scene GLB tris (multiball x2): {peak_tris:,} tris (limit 140,000)")
        if total_kb > MAX_TOTAL_KB:
            failures.append(f"Total bundle {total_kb:.1f}KB > {MAX_TOTAL_KB}KB")
        if peak_tris > 140000:
            failures.append(f"Peak tris {peak_tris} > 140000")

    if failures:
        print("\nGATE 1 AUDIT FAILED:")
        for f in failures:
            print("  [X]", f)
        sys.exit(1)

    print("\nGATE 1 PASSED: ALL 6 GLB ASSETS VERIFIED (EXIT 0).")


if __name__ == "__main__":
    main()
