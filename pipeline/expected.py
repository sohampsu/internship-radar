"""Find employers that listed tech internships in a town last season and nothing there since.

Last season's dates show when to look again. The same employer is recognised by its name or by
the page where it lists its openings, because some change the name they list under.

Not everyone comes back, so this also counts how many of those due by now have.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta

from pipeline.clean import clean_title, company_id, job_key, squash
from pipeline.employer import name_key, openings_page, page_key
from pipeline.label import roles_for
from pipeline.models import PastOpening, Place, RawPosting
from pipeline.place import miles_between
from pipeline.season import fits_summer, is_tech_internship

# An opening this close to a town counts as that town's.
NEARBY = 25


@dataclass
class Expected:
    openings: list[PastOpening] = field(default_factory=list)
    places: dict[str, Place] = field(default_factory=dict)
    names: dict[str, str] = field(default_factory=dict)
    """What to call each employer, by company ID."""
    links: dict[str, list[str]] = field(default_factory=lambda: defaultdict(list))
    """Each employer's links from last season, by company ID."""
    due: int = 0
    """How many times an employer had listed in a town by this day last season."""
    back: int = 0
    """How many of those have listed near it again."""

    def page(self, company: str) -> str | None:
        """Where an employer lists its openings."""
        pages = Counter(filter(None, map(openings_page, self.links[company])))
        return pages.most_common(1)[0][0] if pages else None


class _Employers:
    """Groups the names and openings pages that belong to one employer."""

    def __init__(self, last: list[RawPosting], this: list[RawPosting]):
        self._above: dict[str, str] = {}
        for row in last + this:
            if page := openings_page(row.url):
                self._above[self.of(row)] = self._top(page_key(page))
        # A name in use now is shown over any used last season.
        self._names: dict[str, Counter[str]] = defaultdict(Counter)
        for rows, weight in ((last, 1), (this, 1_000_000)):
            for row in rows:
                self._names[self.of(row)][squash(row.company)] += weight

    def _top(self, mark: str) -> str:
        while (above := self._above.setdefault(mark, mark)) != mark:
            mark = above
        return mark

    def of(self, row: RawPosting) -> str:
        return self._top(f"name:{name_key(row.company)}")

    def name(self, employer: str) -> str:
        used = self._names[employer]
        return min(used, key=lambda name: (-used[name], len(name), name))


def find_expected(
    last: list[RawPosting],
    this: list[RawPosting],
    find: Callable[[str], list[Place]],
    today: date | None = None,
) -> Expected:
    """Compare two seasons, town by town. Openings that have closed count in both.

    Only tech internships are taken from last season. This season, any opening near the town
    means the employer is back.
    """
    last = [r for r in last if is_tech_internship(r.title, r.category) and fits_summer(r.title)]
    a_year_ago = (today or datetime.now(UTC).date()) - timedelta(days=365)
    known: dict[str, list[Place]] = {}

    def towns(row: RawPosting) -> list[Place]:
        for label in row.locations:
            if label not in known:
                known[label] = [
                    p for p in find(label) if p.country == "US" and p.city and p.lat is not None
                ]
        return [town for label in row.locations for town in known[label]]

    employers = _Employers(last, this)
    listed: dict[str, set[tuple[float, float]]] = defaultdict(set)
    for row in this:
        listed[employers.of(row)].update((town.lat, town.lng) for town in towns(row))

    expected = Expected()
    back: dict[tuple[str, str], bool] = {}
    seen: set[tuple[str, ...]] = set()
    # One record for each role an employer listed on one day, with the towns that were new to it.
    records: dict[tuple[str, str, date], PastOpening] = {}
    for row in sorted(last, key=lambda row: row.posted_at):
        employer, title = employers.of(row), clean_title(row.title)
        day = datetime.fromtimestamp(row.posted_at, UTC).date()
        for town in towns(row):
            if (employer, town.id) not in back:
                back[employer, town.id] = any(
                    miles_between(town.lat, town.lng, *at) <= NEARBY for at in listed[employer]
                )
                if day <= a_year_ago:
                    expected.due += 1
                    expected.back += back[employer, town.id]
            if back[employer, town.id]:
                continue
            role, job = (employer, title.lower(), town.id), (job_key(row.url), town.id)
            if role in seen or job in seen:
                continue
            seen |= {role, job}
            if (employer, title.lower(), day) not in records:
                records[employer, title.lower(), day] = PastOpening(
                    company_id=company_id(employers.name(employer)),
                    title=title,
                    place_ids=[],
                    roles=roles_for(row.title, row.category),
                    listed_on=day,
                )
            record = records[employer, title.lower(), day]
            record.place_ids.append(town.id)
            expected.places[town.id] = town
            expected.names[record.company_id] = employers.name(employer)
            expected.links[record.company_id].append(row.url)
    expected.openings = list(records.values())
    return expected
