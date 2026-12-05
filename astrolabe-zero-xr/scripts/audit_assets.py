"""
Gate 1: Asset3DQualitySpec Automated CI Audit for ASTROLABE ZERO (astrolabe-zero-xr)
Checks:
- All 6 hero GLB assets present
- Each file < 1.8 MB (1843.2 KB), total bundle < 5.0 MB (5120 KB)
- Total triangle count < 35,000
- Every mesh primitive has valid NORMAL and TEXCOORD_0 (or COLOR_0) and finite vertices
- OST emissive material present on every asset
- Required articulated node names present (secret_drawer, core_gem, gyro_ring_a, gyro_ring_b)
"""
import json
import math
import struct
import sys
from pathlib import Path

OUT_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/astrolabe-zero-xr/assets/glb")

BUDGETS = {
    "astrolabe_base.glb": {
        "max_tris": 15000,
        "max_kb": 1800,
        "need_nodes": ["secret_drawer"],
    },
    "ring_outer.glb": {
        "max_tris": 6500,
        "max_kb": 1800,
        "need_nodes": ["ring_outer"],
    },
    "ring_mid.glb": {
        "max_tris": 5500,
        "max_kb": 1800,
        "need_nodes": ["ring_mid"],
    },
    "ring_inner.glb": {
        "max_tris": 5000,
        "max_kb": 1800,
        "need_nodes": ["ring_inner"],
    },
    "star_core.glb": {
        "max_tris": 5000,
        "max_kb": 1800,
        "need_nodes": ["core_gem", "gyro_ring_a", "gyro_ring_b"],
    },
    "prism_crystal.glb": {
        "max_tris": 3500,
        "max_kb": 1800,
        "need_nodes": ["prism_crystal"],
    },
}

MAX_TOTAL_KB = 5.0 * 1024.0  # 5.0 MB
MAX_TOTAL_TRIS = 35000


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

        total_tris += tris

        nodes = gltf.get("nodes", [])
        node_names = {n.get("name", "") for n in nodes}
        missing_nodes = [nn for nn in spec.get("need_nodes", []) if nn not in node_names]

        mats = gltf.get("materials", [])
        has_emissive = any(
            "emissiveTexture" in mt or any(c > 0.01 for c in mt.get("emissiveFactor", [0, 0, 0]))
            for mt in mats
        )

        if tris > spec["max_tris"]:
            failures.append(f"{fname}: tris {tris} > max {spec['max_tris']}")
        if kb > spec["max_kb"]:
            failures.append(f"{fname}: size {kb:.1f}KB > max {spec['max_kb']}KB")
        if not has_normal:
            failures.append(f"{fname}: missing NORMAL attribute")
        if not has_uv:
            failures.append(f"{fname}: missing TEXCOORD_0 attribute")
        if not has_emissive:
            failures.append(f"{fname}: missing OST emissive material")
        if missing_nodes:
            failures.append(f"{fname}: missing required nodes {missing_nodes} (found: {sorted(node_names)})")

        print(
            f"CHECK {fname:20s} | tris={tris:5d} | prims={prims:2d} | "
            f"size={kb:6.1f} KB | uv={has_uv} | norm={has_normal} | emissive={has_emissive}"
        )

    print(f"\nTotal Bundle Size : {total_kb:.1f} KB ({total_kb/1024.0:.2f} MB) / Limit {MAX_TOTAL_KB/1024.0:.2f} MB")
    print(f"Total Triangles   : {total_tris:,} / Limit {MAX_TOTAL_TRIS:,}")

    if total_kb > MAX_TOTAL_KB:
        failures.append(f"Total bundle {total_kb:.1f} KB > {MAX_TOTAL_KB:.1f} KB")
    if total_tris > MAX_TOTAL_TRIS:
        failures.append(f"Total triangles {total_tris} > {MAX_TOTAL_TRIS}")

    if failures:
        print("\nGATE 1 AUDIT FAILED:")
        for f in failures:
            print("  [X]", f)
        sys.exit(1)

    print("\nGATE 1 PASSED: ALL 3D ASSET QUALITY GATES GREEN (EXIT 0).")


if __name__ == "__main__":
    main()
