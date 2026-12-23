"""Employers near Philadelphia that the main list misses, kept by hand.

A row with a hiring board on Greenhouse, Lever or Ashby is read along with the others. The rest
have no documented feed, so nothing is read from them. The app links to their hiring pages, for
people to check themselves.
"""

from __future__ import annotations

import csv
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from pipeline.models import Place
from pipeline.sources.boards import Board

FILE = Path(__file__).parent.parent.parent / "reference" / "local_employers.csv"


@dataclass
class Employer:
    name: str
    town: str
    hiring_page: str
    note: str
    board: Board | None = None


def load(path: Path = FILE) -> list[Employer]:
    with path.open(encoding="utf-8", newline="") as f:
        return [
            Employer(
                name=row["name"],
                town=row["town"],
                hiring_page=row["hiring_page"],
                note=row["note"],
                board=Board(row["system"], row["board"]) if row["system"] else None,
            )
            for row in csv.DictReader(f)
        ]


def to_check_by_hand(
    employers: list[Employer], find: Callable[[str], list[Place]]
) -> list[dict[str, str | float]]:
    """The ones the app links to instead of listing, with where they are."""
    rows = []
    for employer in employers:
        if employer.board:
            continue
        place = next((p for p in find(employer.town) if p.lat is not None), None)
        if not place:
            raise ValueError(f"no coordinates for {employer.town}, the town of {employer.name}")
        rows.append(
            {
                "name": employer.name,
                "town": place.label,
                "lat": place.lat,
                "lng": place.lng,
                "url": employer.hiring_page,
            }
        )
    return rows
