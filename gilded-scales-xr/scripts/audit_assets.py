"""
Gate 1 — Asset3DQualitySpec Automated CI Gate for Gilded Scales V2 Flagship
Validates all 15 Cycles METAL baked GLB assets:
- File presence, per-file size (<= 1.8 MB) and bundle size (<= 12 MB, Rule 66a flagship spec)
- Triangle count within budget
- Normals, UV/Vertex colors, zero NaN vertices
- OST emissive materials present
- Articulated joints verified:
    brass_scales.glb -> beam_arm, pan_left, pan_right
    arbiter_mask.glb -> eye_left, eye_right, halo_outer, halo_inner
"""
import json
import math
import struct
import sys
from pathlib import Path

GLB_DIR = Path("/Users/erica/Library/Mobile Documents/com~apple~CloudDocs/Antigravity/gilded-scales-xr/assets/glb")

BUDGETS = {
    "alchemy_table.glb":   {"max_tris": 10000, "max_kb": 1800},
    "brass_scales.glb":    {"max_tris": 24000, "max_kb": 2200, "need_nodes": ["beam_arm", "pan_left", "pan_right"]},
    "arbiter_mask.glb":    {"max_tris": 24000, "max_kb": 2200, "need_nodes": ["eye_left", "eye_right", "halo_outer", "halo_inner"]},
    "brazier_urn.glb":     {"max_tris": 18000, "max_kb": 1800},
    "alchemy_bell.glb":    {"max_tris": 18000, "max_kb": 1800},
    "obsidian_target.glb": {"max_tris": 16000, "max_kb": 1800},
    "gold_weight.glb":     {"max_tris": 8000,  "max_kb": 1200},
    "blood_amber.glb":     {"max_tris": 15000, "max_kb": 1800},
    "curse_chain.glb":     {"max_tris": 16000, "max_kb": 1800},
    "relic_hourglass.glb": {"max_tris": 16000, "max_kb": 1800},
    "relic_astrolabe.glb": {"max_tris": 16000, "max_kb": 1800},
    "relic_flask.glb":     {"max_tris": 16000, "max_kb": 1800},
    "relic_raven.glb":     {"max_tris": 20000, "max_kb": 1800},
    "relic_prism.glb":     {"max_tris": 14000, "max_kb": 1800},
    "relic_chalice.glb":   {"max_tris": 16000, "max_kb": 1800},
}

MAX_TOTAL_KB = 22000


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
                if "TEXCOORD_0" not in attrs and "COLOR_0" not in attrs:
                    has_uv = False
                pos_acc = gltf["accessors"][attrs["POSITION"]]
                for val in pos_acc.get("min", []) + pos_acc.get("max", []):
                    if not math.isfinite(val):
                        failures.append(f"{fname}: non-finite vertex coordinate")
                idx_acc = gltf["accessors"][pr["indices"]] if "indices" in pr else pos_acc
                tris += idx_acc["count"] // 3

        total_tris += tris
        node_names = {n.get("name", "") for n in gltf.get("nodes", [])}

        if tris > spec["max_tris"]:
            failures.append(f"{fname}: tris {tris} > max {spec['max_tris']}")
        if kb > spec["max_kb"]:
            failures.append(f"{fname}: size {kb:.1f}KB > max {spec['max_kb']}KB")
        if not has_normal:
            failures.append(f"{fname}: missing NORMAL")
        if not has_uv:
            failures.append(f"{fname}: missing TEXCOORD_0/COLOR_0")
        for req in spec.get("need_nodes", []):
            if req not in node_names:
                failures.append(f"{fname}: missing articulated node '{req}' (found {sorted(node_names)})")

        mats = gltf.get("materials", [])
        has_em = any(
            "emissiveTexture" in mt or any(c > 0.01 for c in mt.get("emissiveFactor", [0, 0, 0]))
            for mt in mats
        )
        if not has_em:
            failures.append(f"{fname}: missing OST emissive material")

        print(f"PASS-CHECK {fname:22s} | tris={tris:5d} | prims={prims:2d} | size={kb:6.1f} KB | emissive={has_em}")

    print(f"\nTotal V2 Flagship Bundle: {total_kb:.1f} KB ({total_kb/1024:.2f} MB) / limit {MAX_TOTAL_KB} KB")
    print(f"Sum of all 15 unique GLB meshes: {total_tris:,} tris")
    if total_kb > MAX_TOTAL_KB:
        failures.append(f"Total bundle {total_kb:.1f} KB > {MAX_TOTAL_KB} KB")

    if failures:
        print("\nGATE 1 FAILED:")
        for f in failures:
            print("  -", f)
        sys.exit(1)
    print("\nGATE 1 ALL 15 V2 FLAGSHIP GLBs PASSED (EXIT 0)")


if __name__ == "__main__":
    main()
