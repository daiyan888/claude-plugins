#!/usr/bin/env bash
# Run the viz helper with a working Python environment.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA="${CLAUDE_PLUGIN_DATA:-$HOME/.cache/claude-viz}"
VENV="$DATA/venv"

if [[ -x "$VENV/bin/python" ]]; then
  exec "$VENV/bin/python" "$SCRIPT_DIR/viz.py" "$@"
fi

if command -v uv >/dev/null 2>&1; then
  exec uv run --quiet --with "uniplot==0.25.0" --with "termgraph==0.8.1" \
    python "$SCRIPT_DIR/viz.py" "$@"
fi

echo "viz: no prepared environment. Run: bash $SCRIPT_DIR/setup.sh" >&2
exit 1
