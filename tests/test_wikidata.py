from types import SimpleNamespace

import httpx
import pytest

from pipeline.place import Gazetteer
from pipeline.sources import wikidata
from pipeline.sources.wikidata import (
    Client,
    Facts,
    choose,
    domain,
    handles,
    headcount,
    infobox_employees,
    infobox_headquarters,
    look_up,
    plain,
    read_entity,
)


@pytest.fixture(scope="module")
def gazetteer():
    return Gazetteer()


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


def test_deprecated_counts_are_ignored_and_preferred_ones_win():
    rows = [quantity(100, 2024, "deprecated"), quantity(300, 2020, "preferred"), quantity(9, 2023)]
    assert read_entity(entity(P1128=rows)).counts == [(2020, 300)]


def test_names_marked_as_the_same_in_every_language_are_read():
    record = entity()
    record["labels"] = {"mul": {"value": "Amtrak"}}
    assert read_entity(record).name == "Amtrak"


@pytest.mark.parametrize(
    ("counts", "box", "expected"),
    [
        ([(2019, 900), (2025, 2400)], None, (2400, 2025, "Wikidata")),
        ([(2023, 900)], (2026, 1100), (1100, 2026, "Wikipedia")),
        # 18 people in 2021 says nothing about a space startup in 2026.
        ([(2021, 18)], None, None),
        ([(0, 1440)], None, None),
        ([], (0, 450), (450, 0, "Wikipedia")),
        # A giant stays in the top group whatever the year.
        ([(2012, 134_900)], None, (134_900, 2012, "Wikidata")),
        ([(0, 40_000)], (2020, 900), (40_000, 0, "Wikidata")),
    ],
)
def test_headcount_must_be_recent_or_very_large(counts, box, expected):
    facts = Facts(qid="Q1", name="Example", counts=counts, box=box)
    assert headcount(facts, this_year=2026) == expected


def test_people_and_films_are_not_employers():
    person = entity(P31=[link_to("Q5")], P452=[link_to("Q9")])
    assert not read_entity(person).is_employer
    film = {**entity(P856=[text("https://e.co")]), "descriptions": {"en": {"value": "2003 film"}}}
    assert not read_entity(film).is_employer
    assert read_entity(entity(P452=[link_to("Q9")])).is_employer


