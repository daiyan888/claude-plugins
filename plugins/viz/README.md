# viz

A Claude Code skill for terminal-native charts. Three subcommands:

| Command | Tool | What it shows |
|---|---|---|
| `commits` | [uniplot](https://github.com/olavolav/uniplot) | Daily commit count for the last N days, as a braille line chart |
| `size` | [termgraph](https://github.com/mkaz/termgraph) | Ranked package sizes, as a horizontal bar chart |
| `flow` | [mermaid-ascii](https://github.com/AlexanderGrooff/mermaid-ascii) | Mermaid source as a terminal diagram, with correct CJK alignment |

## Install

```text
/plugin install viz --marketplace daiyan888/claude-plugins
```

The canonical command is `/viz:viz`. Claude Code also lets a plugin skill answer
the bare `/viz` when no other command owns that name.

## Use

```bash
/viz commits --days 14
/viz size --top 12
/viz flow --file diagram.mmd
```

The skill runs the bundled script through `${CLAUDE_PLUGIN_ROOT}`. Dependencies
are resolved in this order: a prepared `${CLAUDE_PLUGIN_DATA}/venv`, then
`uv run --with uniplot --with termgraph`. If neither is available, the skill
tells you to run:

```bash
bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/setup.sh"
```

`setup.sh` also downloads the correct `mermaid-ascii` release for macOS or
Linux (arm64/x86_64) and verifies its SHA-256 checksum. If `mermaid-ascii` is
already on `PATH`, it is left alone.

## Details

- `commits` reads `git log --since=...`; the current directory is the default
  repository. Zero-commit days are plotted as zero.
- `size` discovers `apps/*`, `packages/*`, and `pkgs/*`; pass explicit paths to
  override. `auto` uses `dist/` only when every package has one, otherwise
  source size. `source` excludes `node_modules`, `.git`, `dist`, `build`, `out`,
  `coverage`, `.next`, `.turbo`, and `.cache`.
- `flow` passes Chinese/Unicode output through; use `--ascii` if the terminal
  font misaligns box-drawing glyphs. `--max-width` is advisory: mermaid-ascii
  warns when the graph cannot fit.

## Uninstall

The skill stores nothing in the repository. To remove its Python environment
and downloaded binary:

```bash
rm -rf "${CLAUDE_PLUGIN_DATA:-$HOME/.cache/claude-viz}/venv" \
       "${CLAUDE_PLUGIN_DATA:-$HOME/.cache/claude-viz}/mermaid-ascii" \
       "${CLAUDE_PLUGIN_DATA:-$HOME/.cache/claude-viz}/bin"
```

## License

MIT
