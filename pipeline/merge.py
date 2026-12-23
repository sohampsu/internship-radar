"""Combine rows that describe the same opening, and keep a record of every row not shown."""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field

from pipeline.clean import clean_title, clean_url, company_id, job_key, short_id, squash
from pipeline.models import Dropped, RawPosting, WorkMode


@dataclass
class Merged:
    """An opening after merging, before places, roles and company facts are added."""

    id: str
    company: str
    title: str
    locations: list[str]
    degrees: list[str]
    category: str | None
    posted_at: int
    links: list[str]
    keys: list[str]
    sources: list[str]
    work_mode: WorkMode | None
    pay: str | None
    names_season: bool
    rows: list[RawPosting] = field(repr=False, default_factory=list)


def _title_key(title: str) -> str:
    return re.sub(r"[^a-z0-9+#]+", " ", clean_title(title).lower()).strip()


def _unique(values) -> list[str]:
    return list(dict.fromkeys(v for v in values if v))


def merge(rows: list[RawPosting]) -> tuple[list[Merged], list[Dropped], dict[str, int]]:
    """Merge open rows into openings.

    1. The same employer job ID is always the same opening.
    2. The same company, title and set of places is shown as one opening with several links.

    Returns the openings, the reason for every other row, and the closed job IDs with the
    time each was last updated.
    """
    dropped: list[Dropped] = []
    closed: dict[str, int] = {}
    usable: list[tuple[RawPosting, str, str]] = []

    def drop(row: RawPosting, reason: str, into: str | None = None) -> None:
        dropped.append(
            Dropped(
                source=row.source,
                company=row.company,
                title=row.title,
                url=row.url,
                reason=reason,
                merged_into=into,
            )
        )

    for row in rows:
        try:
            link, key = clean_url(row.url), job_key(row.url)
        except ValueError:
            drop(row, "no working link")
            continue
        if not squash(row.title) or not squash(row.company):
            drop(row, "no title or company")
        elif not row.is_open:
            closed[key] = max(closed.get(key, 0), row.updated_at)
            drop(row, "closed")
        else:
            usable.append((row, link, key))

    # Oldest first, so an opening keeps its ID when the employer adds another link later.
    usable.sort(key=lambda item: (item[0].posted_at, item[2]))

    by_key: dict[str, list[tuple[RawPosting, str, str]]] = defaultdict(list)
    for item in usable:
        by_key[item[2]].append(item)

    by_content: dict[tuple, list[list[tuple[RawPosting, str, str]]]] = defaultdict(list)
    for group in by_key.values():
        first = group[0][0]
        places = frozenset(squash(p).lower() for row, _, _ in group for p in row.locations)
        by_content[(company_id(first.company), _title_key(first.title), places)].append(group)

    openings: list[Merged] = []
    for groups in by_content.values():
        items = [item for group in groups for item in group]
        first, _, first_key = items[0]
        opening = Merged(
            id=short_id(first_key),
            company=squash(first.company),
            title=clean_title(first.title),
            locations=_unique(squash(p) for row, _, _ in items for p in row.locations),
            degrees=_unique(d for row, _, _ in items for d in row.degrees),
            category=next((row.category for row, _, _ in items if row.category), None),
            posted_at=min(row.posted_at for row, _, _ in items),
            links=_unique(group[0][1] for group in groups),
            keys=_unique(key for _, _, key in items),
            sources=_unique(row.source for row, _, _ in items),
            work_mode=next((row.work_mode for row, _, _ in items if row.work_mode), None),
            pay=next((row.pay for row, _, _ in items if row.pay), None),
            names_season=any(row.terms for row, _, _ in items),
            rows=[row for row, _, _ in items],
        )
        openings.append(opening)
        for index, (row, _, key) in enumerate(items):
            if index:
                same_job = key == first_key
                drop(
                    row, "same job ID" if same_job else "same company, title and places", opening.id
                )

    # Show one name per company: the most common one, then the shortest.
    names: dict[str, Counter[str]] = defaultdict(Counter)
    for opening in openings:
        names[company_id(opening.company)][opening.company] += 1
    for opening in openings:
        counts = names[company_id(opening.company)]
        opening.company = min(counts, key=lambda n: (-counts[n], len(n), n))

    # A job that is open in any row is open.
    open_keys = {key for opening in openings for key in opening.keys}
    closed = {key: at for key, at in closed.items() if key not in open_keys}
    openings.sort(key=lambda o: (-o.posted_at, o.id))
    return openings, dropped, closed
