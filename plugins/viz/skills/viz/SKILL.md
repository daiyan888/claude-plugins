---
name: viz
description: Render terminal charts and diagrams. Use when the user asks for a commit trend, package or bundle size comparison, or a Chinese Mermaid flowchart rendered in the terminal. Defaults are uniplot for commit trends, termgraph for package sizes, and mermaid-ascii for flowcharts.
argument-hint: [commits|size|flow] [options]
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
  termgraph bar chart in KB or MB, largest first.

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
  the transcript. For `commits` and `size`, you may mention that the user can
  rerun the same command in their own terminal for color; `flow` has no color.
- If the runner reports missing Python packages or `mermaid-ascii`, run
  `bash "${CLAUDE_PLUGIN_ROOT}/skills/viz/scripts/setup.sh"` once, then retry.
- For Mermaid source that is already in the conversation, write it to a temp
  file first, then pass `--file`.
- Do not use this skill for numeric charts that need many series or styling;
  these commands cover one trend line and one ranked bar chart only.
