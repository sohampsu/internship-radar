"""Command line: `python -m pipeline build` writes the app's data files."""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from pipeline.build import build
from pipeline.place import Gazetteer
from pipeline.publish import write_data, write_report, write_search
from pipeline.sources import simplify

ROOT = Path(__file__).parent.parent
OUT = ROOT / "web" / "public" / "data"


def _previous_count(path: Path | None) -> int | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))["postings"] if path else None
    except (OSError, KeyError, ValueError):
        return None


def run_build(args: argparse.Namespace) -> int:
    started = time.time()
    raw = simplify.frozen(ROOT / ".cache") if args.frozen else simplify.download()
    rows, other_seasons = simplify.parse(raw)
    sources = {"simplify": {"ok": True, "rows": len(rows), "read_at": int(started)}}

    gazetteer = Gazetteer()
    done = build(rows, gazetteer, sources, _previous_count(args.previous))
    write_report(ROOT / "build", done.dropped, done.unplaced)

    print(f"{len(rows)} rows for {simplify.TERM}, {other_seasons} for other seasons")
    print(f"{len(done.postings)} open postings at {len(done.companies)} companies")
    for note in done.result.notes:
        print(f"  {note}")
    if done.unplaced:
        print(f"  no coordinates for: {', '.join(done.unplaced)}")
    if not done.result.ok:
        print("Not published:", *done.result.problems[:20], sep="\n  ", file=sys.stderr)
        return 1

    sizes = write_data(
        args.out, done.postings, done.companies, done.places, done.closed, done.status
    )
    towns = write_search(args.out, gazetteer)
    print(f"  {towns} starting points searchable")
    print("  " + ", ".join(f"{name} {size // 1024} KB" for name, size in sizes.items()))
    print(f"Published to {args.out} in {time.time() - started:.1f} s")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pipeline")
    commands = parser.add_subparsers(dest="command", required=True)
    b = commands.add_parser("build", help="fetch the sources and write the app's data files")
    b.add_argument("--frozen", action="store_true", help="use the pinned December 22 list")
    b.add_argument("--out", type=Path, default=OUT)
    b.add_argument("--previous", type=Path, help="status.json from the last good build")
    b.set_defaults(run=run_build)
    args = parser.parse_args(argv)
    return args.run(args)


if __name__ == "__main__":
    raise SystemExit(main())
