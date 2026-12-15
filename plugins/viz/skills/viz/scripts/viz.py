#!/usr/bin/env python3
"""Terminal visualization helper for the viz Claude Code skill."""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ANSI_RE = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
SOURCE_EXCLUDES = {
    "node_modules",
    ".git",
    ".next",
    "dist",
    "build",
    "out",
    "coverage",
    ".turbo",
    ".cache",
}
DIST_EXCLUDES = {"node_modules", ".git"}


def strip_ansi(text: str) -> str:
    return ANSI_RE.sub("", text)


def fail(message: str) -> None:
    print(f"viz: {message}", file=sys.stderr)
    raise SystemExit(1)


def find_termgraph() -> str | None:
    exe = shutil.which("termgraph")
    if exe:
        return exe
    candidate = Path(sys.prefix) / "bin" / "termgraph"
    if candidate.is_file():
        return str(candidate)
    data = os.environ.get("CLAUDE_PLUGIN_DATA")
    if data:
        candidate = Path(data) / "venv" / "bin" / "termgraph"
        if candidate.is_file():
            return str(candidate)
    return None


def find_mermaid_ascii() -> str | None:
    exe = shutil.which("mermaid-ascii")
    if exe:
        return exe
    data = os.environ.get("CLAUDE_PLUGIN_DATA")
    if data:
        candidate = Path(data) / "bin" / "mermaid-ascii"
        if candidate.is_file():
            return str(candidate)
    return None


def is_number(text: str) -> bool:
    try:
        float(text)
        return True
    except ValueError:
        return False


def read_table(path: str) -> list[list[str]]:
    try:
        raw = Path(path).expanduser().read_text()
    except OSError as exc:
        fail(str(exc))
    lines = [
        line
        for line in raw.splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]
    if not lines:
        fail("empty table")
    try:
        dialect = csv.Sniffer().sniff("\n".join(lines[:5]), delimiters=",\t;")
    except csv.Error:
        dialect = csv.excel
    rows = list(csv.reader(lines, dialect))
    width = len(rows[0])
    if width == 0 or any(len(row) != width for row in rows):
        fail("every row must have the same number of columns")
    return rows


def split_header(rows: list[list[str]]) -> tuple[list[str], list[list[str]]]:
    first = rows[0]
    if any(not is_number(cell) for cell in first):
        return [cell.strip() for cell in first], rows[1:]
    return [f"series{i + 1}" for i in range(len(first))], rows


def parse_number(cell: str, row: int) -> float:
    try:
        return float(cell)
    except ValueError:
        fail(f"row {row}: not a number: {cell!r}")


def cmd_commits(args: argparse.Namespace) -> None:
    repo = Path(args.repo).expanduser()
    try:
        proc = subprocess.run(
            [
                "git",
                "-C",
                str(repo),
                "log",
                f"--since={args.days} days ago",
                "--date=short",
                "--pretty=format:%ad",
            ],
            capture_output=True,
            text=True,
            check=True,
        )
    except FileNotFoundError:
        fail("git is not installed")
    except subprocess.CalledProcessError as exc:
        detail = (exc.stderr or "").strip()
        fail(detail or f"git log failed in {repo}")

    counts: dict[str, int] = {}
    for line in proc.stdout.splitlines():
        day = line.strip()
        if day:
            counts[day] = counts.get(day, 0) + 1

    today = dt.date.today()
    days = [today - dt.timedelta(days=i) for i in range(args.days - 1, -1, -1)]
    values = [counts.get(day.isoformat(), 0) for day in days]
    if not any(values):
        fail(f"no commits in {repo} during the last {args.days} days")

    from uniplot import plot_to_string

    chart = plot_to_string(
        values,
        title=args.title or f"commits per day  {days[0]} -> {days[-1]}",
        lines=True,
        character_set="braille",
        width=args.width,
        height=args.height,
        x_labels=False,
        y_labels=True,
    )
    print(strip_ansi(chart))
    peak = max(values)
    print(
        f"{days[0]} -> {days[-1]} | "
        f"{sum(values)} commits | peak {peak} on {days[values.index(peak)]}"
    )


def discover_packages() -> list[Path]:
    found: list[Path] = []
    for parent in ("apps", "packages", "pkgs"):
        root = Path(parent)
        if root.is_dir():
            found.extend(
                sorted(
                    d
                    for d in root.iterdir()
                    if d.is_dir() and not d.name.startswith(".")
                )
            )
    if found:
        return found
    return sorted(
        d
        for d in Path(".").iterdir()
        if d.is_dir() and not d.name.startswith(".") and d.name != "node_modules"
    )


def walk_size(path: Path, excludes: set[str]) -> int:
    total = 0
    if not path.is_dir():
        return 0
    for root, dirs, files in os.walk(path):
        dirs[:] = [d for d in dirs if d not in excludes and not d.startswith(".git")]
        for name in files:
            try:
                total += (Path(root) / name).stat().st_size
            except OSError:
                pass
    return total


