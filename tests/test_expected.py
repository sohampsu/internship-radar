"""Comparing last season with this one, with invented employers around Philadelphia."""

from datetime import UTC, date, datetime

import pytest

from pipeline.employer import name_key, openings_page
from pipeline.expected import find_expected
from pipeline.models import RawPosting, Role
from pipeline.place import Gazetteer, miles_between

CHRISTMAS = date(2026, 12, 25)


def opening(company: str, title: str, town: str, listed: str, url: str = "", **values):
    return RawPosting(
        source="simplify",
        company=company,
        title=title,
        url=url
        or f"https://careers.{name_key(company)}.com/job/{abs(hash((title, town, listed)))}",
        locations=[town],
        posted_at=int(datetime.fromisoformat(listed).replace(tzinfo=UTC).timestamp()),
        **values,
    )


@pytest.fixture(scope="module")
def compare():
    find = Gazetteer().find
    return lambda last, this=(), today=CHRISTMAS: find_expected(list(last), list(this), find, today)


def shown(expected) -> list[tuple]:
    return [(o.company_id, o.title, o.place_ids, str(o.listed_on)) for o in expected.openings]


def test_an_employer_with_nothing_near_the_town_this_season_is_expected(compare):
    result = compare([opening("Acorn", "Software Engineer Intern", "Exton, PA", "2026-02-18")])
    assert shown(result) == [("acorn", "Software Engineer Intern", ["exton-pa"], "2026-02-18")]
    assert result.openings[0].roles == [Role.SOFTWARE]
    assert result.names == {"acorn": "Acorn"}
    assert result.page("acorn") == "https://careers.acorn.com/"


def test_an_opening_within_25_miles_means_the_employer_is_back(compare):
    last = [
        opening("Acorn", "Software Engineer Intern", "Exton, PA", "2026-02-18"),
        opening("Acorn", "Software Engineer Intern", "Boston, MA", "2026-02-18"),
    ]
    this = [opening("Acorn", "Data Science Intern", "West Chester, PA", "2026-10-01")]
    assert shown(compare(last, this)) == [
        ("acorn", "Software Engineer Intern", ["boston-ma"], "2026-02-18")
    ]


def test_a_closed_opening_still_means_the_employer_is_back(compare):
    last = [opening("Acorn", "Software Engineer Intern", "Exton, PA", "2026-02-18")]
    this = [opening("Acorn", "Software Intern", "Exton, PA", "2026-10-01", is_open=False)]
    assert not compare(last, this).openings


def test_only_tech_internships_in_us_towns_are_taken_from_last_season(compare):
    last = [
        opening("Acorn", "Software Engineer Intern", "Exton, PA", "2026-02-18"),
        opening("Birch", "Accounting Intern", "Exton, PA", "2026-02-18"),
        opening("Cedar", "Firmware Co-op, January Start", "Exton, PA", "2026-01-02"),
        opening("Dogwood", "Software Engineer Intern", "Leeds, UK", "2026-02-18"),
        opening("Elder", "Software Engineer Intern", "Remote in USA", "2026-02-18"),
    ]
    assert [o.company_id for o in compare(last).openings] == ["acorn"]


def test_any_opening_this_season_means_the_employer_is_back(compare):
    last = [opening("Acorn", "Software Engineer Intern", "Exton, PA", "2026-02-18")]
    this = [opening("Acorn", "Accounting Intern", "Exton, PA", "2026-10-01")]
    assert not compare(last, this).openings


@pytest.mark.parametrize(
    ("name", "this"),
    [
        ("Acorn Corporation", opening("The Acorn Group", "Data Intern", "Exton, PA", "2026-10-01")),
        (
            "Growing Tomorrow",
            opening(
                "Acorn",
                "Data Science Intern",
                "Exton, PA",
                "2026-10-01",
                "https://acorn.wd5.myworkdayjobs.com/en-US/Careers/job/Exton/Data-Intern_R77",
            ),
        ),
    ],
)
def test_the_same_employer_is_known_by_its_name_or_its_openings_page(compare, name, this):
    page = "https://acorn.wd5.myworkdayjobs.com/careers/job/Exton-PA/Software-Intern_R12"
    last = [opening(name, "Software Engineer Intern", "Exton, PA", "2026-02-18", page)]
    assert compare(last).openings
    assert not compare(last, [this]).openings


