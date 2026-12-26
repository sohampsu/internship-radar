"""Command line: `python -m pipeline build` writes the app's data files."""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from pathlib import Path

import httpx

from pipeline.build import build
from pipeline.clean import company_id, job_key
from pipeline.expected import Expected, find_expected
from pipeline.merge import merge
from pipeline.models import RawPosting
from pipeline.place import Gazetteer
from pipeline.publish import (
    write_data,
    write_expected,
    write_local,
    write_report,
    write_role_words,
    write_search,
)
from pipeline.season import TERM
from pipeline.size import load_companies
from pipeline.sources import boards, local, simplify, wikidata

ROOT = Path(__file__).parent.parent
OUT = ROOT / "web" / "public" / "data"
SIZES = ROOT / "reference" / "company_sizes.csv"
RECENT_SIZES = ROOT / ".cache" / "company_sizes_recent.csv"
PINS = ROOT / "reference" / "company_pins.csv"
TRIED = ROOT / ".cache" / "companies_tried.json"
TRY_AGAIN_AFTER = 30 * 86_400
# Looking one company up takes one or two seconds. The daily job leaves the rest for tomorrow.
MOST_IN_A_DAY = 300


def _previous_count(path: Path | None) -> int | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))["postings"] if path else None
    except (OSError, KeyError, ValueError):
        return None


def read_boards(
    rows: list[RawPosting], employers: list[local.Employer], gazetteer: Gazetteer, now: int
) -> tuple[list[RawPosting], dict]:
    """Check rows against their employers' own boards, and add what the main list missed."""
    names = {employer.board: employer.name for employer in employers if employer.board}
    for row in rows:
        if row.is_open and (board := boards.board_of(row.url)):
            names.setdefault(board, row.company)
    read = boards.read_boards(names)
    known = {job_key(row.url) for row in rows if row.url.startswith("http")}
    rows, closed = boards.recheck(rows, read, now)
    extras = boards.extra_postings(read, names, known, gazetteer.find)
    print(
        f"{len(read.jobs)} of {len(names)} hiring boards read: {closed} postings had closed, "
        f"{len(extras)} more internships found"
    )
    report = ROOT / "build" / "board_postings.csv"
    _write_rows(report, [{"company": r.company, "title": r.title, "places": "; ".join(r.locations),
                          "url": r.url} for r in extras])  # fmt: skip
    return rows + extras, {
        "ok": len(read.jobs) >= len(names) / 2,
        "rows": len(extras),
        "read_at": now,
        "boards": len(read.jobs),
        "failed": len(read.failed),
        "closed": closed,
    }


def compare_seasons(rows: list[RawPosting], gazetteer: Gazetteer) -> Expected | None:
    """Find who hasn't opened yet. Without last season's list there's nothing to compare."""
    try:
        spring = simplify.read(simplify.last_spring(ROOT / ".cache"))
        december = simplify.read(simplify.frozen(ROOT / ".cache"))
    except (httpx.HTTPError, ValueError) as error:
        print(f"last season's list couldn't be read ({error})")
        return None
    # The list drops openings after eight months, so this season's early ones are added back.
    this = rows + simplify.this_season(december, gazetteer.find)
    expected = find_expected(simplify.last_season(spring + december), this, gazetteer.find)
    print(
        f"{len(expected.names)} employers haven't come back to a town they listed in last season. "
        f"{expected.back} of the {expected.due} returns due by now have happened"
    )
    return expected


def run_build(args: argparse.Namespace) -> int:
    started = time.time()
    try:
        raw = simplify.frozen(ROOT / ".cache") if args.frozen else simplify.download(args.version)
        listed = simplify.read(raw)
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as error:
        print(f"Not published: the main list couldn't be read ({error})", file=sys.stderr)
        return 1
    gazetteer = Gazetteer()
    rows = simplify.this_season(listed, gazetteer.find)
    unstated = sum(1 for row in rows if not row.terms)
    print(
        f"{len(rows)} of the list's {len(listed)} rows are for {TERM}, "
        f"{unstated} of them going by their date"
    )
    sources = {"simplify": {"ok": True, "rows": len(rows), "read_at": int(started)}}

    employers = local.load()
    if args.boards:
        rows, sources["boards"] = read_boards(rows, employers, gazetteer, int(started))
    done = build(
        rows, gazetteer, sources, _previous_count(args.previous), recent_sizes=RECENT_SIZES
    )
    write_report(ROOT / "build", done.dropped, done.unplaced)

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
    expected = compare_seasons(rows, gazetteer)
    facts = load_companies(list(expected.names.values()), recent=RECENT_SIZES) if expected else []
    sizes["expected.json"] = write_expected(args.out, expected, facts)
    write_role_words(args.out)
    write_local(args.out, local.to_check_by_hand(employers, gazetteer.find))
    towns = write_search(args.out, gazetteer)
    print(f"  {towns} starting points searchable")
    print("  " + ", ".join(f"{name} {size // 1024} KB" for name, size in sizes.items()))
    print(f"Published to {args.out} in {time.time() - started:.1f} s")
    return 0


