#!/usr/bin/env bash
set -euo pipefail

# Sync all 8 standalone vibeXR game directories from parent workspace into this release repo
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PARENT_DIR="$(dirname "$SCRIPT_DIR")"

GAMES=(
  "kintsugi-tactics-xr"
  "gilded-scales-xr"
  "abyssal-helm-xr"
  "astrolabe-zero-xr"
  "pigment-pinball-xr"
  "aegis-pulse-xr"
  "lumina-screen-xr"
  "lantern-guard-xr"
)

for g in "${GAMES[@]}"; do
  if [ ! -d "$PARENT_DIR/$g" ]; then
    echo "ERROR: Missing source directory: $PARENT_DIR/$g" >&2
    exit 1
  fi
  rsync -a --delete \
    --exclude=".DS_Store" \
    --exclude="__pycache__" \
    --exclude="*.pyc" \
    --exclude="*.blend*" \
    --exclude="assets/hunyuan_raw" \
    --exclude="assets/glb_v2_backup" \
    --exclude="test-artifacts/hunyuan_qa" \
    "$PARENT_DIR/$g/" "$SCRIPT_DIR/$g/"
  echo "Synced $g"
done

echo "All 8 XR games synced successfully."
