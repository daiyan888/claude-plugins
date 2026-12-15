---
name: viz
description: Render terminal charts and diagrams. Use when the user asks for a commit trend, package or bundle size comparison, a multi-series line chart from CSV data, stacked or vertical bars, or a Chinese Mermaid flowchart rendered in the terminal. Defaults are uniplot for line charts, termgraph for bars, and mermaid-ascii for flowcharts.
argument-hint: [commits|size|lines|bars|flow] [options]
allowed-tools: Bash Read
---

# viz

Render terminal-native charts. The bundled runner picks the tool that fits the
request; don't hand-draw a chart when one of these commands does it.

Run every command through:

```bash
bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/run.sh" <command> [options]
```

## Choose the command

- **Commit trend** — the user asks for commit history, daily activity, a
  contribution curve, or "how busy was this repo":

  ```bash
  bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/run.sh" commits --days 14
  ```

  Default is the current repository and the last 14 days. Add `--repo <path>`
  for another checkout. Output is a uniplot braille line chart, followed by a
  one-line summary (date range, total commits, peak day).

- **Package size** — the user asks for package sizes, bundle sizes, or which
  package is heaviest:

  ```bash
  bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/run.sh" size --top 12
  ```

  Default discovers `apps/*`, `packages/*`, and `pkgs/*` in the current
  repository. Pass explicit paths to override. `--metric auto` uses built
  `dist/` sizes only when every discovered package has one, otherwise source
  sizes; force either with `--metric dist` or `--metric source`. Output is a
  termgraph bar chart in KB or MB, largest first. Add `--vertical` for vertical
  bars (termgraph uses `--width` as the chart height there; keep it around 20
  to fit the terminal).

- **Multi-series line** — the user has a CSV of two or more series and wants
  them on one chart:

  ```bash
  bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/run.sh" lines --file data.csv --x-col 0
  ```

  The CSV's first row is the header. With `--x-col 0`, the first column is the
  x axis and the rest are series; without it, every column is a series and x is
  the row index. Output is a uniplot braille chart with a legend. Add `--color`
  when the user will view it in their own terminal; the default strips ANSI.
  The script prints a `min/max/last` line per series after the chart; use that
  to identify each line, not its vertical position.

- **Stacked or vertical bars** — the user has a CSV of labels and multiple
  values per label:

  ```bash
  bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/run.sh" bars --file data.csv --stacked
  bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/run.sh" bars --file data.csv --vertical
  ```

  The first column is the label; the remaining columns are series. `--stacked`
  and `--vertical` cannot be combined. For `--vertical`, termgraph uses
  `--width` as the chart height, so pass something like `--width 20`. Use
  `--suffix MB` for units and `--color` for terminal viewing.

- **Flowchart** — the user supplies Mermaid source and wants it visible in the
  terminal, especially with Chinese labels:

  ```bash
  bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/run.sh" flow --file diagram.mmd
  ```

  Chinese labels are the default: Unicode box drawing and correct double-width
  character alignment. Add `--ascii` for pure `+ - |` output when box glyphs
  misalign in the user's font or across terminals. `--max-width <n>` is passed
  through; if the graph cannot fit, mermaid-ascii prints a warning on stderr —
  tell the user the width and suggest a narrower diagram or a wide terminal.

## Rules

- Show the command's stdout as a code block. Don't paraphrase or redraw it.
- The runner strips ANSI color codes from chart output so it reads correctly in
  the transcript. For `commits`, `size`, `lines`, and `bars`, you may mention
  that the user can rerun the same command with `--color` in their own terminal;
  `flow` has no color.
- If the runner reports missing Python packages or `mermaid-ascii`, run
  `bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/setup.sh"` once, then retry.
- For Mermaid source that is already in the conversation, write it to a temp
  file first, then pass `--file`.
- Pie charts, multi-page dashboards, and image/SVG/PNG export are out of scope
  for this skill; use a chart MCP such as `antvis/mcp-server-chart` or
  `diagram-design` for those.