@pytest.mark.parametrize(
    ("a", "b"),
    [("W.W. Grainger", "W. W. Grainger, Inc."), ("The Trade Desk", "Trade Desk"),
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


def company(name, website=None, qid="Q1", links=3, also=(), wikipedia="Page"):
    return Facts(qid=qid, name=name, names=[plain(name), *map(plain, also)], website=website,
                 is_employer=True, sitelinks=links, wikipedia=wikipedia)  # fmt: skip


def test_website_match_wins():
    right = company("Amtrak", "https://www.amtrak.com/", "Q1")
    wrong = company("Amtrak", "https://other.example", "Q2", links=90)
    assert choose("Amtrak", {"amtrak.com"}, set(), [wrong, right]) == (right, "website")


def test_the_parent_beats_its_subsidiaries():
    parent = company("Amgen", qid="Q1", links=30)
    branch = company("Amgen", qid="Q2", links=0, wikipedia=None)
    assert choose("Amgen", set(), set(), [branch, parent]) == (parent, "exact name")


def test_a_record_without_an_english_name_is_passed_over():
    nameless = Facts(qid="Q8", name="", is_employer=True, sitelinks=9)
    known = company("Northwind Robotics Works", qid="Q9", also=["Northwind Robotics"])
    assert choose("Northwind Robotics", set(), set(), [nameless, known]) == (known, "exact name")


def test_two_similar_companies_are_left_unmatched():
    a, b = company("Ramp", "https://ramp.com", "Q1"), company("Ramp", "https://ramp.org", "Q2")
    assert choose("Ramp", set(), {"ramp"}, [a])[0] is a
    assert choose("Ramp", set(), {"other"}, [a, b]) == (None, "several companies share this name")


def test_a_different_website_is_a_near_miss_unless_the_name_is_famous():
    apex = company("Apex", "https://apex.org")
    assert choose("Apex", {"apexspace.com"}, set(), [apex]) == (
        None, "name matches, but the website is different")  # fmt: skip
    goldman = company("Goldman Sachs", "https://www.goldmansachs.com", links=60)
    assert choose("Goldman Sachs", {"gs.com"}, set(), [goldman])[0] is goldman


@pytest.mark.parametrize(
    ("name", "hiring", "record"),
    [
        ("Haskell", {"haskell"}, company("Haskell Indian Nations University",
                                         "https://haskell.edu", also=["Haskell"])),
        ("MBDA", {"mbda"}, company("Minority Business Development Agency",
                                   "https://www.mbda.gov", also=["MBDA"])),
        ("SRC, Inc", set(), company("Royal Society of Canada", also=["SRC"])),
        ("Netic", set(), company("Netic Systems")),
    ],
)  # fmt: skip
def test_mistakes_the_first_version_made_stay_fixed(name, hiring, record):
    assert choose(name, set(), hiring, [record])[0] is None


def test_one_of_several_teledynes_is_not_teledyne():
    e2v = company("Teledyne e2v", also=["Teledyne"])
    parent = company("Teledyne Technologies", qid="Q2", links=20)
    assert choose("Teledyne", set(), set(), [e2v, parent])[0] is None


@pytest.mark.parametrize(
    ("wikitext", "expected"),
    [
        ("| num_employees = {{increase}} 29,600 (2024)<ref>{{cite web|year=2019}}</ref>\n}}",
         (29600, "2024")),
        ("| num_employees     = {{circa|5,000}} (2023)\n| parent = X", (5000, "2023")),
        ("| num_employees = approx. 1.2 million (2022)\n}}", (1_200_000, "2022")),
        # More than 500 belongs in the next range up, not with 500.
        ("| num_employees = 500+\n}}", (501, None)),
        ("| num_employees = Over 5,000 (2025)\n}}", (5001, "2025")),
        ("| num_employees = 1,001–5,000\n}}", (1002, None)),
        ("| num_employees = 1000 to 5000<ref name=a/>\n}}", (1001, None)),
        ("| num_employees = 4,900\n| num_employees_year = 2024\n}}", (4900, "2024")),
        ("| num_employees = \n| parent = 300 (2020)", None),
        ("| num_employees = {{ubl|see text}} (2021)\n}}", None),
        ("| revenue = 5,000\n}}", None),
    ],
)  # fmt: skip
def test_infobox_employees(wikitext, expected):
    assert infobox_employees(wikitext) == expected


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("headquarters_location = [[Conshohocken, Pennsylvania]], U.S.", "Conshohocken, PA"),
        ("hq_location_city = [[Conshohocken, Pennsylvania]]", "Conshohocken, PA"),
        ("hq_location = 1 Example Way<br />[[San Jose, California|San Jose]], [[California]], U.S."
         "<ref>Moved from [[Los Gatos, California]]</ref>", "San Jose, CA"),
        ("headquarters = {{ubl|[[Clearwater, Florida]], U.S.|[[Fremont, California]]}}",
         "Clearwater, FL"),
        ("location = Manhattan, New York City, New York, U.S.", "New York, NY"),
        ("hq_location = [[Washington, D.C.]], U.S.", "Washington, DC"),
        ("hq_location = 1 Example Plaza<br>{{nowrap|[[New York City]], U.S.}}", "New York, NY"),
        ("hq_location = [[Cranberry Township, Butler County, Pennsylvania|Cranberry Township]]",
         "Cranberry Township, PA"),
        ("hq_location = [[St Louis, Missouri]]", "St. Louis, MO"),
        # A state on its own, a place abroad and a made-up town give nothing.
        ("hq_location = [[Maryland]], U.S.", None),
        ("hq_location = [[Henrico County, Virginia]]", None),
        ("hq_location = [[London]], England", None),
        ("hq_location = [[Atlantisville, Ohio]]", None),
        ("revenue = [[Media, Pennsylvania]]", None),
    ],
)  # fmt: skip
def test_infobox_headquarters(gazetteer, line, expected):
    words = infobox_headquarters("{{Infobox company\n| name = Example\n| " + line + "\n}}")
    assert gazetteer.us_city_in(words) == expected


def test_a_city_field_comes_before_a_street_address():
    box = "| hq_location = 12 Media, Ohio\n| hq_location_city = [[Media, Pennsylvania]]\n}}"
    assert infobox_headquarters(box) == "Media, Pennsylvania"


