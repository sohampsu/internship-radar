"""The plan's acceptance checks, run on the exact list published on December 22, 2026."""

import json
import math
from datetime import date
from pathlib import Path

import httpx
import pytest

from pipeline.build import build
from pipeline.expected import find_expected
from pipeline.models import Role
from pipeline.place import Gazetteer
from pipeline.sources import simplify

pytestmark = pytest.mark.frozen
CACHE = Path(__file__).parent.parent / ".cache"
GLEN_MILLS = (39.9015, -75.5049)


def miles(start, place):
    a, b, c, d = map(math.radians, (*start, place.lat, place.lng))
    h = math.sin((c - a) / 2) ** 2 + math.cos(a) * math.cos(c) * math.sin((d - b) / 2) ** 2
    return 7917.5 * math.asin(math.sqrt(h))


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
    near = {p.id for p in done.places if p.lat is not None and miles(GLEN_MILLS, p) <= 30}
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


@pytest.fixture(scope="module")
def seasons():
    try:
        return simplify.last_spring(CACHE), simplify.frozen(CACHE)
    except httpx.HTTPError as error:
        pytest.skip(f"the pinned lists could not be downloaded: {error}")


@pytest.fixture(scope="module")
def expected(seasons):
    spring, december = map(simplify.read, seasons)
    find = Gazetteer().find
    this = simplify.this_season(december, find)
    last = simplify.last_season(spring + december)
    return find_expected(last, this, find, today=date(2026, 12, 22))


def test_nobody_said_to_be_missing_has_an_opening_there_this_season(expected, seasons):
    """Checked on the raw list, by the town's own name instead of by distance."""
    listed = {
        (row["company_name"].lower(), place)
        for row in json.loads(seasons[1])
        if "Summer 2027" in row["terms"]
        for place in row["locations"]
    }
    assert len(expected.openings) > 1000
    wrong = [
        (opening.company_id, place)
        for opening in expected.openings
        for place in opening.place_ids
        if (expected.names[opening.company_id].lower(), expected.places[place].label) in listed
    ]
    assert not wrong, wrong[:20]


def test_employers_near_glen_mills_that_had_not_opened_yet(expected):
    near = {id for id, place in expected.places.items() if miles(GLEN_MILLS, place) <= 30}
    dates = {}
    for opening in expected.openings:
        if near & set(opening.place_ids):
            dates.setdefault(opening.company_id, str(opening.listed_on))
    assert dates["vistra"] == "2026-02-18"
    assert dates["ipipeline"] == "2026-03-06"
    assert not {"vanguard", "amtrak", "toll-brothers", "merck", "msd"} & dates.keys()


def test_more_than_half_of_those_due_by_then_had_come_back(expected):
    """What the README says about how good a guide last season is."""
    assert expected.due > 2000
    assert 0.5 < expected.back / expected.due < 0.6