def cmd_size(args: argparse.Namespace) -> None:
    packages = (
        [Path(p).expanduser() for p in args.paths]
        if args.paths
        else discover_packages()
    )
    packages = [p for p in packages if p.is_dir()]
    if not packages:
        fail("no package directories found; pass explicit paths")

    metric = args.metric
    if metric == "auto":
        metric = (
            "dist"
            if packages and all((p / "dist").is_dir() for p in packages)
            else "source"
        )

    excludes = set(SOURCE_EXCLUDES if metric == "source" else DIST_EXCLUDES)
    excludes.update(args.exclude)

    rows: list[tuple[str, int]] = []
    for package in packages:
        if metric == "dist" and not (package / "dist").is_dir():
            continue
        target = package / "dist" if metric == "dist" else package
        size = walk_size(target, excludes)
        if size:
            rows.append((package.name, size))

    if not rows:
        fail(f"no {metric} sizes found")

    rows.sort(key=lambda item: item[1], reverse=True)
    if args.top > 0:
        rows = rows[: args.top]

    largest = rows[0][1]
    unit, scale = ("MB", 1024 * 1024) if largest >= 1024 * 1024 else ("KB", 1024)
    termgraph = find_termgraph()
    if not termgraph:
        fail("termgraph is not available; run setup.sh")

    title = args.title or f"package size ({metric}, {unit})"
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as handle:
        data_path = Path(handle.name)
        for label, size in rows:
            safe = label.replace(" ", "_")
            handle.write(f"{safe} {size / scale:.1f}\n")
    try:
        command = [
            termgraph,
            str(data_path),
            "--width",
            str(args.width),
            "--title",
            title,
            "--suffix",
            unit,
        ]
        if args.vertical:
            command.append("--vertical")
        proc = subprocess.run(command, capture_output=True, text=True)
        if proc.returncode != 0:
            sys.stderr.write(proc.stderr)
            raise SystemExit(proc.returncode)
        text = strip_ansi(proc.stdout)
        text = re.sub(rf"(\d)[ \t]*{unit}", rf"\1 {unit}", text)
        print(text, end="")
        small = [
            (label, size)
            for label, size in rows
            if size < 1024 * 1024
        ]
        if small:
            exact = " | ".join(
                f"{label} {size / 1024:.0f} KB" for label, size in small
            )
            print(f"under 1 MB: {exact}")
        if proc.stderr.strip():
            print(proc.stderr, file=sys.stderr)
    finally:
        data_path.unlink(missing_ok=True)


def cmd_lines(args: argparse.Namespace) -> None:
    rows = read_table(args.file)
    names, data = split_header(rows)
    if len(data) < 2:
        fail("lines needs at least two data rows")

    if args.x_col is None:
        x_values = None
        series_columns = list(range(len(names)))
    else:
        if not 0 <= args.x_col < len(names):
            fail(f"--x-col {args.x_col} is out of range")
        x_values = [
            parse_number(row[args.x_col], index)
            for index, row in enumerate(data, 1)
        ]
        series_columns = [
            column for column in range(len(names)) if column != args.x_col
        ]

    if not series_columns:
        fail("lines needs at least one series column")

    series = [
        [parse_number(row[column], index) for index, row in enumerate(data, 1)]
        for column in series_columns
    ]
    labels = [names[column] for column in series_columns]

    from uniplot import plot_to_string

    xs = None
    if x_values is not None:
        xs = [x_values] * len(series) if len(series) > 1 else x_values

    chart = plot_to_string(
        series if len(series) > 1 else series[0],
        xs=xs,
        title=args.title or f"series: {', '.join(labels)}",
        lines=True,
        character_set="braille",
        width=args.width,
        height=args.height,
        legend_labels=labels if len(labels) > 1 else None,
        x_labels=x_values is not None,
        y_labels=True,
    )
    print(chart if args.color else strip_ansi(chart))
    print(f"{len(labels)} series: {', '.join(labels)} | {len(data)} points")
    print(
        " | ".join(
            f"{label}: min {min(values):g}, max {max(values):g}, last {values[-1]:g}"
            for label, values in zip(labels, series)
        )
    )


