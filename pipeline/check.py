"""Stop a bad build before it replaces good data."""

from __future__ import annotations

from dataclasses import dataclass, field

from pipeline.models import Company, Place, Posting, Precision

MAX_DROP = 0.40
MIN_US_PLACED = 0.97


@dataclass
class Result:
    problems: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.problems


def check(
    postings: list[Posting],
    companies: list[Company],
    places: list[Place],
    us_labels: int,
    us_placed: int,
    previous_count: int | None = None,
) -> Result:
    """Return every reason not to publish, so one run shows all of them."""
    result = Result()
    company_ids = {c.id for c in companies}
    place_ids = {p.id for p in places}

    if not postings:
        result.problems.append("no open postings")
        return result
    if previous_count and len(postings) < previous_count * (1 - MAX_DROP):
        result.problems.append(
            f"postings fell from {previous_count} to {len(postings)}, more than {MAX_DROP:.0%}"
        )

    seen_ids: set[str] = set()
    seen_links: dict[str, str] = {}
    for posting in postings:
        where = f"{posting.company_id}: {posting.title}"
        if posting.id in seen_ids:
            result.problems.append(f"posting ID used twice, {where}")
        seen_ids.add(posting.id)
        if not (posting.title and posting.links and posting.roles and posting.place_ids):
            result.problems.append(f"a required field is empty, {where}")
        if posting.company_id not in company_ids:
            result.problems.append(f"unknown company, {where}")
        for place in posting.place_ids:
            if place not in place_ids:
                result.problems.append(f"unknown place {place}, {where}")
        for link in posting.links:
            if link in seen_links and seen_links[link] != posting.id:
                result.problems.append(f"apply link appears twice, {where}")
            seen_links[link] = posting.id

    for place in places:
        pinned = place.lat is not None and place.lng is not None
        if place.precision in (Precision.ADDRESS, Precision.CITY) and not pinned:
            result.problems.append(f"no coordinates for {place.label}")
        if pinned and not (-90 <= place.lat <= 90 and -180 <= place.lng <= 180):
            result.problems.append(f"impossible coordinates for {place.label}")

    share = us_placed / us_labels if us_labels else 1
    line = f"{us_placed} of {us_labels} US city locations placed ({share:.1%})"
    (result.notes if share >= MIN_US_PLACED else result.problems).append(line)
    sized = sum(1 for c in companies if c.size_range)
    result.notes.append(f"{sized} of {len(companies)} companies have a size")
    return result
