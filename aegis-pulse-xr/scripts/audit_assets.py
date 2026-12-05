"""
AEGIS PULSE XR — Gate 1 Automated 3D Asset Quality Audit
Validates all 5 GLB assets for:
- File existence & single-file budget (< 1.8 MB) & total bundle budget (< 5.0 MB)
- Peak combat scene triangle budget (< 80,000 tris)
- NORMAL & TEXCOORD_0 (UV) completeness & finite vertex bounds
- OST emissive material presence
- Required articulated/shader node names
"""
import json
import math
import struct
import sys
from pathlib import Path

GLB_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/aegis-pulse-xr/assets/glb")

MAX_SINGLE_KB = 1800.0  # < 1.8 MB
MAX_TOTAL_KB = 5000.0   # < 5.0 MB
MAX_PEAK_TRIS = 80000

SPECS = {
    "aegis_shield.glb": {
        "max_tris": 10000,
        "need_nodes": ["shield_energy_face"],
    },
    "arena_gate.glb": {
        "max_tris": 8000,
        "need_nodes": [],
    },
    "drone_striker.glb": {
        "max_tris": 8000,
        "need_nodes": [],
    },
    "drone_sniper.glb": {
        "max_tris": 10000,
        "need_nodes": ["outer_ring", "inner_ring"],
    },
    "boss_seraph.glb": {
        "max_tris": 18000,
        "need_nodes": ["seraph_wings", "armor_plate_0", "armor_plate_1", "armor_plate_2"],
    },
}


def parse_glb(path: Path):
    data = path.read_bytes()
    if data[:4] != b"glTF":
        raise ValueError(f"{path.name}: invalid glTF binary header")
    jlen = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20 : 20 + jlen].decode("utf-8"))
    return gltf, len(data) / 1024.0


def main():
    failures = []
    summary = {}
    total_kb = 0.0

    for fname, spec in SPECS.items():
        p = GLB_DIR / fname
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
                for val in pos_acc.get("min", []) + pos_acc.get("max", []):
                    if not math.isfinite(val):
                        failures.append(f"{fname}: non-finite vertex coordinate")
                idx_acc = gltf["accessors"][pr["indices"]] if "indices" in pr else pos_acc
                tris += idx_acc["count"] // 3

        node_names = {n.get("name", "") for n in gltf.get("nodes", [])}
        for req_node in spec["need_nodes"]:
            if req_node not in node_names:
                failures.append(f"{fname}: missing required node '{req_node}'")

        mats = gltf.get("materials", [])
        has_emissive = any(
            "emissiveTexture" in mt or any(c > 0.01 for c in mt.get("emissiveFactor", [0, 0, 0]))
            for mt in mats
        )

        if kb > MAX_SINGLE_KB:
            failures.append(f"{fname}: size {kb:.1f} KB > {MAX_SINGLE_KB:.0f} KB")
        if tris > spec["max_tris"]:
            failures.append(f"{fname}: tris {tris} > {spec['max_tris']}")
        if not has_normal:
            failures.append(f"{fname}: missing NORMAL attribute")
        if not has_uv:
            failures.append(f"{fname}: missing TEXCOORD_0 UV attribute")
        if not has_emissive:
            failures.append(f"{fname}: missing OST emissive material")

        summary[fname] = {"tris": tris, "prims": prims, "kb": round(kb, 1), "emissive": has_emissive}
        print(
            f"PASS-CHECK {fname:20s} | tris={tris:5d} | prims={prims:2d} | "
            f"size={kb:6.1f} KB | normal={has_normal} | uv={has_uv} | emissive={has_emissive}"
        )

    if len(summary) == len(SPECS):
        # Peak scene load: 1 shield + 2 star-gates + 1 Boss Seraph + 2 Strikers + 2 Snipers
        peak_tris = (
            summary["aegis_shield.glb"]["tris"]
            + 2 * summary["arena_gate.glb"]["tris"]
            + summary["boss_seraph.glb"]["tris"]
            + 2 * summary["drone_striker.glb"]["tris"]
            + 2 * summary["drone_sniper.glb"]["tris"]
        )
        print(f"\nTotal GLB bundle : {total_kb:.1f} KB ({total_kb/1024:.2f} MB) / limit {MAX_TOTAL_KB/1024:.1f} MB")
        print(f"Peak scene load  : {peak_tris:,} tris / limit {MAX_PEAK_TRIS:,} tris")
        if total_kb > MAX_TOTAL_KB:
            failures.append(f"Total bundle {total_kb:.1f} KB > {MAX_TOTAL_KB:.0f} KB")
        if peak_tris > MAX_PEAK_TRIS:
            failures.append(f"Peak scene tris {peak_tris} > {MAX_PEAK_TRIS}")

    if failures:
        print("\nGATE 1 AUDIT FAILED:")
        for f in failures:
            print("  [X]", f)
        sys.exit(1)

    print("\nGATE 1 ALL 3D ASSET QUALITY CHECKS PASSED (EXIT 0).")


if __name__ == "__main__":
    main()
