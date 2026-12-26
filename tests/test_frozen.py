"""The plan's acceptance checks, run on the exact list published on December 22, 2026."""

import math
from pathlib import Path

import httpx
import pytest

from pipeline.build import build
from pipeline.models import Role
from pipeline.place import Gazetteer
from pipeline.sources import simplify

pytestmark = pytest.mark.frozen
CACHE = Path(__file__).parent.parent / ".cache"


@pytest.fixture(scope="module")
def done():
    try:
        data = simplify.frozen(CACHE)
    except httpx.HTTPError as error:
        pytest.skip(f"the pinned list could not be downloaded: {error}")
    gazetteer = Gazetteer()
    rows = simplify.this_season(simplify.read(data), gazetteer.find)
    result = build(rows, gazetteer, now=1_798_000_000)
    result.row_count = len(rows)
    return result


def test_the_build_is_publishable(done):
    assert done.result.ok, done.result.problems


def test_no_apply_link_appears_twice(done):
    links = [link for p in done.postings for link in p.links]
    assert len(links) == len(set(links))


def test_every_row_is_shown_or_has_a_reason(done):
    assert done.row_count == len(done.postings) + len(done.dropped)
    assert all(d.reason for d in done.dropped)


def test_at_least_98_percent_of_us_cities_are_placed(done):
    assert done.status["us_locations_placed"] / done.status["us_locations"] >= 0.98


def test_the_known_misfiled_roles_are_other(done):
    titles = {(p.company_id, p.title): p.roles for p in done.postings}
    assert titles[("trc-companies", "Safety Intern")] == [Role.OTHER]
    langan = "langan-engineering-and-environmental-services"
    assert titles[(langan, "GIS Intern Co-op - GIS")] == [Role.OTHER]


def test_roles_within_30_miles_of_glen_mills(done):
    """Worked out here from scratch. The app's own answer is compared with this list."""
    start = (39.9015, -75.5049)

    def miles(place):
        a, b, c, d = map(math.radians, (*start, place.lat, place.lng))
        h = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2
        return 7917.5 * math.asin(math.sqrt(h))

    near = {p.id for p in done.places if p.lat is not None and miles(p) <= 30}
    found = {
        p.company_id for p in done.postings if near & set(p.place_ids) and Role.SOFTWARE in p.roles
    }
    assert {
        "toll-brothers",
        "amtrak",
        "vanguard",
        "perpay",
        "cencora",
        "chatham-financial",
        "universal-health-services",
    } <= found