def test_the_name_in_use_now_is_the_one_shown(compare):
    page = "https://acorn.wd5.myworkdayjobs.com/careers/job/Town/Intern_R{}"
    slogan, day = "Growing Tomorrow", "2026-02-18"
    last = [
        opening(slogan, f"Software Intern {n}", "Exton, PA", day, page.format(n)) for n in range(3)
    ]
    this = [opening("Acorn", "Data Science Intern", "Boston, MA", "2026-10-01", page.format(9))]
    assert compare(last, this).names == {"acorn": "Acorn"}


def test_a_role_is_kept_once_a_town_from_the_day_it_first_appeared(compare):
    title = "Software Engineer Intern"
    job = "https://acorn.wd5.myworkdayjobs.com/careers/job/Exton/Intern_R1"
    last = [
        opening("Acorn", title, "Exton, PA", "2026-03-01"),
        opening("Acorn", title, "Exton, PA", "2026-02-18"),
        opening("Acorn", title, "Malvern, PA", "2026-02-18"),
        opening("Acorn", title, "Media, PA", "2026-04-02"),
        opening("Birch", "Data Science Intern", "Exton, PA", "2026-02-20", job),
        opening("Birch Holdings of America", "Data Science Intern", "Exton, PA", "2026-02-20", job),
    ]
    assert shown(compare(last)) == [
        ("acorn", title, ["exton-pa", "malvern-pa"], "2026-02-18"),
        ("birch", "Data Science Intern", ["exton-pa"], "2026-02-20"),
        ("acorn", title, ["media-pa"], "2026-04-02"),
    ]


def test_it_counts_how_many_of_those_due_by_now_are_back(compare):
    last = [
        opening("Acorn", "Software Engineer Intern", "Exton, PA", "2025-09-10"),
        opening("Acorn", "Data Science Intern", "Exton, PA", "2026-03-01"),
        opening("Birch", "Software Engineer Intern", "Exton, PA", "2025-10-10"),
        opening("Cedar", "Software Engineer Intern", "Exton, PA", "2025-12-25"),
        opening("Dogwood", "Software Engineer Intern", "Exton, PA", "2025-12-26"),
    ]
    this = [opening("Acorn", "Data Science Intern", "Media, PA", "2026-10-01")]
    result = compare(last, this)
    assert (result.due, result.back) == (3, 1)


@pytest.mark.parametrize(
    ("link", "page"),
    [
        (
            "https://acorn.wd5.myworkdayjobs.com/en-US/Careers/job/Exton-PA/Intern_R1",
            "https://acorn.wd5.myworkdayjobs.com/Careers",
        ),
        (
            "https://wd1.myworkdaysite.com/en-US/recruiting/acorn/External/job/Exton/Intern_R1",
            "https://wd1.myworkdaysite.com/recruiting/acorn/External",
        ),
        (
            "https://abcd.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/12",
            "https://abcd.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/jobs",
        ),
        ("https://careers-acorn.icims.com/jobs/12/job", "https://careers-acorn.icims.com/jobs/search"),
        ("https://job-boards.greenhouse.io/acorn/jobs/1", "https://job-boards.greenhouse.io/acorn"),
        (
            "https://boards.greenhouse.io/embed/job_app?for=acorn&token=1",
            "https://boards.greenhouse.io/acorn",
        ),
        ("https://boards.greenhouse.io/embed/job_app?token=1", None),
        ("https://jobs.lever.co/acorn/1b50836b/apply", "https://jobs.lever.co/acorn"),
        ("https://jobs.smartrecruiters.com/Acorn/74", "https://careers.smartrecruiters.com/Acorn"),
        ("https://jobs.gem.com/acorn/am9i", "https://jobs.gem.com/acorn"),
        ("https://careers.acorn.com/us/en/job/715", "https://careers.acorn.com/"),
        ("https://www.acorn.com/about/careers/apply/12", "https://www.acorn.com/about/careers"),
        ("https://www.acorn.com/openings/12", "https://www.acorn.com/"),
        ("https://recruiting.paylocity.com/Recruiting/Jobs/Details/12", None),
        ("mailto:jobs@example.com", None),
    ],
)  # fmt: skip
def test_a_link_to_one_opening_leads_to_the_page_with_all_of_them(link, page):
    assert openings_page(link) == page


def test_distance_agrees_with_a_known_one():
    philadelphia, new_york = (39.9526, -75.1652), (40.7128, -74.0060)
    assert miles_between(*philadelphia, *new_york) == pytest.approx(80.6, abs=0.5)
    assert miles_between(*philadelphia, *philadelphia) == 0
