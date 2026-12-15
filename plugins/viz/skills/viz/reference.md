# viz reference

## Runner

`skills/viz/scripts/run.sh` resolves the Python environment:

1. `${CLAUDE_PLUGIN_DATA}/venv/bin/python` if `setup.sh` has run.
2. Otherwise `uv run --quiet --with uniplot==0.25.0 --with termgraph==0.8.1`.
3. Otherwise it exits with a message to run `setup.sh`.

`${CLAUDE_PLUGIN_DATA}` is set by Claude Code; when running the scripts by hand
outside a plugin, it defaults to `~/.cache/claude-viz`.

## Commits

```bash
run.sh commits [--repo PATH] [--days N] [--width N] [--height N] [--title TEXT]
```

- Counts `git log --since="N days ago" --date=short --pretty=format:%ad`.
- Builds a complete calendar series ending today, so missing days are zeros.
- Renders with `uniplot.plot_to_string(..., lines=True, character_set="braille")`.
- Prints a summary line after the chart: date range, total commits, peak day.
- Exits non-zero when the path is not a git checkout or the window has no commits.

## Size

```bash
run.sh size [PATHS...] [--top N] [--metric auto|source|dist] [--width N]
            [--title TEXT] [--exclude NAME]
```

- Default paths: every immediate child of `apps/`, `packages/` or `pkgs/`
  (whichever exists first); otherwise immediate children of the current directory.
- `auto`: `dist` only if every selected package has a `dist/` directory, else
  `source`.
- `source` excludes `node_modules`, `.git`, `dist`, `build`, `out`, `coverage`,
  `.next`, `.turbo`, and `.cache`.
- `dist` measures only `dist/`, skipping packages that have none.
- Values are shown in KB or MB depending on the largest package.
- Renders with termgraph: `termgraph <file> --width N --title ... --suffix " MB"`.
- ANSI color codes are stripped before stdout so the transcript stays aligned.

## Flow

```bash
run.sh flow [--file PATH] [--ascii] [--max-width N]
```

- Reads `--file` or stdin and passes it to `mermaid-ascii -f -`.
- `--ascii` adds `-a`; use it when Unicode box drawing misaligns.
- `--max-width` is passed through; mermaid-ascii warns when it cannot fit.
- Chinese labels are supported; termchart is not used because its grid is
  single-cell and explicitly warns that fullwidth labels misalign.

## Dependencies

- Python 3.8+ for uniplot/termgraph; `setup.sh` prefers Python 3.12 via `uv`.
- `uv` (optional, recommended) or a working `pip`.
- `git` for `commits`.
- `mermaid-ascii` 1.6.2 for `flow`; `setup.sh` downloads the matching release
  and verifies the SHA-256 checksum.

## Limits

- One trend line and one ranked bar chart only; this is not a general plotting
  library.
- Package sizes are on-disk bytes, not compressed tarball or registry size.
- Wide Mermaid diagrams stay wide; `--max-width` cannot reflow a graph.
