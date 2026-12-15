#!/usr/bin/env bash
# One-time setup for the viz skill: Python deps and mermaid-ascii.
set -euo pipefail

DATA="${CLAUDE_PLUGIN_DATA:-$HOME/.cache/claude-viz}"
mkdir -p "$DATA/bin"

echo "viz: preparing Python environment in $DATA/venv"
if command -v uv >/dev/null 2>&1; then
  if [[ ! -x "$DATA/venv/bin/python" ]]; then
    uv venv "$DATA/venv" --python 3.12 --allow-existing >/dev/null
  fi
  uv pip install --python "$DATA/venv/bin/python" "uniplot==0.25.0" "termgraph==0.8.1"
else
  python3 -m venv --clear "$DATA/venv"
  "$DATA/venv/bin/python" -m pip install --upgrade pip >/dev/null
  "$DATA/venv/bin/python" -m pip install "uniplot==0.25.0" "termgraph==0.8.1"
fi

if command -v mermaid-ascii >/dev/null 2>&1; then
  echo "viz: mermaid-ascii found on PATH"
  exit 0
fi

VERSION="1.6.2"
case "$(uname -s)" in
  Darwin) OS="Darwin" ;;
  Linux) OS="Linux" ;;
  *) echo "viz: unsupported OS; install mermaid-ascii manually" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  arm64|aarch64) ARCH="arm64" ;;
  x86_64|amd64) ARCH="x86_64" ;;
  *) echo "viz: unsupported CPU; install mermaid-ascii manually" >&2; exit 1 ;;
esac

ASSET="mermaid-ascii_${OS}_${ARCH}.tar.gz"
BASE="https://github.com/AlexanderGrooff/mermaid-ascii/releases/download/${VERSION}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "viz: downloading $ASSET"
curl -fsSL "$BASE/$ASSET" -o "$TMP/$ASSET"
curl -fsSL "$BASE/mermaid-ascii_${VERSION}_checksums.txt" -o "$TMP/checksums.txt"

EXPECTED="$(awk -v a="$ASSET" '$2 == a { print $1 }' "$TMP/checksums.txt")"
if command -v shasum >/dev/null 2>&1; then
  ACTUAL="$(shasum -a 256 "$TMP/$ASSET" | awk '{ print $1 }')"
else
  ACTUAL="$(sha256sum "$TMP/$ASSET" | awk '{ print $1 }')"
fi
if [[ -z "$EXPECTED" || "$EXPECTED" != "$ACTUAL" ]]; then
  echo "viz: checksum mismatch for $ASSET; refusing to install" >&2
  exit 1
fi

mkdir -p "$DATA/mermaid-ascii/$VERSION"
tar -xzf "$TMP/$ASSET" -C "$DATA/mermaid-ascii/$VERSION"
chmod +x "$DATA/mermaid-ascii/$VERSION/mermaid-ascii"
ln -sf "$DATA/mermaid-ascii/$VERSION/mermaid-ascii" "$DATA/bin/mermaid-ascii"
echo "viz: installed mermaid-ascii $VERSION in $DATA/bin"