class FakeClient:
    def __init__(self):
        self.records = {
            "Q1": entity("Q1", "Example", P1128=[quantity(400, 2099)], P159=[link_to("Q6")],
                         P452=[link_to("Q8")], P856=[text("https://example.com")]),
            "Q2": entity("Q2", "Second Corporation", P452=[link_to("Q8")]),
            # Headquarters given as a building, which is in a town.
            "Q6": {"id": "Q6", "labels": {"en": {"value": "One Example Plaza"}}, "claims": {
                "P131": [link_to("Q7")],
                "P625": [text({"latitude": 39.9, "longitude": -75.4})]}},
            "Q7": {"id": "Q7", "labels": {"en": {"value": "Media"}}, "claims": {
                "P625": [text({"latitude": 39.9, "longitude": -75.4})]}},
            "Q8": {"id": "Q8", "labels": {"en": {"value": "software industry"}}, "claims": {}},
        }  # fmt: skip

    def search(self, name):
        return {"Example Co": ["Q1"], "Second Corporation": ["Q2"]}.get(name, [])

    def entities(self, ids, props):
        return {i: self.records[i] for i in ids if i in self.records}

    def lead_sections(self, titles):
        box = "| hq_location_city = [[Newark, Delaware]]\n| num_employees = 75\n}}"
        return {t: box for t in titles if t == "Second Corporation"}


def test_look_up_end_to_end(gazetteer):
    links = {"Example Co": ["https://example.com/jobs/1"], "Second": [], "Unknown LLC": []}
    locate = {"Media": "Media, PA"}
    rows, review, candidates = look_up(
        links,
        lambda city, lat, lng: locate.get(city),
        FakeClient(),
        log=str,
        us_city_in=gazetteer.us_city_in,
    )
    first, second = rows
    assert (first["employees"], first["hq"], first["industry"]) == (
        400, "Media, PA", "software industry")  # fmt: skip
    assert first["matched_by"] == "website"
    assert (second["employees"], second["source"]) == (75, "Wikipedia")
    assert second["hq"] == "Newark, DE"
    assert [r["company"] for r in review] == ["Unknown LLC"]
    assert candidates["Second"][0]["qid"] == "Q2"


def test_a_record_chosen_by_hand_is_used_as_it_is():
    links = {"Second": ["https://example.com/jobs/1"], "Example Co": []}
    pins = {"Second": "Q1", "Example Co": "none", "Not hiring today": "Q9"}
    rows, review, _ = look_up(links, lambda *_: None, FakeClient(), log=str, pins=pins)
    assert [(row["company"], row["matched_to"]) for row in rows] == [("Second", "Example")]
    assert [(r["company"], r["reason"]) for r in review] == [
        ("Example Co", "checked by hand, no good record")
    ]


def test_a_fuller_name_given_by_hand_is_searched_for_instead():
    links = {"SC": [], "Unknown LLC": []}
    pins = {"SC": "Second Corporation", "Unknown LLC": "Unknown Inc."}
    client = FakeClient()
    asked, find = [], client.search
    client.search = lambda name: asked.append(name) or find(name)
    rows, review, _ = look_up(links, lambda *_: None, client, log=str, pins=pins)
    assert [(row["company"], row["matched_to"]) for row in rows] == [("SC", "Second Corporation")]
    assert [r["company"] for r in review] == ["Unknown LLC"]
    # As it was written: without "Inc." it could find the same wrong company again.
    assert asked[:2] == ["Second Corporation", "Unknown Inc."]


def test_a_headquarters_abroad_is_named_by_its_town():
    """A building or street says little, so the first place with a population is used."""

    def place(name, part_of=None, people=None):
        claims = {"P17": [link_to("Q99")]}
        if part_of:
            claims["P131"] = [link_to(part_of)]
        if people:
            claims["P1082"] = [quantity(people)]
        return {"labels": {"en": {"value": name}}, "claims": claims}

    records = {
        "Q10": place("341 George Street", part_of="Q11"),
        "Q11": place("Sydney", people=5_000_000),
        "Q99": {"labels": {"en": {"value": "Australia"}}, "claims": {}},
    }
    client = SimpleNamespace(
        entities=lambda ids, props: {i: records[i] for i in ids if i in records}
    )

    facts = Facts(qid="Q1", name="Example", hq_id="Q10")
    wikidata._add_places([facts], lambda *_: None, client)
    assert facts.hq == "Sydney, Australia"


def test_the_client_waits_and_tries_again_when_the_service_is_busy(monkeypatch):
    waits = []
    monkeypatch.setattr(wikidata.time, "sleep", waits.append)
    busy = {"error": {"code": "cirrussearch-too-busy-error", "info": "Search is too busy"}}
    answers = iter(
        [
            httpx.Response(429, headers={"Retry-After": "7"}),
            httpx.Response(200, json=busy),
            httpx.Response(200, json={"search": [{"id": "Q1"}]}),
        ]
    )
    http = httpx.Client(transport=httpx.MockTransport(lambda request: next(answers)))
    assert Client(http, pause=0).search("Example") == ["Q1"]
    assert waits[:2] == [7, 4]
