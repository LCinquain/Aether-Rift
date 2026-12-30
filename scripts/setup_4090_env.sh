#!/usr/bin/env bash
set -euo pipefail

# Setup script for LingBot-World 2.0 (1.3B) on NVIDIA RTX 4090 (sm_89)
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export TMPDIR="${TMPDIR:-${ROOT_DIR}/.tmp}"
export TORCHINDUCTOR_CACHE_DIR="${TORCHINDUCTOR_CACHE_DIR:-${ROOT_DIR}/.inductor_cache}"
export TRITON_CACHE_DIR="${TRITON_CACHE_DIR:-${ROOT_DIR}/.triton_cache}"
export HF_HOME="${HF_HOME:-${ROOT_DIR}/.hf_cache}"
mkdir -p "$TMPDIR" "$TORCHINDUCTOR_CACHE_DIR" "$TRITON_CACHE_DIR" "$HF_HOME"

REPO="${ROOT_DIR}/vendor/lingbot-world-v2-realtime"
if [ ! -d "$REPO" ]; then
  mkdir -p "${ROOT_DIR}/vendor"
  git clone https://github.com/Kaarelson/lingbot-world-v2-realtime.git "$REPO"
fi

# Apply Aether Rift sm_89 sage_triton, live prompt_provider, and cached _y_cache patch
if [ -f "${ROOT_DIR}/patches/vendor_lingbot_realtime.patch" ]; then
  git -C "$REPO" apply --check "${ROOT_DIR}/patches/vendor_lingbot_realtime.patch" 2>/dev/null     && git -C "$REPO" apply "${ROOT_DIR}/patches/vendor_lingbot_realtime.patch"     || echo "[INFO] Patch already applied or skipped."
fi

cd "$REPO"
if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r "${ROOT_DIR}/requirements.txt"
.venv/bin/pip install torch==2.8.0 torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128
.venv/bin/pip install -r requirements.txt || true
.venv/bin/pip install "numpy<2" "matplotlib<3.10"

echo "Environment prepared. Download robbyant/lingbot-world-v2-1.3b-causal-fast and Wan2.1 VAE/T5 assets into ${REPO}/weights/."
