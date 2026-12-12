#!/bin/sh
# Start one local MLX model host for game participants (docs/GAME_PARTICIPANT_MODELS.md).
#   scripts/start-mlx-game-host.sh qwen4|ornith|inkling
# Uses the December 3 local-model lab's isolated Python (MLX 0.32.5) and the already-installed
# model files; nothing is downloaded. Supply LAB and the selected private port explicitly.
set -eu
LAB="${LAB:?Set LAB to the approved local toolchain}"
HUB="${HF_HUB:-$HOME/.cache/huggingface/hub}"
PY="$LAB/env/bin/python"
HOST="$(cd "$(dirname "$0")" && pwd)/mlx-game-host.py"
case "${1:-}" in
  qwen4)   exec "$PY" -I -B "$HOST" --id qwen4-35b-a3b-4bit --family qwen --port "${QWEN_PORT:?Set the approved private provider port}" \
             --model-dir "$HUB/models--mlx-community--Qwen4-35B-A3B-4bit/snapshots/8f55c0174eea7d6ee46ccaefdc1b59b219800209" ;;
  ornith)  exec "$PY" -I -B "$HOST" --id ornith-1.5-35b-a3b-4bit --family qwen --port "${ORNITH_PORT:?Set the approved private provider port}" \
             --model-dir "$LAB/lab/orn-text" ;;
  inkling) exec "$PY" -I -B "$HOST" --id inkling-2-mini-4bit --family inkling --port "${INKLING_PORT:?Set the approved private provider port}" \
             --mlx-lm-src "$LAB/lab/mlx-lm-de9a97b3080b56a8f8de5846c0562c7a84ffba85" \
             --model-dir "$HUB/models--mlx-community--Inkling-2-Mini-4bit/snapshots/9c0e2960609ba7cb40daf92c6f7bf8ed56e1dd62" ;;
  *) echo "usage: $0 qwen4|ornith|inkling" >&2; exit 2 ;;
esac
