import pytest

from pipeline.sources.wikidata import (
    Facts,
    choose,
    domain,
    handles,
    infobox_employees,
    look_up,
    plain,
    read_entity,
)


def quantity(amount, year=None, rank="normal"):
    statement = {
        "mainsnak": {"snaktype": "value", "datavalue": {"value": {"amount": f"+{amount}"}}},
        "rank": rank,
    }
    if year:
        when = {"snaktype": "value", "datavalue": {"value": {"time": f"+{year}-01-01T00:00:00Z"}}}
        statement["qualifiers"] = {"P585": [when]}
    return statement


def link_to(qid):
    return {"mainsnak": {"snaktype": "value", "datavalue": {"value": {"id": qid}}}}


def text(value):
    return {"mainsnak": {"snaktype": "value", "datavalue": {"value": value}}}


def entity(qid="Q1", name="Example", **claims):
    return {
        "id": qid,
        "labels": {"en": {"value": name}},
        "aliases": {"en": [{"value": f"{name} Corporation"}]},
        "descriptions": {"en": {"value": "American company"}},
        "claims": claims,
        "sitelinks": {"enwiki": {"title": name}},
    }


def test_the_newest_headcount_is_used():
    facts = read_entity(entity(P1128=[quantity(900, 2012), quantity(2400, 2023), quantity(50)]))
    assert (facts.employees, facts.as_of) == (2400, "2023")


def test_preferred_beats_newest_and_deprecated_is_ignored():
    rows = [quantity(100, 2024, "deprecated"), quantity(300, 2020, "preferred"), quantity(9, 2023)]
    assert read_entity(entity(P1128=rows)).employees == 300


def test_people_and_films_are_not_employers():
    person = entity(P31=[link_to("Q5")], P452=[link_to("Q9")])
    assert not read_entity(person).is_employer
    assert not read_entity(entity(P856=[text("https://e.co")])).is_employer
    assert read_entity(entity(P452=[link_to("Q9")])).is_employer


@pytest.mark.parametrize(
    ("a", "b"),
    [("W.W. Grainger", "W. W. Grainger, Inc."), ("The Andersons", "Andersons"),
     ("Toll Brothers", "Toll Brothers, Inc."), ("AT&T", "AT&T Inc."),
     ("Susquehanna International Group (SIG)", "Susquehanna International Group, LLP")],
)  # fmt: skip
def test_names_match_without_legal_endings(a, b):
    assert plain(a) == plain(b)


def test_domain_and_handles():
    assert domain("https://careers.amtrak.com/job/1") == "amtrak.com"
    assert domain("https://jobs.example.co.uk/1") == "example.co.uk"
    own, names = handles(
        [
            "https://careers.amtrak.com/job/1",
            "https://nvidia.wd5.myworkdayjobs.com/x/job/y_JR1",
            "https://job-boards.greenhouse.io/gusto/jobs/8415853",
            "https://careers-sig.icims.com/jobs/10945/job",
        ]
    )
    assert own == {"amtrak.com"}
    assert names == {"nvidia", "gusto", "sig"}


def company(name, website=None, qid="Q1", employer=True):
    return Facts(qid=qid, name=name, names={plain(name)}, website=website, is_employer=employer)


def test_website_match_wins():
    right = company("Amtrak", "https://www.amtrak.com/", "Q1")
    wrong = company("Amtrak", "https://other.example", "Q2")
    assert choose("Amtrak", {"amtrak.com"}, set(), [wrong, right]) == (right, "website")


def test_a_shared_name_needs_more_evidence():
    a, b = company("Ramp", "https://ramp.com", "Q1"), company("Ramp", "https://ramp.org", "Q2")
    assert choose("Ramp", set(), {"ramp"}, [a])[0] is a
    assert choose("Ramp", set(), {"other"}, [a, b]) == (None, "several companies share this name")


def test_a_different_website_is_a_near_miss_not_a_match():
    found, reason = choose("Apex", {"apexspace.com"}, set(), [company("Apex", "https://apex.org")])
    assert found is None
    assert reason == "name matches, but the website is different"


def test_an_unrelated_name_is_never_used():
    assert choose("Netic", set(), set(), [company("Netic Systems")])[0] is None


@pytest.mark.parametrize(
    ("wikitext", "expected"),
    [
        ("| num_employees = {{increase}} 29,600 (2024)<ref>{{cite web|year=2019}}</ref>\n}}",
         (29600, "2024")),
        ("| num_employees     = {{circa|5,000}} (2023)\n| parent = X", (5000, "2023")),
        ("| num_employees = approx. 1.2 million (2022)\n}}", (1_200_000, "2022")),
        ("| num_employees = 450+\n}}", (450, None)),
        ("| num_employees = \n| parent = 300 (2020)", None),
        ("| num_employees = {{ubl|see text}} (2021)\n}}", None),
        ("| revenue = 5,000\n}}", None),
    ],
)  # fmt: skip
def test_infobox_employees(wikitext, expected):
    assert infobox_employees(wikitext) == expected


class FakeClient:
    def __init__(self):
        self.records = {
            "Q1": entity("Q1", "Example", P1128=[quantity(400, 2024)], P159=[link_to("Q7")],
                         P452=[link_to("Q8")], P856=[text("https://example.com")]),
            "Q2": entity("Q2", "Second", P452=[link_to("Q8")]),
            "Q7": {"id": "Q7", "labels": {"en": {"value": "Media"}}, "claims": {
                "P625": [text({"latitude": 39.9, "longitude": -75.4})]}},
            "Q8": {"id": "Q8", "labels": {"en": {"value": "software industry"}}, "claims": {}},
        }  # fmt: skip

    def search(self, name):
        return {"Example Co": ["Q1"], "Second": ["Q2"]}.get(name, [])

    def entities(self, ids, props):
        return {i: self.records[i] for i in ids if i in self.records}

    def lead_sections(self, titles):
        return {"Second": "| num_employees = 75 (2022)\n}}"} if "Second" in titles else {}


def test_look_up_end_to_end():
    links = {"Example Co": ["https://example.com/jobs/1"], "Second": [], "Unknown LLC": []}
    rows, review = look_up(links, lambda city, lat, lng: f"{city}, PA", FakeClient(), log=str)
    first, second = rows
    assert (first["employees"], first["hq"], first["industry"]) == (
        400, "Media, PA", "software industry")  # fmt: skip
    assert first["matched_by"] == "website"
    assert (second["employees"], second["source"]) == (75, "Wikipedia")
    assert [r["company"] for r in review] == ["Unknown LLC"]
