from pipeline.merge import merge
from pipeline.models import RawPosting


def row(
    url, title="Software Engineer Intern", company="Example Co", places=("Media, PA",), **extra
):
    return RawPosting(
        source="test", company=company, title=title, url=url, locations=list(places), **extra
    )


def test_the_same_job_id_becomes_one_opening_with_every_place():
    openings, dropped, _ = merge(
        [
            row("https://jobs.lever.co/ex/d5486403-c050-4920-b2e0-91b69b61ebb2", posted_at=2),
            row(
                "https://jobs.lever.co/ex/d5486403-c050-4920-b2e0-91b69b61ebb2/apply",
                places=("Exton, PA",),
                posted_at=5,
            ),
        ]
    )
    assert len(openings) == 1
    assert openings[0].locations == ["Media, PA", "Exton, PA"]
    assert openings[0].links == ["https://jobs.lever.co/ex/d5486403-c050-4920-b2e0-91b69b61ebb2"]
    assert [d.reason for d in dropped] == ["same job ID"]


def test_the_same_title_and_places_keeps_every_apply_link():
    openings, dropped, _ = merge(
        [
            row("https://jobs.uhsinc.com/jobs/399372", posted_at=1),
            row(
                "https://jobs.uhsinc.com/jobs/399410",
                title="Software Engineer Intern - Summer 2027",
                posted_at=1,
            ),
        ]
    )
    assert len(openings) == 1
    assert len(openings[0].links) == 2
    assert dropped[0].merged_into == openings[0].id


def test_different_places_stay_separate():
    openings, _, _ = merge(
        [
            row("https://example.com/jobs/1001"),
            row("https://example.com/jobs/1002", places=("NYC",)),
        ]
    )
    assert len(openings) == 2


def test_an_opening_keeps_its_id_when_a_newer_copy_appears():
    first = row("https://example.com/jobs/1001", posted_at=1)
    later = row("https://example.com/jobs/1002", posted_at=9)
    assert merge([first])[0][0].id == merge([later, first])[0][0].id


def test_closed_rows_are_listed_unless_the_job_is_open_elsewhere():
    openings, dropped, closed = merge(
        [
            row("https://example.com/jobs/1", is_open=False, updated_at=50),
            row("https://job-boards.greenhouse.io/ex/jobs/777777", is_open=False, updated_at=60),
            row("https://example.com/careers?gh_jid=777777"),
        ]
    )
    assert len(openings) == 1
    assert closed == {"web:example.com/jobs/1": 50}
    assert [d.reason for d in dropped] == ["closed", "closed"]


def test_every_row_is_accounted_for():
    rows = [
        row("https://example.com/jobs/1"),
        row("https://example.com/jobs/1"),
        row("not a link"),
        row("https://example.com/jobs/2", title=" "),
        row("https://example.com/jobs/3", is_open=False),
    ]
    openings, dropped, _ = merge(rows)
    assert len(rows) == len(openings) + len(dropped)
    assert all(d.reason for d in dropped)


def test_a_company_written_two_ways_is_one_company():
    openings, _, _ = merge(
        [
            row("https://example.com/jobs/1", company="Susquehanna International Group (SIG)"),
            row(
                "https://example.com/jobs/2",
                company="Susquehanna International Group",
                title="Trader",
            ),
            row(
                "https://example.com/jobs/3",
                company="Susquehanna International Group",
                title="Quant",
            ),
        ]
    )
    assert {o.company for o in openings} == {"Susquehanna International Group"}