def _names_in(path: Path) -> set[str]:
    if not path.exists():
        return set()
    with path.open(encoding="utf-8", newline="") as f:
        return {company_id(row["company"]) for row in csv.DictReader(f)}


def _write_rows(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(
            f, fieldnames=list(rows[0]) if rows else ["company"], lineterminator="\n"
        )
        writer.writeheader()
        writer.writerows(rows)


def run_sizes(args: argparse.Namespace) -> int:
    """Look companies up. Everything goes to the reviewed table, or only new ones to a cache."""
    raw = simplify.frozen(ROOT / ".cache") if args.frozen else simplify.download()
    gazetteer = Gazetteer()
    season = simplify.this_season(simplify.read(raw), gazetteer.find)
    links: dict[str, list[str]] = {}
    for opening in merge(season)[0]:
        links.setdefault(opening.company, []).extend(opening.links)
    if expected := compare_seasons(season, gazetteer):
        for company, name in expected.names.items():
            links.setdefault(name, []).extend(expected.links[company])

    with PINS.open(encoding="utf-8", newline="") as f:
        by_id = {company_id(row["company"]): row["wikidata"] for row in csv.DictReader(f)}
    reviewed = _names_in(SIZES)
    if args.only == "pinned":
        links = {name: found for name, found in links.items() if company_id(name) in by_id}
    elif args.only == "missing":
        links = {name: found for name, found in links.items() if company_id(name) not in reviewed}
    elif args.only == "new":
        # Most companies have no record, so one that wasn't found isn't looked for every day.
        tried = json.loads(TRIED.read_text(encoding="utf-8")) if TRIED.exists() else {}
        tried = {name: at for name, at in tried.items() if at > time.time() - TRY_AGAIN_AFTER}
        known = reviewed | by_id.keys() | tried.keys()
        new = [name for name in links if company_id(name) not in known]
        links = {name: links[name] for name in new[:MOST_IN_A_DAY]}
    pins = {name: by_id[company_id(name)] for name in links if company_id(name) in by_id}

    rows, review, candidates = wikidata.look_up(
        links, gazetteer.nearest_us_city, pins=pins, us_city_in=gazetteer.us_city_in
    )
    if args.only == "new":
        # Nobody has read these yet, so only the strongest evidence counts.
        rows = [row for row in rows if row["matched_by"] == "website"]
        fresh = {company_id(row["company"]): row for row in rows}
        if RECENT_SIZES.exists():
            with RECENT_SIZES.open(encoding="utf-8", newline="") as f:
                fresh = {company_id(row["company"]): row for row in csv.DictReader(f)} | fresh
        if fresh:
            _write_rows(RECENT_SIZES, list(fresh.values()))
        TRIED.parent.mkdir(parents=True, exist_ok=True)
        tried |= {company_id(name): int(time.time()) for name in links}
        TRIED.write_text(json.dumps(tried, indent=0), encoding="utf-8")
    elif args.only:
        done = {company_id(name) for name in links}
        with SIZES.open(encoding="utf-8", newline="") as f:
            kept = [row for row in csv.DictReader(f) if company_id(row["company"]) not in done]
        _write_rows(SIZES, sorted(kept + rows, key=lambda row: row["company"].lower()))
    else:
        _write_rows(SIZES, rows)
    _write_rows(ROOT / "build" / "size_review.csv", review)
    (ROOT / "build" / "size_candidates.json").write_text(
        json.dumps(candidates, ensure_ascii=False, indent=1), encoding="utf-8"
    )
    sized = sum(1 for row in rows if row["employees"])
    print(
        f"{len(links)} companies: {len(rows)} matched, {sized} with a headcount, "
        f"{len(review)} to review"
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pipeline")
    commands = parser.add_subparsers(dest="command", required=True)
    b = commands.add_parser("build", help="fetch the sources and write the app's data files")
    b.add_argument("--frozen", action="store_true", help="use the pinned December 22 list")
    b.add_argument(
        "--version", default="dev", help="branch or commit of the main list (default: %(default)s)"
    )
    b.add_argument("--boards", action="store_true", help="also read employers' own hiring boards")
    b.add_argument("--out", type=Path, default=OUT)
    b.add_argument("--previous", type=Path, help="status.json from the last good build")
    b.set_defaults(run=run_build)
    s = commands.add_parser("sizes", help="look up company size, headquarters and industry")
    s.add_argument("--frozen", action="store_true", help="use the pinned December 22 list")
    s.add_argument(
        "--only",
        choices=["missing", "pinned", "new"],
        help="missing: companies with no row in reference/company_sizes.csv. "
        "pinned: the ones in reference/company_pins.csv. "
        "new: what the daily job does, a few missing ones at a time, kept in .cache",
    )
    s.set_defaults(run=run_sizes)
    args = parser.parse_args(argv)
    return args.run(args)


if __name__ == "__main__":
    raise SystemExit(main())