def cmd_bars(args: argparse.Namespace) -> None:
    rows = read_table(args.file)
    names, data = split_header(rows)
    if len(names) < 2:
        fail("bars needs a label column and at least one value column")
    if not data:
        fail("bars needs at least one data row")
    if args.stacked and args.vertical:
        fail("termgraph does not combine --stacked with --vertical")

    series_labels = names[1:]
    termgraph = find_termgraph()
    if not termgraph:
        fail("termgraph is not available; run setup.sh")

    kind = "stacked" if args.stacked else "vertical" if args.vertical else "bars"
    title = args.title or f"{kind} ({', '.join(series_labels)})"

    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as handle:
        data_path = Path(handle.name)
        for index, row in enumerate(data, 1):
            label = row[0].strip() or f"row{index}"
            label = label.replace(" ", "_")
            values = [
                f"{parse_number(row[column], index):g}"
                for column in range(1, len(names))
            ]
            handle.write(label + " " + " ".join(values) + "\n")
    try:
        command = [
            termgraph,
            str(data_path),
            "--width",
            str(args.width),
            "--title",
            title,
        ]
        if args.stacked:
            command.append("--stacked")
        if args.vertical:
            command.append("--vertical")
        if args.suffix:
            command.extend(["--suffix", args.suffix])
        if args.color:
            palette = ["red", "green", "blue", "yellow", "magenta", "cyan"]
            colors = [palette[i % len(palette)] for i in range(len(series_labels))]
            command.extend(["--color", *colors])
        proc = subprocess.run(command, capture_output=True, text=True)
        if proc.returncode != 0:
            sys.stderr.write(proc.stderr)
            raise SystemExit(proc.returncode)
        text = proc.stdout if args.color else strip_ansi(proc.stdout)
        if args.suffix:
            text = re.sub(
                rf"(\d)[ \t]*{re.escape(args.suffix)}",
                rf"\1 {args.suffix}",
                text,
            )
        print(text, end="")
        print(f"series: {', '.join(series_labels)} | {len(data)} rows")
        if proc.stderr.strip():
            print(proc.stderr, file=sys.stderr)
    finally:
        data_path.unlink(missing_ok=True)


def cmd_flow(args: argparse.Namespace) -> None:
    if args.file:
        try:
            source = Path(args.file).expanduser().read_text()
        except OSError as exc:
            fail(str(exc))
    else:
        source = sys.stdin.read()
    if not source.strip():
        fail("empty Mermaid input")

    binary = find_mermaid_ascii()
    if not binary:
        fail("mermaid-ascii is not available; run setup.sh")

    command = [binary, "-f", "-"]
    if args.ascii:
        command.append("-a")
    if args.max_width:
        command.extend(["--max-width", str(args.max_width)])

    proc = subprocess.run(command, input=source, capture_output=True, text=True)
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr)
        raise SystemExit(proc.returncode)
    print(proc.stdout, end="")
    if proc.stderr.strip():
        print(proc.stderr, file=sys.stderr)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="viz", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    commits = sub.add_parser("commits", help="plot daily commit counts with uniplot")
    commits.add_argument(
        "--repo", default=".", help="git checkout to read (default: current directory)"
    )
    commits.add_argument(
        "--days", type=int, default=14, help="number of days to cover (default: 14)"
    )
    commits.add_argument("--width", type=int, default=70)
    commits.add_argument("--height", type=int, default=16)
    commits.add_argument("--title")
    commits.set_defaults(func=cmd_commits)

    size = sub.add_parser("size", help="plot package sizes with termgraph")
    size.add_argument(
        "paths",
        nargs="*",
        help="package directories; default: apps/*, packages/*, pkgs/*",
    )
    size.add_argument(
        "--top", type=int, default=12, help="show at most N packages (default: 12)"
    )
    size.add_argument("--metric", choices=("auto", "source", "dist"), default="auto")
    size.add_argument("--width", type=int, default=50)
    size.add_argument("--title")
    size.add_argument("--exclude", action="append", default=[], metavar="NAME")
    size.add_argument("--vertical", action="store_true")
    size.set_defaults(func=cmd_size)

    lines = sub.add_parser(
        "lines", help="plot one or more CSV series with uniplot"
    )
    lines.add_argument("--file", required=True, help="CSV file with a header row")
    lines.add_argument(
        "--x-col",
        type=int,
        default=None,
        help="column index to use as x; default: row index",
    )
    lines.add_argument("--width", type=int, default=70)
    lines.add_argument("--height", type=int, default=16)
    lines.add_argument("--title")
    lines.add_argument(
        "--color", action="store_true", help="keep ANSI colors (terminal only)"
    )
    lines.set_defaults(func=cmd_lines)

    bars = sub.add_parser(
        "bars", help="plot stacked or vertical CSV bars with termgraph"
    )
    bars.add_argument(
        "--file",
        required=True,
        help="CSV file: first column is the label, the rest are series",
    )
    bars.add_argument("--stacked", action="store_true")
    bars.add_argument("--vertical", action="store_true")
    bars.add_argument("--width", type=int, default=50)
    bars.add_argument("--title")
    bars.add_argument("--suffix", help="unit suffix for values, e.g. MB")
    bars.add_argument(
        "--color", action="store_true", help="keep ANSI colors (terminal only)"
    )
    bars.set_defaults(func=cmd_bars)

    flow = sub.add_parser("flow", help="render Mermaid to terminal text with mermaid-ascii")
    flow.add_argument("--file", help="Mermaid file; reads stdin when omitted")
    flow.add_argument(
        "--ascii",
        action="store_true",
        help="pure ASCII instead of Unicode box drawing",
    )
    flow.add_argument(
        "--max-width", type=int, help="maximum graph width in columns"
    )
    flow.set_defaults(func=cmd_flow)
    return parser


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()
    if getattr(args, "days", 1) < 1:
        parser.error("--days must be at least 1")
    args.func(args)


if __name__ == "__main__":
    main()
