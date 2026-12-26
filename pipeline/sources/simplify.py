"""The main list: Summer 2027 internships, kept by SimplifyJobs and Pitt CSC.

https://github.com/SimplifyJobs/Summer2027-Internships
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from datetime import datetime
from pathlib import Path

import httpx

from pipeline.models import Place, RawPosting
from pipeline.season import LAST_TERM, TERM, is_tech_internship, is_this_season, terms_for

REPO = "https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships"
FILE = ".github/scripts/listings.json"

# The list as it stood on December 22, 2026. The acceptance checks run on it, so their results
# never drift.
FROZEN_COMMIT = "47c1744a810156085bc4900e7a0697830cf87592"
FROZEN_SHA256 = "9c5c69931d963313504a927534c9a5c7f77094ba99b21c58fd08e4f6260611eb"
# And on April 26, 2026. The list only keeps eight months of openings, so it takes both of these
# to see last season, from August 30, 2025.
LAST_SPRING_COMMIT = "2817343020324d26074e4ce86cc5a2440c72fd07"
LAST_SPRING_SHA256 = "daa8e438461d6e07859f37d8766a1d470c04acdbbea452c75ad271ed2f3de040"
LAST_SEASON_ENDED = int(datetime.fromisoformat("2026-07-01T00:00:00+00:00").timestamp())


def download(commit: str = "dev", cache: Path | None = None, sha256: str | None = None) -> bytes:
    """Fetch the list. A pinned version is cached and its contents are verified."""
    if cache and cache.exists():
        data = cache.read_bytes()
    else:
        response = httpx.get(f"{REPO}/{commit}/{FILE}", timeout=90, follow_redirects=True)
        response.raise_for_status()
        data = response.content
    if sha256 and hashlib.sha256(data).hexdigest() != sha256:
        raise ValueError("the pinned list does not match its recorded checksum")
    if cache and not cache.exists():
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(data)
    return data


def read(data: bytes) -> list[RawPosting]:
    """Every row in the list, whatever season it is for."""
    return [
        RawPosting(
            source="simplify",
            company=item["company_name"],
            title=item["title"],
            url=item["url"],
            locations=item.get("locations") or [],
            degrees=item.get("degrees") or [],
            # The list writes "N/A" when it couldn't tell the season.
            terms=[term for term in item.get("terms") or [] if term != "N/A"],
            category=item.get("category"),
            posted_at=item.get("date_posted") or 0,
            updated_at=item.get("date_updated") or 0,
            is_open=bool(item.get("active")) and item.get("is_visible", True),
        )
        for item in json.loads(data)
    ]


def this_season(rows: list[RawPosting], find: Callable[[str], list[Place]]) -> list[RawPosting]:
    """The rows for Summer 2027, and US tech rows with no season that are most likely for it."""
    kept = [row for row in rows if TERM in row.terms]
    for row in rows:
        if row.terms or not is_this_season(row.title, row.posted_at):
            continue
        in_us = any(place.country == "US" for label in row.locations for place in find(label))
        if in_us and is_tech_internship(row.title, row.category):
            kept.append(row.model_copy(update={"terms": terms_for(row.title)}))
    return kept


def last_season(rows: list[RawPosting]) -> list[RawPosting]:
    """The rows for Summer 2026, open or closed."""
    return [r for r in rows if LAST_TERM in r.terms and r.posted_at < LAST_SEASON_ENDED]


def _pinned(commit: str, sha256: str, cache_dir: Path) -> bytes:
    return download(commit, cache_dir / f"simplify-{commit[:10]}.json", sha256)


def frozen(cache_dir: Path) -> bytes:
    return _pinned(FROZEN_COMMIT, FROZEN_SHA256, cache_dir)


def last_spring(cache_dir: Path) -> bytes:
    return _pinned(LAST_SPRING_COMMIT, LAST_SPRING_SHA256, cache_dir)
