"""The main list: Summer 2027 internships, kept by SimplifyJobs and Pitt CSC.

https://github.com/SimplifyJobs/Summer2027-Internships
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import httpx

from pipeline.models import RawPosting

REPO = "https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships"
FILE = ".github/scripts/listings.json"
TERM = "Summer 2027"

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


def parse(data: bytes, term: str = TERM) -> tuple[list[RawPosting], int]:
    """Return the rows for one season, and how many rows were for other seasons."""
    rows, other = [], 0
    for item in json.loads(data):
        if term not in item.get("terms", []):
            other += 1
            continue
        rows.append(
            RawPosting(
                source="simplify",
                company=item["company_name"],
                title=item["title"],
                url=item["url"],
                locations=item.get("locations") or [],
                degrees=item.get("degrees") or [],
                terms=item["terms"],
                category=item.get("category"),
                posted_at=item.get("date_posted") or 0,
                updated_at=item.get("date_updated") or 0,
                is_open=bool(item.get("active")) and item.get("is_visible", True),
            )
        )
    return rows, other


def frozen(cache_dir: Path) -> bytes:
    return download(FROZEN_COMMIT, cache_dir / f"simplify-{FROZEN_COMMIT[:10]}.json", FROZEN_SHA256)
