import json
from pathlib import Path

import pytest

from pipeline.clean import clean_title, clean_url, job_key, slug

CASES = json.loads((Path(__file__).parent / "fixtures" / "job_keys.json").read_text())["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["why"] for c in CASES])
def test_every_link_to_a_job_gives_the_same_key(case):
    assert {job_key(link) for link in case["links"]} == {case["key"]}


def test_different_jobs_get_different_keys():
    assert len({c["key"] for c in CASES}) == len(CASES)


def test_clean_url_drops_tracking_but_keeps_the_job():
    assert (
        clean_url("https://careers-sig.icims.com/jobs/10945/job?mobile=true&needsRedirect=false")
        == "https://careers-sig.icims.com/jobs/10945/job"
    )
    assert (
        clean_url("https://careers.aqr.com/jobs?gh_jid=7895562&gh_jid=7895562&utm_source=list")
        == "https://careers.aqr.com/jobs?gh_jid=7895562"
    )


def test_clean_url_links_to_the_posting_not_its_form():
    assert (
        clean_url("https://jobs.lever.co/zoox/8b32157b/apply")
        == "https://jobs.lever.co/zoox/8b32157b"
    )


@pytest.mark.parametrize("bad", ["", "javascript:alert(1)", "/jobs/12", "mailto:jobs@example.com"])
def test_only_web_links_are_accepted(bad):
    with pytest.raises(ValueError):
        clean_url(bad)


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        ("Software Engineer Intern - Summer 2027", "Software Engineer Intern"),
        ("Software  Engineer Intern (Summer 2027)", "Software Engineer Intern"),
        ("Product Management Intern - 2027 Internship Program", "Product Management Intern"),
        ("Data Science Intern - Engineering", "Data Science Intern - Engineering"),
        ("Intern - 2027", "Intern - 2027"),
    ],
)
def test_clean_title(raw, clean):
    assert clean_title(raw) == clean


def test_slug_handles_accents_and_ampersands():
    assert slug("Québec, QC") == "quebec-qc"
    assert slug("AT&T") == "at-and-t"
