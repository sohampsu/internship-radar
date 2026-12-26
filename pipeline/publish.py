"""Write the files the app loads. Nothing personal is ever read or written here."""

from __future__ import annotations

import csv
import json
from collections import defaultdict
from pathlib import Path

from pipeline.expected import Expected
from pipeline.label import rules_for_app
from pipeline.models import Company, Dropped, Place, Posting
from pipeline.place import Gazetteer, fold

CITY_LABEL_MIN = 9_000


def _write(path: Path, data) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text)


def _slim(record: dict) -> dict:
    """Leave out empty fields, which the app reads as "not stated"."""
    return {k: v for k, v in record.items() if v not in (None, [], "")}


def write_data(
    out: Path,
    postings: list[Posting],
    companies: list[Company],
    places: list[Place],
    closed: dict[str, int],
    status: dict,
) -> dict[str, int]:
    """Write every data file and return their sizes in characters."""
    # The app works job IDs out from the links, so they aren't sent twice.
    rows = [
        _slim(
            {
                "id": p.id,
                "title": p.title,
                "company": p.company_id,
                "places": p.place_ids,
                "roles": [r.value for r in p.roles],
                "degrees": p.degrees,
                "posted": p.posted_at,
                "links": p.links,
                "mode": p.work_mode.value if p.work_mode else None,
                "pay": p.pay,
                "season": None if p.names_season else "assumed",
            }
        )
        for p in postings
    ]
    return {
        "postings.json": _write(out / "postings.json", rows),
        "companies.json": _write(
            out / "companies.json", [_slim(c.model_dump(mode="json")) for c in companies]
        ),
        "locations.json": _write(
            out / "locations.json", [_slim(p.model_dump(mode="json")) for p in places]
        ),
        "closed.json": _write(out / "closed.json", dict(sorted(closed.items()))),
        "status.json": _write(out / "status.json", status),
    }


def write_expected(out: Path, expected: Expected | None, companies: list[Company]) -> int:
    """Write the employers that haven't opened yet. The app only loads this when it's needed."""
    path = out / "expected.json"
    if expected is None:
        path.unlink(missing_ok=True)
        return 0
    return _write(
        path,
        {
            "due": expected.due,
            "back": expected.back,
            "companies": [
                _slim(c.model_dump(mode="json") | {"page": expected.page(c.id)}) for c in companies
            ],
            "places": [_slim(p.model_dump(mode="json")) for p in expected.places.values()],
            "openings": [
                {
                    "title": o.title,
                    "company": o.company_id,
                    "places": o.place_ids,
                    "roles": [r.value for r in o.roles],
                    "listed": o.listed_on.isoformat(),
                }
                for o in expected.openings
            ],
        },
    )


def write_role_words(out: Path) -> None:
    _write(out / "roles.json", rules_for_app())


def write_local(out: Path, employers: list[dict]) -> None:
    """Write the nearby employers whose openings can't be read, for the app to link to."""
    _write(out / "local.json", employers)


def write_search(out: Path, gazetteer: Gazetteer) -> int:
    """Write the starting point search as small files, one per first letter or digit.

    The app only loads the file for what is being typed, so nobody downloads 36,000 towns.
    """
    towns = gazetteer.us_places()
    places: dict[str, list[str]] = defaultdict(list)
    for name, state, lat, lng, _ in towns:
        places[fold(name)[:1]].append(f"{name}|{state}|{lat:.3f}|{lng:.3f}")
    for letter, lines in places.items():
        path = out / "places" / f"{letter}.txt"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(lines), encoding="utf-8")
    zips: dict[str, list[str]] = defaultdict(list)
    for code, name, state, lat, lng in gazetteer.zip_codes():
        zips[code[0]].append(f"{code}|{name}|{state}|{lat:.3f}|{lng:.3f}")
    for digit, lines in zips.items():
        path = out / "zips" / f"{digit}.txt"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(sorted(lines)), encoding="utf-8")
    # Town names for the built-in map, used when the map service can't be reached.
    _write(
        out / "cities.json",
        [
            [n, s, round(a, 3), round(g, 3), people]
            for n, s, a, g, people in towns
            if people >= CITY_LABEL_MIN
        ],
    )
    return len(towns)


def write_report(folder: Path, dropped: list[Dropped], unplaced: list[str]) -> None:
    """Write the build log: why each row was dropped, and every name with no coordinates."""
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / "dropped.csv").open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(Dropped.model_fields))
        writer.writeheader()
        writer.writerows(d.model_dump() for d in dropped)
    (folder / "unplaced.txt").write_text("\n".join(unplaced), encoding="utf-8")
