import json

import pytest

from pipeline.build import build
from pipeline.check import check
from pipeline.models import Company, Place, Posting, Precision, RawPosting, Role
from pipeline.place import Gazetteer
from pipeline.publish import write_data, write_search
from pipeline.size import load_companies, range_for


@pytest.fixture(scope="module")
def gazetteer():
    return Gazetteer()


def raw(number, **extra):
    return RawPosting(
        **{
            "source": "test",
            "company": "Example Co",
            "title": f"Software Engineer Intern {number}",
            "url": f"https://example.com/jobs/{number}",
            "locations": ["Media, PA"],
            "category": "Software",
            "posted_at": 1_790_000_000 + number,
            **extra,
        }
    )


def test_build_gives_the_app_everything_it_needs(gazetteer, tmp_path):
    done = build(
        [raw(1), raw(2, locations=["Remote in USA"]), raw(3, locations=["Nowhere, PA"])],
        gazetteer,
        now=1_790_000_100,
    )
    assert done.unplaced == ["Nowhere, PA"]
    assert done.status["us_locations"] == 2
    assert done.status["us_locations_placed"] == 1
    sizes = write_data(
        tmp_path, done.postings, done.companies, done.places, done.closed, done.status
    )
    assert set(sizes) == {
        "postings.json",
        "companies.json",
        "locations.json",
        "closed.json",
        "status.json",
    }
    first = json.loads((tmp_path / "postings.json").read_text())[-1]
    assert first["places"] == ["media-pa"]
    assert first["roles"] == ["software"]
    assert "pay" not in first, "empty fields are left out"


def test_search_files_are_split_by_first_letter(gazetteer, tmp_path):
    write_search(tmp_path, gazetteer)
    assert "Glen Mills|PA|39.90" in (tmp_path / "places" / "g.txt").read_text(encoding="utf-8")
    assert "19342|Glen Mills|PA|39.90" in (tmp_path / "zips" / "1.txt").read_text(encoding="utf-8")


def good():
    posting = Posting(
        id="a",
        title="Software Intern",
        company_id="ex",
        place_ids=["media-pa"],
        roles=[Role.SOFTWARE],
        degrees=[],
        posted_at=1,
        links=["https://e.co/1"],
        keys=["web:e.co/1"],
        sources=["test"],
    )
    place = Place(
        id="media-pa",
        label="Media, PA",
        city="Media",
        lat=39.9,
        lng=-75.4,
        precision=Precision.CITY,
    )
    return posting, Company(id="ex", name="Example"), place


def test_a_good_build_passes():
    posting, company, place = good()
    assert check([posting], [company], [place], 1, 1, previous_count=1).ok


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        ({"previous_count": 10}, "postings fell from 10 to 1"),
        ({"us_labels": 100, "us_placed": 90}, "90 of 100 US city locations placed"),
        ({"companies": []}, "unknown company"),
        ({"places": []}, "unknown place"),
    ],
)
def test_a_bad_build_is_stopped(change, problem):
    posting, company, place = good()
    values = {
        "companies": [company],
        "places": [place],
        "us_labels": 1,
        "us_placed": 1,
        "previous_count": None,
        **change,
    }
    result = check([posting], **values)
    assert not result.ok
    assert any(problem in p for p in result.problems)


def test_an_apply_link_can_only_belong_to_one_posting():
    posting, company, place = good()
    twin = posting.model_copy(update={"id": "b"})
    result = check([posting, twin], [company], [place], 1, 1)
    assert any("apply link appears twice" in p for p in result.problems)


@pytest.mark.parametrize(
    ("employees", "expected"),
    [
        (1, "1-10"),
        (10, "1-10"),
        (11, "11-50"),
        (200, "51-200"),
        (500, "201-500"),
        (1000, "501-1000"),
        (5000, "1001-5000"),
        (5001, "5001-10000"),
        (150_000, "10001+"),
    ],
)
def test_size_ranges(employees, expected):
    assert range_for(employees) == expected


def test_company_corrections_win_and_unknown_stays_unknown(tmp_path):
    header = "company,employees,as_of,hq,industry,founded,website,source,source_url\n"
    (tmp_path / "company_sizes.csv").write_text(
        header + 'Example Co,400,2024,"Media, PA",software,1999,https://e.co,Wikidata,https://w/1\n'
    )
    (tmp_path / "company_fixes.csv").write_text(
        "company,size_range,source,source_url\nExample Co,1001-5000,Annual report,https://r/1\n"
    )
    known, unknown = load_companies(["Example Co", "Mystery LLC"], tmp_path)
    assert (known.size_range, known.size_source) == ("1001-5000", "Annual report")
    assert known.hq == "Media, PA"
    assert unknown.size_range is None and unknown.size_source is None

    (tmp_path / "company_fixes.csv").write_text("company,employees,hq\nExample Co,-,\n")
    [cleared] = load_companies(["Example Co"], tmp_path)
    assert (cleared.size_range, cleared.hq) == (None, "Media, PA"), "a dash clears a value"


def test_industries_are_given_everyday_names(tmp_path):
    (tmp_path / "company_sizes.csv").write_text(
        "company,industry\nA,petroleum industry\nB,Photography\nC,beekeeping\nD,photography\n"
    )
    (tmp_path / "industry_names.csv").write_text(
        "wikidata,shown\npetroleum industry,Oil and gas\nphotography,-\n"
    )
    (tmp_path / "company_fixes.csv").write_text("company,industry\nD,Social media\n")
    companies = load_companies(["A", "B", "C", "D"], tmp_path)
    assert [c.industry for c in companies] == ["Oil and gas", None, "beekeeping", "Social media"]
