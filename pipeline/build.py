"""Run every step in order and return what should be published."""

from __future__ import annotations

import time
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from pipeline.check import Result, check
from pipeline.clean import company_id, slug
from pipeline.label import degrees_for, roles_for
from pipeline.merge import merge
from pipeline.models import Company, Dropped, Place, Posting, Precision, RawPosting
from pipeline.place import Gazetteer
from pipeline.size import load_companies


@dataclass
class Build:
    postings: list[Posting]
    companies: list[Company]
    places: list[Place]
    closed: dict[str, int]
    dropped: list[Dropped]
    unplaced: list[str]
    status: dict
    result: Result = field(repr=False)


def build(
    rows: list[RawPosting],
    gazetteer: Gazetteer,
    sources: dict[str, dict] | None = None,
    previous_count: int | None = None,
    now: int | None = None,
    recent_sizes: Path | None = None,
) -> Build:
    """Turn raw rows into checked, publishable records."""
    openings, dropped, closed = merge(rows)
    places: dict[str, Place] = {}
    unplaced: Counter[str] = Counter()
    postings: list[Posting] = []
    us_labels = us_placed = 0

    for opening in openings:
        found: list[Place] = []
        for label in opening.locations:
            here = gazetteer.find(label)
            if not here:
                here = [Place(id=slug(label), label=label, precision=Precision.COUNTRY)]
            pinned = any(p.lat is not None for p in here)
            names_city = any(p.city for p in here) or all(p.country is None for p in here)
            if names_city and not pinned:
                unplaced[label] += 1
            if gazetteer.is_us_city(label):
                us_labels += 1
                us_placed += pinned
            found.extend(here)
        if not found:
            found = [
                Place(id="not-stated", label="Location not stated", precision=Precision.COUNTRY)
            ]
        for place in found:
            places.setdefault(place.id, place)
        postings.append(
            Posting(
                id=opening.id,
                title=opening.title,
                company_id=company_id(opening.company),
                place_ids=list(dict.fromkeys(p.id for p in found)),
                roles=roles_for(opening.title, opening.category),
                degrees=degrees_for(opening.title, opening.degrees),
                posted_at=opening.posted_at,
                links=opening.links,
                keys=opening.keys,
                sources=opening.sources,
                work_mode=opening.work_mode,
                pay=opening.pay,
                names_season=opening.names_season,
            )
        )

    companies = load_companies([o.company for o in openings], recent=recent_sizes)
    place_list = sorted(places.values(), key=lambda p: p.id)
    result = check(postings, companies, place_list, us_labels, us_placed, previous_count)
    status = {
        "built_at": now or int(time.time()),
        "postings": len(postings),
        "companies": len(companies),
        "companies_with_size": sum(1 for c in companies if c.size_range),
        "newest_posting": max((p.posted_at for p in postings), default=0),
        "us_locations": us_labels,
        "us_locations_placed": us_placed,
        "sources": sources or {},
    }
    return Build(postings, companies, place_list, closed, dropped, sorted(unplaced), status, result)
