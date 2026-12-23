import httpx
import pytest

from pipeline.models import RawPosting, WorkMode
from pipeline.place import Gazetteer
from pipeline.sources import local
from pipeline.sources.boards import (
    Board,
    Boards,
    Job,
    board_of,
    extra_postings,
    is_this_season,
    read_boards,
    recheck,
    tidy_places,
)
from pipeline.sources.simplify import TERM

UUID = "09846827-b931-4a9f-bd64-c3bb8860187b"
# Shortened answers in the shape each system documents.
GREENHOUSE = {
    "jobs": [
        {
            "id": 111,
            "title": "Software Engineer Intern, Summer 2027",
            "absolute_url": "https://boards.greenhouse.io/acme/jobs/111",
            "location": {"name": "Philadelphia, Pennsylvania, United States"},
            "first_published": "2026-10-01T09:00:00-04:00",
        },
        {
            "id": 222,
            "title": "Internal Auditor",
            "absolute_url": "https://boards.greenhouse.io/acme/jobs/222",
            "location": {"name": "Philadelphia, PA"},
        },
    ]
}
LEVER = [
    {
        "id": UUID,
        "text": "Data Analyst",
        "hostedUrl": f"https://jobs.lever.co/acme/{UUID}",
        "categories": {"commitment": "Internship", "location": "King of Prussia, PA"},
        "workplaceType": "hybrid",
        "createdAt": 1790000000000,
        "salaryRange": {"currency": "USD", "interval": "per-hour-wage", "min": 25, "max": 32.5},
    }
]
ASHBY = {
    "jobs": [
        {
            "id": UUID,
            "title": "Machine Learning Engineer",
            "employmentType": "Intern",
            "jobUrl": f"https://jobs.ashbyhq.com/acme/{UUID}",
            "location": "HQ",
            "address": {
                "postalAddress": {
                    "addressLocality": "Malvern",
                    "addressRegion": "Pennsylvania",
                    "addressCountry": "USA",
                }
            },
            "secondaryLocations": [{"location": "Remote - US"}],
            "workplaceType": "OnSite",
            "publishedAt": "2026-11-02T10:00:00.000+00:00",
            "compensation": {
                "summaryComponents": [
                    {
                        "compensationType": "Salary",
                        "interval": "1 HOUR",
                        "currencyCode": "USD",
                        "minValue": 40,
                        "maxValue": 52,
                    }
                ]
            },
        }
    ]
}


def server(request: httpx.Request) -> httpx.Response:
    answers = {
        "boards-api.greenhouse.io": GREENHOUSE,
        "api.lever.co": LEVER,
        "api.ashbyhq.com": ASHBY,
    }
    if "gone" in request.url.path:
        return httpx.Response(404)
    return httpx.Response(200, json=answers[request.url.host])


def read(*boards: Board):
    http = httpx.Client(transport=httpx.MockTransport(server))
    return read_boards(boards, http, pause=0, log=lambda _: None)


@pytest.mark.parametrize(
    ("url", "board"),
    [
        ("https://job-boards.greenhouse.io/Acme/jobs/1?gh_jid=1", Board("greenhouse", "acme")),
        ("https://job-boards.eu.greenhouse.io/imc/jobs/1", Board("greenhouse", "imc", ".eu")),
        (
            "https://boards.greenhouse.io/embed/job_app?for=acme&token=1",
            Board("greenhouse", "acme"),
        ),
        ("https://boards.greenhouse.io/embed/job_app?token=1", None),
        (f"https://jobs.lever.co/acme/{UUID}/apply", Board("lever", "acme")),
        ("https://jobs.ashbyhq.com/The%20Acme%20Co/x", Board("ashby", "The Acme Co")),
        ("https://acme.wd5.myworkdayjobs.com/x/job/y_R1", None),
    ],
)
def test_links_name_their_board(url, board):
    assert board_of(url) == board


def test_board_names_are_safe_in_an_address():
    assert Board("ashby", "The Acme Co").address.startswith(
        "https://api.ashbyhq.com/posting-api/job-board/The%20Acme%20Co?"
    )


def test_each_system_is_read_into_the_same_shape():
    boards = read(Board("greenhouse", "acme"), Board("lever", "acme"), Board("ashby", "acme"))
    green, lever, ashby = (list(jobs.values()) for jobs in boards.jobs.values())
    assert [j.is_internship for j in green] == [True, False]
    assert (lever[0].work_mode, lever[0].pay) == (WorkMode.HYBRID, "$25 to $32.50 an hour")
    assert (ashby[0].work_mode, ashby[0].pay) == (WorkMode.ONSITE, "$40 to $52 an hour")
    assert ashby[0].locations == ["Malvern, Pennsylvania", "Remote - US"]


