"""The main list: Summer 2027 internships, kept by SimplifyJobs and Pitt CSC.

https://github.com/SimplifyJobs/Summer2027-Internships
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable
from pathlib import Path

import httpx

from pipeline.models import Place, RawPosting
from pipeline.season import TERM, is_tech_internship, is_this_season, terms_for

REPO = "https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships"
FILE = ".github/scripts/listings.json"

# The exact version the acceptance checks run on, so their results never drift.
FROZEN_COMMIT = "47c1744a810156085bc4900e7a0697830cf87592"
FROZEN_SHA256 = "9c5c69931d963313504a927534c9a5c7f77094ba99b21c58fd08e4f6260611eb"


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


def frozen(cache_dir: Path) -> bytes:
    return download(FROZEN_COMMIT, cache_dir / f"simplify-{FROZEN_COMMIT[:10]}.json", FROZEN_SHA256)
