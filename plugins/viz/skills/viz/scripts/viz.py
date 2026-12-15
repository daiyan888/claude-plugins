#!/usr/bin/env python3
"""Terminal visualization helper for the viz Claude Code skill."""

from __future__ import annotations

import argparse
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
        proc = subprocess.run(
            [
                termgraph,
                str(data_path),
                "--width",
                str(args.width),
                "--title",
                title,
                "--suffix",
                unit,
            ],
            capture_output=True,
            text=True,
        )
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
    size.set_defaults(func=cmd_size)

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