def test_a_board_that_fails_changes_nothing():
    boards = read(Board("greenhouse", "gone"), Board("lever", "acme"))
    assert boards.failed == [Board("greenhouse", "gone")]
    row = RawPosting(
        source="simplify",
        company="Gone",
        title="Intern",
        url="https://boards.greenhouse.io/gone/jobs/9",
    )
    assert recheck([row], boards, now=5) == ([row], 0)


def posting(url: str, **values) -> RawPosting:
    return RawPosting(source="simplify", company="Acme", title="Intern", url=url, **values)


def test_recheck_closes_what_the_employer_took_down_and_fills_in_the_rest():
    boards = read(Board("greenhouse", "acme"), Board("lever", "acme"))
    rows = [
        posting("https://boards.greenhouse.io/acme/jobs/111"),
        posting("https://boards.greenhouse.io/acme/jobs/999"),
        posting(f"https://jobs.lever.co/acme/{UUID}/apply"),
        posting("https://example.com/jobs/1"),
    ]
    after, closed = recheck(rows, boards, now=5)
    assert closed == 1
    assert [row.is_open for row in after] == [True, False, True, True]
    assert after[1].updated_at == 5
    assert (after[2].work_mode, after[2].pay) == (WorkMode.HYBRID, "$25 to $32.50 an hour")
    assert rows[1].is_open, "the rows passed in are left alone"


def test_a_board_that_lists_none_of_the_postings_is_not_believed():
    boards = read(Board("greenhouse", "acme"))
    rows = [posting(f"https://boards.greenhouse.io/acme/jobs/{n}") for n in (7, 8)]
    assert recheck(rows, boards, now=5) == (rows, 0)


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
def test_only_this_season_is_added(title, posted, expected):
    assert is_this_season(Job("k", title, "u", [], posted)) is expected


def test_place_labels_are_rewritten_one_to_a_town():
    labels = ["San Francisco, CA; New York, NY", "US-CA-San Jose", "Washington, D.C. (Hybrid)"]
    assert tidy_places(labels) == [
        "San Francisco, CA",
        "New York, NY",
        "San Jose, CA",
        "Washington, DC",
    ]
    assert tidy_places(["Remote - US", "Remote"]) == ["Remote in USA"]
    assert tidy_places(["Devens, MA & Somerville, MA"]) == ["Devens, MA", "Somerville, MA"]
    assert tidy_places(["New York"]) == ["New York, NY"], "a board means the city, not the state"


def test_extra_internships_are_added_once_and_only_if_they_are_tech_jobs_in_the_us():
    boards = read(Board("greenhouse", "acme"), Board("lever", "acme"), Board("ashby", "acme"))
    names = dict.fromkeys(boards.jobs, "Acme")
    find = Gazetteer().find
    extras = extra_postings(boards, names, {"greenhouse:111"}, find)
    assert [(e.title, e.locations) for e in extras] == [
        ("Data Analyst", ["King of Prussia, PA"]),
        ("Machine Learning Engineer", ["Malvern, Pennsylvania", "Remote in USA"]),
    ]


def test_every_local_employer_has_a_town_we_know_and_a_page_or_a_board():
    employers = local.load()
    assert len(employers) >= 5
    rows = local.to_check_by_hand(employers, Gazetteer().find)
    assert all(row["url"].startswith("https://") for row in rows)
    assert all(employer.note for employer in employers)


@pytest.mark.parametrize(
    ("title", "season"),
    [
        ("Software Engineering Intern, Summer 2027", [TERM]),
        ("Software Engineering Intern", []),
        ("Senior Software Engineer, Intern Experience", None),
        ("Software Internship Program Manager", None),
    ],
)
def test_added_postings_say_whether_they_name_the_season(title, season):
    board = Board("greenhouse", "acme")
    job = Job("greenhouse:5", title, "https://boards.greenhouse.io/acme/jobs/5",
              ["Media, PA"], 1790000000, True)  # fmt: skip
    extras = extra_postings(Boards({board: {job.key: job}}), {board: "Acme"}, set(),
                            Gazetteer().find)  # fmt: skip
    assert [e.terms for e in extras] == ([] if season is None else [season])
