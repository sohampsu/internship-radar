"""Which openings count as Summer 2027, above all the ones that don't say."""

import json

import pytest

from pipeline.build import build
from pipeline.place import Gazetteer
from pipeline.season import TERM, is_this_season
from pipeline.sources import simplify

NOVEMBER, LAST_MAY = 1_794_000_000, 1_779_000_000


@pytest.fixture(scope="module")
def gazetteer():
    return Gazetteer()


@pytest.mark.parametrize(
    ("title", "posted", "expected"),
    [
        ("Software Intern, Summer 2027", 0, True),
        ("Software Intern", 1790000000, True),
        ("Software Intern", 1760000000, False),
        ("Software Intern, Summer 2026", 1790000000, False),
        ("Software Intern (Fall 2026)", 1790000000, False),
        ("Software Co-op, Spring 2027", 1790000000, False),
        ("Software Intern - 2027", 0, True),
        ("Flight Software Intern - Spring/Summer 2027", 0, True),
        ("Software Intern (Spring or Summer)", 1790000000, True),
        ("Electrical Engineering - 2027 January Co-Op", 1790000000, False),
        ("Firmware Co-op (Sept-Dec 2027)", 1790000000, False),
        ("Hardware Intern (May-Aug 2027)", 0, True),
    ],
)
def test_a_title_or_a_date_decides_the_season(title, posted, expected):
    assert is_this_season(title, posted) is expected


def listing(number: int, title: str, terms: list[str], **values) -> dict:
    return {
        "company_name": "Example Co",
        "title": title,
        "url": f"https://example.com/jobs/{number}",
        "locations": ["Media, PA"],
        "terms": terms,
        "active": True,
        "date_posted": NOVEMBER,
    } | values


def test_openings_with_no_season_are_added_when_they_are_us_tech_jobs_from_this_year(gazetteer):
    data = [
        listing(1, "Software Engineer Intern", [TERM]),
        listing(2, "Accounting Intern", [TERM]),
        listing(3, "Software Engineer Intern", ["Fall 2026"]),
        listing(4, "Data Engineer Intern", ["N/A"]),
        listing(5, "Firmware Intern 2027", ["N/A"]),
        listing(6, "Data Engineer Intern", ["N/A"], date_posted=LAST_MAY),
        listing(7, "Data Engineer Intern - Winter Term", ["N/A"]),
        listing(8, "Accounting Intern", ["N/A"]),
        listing(9, "Data Engineer Intern", ["N/A"], locations=["Leeds, UK"]),
        listing(10, "Data Engineer Intern", ["N/A"], locations=["Leeds, UK", "Exton, PA"]),
        listing(11, "Senior Software Engineer, Intern Experience", ["N/A"]),
    ]
    rows = simplify.this_season(simplify.read(json.dumps(data).encode()), gazetteer.find)
    assert [(row.url.rsplit("/", 1)[1], bool(row.terms)) for row in rows] == [
        ("1", True),
        ("2", True),
        ("4", False),
        ("5", True),
        ("10", False),
    ]
    done = build(rows, gazetteer, now=NOVEMBER)
    assert {p.title: p.names_season for p in done.postings} == {
        "Software Engineer Intern": True,
        "Accounting Intern": True,
        "Data Engineer Intern": False,
        "Firmware Intern 2027": True,
    }


def test_one_listing_that_names_the_season_settles_it_for_the_job(gazetteer):
    data = [
        listing(1, "Data Engineer Intern", ["N/A"]),
        listing(1, "Data Engineer Intern", [TERM], date_posted=NOVEMBER + 5),
    ]
    rows = simplify.this_season(simplify.read(json.dumps(data).encode()), gazetteer.find)
    (posting,) = build(rows, gazetteer, now=NOVEMBER).postings
    assert posting.names_season
